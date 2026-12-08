import { beforeAll, describe, expect, it } from 'vitest';
import { D, TF_MS, type Candle, type InstrumentId } from '@alpha/core';
import { openDb, type MarketRepo } from '@alpha/db';
import { storeHistory, trend, type HistoryStore } from '@alpha/signals';
import { runBacktest, type BacktestResult } from '@alpha/backtest';
import { analysedHistory, fixtureBars, loadBars, marketRepo, trend4hFamily, VERSION } from '../../signals/test/helpers.ts';
import { capabilities } from '../../broker/test/helpers.ts';
import { dailySeries, familyReport, placeboAfterBars, runPlacebo, simulateTrade, SymbolSeries, type PlaceboTemplate } from '../src/index.ts';

const DAY = TF_MS['1d'];
const HOUR = TF_MS['1h'];
const FROM = Date.UTC(2021, 2, 1);
const TO = Date.UTC(2025, 9, 31, 23, 59, 59, 999);
const TPL: PlaceboTemplate = { stopAtrMult: 3, trailAtrMult: 3, atrKey: 'atr20' };
const SIM = { feeRate: 0.0005, slipBps: 7, tfMs: DAY };

let hist: HistoryStore[] = [];
let repo: MarketRepo;
let bt: BacktestResult;
beforeAll(async () => {
  hist = await Promise.all([analysedHistory(loadBars('BTCUSDT', '1d'), ['1d']), analysedHistory(loadBars('ETHUSDT', '1d'), ['1d'])]);
  const ids = hist.map((h) => h.candles[0]!.instrument);
  repo = marketRepo(...ids);
  for (const h of hist) storeHistory(repo, h, VERSION);
  repo.setUniverse('perp_core@binance-usdm', ids, 0);
  const btc = ids.find((i) => i.endsWith('BTCUSDT'))!;
  const rows = [];
  for (let t = hist[0]!.candles[0]!.openTime; t <= TO + DAY; t += 8 * HOUR) rows.push({ instrument: btc, fundingTime: t, rate: D('0.0001'), intervalH: 8 });
  repo.insertFunding(rows, 0);
  bt = await runBacktest({ market: repo, trading: openDb(':memory:', 'trading'), family: trend, venue: 'binance-usdm', capabilities: capabilities(), from: FROM, to: TO, asOf: Number.MAX_SAFE_INTEGER - 1, sizing: 'fixed' });
}, 120_000);

