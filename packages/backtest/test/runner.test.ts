import { beforeAll, describe, expect, it } from 'vitest';
import { D, TF_MS, type Candle, type InstrumentId } from '@alpha/core';
import { openDb, type MarketRepo } from '@alpha/db';
import { storeHistory, trend, type HistoryStore } from '@alpha/signals';
import { analysedHistory, loadBars, marketRepo, VERSION } from '../../signals/test/helpers.ts';
import { capabilities } from '../../broker/test/helpers.ts';
import { runBacktest, summarize, type BacktestOptions, type BacktestResult } from '../src/index.ts';

const VENUE = 'binance-usdm';
const DAY = TF_MS['1d'];
const BTC = loadBars('BTCUSDT', '1d');
const ETH = loadBars('ETHUSDT', '1d');
const FROM = Date.UTC(2021, 2, 1);
const TO = Date.UTC(2025, 9, 31, 23, 59, 59, 999);

let hist: HistoryStore[] = [];
let full: BacktestResult; // the whole window, shared by the tests
beforeAll(async () => {
  hist = await Promise.all([analysedHistory(BTC, ['1d']), analysedHistory(ETH, ['1d'])]);
  full = await run(market());
}, 120_000);

/** BTC and ETH in perp_core from the start; funding 0.01% every 8 h on BTC. `cut` drops every bar after it. */
function market(o: { cut?: number; delistEthAt?: number } = {}): MarketRepo {
  const ids = hist.map((h) => h.candles[0]!.instrument);
  const repo = marketRepo(...ids);
  for (const h of hist) {
    const inst = h.candles[0]!.instrument;
    const end = inst.endsWith('ETHUSDT') && o.delistEthAt ? Math.min(o.delistEthAt, o.cut ?? Infinity) : o.cut ?? Infinity;
    storeHistory(repo, {
      candles: h.candles.filter((c) => c.closeTime <= end),
      frames: h.frames.filter((f) => f.closeTime <= end),
      events: h.events.filter((e) => e.finalAt <= end),
    }, VERSION);
  }
  repo.setUniverse('perp_core@binance-usdm', ids, 0);
  const btc = ids.find((i) => i.endsWith('BTCUSDT'))!;
  const rows = [];
  for (let t = BTC[0]!.openTime; t <= (o.cut ?? BTC.at(-1)!.closeTime); t += 8 * 3_600_000) rows.push({ instrument: btc, fundingTime: t, rate: D('0.0001'), intervalH: 8 });
  repo.insertFunding(rows, 0);
  return repo;
}

const run = (repo: MarketRepo, over: Partial<BacktestOptions> = {}) =>
  runBacktest({ market: repo, trading: openDb(':memory:', 'trading'), family: trend, venue: VENUE, capabilities: capabilities(), from: FROM, to: TO, asOf: Number.MAX_SAFE_INTEGER - 1, ...over });

const bar = (bars: Candle[], open: number) => bars.find((b) => b.openTime === open)!;

