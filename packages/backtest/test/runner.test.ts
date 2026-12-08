import { beforeAll, describe, expect, it } from 'vitest';
import { D, TF_MS, floorToStep, type Candle, type InstrumentId } from '@alpha/core';
import { DEFAULT_RISK_CONFIG, openDb, type Db, type MarketRepo } from '@alpha/db';
import { BrokerStore } from '@alpha/broker';
import { storeHistory, trend, type HistoryStore, type SignalFamily } from '@alpha/signals';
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
let full: BacktestResult; // the whole window, the old fixed sizing (0.5% of equity, no caps), shared by the tests
let risk: BacktestResult; // the same window sized by the risk engine (the default)
beforeAll(async () => {
  hist = await Promise.all([analysedHistory(BTC, ['1d']), analysedHistory(ETH, ['1d'])]);
  full = await run(market(), { sizing: 'fixed' });
  risk = await run(market());
}, 240_000);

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
  it('trades trend on BTC and ETH with fills, stops and costs that follow the rules (fixed sizing)', async () => {
    const res = full;
    expect([res.sizing, res.riskConfigVersion]).toEqual(['fixed', null]);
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
    const short = await run(market({ cut }), { to: cut, sizing: 'fixed' });
    const again = await run(market({ cut }), { to: cut, sizing: 'fixed' });
    expect(again.trades.map((t) => [t.instrument, t.openedAt, t.closedAt, t.netR])).toEqual(short.trades.map((t) => [t.instrument, t.openedAt, t.closedAt, t.netR]));

    const key = (t: (typeof full.trades)[number]) => `${t.instrument} ${t.openedAt} ${t.closedAt} ${t.exit} ${t.exitReason}`;
    const closedBefore = (ts: typeof full.trades) => ts.filter((t) => t.closedAt < cut - DAY && t.exitReason !== 'time').map(key);
    expect(closedBefore(short.trades)).toEqual(closedBefore(full.trades));
    expect(closedBefore(short.trades).length).toBeGreaterThan(5);
  }, 120_000);

  it('maxHoldBars: exits at the close of the n-th bar counting the entry bar, at that close less slippage', async () => {
    const held = { ...trend, version: 'trend@9.0.0', exitTemplate: { stop: trend.exitTemplate.stop, atrKey: 'atr20', targets: [], maxHoldBars: 3 } };
    const to = Date.UTC(2023, 11, 31, 23, 59, 59, 999);
    const res = await run(market({ cut: to }), { family: held, from: Date.UTC(2023, 0, 1), to, sizing: 'fixed' });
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
    const res = await run(market({ delistEthAt: last }), { from: eth.signalAt - 5 * DAY, to: last + 60 * DAY, sizing: 'fixed' });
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

/** trend's rule under another id: the volatility multiplier (trend only) does not apply, so each card risks the base 0.5% */
const plain = (version: string, exitTemplate: SignalFamily<unknown>['exitTemplate']) => ({ ...trend, id: 'trendx', version, exitTemplate }) as unknown as SignalFamily<unknown>;
const TICK = 0.01;
const floorTick = (x: number) => Math.floor(x / TICK + 1e-9) * TICK;
const ceilTick = (x: number) => Math.ceil(x / TICK - 1e-9) * TICK;
const atrAt = (inst: string, t: number) => hist.find((x) => x.candles[0]!.instrument === inst)!.frames.find((f) => f.closeTime === t)!.values.atr20 as number;
const barsOf = (inst: string) => (inst.endsWith('BTCUSDT') ? BTC : ETH);

describe('runBacktest sized by the risk engine (open items 10, 12)', () => {
  it('is the default and records it; one card checked by hand: tick-rounded stop, volatility multiplier, size', () => {
    expect([risk.sizing, risk.riskConfigVersion]).toEqual(['risk', 1]);
    expect(risk.trades.length).toBeGreaterThan(15);

    const t = risk.trades[0]!; // the first card: equity 10,000 at its peak, nothing open
    const open = bar(barsOf(t.instrument), t.openedAt).open.toNumber();
    const atr = atrAt(t.instrument, t.signalAt);
    const stop = t.side === 'long' ? floorTick(open - 3 * atr) : ceilTick(open + 3 * atr);
    expect(t.initialStop).toBeCloseTo(stop, 8);
    // 90-day realised vol: 90 log returns of the closes up to the signal, sample variance × 365
    const closes = barsOf(t.instrument).filter((b) => b.closeTime <= t.signalAt).slice(-91).map((b) => b.close.toNumber());
    const r = closes.slice(1).map((c, k) => Math.log(c / closes[k]!));
    const mu = r.reduce((a, x) => a + x, 0) / r.length;
    const vol = Math.sqrt((r.reduce((a, x) => a + (x - mu) ** 2, 0) / (r.length - 1)) * 365) * 100;
    const riskPct = 0.5 * Math.min(1, 25 / vol);
    expect(vol).toBeGreaterThan(25); // the multiplier binds
    expect(t.riskPct).toBeCloseTo(riskPct, 10);
    const qty = floorToStep(D(10_000 * riskPct / 100).div(D(Math.abs(open - stop).toFixed(8))), D('0.001')).toNumber();
    expect(t.qty).toBeCloseTo(qty, 9);
    expect(t.riskAmount).toBeCloseTo(qty * Math.abs(open - stop), 6);
    expect(t.leverage).toBe(1);
  });

  it('heat cap: with room for one 0.5% card per direction, two same-direction trades never overlap', async () => {
    // two cards hold at least ~0.85% (qty floors to the step), one at most 0.5% x its beta weight
    const config = { ...DEFAULT_RISK_CONFIG, heatCapPct: 0.75, drawdownMult: 1 };
    const fam = plain('trendx@1.0.0', trend.exitTemplate);
    const capped = await run(market(), { family: fam, riskConfig: { version: 7, config } });
    const loose = await run(market(), { family: fam });
    const overlaps = (ts: typeof capped.trades) => ts.filter((a, i) => ts.some((b, j) => j > i && a.side === b.side && b.openedAt < a.closedAt && a.openedAt < b.closedAt)).length;
    expect(capped.riskConfigVersion).toBe(7);
    expect(capped.riskRejections.RISK_HEAT_CAP).toBeGreaterThan(0);
    expect(overlaps(capped.trades)).toBe(0);
    expect(overlaps(loose.trades)).toBeGreaterThan(0); // the default 3% cap lets BTC and ETH ride together
    expect(loose.trades.every((t) => Math.abs(t.riskPct - 0.5) < 1e-12 || t.riskPct === 0.25)).toBe(true); // base, or the drawdown multiplier
    // one position per instrument still: no two trades on a symbol overlap
    for (const ts of [capped.trades, loose.trades]) {
      expect(ts.filter((a, i) => ts.some((b, j) => j > i && a.instrument === b.instrument && b.openedAt < a.closedAt)).length).toBe(0);
    }
  }, 240_000);

  it('fixed targets: a 1R target fills at its price (maker, no slippage), checked by hand', async () => {
    const res = await run(market(), { family: plain('trendx@2.0.0', { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [{ r: 1 }], trail: { atrMult: 3 } }) });
    const hit = res.trades.filter((t) => t.exitReason === 'target');
    expect(hit.length).toBeGreaterThan(5);
    for (const t of hit) {
      const open = bar(barsOf(t.instrument), t.openedAt).open.toNumber();
      const dist = Math.abs(open - t.initialStop);
      const target = t.side === 'long' ? ceilTick(open + dist) : floorTick(open - dist);
      expect(t.targets).toEqual([expect.closeTo(target, 8)]);
      expect(t.exit).toBeCloseTo(target, 8); // the limit's own price, no slippage
      expect(t.grossR).toBeCloseTo(Math.abs(target - open) / dist, 6); // mid to mid: 1 R up to a tick
      // the target was reached that day: the high (long) or low (short) of the bar it closed in went through it
      const b = barsOf(t.instrument).find((x) => x.openTime <= t.closedAt && t.closedAt <= x.closeTime)!;
      expect(t.side === 'long' ? b.high.toNumber() > target : b.low.toNumber() < target).toBe(true);
    }
    // a stop and the target can both be within reach on one day; without finer bars the stop counts first
    expect(res.trades.some((t) => t.exitReason === 'stop')).toBe(true);
  }, 240_000);

  it('two targets: tp1 takes half (floored to the step) at 1R, tp2 the rest at 2R', async () => {
    const trading: Db = openDb(':memory:', 'trading');
    const res = await run(market(), { trading, family: plain('trendx@3.0.0', { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [{ r: 1 }, { r: 2 }] }) });
    const store = new BrokerStore(trading);
    const both = res.trades.filter((t) => t.exitReason === 'target' && t.targets.length === 2);
    expect(both.length).toBeGreaterThan(0);
    for (const t of both) {
      const fills = store.fills(t.id).filter((f) => f.role !== 'en');
      expect(fills.map((f) => f.role)).toEqual(['tp1', 'tp2']);
      const half = floorToStep(D(t.qty).div(2), D('0.001')).toNumber();
      expect(fills[0]!.qty.toNumber()).toBeCloseTo(half, 9);
      expect(fills[0]!.price.toNumber()).toBeCloseTo(t.targets[0]!, 8);
      expect(fills[1]!.price.toNumber()).toBeCloseTo(t.targets[1]!, 8);
      expect(t.exit).toBeCloseTo((half * t.targets[0]! + (t.qty - half) * t.targets[1]!) / t.qty, 6);
    }
    // a trade whose tp1 filled and then stopped out keeps both legs in its result
    const mixed = res.trades.find((t) => t.exitReason === 'stop' && store.fills(t.id).some((f) => f.role === 'tp1'));
    if (mixed) expect(store.fills(mixed.id).filter((f) => f.role !== 'en').map((f) => f.role)).toEqual(['tp1', 'sl']);
  }, 240_000);

  it('level stops: the nearest level beyond the entry, 0.1 ATR past it, rounded away from the entry', async () => {
    const res = await run(market(), { family: plain('trendx@4.0.0', { stop: 'level', atrKey: 'atr20', targets: [], trail: { atrMult: 3 } }) });
    expect(res.trades.length).toBeGreaterThan(10);
    for (const t of res.trades) {
      expect(t.stopLevel).toBeDefined();
      const atr = atrAt(t.instrument, t.signalAt);
      const open = bar(barsOf(t.instrument), t.openedAt).open.toNumber();
      const want = t.side === 'long' ? floorTick(t.stopLevel!.price - 0.1 * atr) : ceilTick(t.stopLevel!.price + 0.1 * atr);
      expect(t.initialStop).toBeCloseTo(want, 8);
      expect(t.side === 'long' ? t.stopLevel!.price < open : t.stopLevel!.price > open).toBe(true);
      expect(Math.abs(open - t.initialStop) / open).toBeGreaterThanOrEqual(0.003 - 1e-12); // the engine's minimum stop
    }
    expect(new Set(res.trades.map((t) => t.side)).size).toBe(2);
  }, 240_000);

  it('a later bar never changes a trade closed before it (risk sizing)', async () => {
    const cut = Date.UTC(2022, 11, 31, 23, 59, 59, 999);
    const short = await run(market({ cut }), { to: cut });
    const key = (t: (typeof risk.trades)[number]) => `${t.instrument} ${t.openedAt} ${t.closedAt} ${t.exit} ${t.qty} ${t.exitReason}`;
    const closedBefore = (ts: typeof risk.trades) => ts.filter((t) => t.closedAt < cut - DAY && t.exitReason !== 'time').map(key);
    expect(closedBefore(short.trades)).toEqual(closedBefore(risk.trades));
    expect(closedBefore(short.trades).length).toBeGreaterThan(3);
  }, 240_000);
});
