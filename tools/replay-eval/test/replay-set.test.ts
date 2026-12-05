import { describe, expect, it } from 'vitest';
import { D, ManualClock, type Candle, type InstrumentId } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { BrokerStore, PaperExecution, TradeBroker } from '@alpha/broker';
import { book, capabilities, FakeVenueData, instrument, T0, tradingRepo, VENUE } from '../../../packages/broker/test/helpers.ts';
import { AsOfStore } from '../src/asof.ts';
import { buildGuardianSet, lastClosedBy, replayMarket, STEP_MS, type ReplayItem } from '../src/replay-set.ts';

const H = 3_600_000;
const AV = 'analysis@1.0.0';
const inst = instrument();
const I = inst.id as InstrumentId;

const bar = (openTime: number, high: string, low: string, close: string): Candle => ({
  instrument: I, tf: '1h', openTime, closeTime: openTime + H - 1, open: D(close), high: D(high), low: D(low), close: D(close), volume: D('1'), quoteVolume: D('100'),
});

/**
 * A long opened at T0 (about 100.1, stop 95: 1 R ≈ 5.1), drifting to 96 by T0+8h, then stopped at T0+10h. The 4h
 * replay ticks are T0+4h (mark 98: quiet) and T0+8h (mark 96, 1 R / 5 from the stop: stop_near).
 */
async function fixture() {
  const clock = new ManualClock(T0);
  const trading = tradingRepo();
  const market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue(VENUE, 'test', {}, 0);
  market.upsertInstruments([inst], 0);
  market.putAnalysisVersion(AV, {}, {}, 0);
  // bars opening T0-2h ... T0+7h close 100.5 - 0.5 per hour (98 at T0+4h, 96 at T0+8h); T0+8h and T0+9h hold above
  // the stop; the bar opening at T0+10h trades through it
  const candles = [
    ...Array.from({ length: 10 }, (_, k) => {
      const c = 100 - 0.5 * (k - 1);
      return bar(T0 + (k - 2) * H, String(c + 0.2), String(c - 0.2), String(c));
    }),
    bar(T0 + 8 * H, '96', '95.4', '95.6'), bar(T0 + 9 * H, '95.8', '95.3', '95.5'), bar(T0 + 10 * H, '95.5', '94.5', '95'),
  ];
  market.insertCandles(candles, T0 + 30 * H);
  const data = new FakeVenueData([inst]);
  data.set(book(I, [['99.9', '1'], ['99.8', '1']], [['100.1', '0.3'], ['100.2', '1']]));
  const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: [inst], fees: trading, clock, books: data });
  const store = new BrokerStore(trading.db);
  const broker = new TradeBroker({ mode: 'paper', execution: paper, store, clock, instruments: [inst], sleep: async (ms) => clock.advance(ms) });
  const tradeId = await broker.openTrade({
    symbol: 'BTCUSDT', venue: VENUE, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [],
    qty: D('0.1'), riskAmount: D('0.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2,
  });
  clock.set(T0 + 10 * H + 30 * 60_000);
  data.set(book(I, [['94.9', '1']], [['95.0', '1']]));
  await paper.onTrade(I, D('94.9'));
  await paper.onMarkPrice(I, D('94.9'));
  await broker.idle();
  return { market, trading, store, tradeId };
}

describe('the guardian replay set', () => {
  it('replays the real rules on the simulated clock and labels each tick from the price path', async () => {
    const f = await fixture();
    const tr = f.store.trade(f.tradeId)!;
    expect(tr).toMatchObject({ state: 'closed', exitReason: 'stop' });
    const items: ReplayItem[] = [];
    const stats = buildGuardianSet({ market: f.market, runs: [{ name: 'fixture', db: f.trading.db }], analysisVersion: AV, onItem: (it) => items.push(it) });
    expect(stats).toMatchObject({ trades: 1, items: 1, skippedTrades: [], skippedItems: [] });
    const it = items[0]!;
    expect(it.t).toBe(T0 + 8 * H);
    expect(it.t % STEP_MS).toBe(0);
    expect(it.mark).toBe('96');
    expect(it.stop).toBe('95');
    expect(it.events.map((e) => e.kind)).toEqual(['stop_near']);
    // the stop was reached before any +1 R move from 96
    expect(it.label).toBe('INVALIDATED');
    expect(it.exitR).toBeLessThan(it.eventR);
  });

  it('the store as of t: orders created later are hidden, orders that ended later are still working', async () => {
    const f = await fixture();
    const asof = new AsOfStore(f.store);
    const sl = (t: number) => asof.at(t).orders(f.tradeId).filter((o) => o.role === 'sl');
    expect(sl(T0 + 8 * H).map((o) => o.state)).toEqual(['working']);
    expect(sl(T0 + 11 * H).map((o) => o.state)).not.toContain('working');
    expect(asof.at(T0 - 1).orders(f.tradeId)).toEqual([]);
    expect(asof.trade(f.store.trade(f.tradeId)!)).toMatchObject({ state: 'open', closedAt: null, avgExit: null, exitReason: null });
  });

  it('reads ignore the ingestion horizon; the last closed bar is found by binary search', async () => {
    const f = await fixture();
    // the bars were "ingested" at T0+30h: a point-in-time read at T0+8h sees none, the replay view sees them
    expect(f.market.lastCandles(I, '1h', 1, T0 + 8 * H)).toEqual([]);
    expect(replayMarket(f.market).lastCandles(I, '1h', 1, T0 + 8 * H)[0]!.close.toFixed()).toBe('96');
    const bars = f.market.candles(I, '1h', 0, T0 + 30 * H);
    expect(lastClosedBy(bars, T0 + 8 * H)).toBe(9);
    expect(lastClosedBy(bars, T0 - 3 * H)).toBe(-1);
  });
});