describe('the placebo simulator', () => {
  it('replays every real runner trade from its signal bar to the same exit and net R', () => {
    expect(bt.trades.length).toBeGreaterThan(20);
    const series = new Map<string, SymbolSeries>();
    let worst = 0;
    for (const t of bt.trades) {
      let s = series.get(t.instrument);
      if (!s) series.set(t.instrument, (s = new SymbolSeries(repo, t.instrument, { tf: '1d', pathTf: '1h', analysisVersion: VERSION, atrKey: 'atr20', to: TO, asOf: Number.MAX_SAFE_INTEGER })));
      let lastBar = s.length - 1;
      while (s.closeTime[lastBar]! > TO) lastBar--;
      const sim = simulateTrade(s, s.indexOfClose(t.signalAt)!, t.side, TPL, { ...SIM, to: TO, lastBar })!;
      expect(sim.exitReason).toBe(t.exitReason);
      expect(t.closedAt - sim.exitAt).toBeGreaterThanOrEqual(0); // the broker's simulated waits add a few ms
      expect(t.closedAt - sim.exitAt).toBeLessThan(60_000);
      // exit fill = the simulated exit price less 7 bps of slippage on the right side
      expect(t.exit).toBeCloseTo(sim.exitPx * (t.side === 'long' ? 0.9993 : 1.0007), 6);
      // funding marks differ slightly on a stop day (the runner marks at the stop price, the simulator at the close)
      worst = Math.max(worst, Math.abs(sim.netR - t.netR));
    }
    expect(worst).toBeLessThan(0.001);
  }, 60_000);

  it('replays a time-exit template (maxHoldBars, no trail) to the runner\'s exits', async () => {
    const held = { ...trend, version: 'trend@9.0.0', exitTemplate: { stop: trend.exitTemplate.stop, atrKey: 'atr20', targets: [], maxHoldBars: 3 } };
    const res = await runBacktest({ market: repo, trading: openDb(':memory:', 'trading'), family: held, venue: 'binance-usdm', capabilities: capabilities(), from: FROM, to: TO, asOf: Number.MAX_SAFE_INTEGER - 1, sizing: 'fixed' });
    const tpl: PlaceboTemplate = { stopAtrMult: 3, trailAtrMult: null, atrKey: 'atr20', maxHoldBars: 3 };
    expect(res.trades.filter((t) => t.exitReason === 'time').length).toBeGreaterThan(10);
    let worst = 0;
    for (const t of res.trades) {
      const s = new SymbolSeries(repo, t.instrument, { tf: '1d', pathTf: '1h', analysisVersion: VERSION, atrKey: 'atr20', to: TO, asOf: Number.MAX_SAFE_INTEGER });
      let lastBar = s.length - 1;
      while (s.closeTime[lastBar]! > TO) lastBar--;
      const sim = simulateTrade(s, s.indexOfClose(t.signalAt)!, t.side, tpl, { ...SIM, to: TO, lastBar })!;
      expect(sim.exitReason).toBe(t.exitReason);
      expect(t.closedAt - sim.exitAt).toBeLessThan(60_000);
      worst = Math.max(worst, Math.abs(sim.netR - t.netR));
    }
    expect(worst).toBeLessThan(0.001);
  }, 120_000);

  it('replays risk-sized runner trades (tick-rounded stops) with roundStop to the same exits (open item 12)', async () => {
    const res = await runBacktest({ market: repo, trading: openDb(':memory:', 'trading'), family: trend, venue: 'binance-usdm', capabilities: capabilities(), from: FROM, to: TO, asOf: Number.MAX_SAFE_INTEGER - 1 });
    expect(res.sizing).toBe('risk');
    expect(res.trades.length).toBeGreaterThan(15);
    const tpl: PlaceboTemplate = { ...TPL, roundStop: true };
    let worst = 0;
    let worstPlain = 0;
    for (const t of res.trades) {
      const s = new SymbolSeries(repo, t.instrument, { tf: '1d', pathTf: '1h', analysisVersion: VERSION, atrKey: 'atr20', to: TO, asOf: Number.MAX_SAFE_INTEGER });
      let lastBar = s.length - 1;
      while (s.closeTime[lastBar]! > TO) lastBar--;
      const i = s.indexOfClose(t.signalAt)!;
      const sim = simulateTrade(s, i, t.side, tpl, { ...SIM, to: TO, lastBar })!;
      expect(sim.exitReason).toBe(t.exitReason);
      expect(t.closedAt - sim.exitAt).toBeLessThan(60_000);
      worst = Math.max(worst, Math.abs(sim.netR - t.netR));
      worstPlain = Math.max(worstPlain, Math.abs(simulateTrade(s, i, t.side, TPL, { ...SIM, to: TO, lastBar })!.netR - t.netR));
    }
    expect(worst).toBeLessThan(0.001);
    expect(worstPlain).toBeGreaterThan(worst); // without the rounding R is measured on a slightly different distance
  }, 120_000);

  it('fills a stop at the first hourly bar that reached it, at its open when it gapped through', () => {
    const id = 'binance-usdm:TESTUSDT' as InstrumentId;
    const m = marketRepo(id);
    const t0 = Date.UTC(2024, 0, 1);
    const day = (i: number, o: number, h: number, l: number, c: number): Candle => ({
      instrument: id, tf: '1d', openTime: t0 + i * DAY, closeTime: t0 + (i + 1) * DAY - 1,
      open: D(o), high: D(h), low: D(l), close: D(c), volume: D(1), quoteVolume: D(1),
    });
    const hour = (d: number, h: number, o: number, lo: number): Candle => ({
      instrument: id, tf: '1h', openTime: t0 + d * DAY + h * HOUR, closeTime: t0 + d * DAY + (h + 1) * HOUR - 1,
      open: D(o), high: D(o + 1), low: D(lo), close: D(o), volume: D(1), quoteVolume: D(1),
    });
    // signal close day 0 (ATR 2 → stop 6 under the entry); day 1 enters at 100 and the 5th hour gaps to 93
    m.insertCandles([day(0, 99, 101, 98, 100), day(1, 100, 101, 90, 92), day(2, 92, 93, 91, 92)], 0);
    m.insertCandles([hour(1, 0, 100, 99), hour(1, 1, 99.5, 98), hour(1, 4, 93, 91), hour(1, 5, 92, 90)], 0);
    m.putAnalysisVersion(VERSION, {}, {}, 0);
    for (let i = 0; i < 3; i++) m.putFrame({ instrument: id, tf: '1d', closeTime: t0 + (i + 1) * DAY - 1, version: VERSION, values: { atr20: 2 }, structure: 'unknown', warm: true }, 0);
    const s = new SymbolSeries(m, id, { tf: '1d', pathTf: '1h', analysisVersion: VERSION, atrKey: 'atr20', to: t0 + 3 * DAY, asOf: Number.MAX_SAFE_INTEGER });
    const r = simulateTrade(s, 0, 'long', TPL, { ...SIM, to: t0 + 3 * DAY, lastBar: 2 })!;
    expect(r.exitReason).toBe('stop');
    expect(r.exitPx).toBe(93); // gapped from 98 to 93 at hour 4, below the 94 stop: fills at the open
    expect(r.exitAt).toBe(t0 + DAY + 4 * HOUR);
    const entry = 100 * 1.0007;
    const exit = 93 * 0.9993;
    expect(r.netR).toBeCloseTo((exit - entry - 0.0005 * (entry + exit)) / 6, 12);
  });
});

