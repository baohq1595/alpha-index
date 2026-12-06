import { describe, expect, it } from 'vitest';
import { D, ManualClock, type Decimal, type Instrument, type InstrumentId } from '@alpha/core';
import { MarketRepo, openDb, TradingRepo } from '@alpha/db';
import { BrokerStore, PaperExecution, TradeBroker, type PlanCardInput } from '@alpha/broker';
import { book, capabilities, FakeVenueData, instrument, T0 } from '../../broker/test/helpers.ts';
import { accountNumbers, type ContextSources } from '../src/index.ts';

/**
 * WP-45 (R5): a paper desk per venue over one trading DB. Each venue's paper fills use its own fee rows (Hyperliquid
 * from the seed: taker 0.045%, maker 0.015%) and funding interval; equity, heat and the loss limits count every venue.
 */
const BN: Instrument = instrument({ id: 'binance-usdm:BTCUSDT', venue: 'binance-usdm' });
const HL: Instrument = instrument({ id: 'hyperliquid:BTC', venue: 'hyperliquid', venueSymbol: 'BTC', quote: 'USDC', settle: 'USDC', stepSize: D('0.00001'), minNotional: D('10') });

function world() {
  const clock = new ManualClock(T0);
  const trading = new TradingRepo(openDb(':memory:', 'trading'));
  trading.seedDefaults(0); // binance-usdm and hyperliquid fee rows
  const store = new BrokerStore(trading.db);
  const marks = new Map<InstrumentId, { price: Decimal; ts: number }>();
  const desk = (inst: Instrument, caps: Parameters<typeof capabilities>[0]) => {
    const data = new FakeVenueData([inst]);
    const at = (p: string) => {
      const px = D(p);
      marks.set(inst.id, { price: px, ts: clock.now() });
      data.set(book(inst.id, [[px.minus('0.1').toFixed(), '10']], [[px.plus('0.1').toFixed(), '10']], clock.now()));
    };
    at('100');
    const paper = new PaperExecution({ venue: inst.venue, capabilities: capabilities(caps), instruments: [inst], fees: trading, clock, books: data });
    const broker = new TradeBroker({
      mode: 'paper', execution: paper, store, clock, instruments: [inst], sleep: async (ms) => clock.advance(ms),
      referencePrice: async (i) => marks.get(i)!.price,
    });
    return { paper, broker, at, inst };
  };
  const bn = desk(BN, {});
  // Hyperliquid's paper venue: no market orders (IOC at a protective price), hourly funding
  const hl = desk(HL, { marketOrders: false, fundingIntervalH: 1, stopTrigger: ['mark'] });
  const sources: ContextSources = { market: new MarketRepo(openDb(':memory:', 'market')), trading, store, mark: (i) => marks.get(i), staleFeeds: () => [] };
  return { clock, trading, store, bn, hl, sources };
}

const card = (inst: Instrument, over: Partial<PlanCardInput> = {}): PlanCardInput => ({
  symbol: inst.venueSymbol, venue: inst.venue, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
  qty: D('1'), riskAmount: D('5'), entryType: 'market', midAtDecision: D('100'), leverage: 2, ...over,
});

describe('a paper desk per venue on one trading DB (WP-45)', () => {
  it('fees come from each venue\'s rows: the Hyperliquid IOC entry pays the 0.045% taker fee', async () => {
    const w = world();
    const id = await w.hl.broker.openTrade(card(HL));
    const en = w.store.fills(id).find((f) => f.role === 'en')!;
    expect([en.price.toFixed(), en.isMaker, en.fee.toFixed()]).toEqual(['100.1', false, D('100.1').mul('0.00045').toFixed()]);
    expect(w.store.orders(id)[0]!.tif).toBe('IOC'); // no market orders on this venue
    const bnId = await w.bn.broker.openTrade(card(BN));
    expect(w.store.fills(bnId).find((f) => f.role === 'en')!.fee.toFixed()).toBe(D('100.1').mul('0.0005').toFixed());
  });

  it('funding settles hourly on the Hyperliquid desk and lands on the trade', async () => {
    const w = world();
    const id = await w.hl.broker.openTrade(card(HL));
    for (let h = 1; h <= 3; h++) {
      w.clock.advance(3_600_000);
      w.hl.paper.applyFunding(HL.id, D('0.0000125'), D('100'));
    }
    await w.hl.broker.idle();
    await w.hl.broker.closeTrade(id, 'owner');
    await w.hl.broker.idle();
    const t = w.store.trade(id)!;
    expect(t.state).toBe('closed');
    // three hourly payments of 1 × 100 × 0.00125% (a long pays a positive rate)
    expect(t.fundingTotal!.toFixed()).toBe('0.00375');
  });

  it('equity, heat and the daily loss count both venues', async () => {
    const w = world();
    await w.bn.broker.openTrade(card(BN));
    await w.hl.broker.openTrade(card(HL));
    const n = accountNumbers(w.sources, w.clock.now());
    expect(n.openTrades).toBe(2);
    expect(n.heatPct).toBeCloseTo(((5 + 5) / n.equity) * 100, 6);
    // both marks fall 3: each trade is 0.6 R down, 1.2 R open loss in all
    w.bn.at('97');
    w.hl.at('97');
    const m = accountNumbers(w.sources, w.clock.now());
    expect(m.lossTodayR).toBeCloseTo(((100.1 - 97) * 2) / 5, 6);
  });
});
