import { beforeAll, describe, expect, it } from 'vitest';
import { D, TF_MS, type Candle, type InstrumentId } from '@alpha/core';
import { openDb, type MarketRepo } from '@alpha/db';
import { storeHistory, trend, type HistoryStore } from '@alpha/signals';
import { runBacktest, type BacktestResult } from '@alpha/backtest';
import { analysedHistory, loadBars, marketRepo, VERSION } from '../../signals/test/helpers.ts';
import { capabilities } from '../../broker/test/helpers.ts';
import { dailySeries, familyReport, runPlacebo, simulateTrade, SymbolSeries, type PlaceboTemplate } from '../src/index.ts';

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
  bt = await runBacktest({ market: repo, trading: openDb(':memory:', 'trading'), family: trend, venue: 'binance-usdm', capabilities: capabilities(), from: FROM, to: TO, asOf: Number.MAX_SAFE_INTEGER - 1 });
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
    const res = await runBacktest({ market: repo, trading: openDb(':memory:', 'trading'), family: held, venue: 'binance-usdm', capabilities: capabilities(), from: FROM, to: TO, asOf: Number.MAX_SAFE_INTEGER - 1 });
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