describe('placebo baseline and daily series', () => {
  it('draws reproducible random entries around the real ones and ranks the real mean among them', () => {
    const o = { market: repo, trades: bt.trades, template: TPL, analysisVersion: VERSION, from: FROM, to: TO, repeats: 200, seed: 4 };
    const a = runPlacebo(o);
    expect(runPlacebo(o).means).toEqual(a.means);
    expect(a.means).toHaveLength(200);
    expect(a.drawnPerRepeat).toBeGreaterThan(bt.trades.length * 0.95);
    expect(a.percentile).toBeGreaterThanOrEqual(0);
    expect(a.percentile).toBeLessThanOrEqual(100);
    expect(new Set(a.means.map((x) => x.toFixed(6))).size).toBeGreaterThan(150);
  }, 60_000);

  it('draws only after the signal by default: with a one-bar window every repeat is the trade one bar later', () => {
    const one = runPlacebo({ market: repo, trades: bt.trades, template: TPL, analysisVersion: VERSION, from: FROM, to: TO, repeats: 5, after: 1 });
    expect(new Set(one.means).size).toBe(1);
    let sum = 0;
    let n = 0;
    for (const t of bt.trades) {
      const s = new SymbolSeries(repo, t.instrument, { tf: '1d', pathTf: '1h', analysisVersion: VERSION, atrKey: 'atr20', to: TO, asOf: Number.MAX_SAFE_INTEGER });
      let lastBar = s.length - 1;
      while (s.closeTime[lastBar]! > TO) lastBar--;
      const r = simulateTrade(s, s.indexOfClose(t.signalAt)! + 1, t.side, TPL, { ...SIM, to: TO, lastBar });
      if (r) { sum += r.netR; n++; }
    }
    expect(one.means[0]).toBeCloseTo(sum / n, 10);
    expect(() => runPlacebo({ market: repo, trades: bt.trades, template: TPL, analysisVersion: VERSION, from: FROM, to: TO, after: 0 })).toThrow(/empty/);
  }, 60_000);

  it('spreads each trade over its days so the days add up to its net R', () => {
    const closeAt = (i: string, t: number) => hist.find((h) => h.candles[0]!.instrument === i)!.candles.find((c) => c.closeTime === t)?.close.toNumber();
    const s = dailySeries(bt.trades, closeAt, { from: FROM, to: TO, riskPct: 0.5 });
    expect(s.days.length).toBe(Math.floor(TO / DAY) - Math.floor(FROM / DAY) + 1);
    const total = bt.trades.reduce((a, t) => a + t.netR, 0);
    expect(s.r.reduce((a, b) => a + b, 0)).toBeCloseTo(total, 8);
    expect(s.ret[100]).toBeCloseTo(s.r[100]! * 0.005, 15);
    // one trade alone: its first day is the move from the fill to that day's close (plus half its fees)
    const t = bt.trades.find((x) => x.closedAt - x.openedAt > 5 * DAY)!;
    const one = dailySeries([t], closeAt, { from: t.openedAt, to: t.closedAt, riskPct: 0.5 });
    expect(one.r.reduce((a, b) => a + b, 0)).toBeCloseTo(t.netR, 10);
    expect(one.r.filter((x) => x !== 0).length).toBeGreaterThan(4);
  });

  it('puts every statistic and the gate into one report', () => {
    const r = familyReport({
      trades: bt.trades, market: repo, from: FROM, to: TO, riskPct: 0.5, nTrials: 1, benchmark: 'binance-usdm:BTCUSDT' as InstrumentId,
      placebo: { template: TPL, analysisVersion: VERSION, repeats: 100 }, bootstrap: { resamples: 1000 },
    });
    expect(r.describe.n).toBe(bt.trades.length);
    expect(r.ci.lo).toBeLessThan(r.describe.mean);
    expect(r.ci.hi).toBeGreaterThan(r.describe.mean);
    expect(r.costs2x.describe.mean).toBeLessThan(r.describe.mean);
    expect(r.daily.days).toBeGreaterThan(1600);
    expect(r.dsr.sr0).toBe(0);
    expect(r.alpha!.lags).toBeGreaterThan(0);
    expect(r.placebo!.percentile).toBeGreaterThanOrEqual(0);
    expect(r.gate.checks.map((c) => c.name)).toEqual(['ci_low', 'placebo', 'alpha', 'dsr', 'costs_2x', 'sample_size']);
    expect(r.gate.pass).toBe(false); // a few dozen trades on two coins can never meet n ≥ 100
  }, 60_000);
});