describe('runBacktest on the paper broker', () => {
  it('trades trend on BTC and ETH with fills, stops and costs that follow the rules', async () => {
    const res = full;
    const s = summarize(res);
    expect(s.trades).toBeGreaterThan(20);
    expect(s.longs).toBeGreaterThan(0);
    expect(s.shorts).toBeGreaterThan(0);
    expect(new Set(Object.keys(s.exitReasons))).toEqual(new Set(['stop', 'trail', 'time']));

    // one long, checked by hand: entry at the next open + (2 + 5) bps, stop 3 x ATR20 of the signal bar under that open
    const t = res.trades.find((x) => x.side === 'long')!;
    const bars = t.instrument.endsWith('BTCUSDT') ? BTC : ETH;
    const h = hist.find((x) => x.candles[0]!.instrument === t.instrument)!;
    expect(t.openedAt).toBe(t.signalAt + 1);
    const open = bar(bars, t.signalAt + 1).open.toNumber();
    expect(t.entry).toBeCloseTo(open * 1.0007, 6);
    const atr = h.frames.find((f) => f.closeTime === t.signalAt)!.values.atr20 as number;
    expect(t.initialStop).toBeCloseTo(open - 3 * atr, 6);
    // first trade: 0.5% of the starting equity, less what flooring the size to the 0.001 step drops
    const first = res.trades[0]!;
    const firstDist = Math.abs(bar(first.instrument.endsWith('BTCUSDT') ? BTC : ETH, first.openedAt).open.toNumber() - first.initialStop);
    expect(first.riskAmount).toBeLessThanOrEqual(50 + 1e-9);
    expect(first.riskAmount).toBeGreaterThan(50 - 0.001 * firstDist);
    // fees: 5 bps taker in and out (no BNB discount); slippage 7 bps each way vs the book mid
    const qty = t.riskAmount / (open - t.initialStop);
    expect(t.costR.fees).toBeCloseTo((qty * t.entry * 0.0005 + qty * t.exit * 0.0005) / t.riskAmount, 3);
    expect(t.costR.slippage).toBeGreaterThan(0);
    expect(t.netR2x).toBeLessThan(t.netR);
    expect(t.netR).toBeCloseTo(t.grossR - t.costR.total, 6);

    // every stop exit fills at or beyond the stop level net of slippage, never at a better price than the rule allows
    for (const x of res.trades.filter((y) => y.exitReason === 'stop' && y.side === 'long')) expect(x.exit).toBeLessThanOrEqual(x.initialStop * 0.9993 + 1e-9);

    // funding: BTC longs pay 0.01% per 8 h, ETH has no funding rows
    const btcLong = res.trades.find((x) => x.instrument.endsWith('BTCUSDT') && x.side === 'long' && x.closedAt - x.openedAt > 3 * DAY)!;
    expect(btcLong.costR.funding).toBeGreaterThan(0);
    expect(res.trades.filter((x) => x.instrument.endsWith('ETHUSDT')).every((x) => x.costR.funding === 0)).toBe(true);
    expect(s.sumNetR2x).toBeLessThan(s.sumNetR);
  }, 120_000);

  it('gives the same trades on the same data, and a later bar never changes a trade closed before it', async () => {
    const cut = Date.UTC(2022, 11, 31, 23, 59, 59, 999);
    const short = await run(market({ cut }), { to: cut });
    const again = await run(market({ cut }), { to: cut });
    expect(again.trades.map((t) => [t.instrument, t.openedAt, t.closedAt, t.netR])).toEqual(short.trades.map((t) => [t.instrument, t.openedAt, t.closedAt, t.netR]));

    const key = (t: (typeof full.trades)[number]) => `${t.instrument} ${t.openedAt} ${t.closedAt} ${t.exit} ${t.exitReason}`;
    const closedBefore = (ts: typeof full.trades) => ts.filter((t) => t.closedAt < cut - DAY && t.exitReason !== 'time').map(key);
    expect(closedBefore(short.trades)).toEqual(closedBefore(full.trades));
    expect(closedBefore(short.trades).length).toBeGreaterThan(5);
  }, 120_000);

  it('maxHoldBars: exits at the close of the n-th bar counting the entry bar, at that close less slippage', async () => {
    const held = { ...trend, version: 'trend@9.0.0', exitTemplate: { stop: trend.exitTemplate.stop, atrKey: 'atr20', targets: [], maxHoldBars: 3 } };
    const to = Date.UTC(2023, 11, 31, 23, 59, 59, 999);
    const res = await run(market({ cut: to }), { family: held, from: Date.UTC(2023, 0, 1), to });
    const timed = res.trades.filter((t) => t.exitReason === 'time' && t.closedAt < to - DAY);
    expect(timed.length).toBeGreaterThan(5);
    for (const t of res.trades) expect(t.closedAt - t.openedAt).toBeLessThan(3 * DAY + 60_000);
    for (const t of timed) {
      expect(t.closedAt - (t.openedAt + 3 * DAY - 1)).toBeGreaterThanOrEqual(0);
      const c = bar(t.instrument.endsWith('BTCUSDT') ? BTC : ETH, t.openedAt + 2 * DAY).close.toNumber();
      expect(t.exit).toBeCloseTo(t.side === 'long' ? c * 0.9993 : c * 1.0007, 4);
    }
  }, 120_000);

  it('closes a position at the last bar of a symbol that stops trading', async () => {
    // find an ETH trade in the full run and end ETH's history in the middle of it (a short window around it)
    const eth = full.trades.find((t) => t.instrument.endsWith('ETHUSDT') && t.closedAt - t.openedAt > 10 * DAY)!;
    const last = eth.openedAt + 5 * DAY - 1;
    const res = await run(market({ delistEthAt: last }), { from: eth.signalAt - 5 * DAY, to: last + 60 * DAY });
    const t = res.trades.find((x) => x.instrument === (eth.instrument as InstrumentId) && x.openedAt === eth.openedAt)!;
    expect(t.exitReason).toBe('delisting');
    expect(t.closedAt - last).toBeGreaterThanOrEqual(0); // the broker's simulated waits add a few ms
    expect(t.closedAt - last).toBeLessThan(60_000);
    expect(t.exit).toBeCloseTo(bar(ETH, last - DAY + 1).close.toNumber() * 0.9993, 4);
    expect(res.trades.some((x) => x.instrument.endsWith('ETHUSDT') && x.openedAt > last)).toBe(false);
  }, 120_000);

  it('gives families the live levels builder\'s levels at each close, never one built from a later bar', async () => {
    // a probe family that records the levels it is shown; pattern_4h and confluence trigger on these
    const seen: Array<{ t: number; levels: number; maxTouch: number }> = [];
    const probe = {
      ...trend, id: 'probe', version: 'probe@1.0.0',
      evaluate(s: Parameters<typeof trend.evaluate>[0], closed: Parameters<typeof trend.evaluate>[1]) {
        seen.push({ t: closed.t, levels: s.levels.items.length, maxTouch: Math.max(0, ...s.levels.items.map((l) => l.touches)) });
        return null;
      },
    } as typeof trend;
    const window = { from: FROM, to: FROM + 120 * DAY };
    await run(market(), { family: probe, ...window });
    expect(seen.length).toBeGreaterThan(100);
    expect(seen.filter((x) => x.levels > 0).length / seen.length).toBeGreaterThan(0.9);
    // the same closes with every bar after the window removed see the same levels
    const early = [...seen];
    seen.length = 0;
    await run(market({ cut: window.to }), { family: probe, ...window });
    expect(seen).toEqual(early);
  }, 120_000);
});