const trend4h = trend4hFamily();

describe('the placebo simulator on 4h bars (open item 11)', () => {
  const H4 = TF_MS['4h'];
  const FROM4 = Date.UTC(2025, 2, 1);
  const TO4 = Date.UTC(2026, 10, 30, 23, 59, 59, 999);
  let repo4: MarketRepo;
  beforeAll(async () => {
    // BTC: Sep-Nov 2026 1h bars resampled to 4h, the 1h bars kept as the stop path; ETH: the Mar-Nov 2025 4h recording
    const h = await Promise.all([analysedHistory(loadBars('BTCUSDT', '1h'), ['4h']), analysedHistory(fixtureBars('ETHUSDT', '4h'), ['4h'])]);
    const ids = h.map((x) => x.candles[0]!.instrument);
    repo4 = marketRepo(...ids);
    for (const x of h) storeHistory(repo4, x, VERSION);
    repo4.setUniverse('perp_core@binance-usdm', ids, 0);
    const btc = ids.find((i) => i.endsWith('BTCUSDT'))!;
    const rows = [];
    for (let t = Date.UTC(2026, 8, 29, 16); t <= TO4; t += 8 * HOUR) rows.push({ instrument: btc, fundingTime: t, rate: D('0.0001'), intervalH: 8 });
    repo4.insertFunding(rows, 0);
  }, 120_000);

  const replay = (res: BacktestResult, tpl: PlaceboTemplate) => {
    const series = new Map<string, SymbolSeries>();
    let worst = 0;
    for (const t of res.trades) {
      let s = series.get(t.instrument);
      if (!s) series.set(t.instrument, (s = new SymbolSeries(repo4, t.instrument, { tf: '4h', pathTf: '1h', analysisVersion: VERSION, atrKey: 'atr20', to: TO4, asOf: Number.MAX_SAFE_INTEGER })));
      let lastBar = s.length - 1;
      while (s.closeTime[lastBar]! > TO4) lastBar--;
      const sim = simulateTrade(s, s.indexOfClose(t.signalAt)!, t.side, tpl, { ...SIM, tfMs: H4, to: TO4, lastBar })!;
      expect(sim.exitReason).toBe(t.exitReason);
      expect(t.closedAt - sim.exitAt).toBeGreaterThanOrEqual(0);
      expect(t.closedAt - sim.exitAt).toBeLessThan(60_000);
      expect(t.exit).toBeCloseTo(sim.exitPx * (t.side === 'long' ? 0.9993 : 1.0007), 6);
      worst = Math.max(worst, Math.abs(sim.netR - t.netR));
    }
    return worst;
  };

  it('replays every real 4h runner trade (stop placed on 1h bars, trail on 4h closes) to the same exit and net R', async () => {
    const res = await runBacktest({ market: repo4, trading: openDb(':memory:', 'trading'), family: trend4h, venue: 'binance-usdm', capabilities: capabilities(), from: FROM4, to: TO4, asOf: Number.MAX_SAFE_INTEGER - 1, sizing: 'fixed' });
    expect(res.trades.length).toBeGreaterThan(20);
    expect(new Set(res.trades.map((t) => t.instrument)).size).toBe(2);
    expect(res.trades.some((t) => t.exitReason === 'trail')).toBe(true);
    // some BTC stop exits fall inside a 4h bar, at the 1h bar that reached the stop
    expect(res.trades.some((t) => t.instrument.endsWith('BTCUSDT') && (t.exitReason === 'stop' || t.exitReason === 'trail') && (t.closedAt + 1) % H4 > 60_000)).toBe(true);
    expect(replay(res, { stopAtrMult: 3, trailAtrMult: 3, atrKey: 'atr20' })).toBeLessThan(0.001);

    // the placebo itself on 4h: draws stay on 4h bars within 30 days (180 bars) after each signal
    const p = runPlacebo({ market: repo4, trades: res.trades, template: { stopAtrMult: 3, trailAtrMult: 3, atrKey: 'atr20' }, analysisVersion: VERSION, tf: '4h', from: FROM4, to: TO4, repeats: 50, seed: 2 });
    expect(placeboAfterBars('4h')).toBe(180);
    expect(p.drawnPerRepeat).toBeGreaterThan(res.trades.length * 0.9);
    expect(new Set(p.means.map((x) => x.toFixed(6))).size).toBeGreaterThan(40);
    // a one-bar window is the trade one 4h bar later, every repeat
    const one = runPlacebo({ market: repo4, trades: res.trades, template: { stopAtrMult: 3, trailAtrMult: 3, atrKey: 'atr20' }, analysisVersion: VERSION, tf: '4h', from: FROM4, to: TO4, repeats: 3, after: 1 });
    expect(new Set(one.means).size).toBe(1);
  }, 240_000);

  it('replays a 4h time-exit template (maxHoldBars counted in 4h bars)', async () => {
    const held = trend4hFamily('trend4h@2.0.0', { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [], maxHoldBars: 6 });
    const res = await runBacktest({ market: repo4, trading: openDb(':memory:', 'trading'), family: held, venue: 'binance-usdm', capabilities: capabilities(), from: FROM4, to: TO4, asOf: Number.MAX_SAFE_INTEGER - 1, sizing: 'fixed' });
    expect(res.trades.filter((t) => t.exitReason === 'time').length).toBeGreaterThan(10);
    for (const t of res.trades) expect(t.closedAt - t.openedAt).toBeLessThan(6 * H4 + 60_000);
    expect(replay(res, { stopAtrMult: 3, trailAtrMult: null, atrKey: 'atr20', maxHoldBars: 6 })).toBeLessThan(0.001);
  }, 240_000);
});
