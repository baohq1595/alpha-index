import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { barOpen, D, ManualClock, TF_MS, type AnalysisFrame, type Candle, type FundingRow, type InstrumentId, type LsRow, type OiRow, type StructureEvent, type StructureKind, type Tf } from '@alpha/core';
import { openDb, SignalRepo, type MarketRepo } from '@alpha/db';
import { AnalysisService, backfillAnalysis } from '@alpha/analysis';
import { FakeEngine, marketRepo } from '../../analysis/test/helpers.ts';
import { storeHistory, type HistoryStore, type SignalFamily } from '../src/index.ts';

export { loadBars, marketRepo } from '../../analysis/test/helpers.ts';
import { loadBars } from '../../analysis/test/helpers.ts';

export const VERSION = 'analysis@1.0.0';

const FIXTURES = fileURLToPath(new URL('../../../tools/ta-fixtures/fixtures/', import.meta.url));

/** Recorded bars of any stored timeframe (`tools/ta-fixtures/fixtures/bars/<SYM>-<tf>.json`). */
export function fixtureBars(symbol: string, tf: Tf): Candle[] {
  const fx = JSON.parse(readFileSync(`${FIXTURES}bars/${symbol}-${tf}.json`, 'utf8')) as {
    instrument: string; bars: Array<{ openTime: number; closeTime: number; open: string; high: string; low: string; close: string; volume: string; quoteVolume: string }>;
  };
  return fx.bars.map((b) => ({
    instrument: fx.instrument as InstrumentId, tf, openTime: b.openTime, closeTime: b.closeTime,
    open: D(b.open), high: D(b.high), low: D(b.low), close: D(b.close), volume: D(b.volume), quoteVolume: D(b.quoteVolume),
  }));
}

interface HistoryFile {
  version: string; instrument: string; tf: Tf; keys: string[];
  frames: Array<[number, AnalysisFrame['structure'], 0 | 1, ...Array<number | null>]>;
  events: Array<[string, StructureKind, number, number, string, string | null, string | null]>;
}

/**
 * Bars, frames and events of the real engine (analysis-talib-py, analysis@1.0.0) for each timeframe, from
 * `fixtures/history/<SYM>-<tf>.json` (tools/ta-fixtures/make_history.ts replays every bar through AnalysisService and
 * the worker; adapters/analysis-talib-py/test/history.test.ts re-checks a sample against the worker).
 */
export function engineHistory(symbol: string, tfs: Tf[]): HistoryStore {
  const out: HistoryStore = { candles: [], frames: [], events: [] };
  for (const tf of tfs) {
    out.candles.push(...fixtureBars(symbol, tf));
    const h = JSON.parse(readFileSync(`${FIXTURES}history/${symbol}-${tf}.json`, 'utf8')) as HistoryFile;
    const instrument = h.instrument as InstrumentId;
    for (const [closeTime, structure, warm, ...vals] of h.frames) {
      const values: Record<string, number | null> = {};
      h.keys.forEach((k, i) => (values[k] = vals[i] ?? null));
      out.frames.push({ instrument, tf, closeTime, version: h.version, values, structure, warm: warm === 1 });
    }
    for (const [id, kind, drawnAt, finalAt, price, top, bottom] of h.events) {
      const e: StructureEvent = { id, instrument, tf, kind, drawnAt, finalAt, price: D(price) };
      if (top !== null) e.top = D(top);
      if (bottom !== null) e.bottom = D(bottom);
      out.events.push(e);
    }
  }
  return out;
}

export const signalRepo = (): SignalRepo => new SignalRepo(openDb(':memory:', 'trading'));

/** Resample bars into a longer timeframe (complete bars only). Test-data preparation, not a feature. */
export function resample(bars: Candle[], tf: Tf): Candle[] {
  const base = bars[0]!.tf;
  if (tf === base) return bars;
  const per = TF_MS[tf] / TF_MS[base];
  if (per < 1) throw new Error(`cannot resample ${base} bars into ${tf}`);
  const groups = new Map<number, Candle[]>();
  for (const b of bars) {
    const k = barOpen(tf, b.openTime);
    const g = groups.get(k) ?? [];
    g.push(b);
    groups.set(k, g);
  }
  const out: Candle[] = [];
  for (const [open, g] of [...groups].sort((a, b) => a[0] - b[0])) {
    if (g.length !== per) continue;
    out.push({
      instrument: g[0]!.instrument, tf, openTime: open, closeTime: open + TF_MS[tf] - 1,
      open: g[0]!.open, high: g.reduce((m, x) => (x.high.gt(m) ? x.high : m), g[0]!.high),
      low: g.reduce((m, x) => (x.low.lt(m) ? x.low : m), g[0]!.low), close: g.at(-1)!.close,
      volume: g.reduce((s, x) => s.add(x.volume), g[0]!.volume.mul(0)), quoteVolume: g.reduce((s, x) => s.add(x.quoteVolume), g[0]!.quoteVolume.mul(0)),
    });
  }
  return out;
}

/** Candles, frames and events for the given timeframes (and the bars' own), computed by the causal FakeEngine through AnalysisService. */
export async function analysedHistory(bars: Candle[], tfs: Tf[], window = 100): Promise<HistoryStore> {
  const inst = bars[0]!.instrument;
  const base = bars[0]!.tf;
  const repo = marketRepo(inst);
  const candles = [...new Set<Tf>([base, ...tfs])].flatMap((tf) => resample(bars, tf));
  for (const c of candles) repo.insertCandles([c], c.closeTime + 10_000);
  const svc = new AnalysisService({ repo, engine: new FakeEngine(), clock: new ManualClock(Number.MAX_SAFE_INTEGER - 1), window });
  const frames = [];
  const events = [];
  for (const tf of new Set<Tf>([base, ...tfs])) {
    const own = candles.filter((c) => c.tf === tf);
    if (own.length < 2) continue;
    await backfillAnalysis(svc, repo, inst, tf, own[0]!.closeTime, own.at(-1)!.closeTime);
    frames.push(...repo.frames(inst, tf, VERSION, Number.MAX_SAFE_INTEGER, 1_000_000));
    events.push(...repo.eventsAsOf(inst, tf, VERSION, Number.MAX_SAFE_INTEGER, 1_000_000));
  }
  return { candles, frames, events };
}

/** A store holding a whole history, with the instrument in perp_core from the first bar. */
export function fullRepo(h: HistoryStore, universe = 'perp_core@binance-usdm'): MarketRepo {
  const inst = h.candles[0]!.instrument;
  const repo = marketRepo(inst);
  storeHistory(repo, h, VERSION);
  repo.setUniverse(universe, [inst], 0);
  return repo;
}

/**
 * Causal demo family: long on the first close above the latest confirmed swing high, short on the first close below
 * the latest confirmed swing low. Reads only ClosedBars.
 */
export function breakoutFamily(version = 'breakout@1.0.0', params = { minBars: 20 }): SignalFamily<{ minBars: number }> {
  return {
    id: 'breakout', version, description: 'test: close through the last confirmed swing', universe: 'perp_core', timeframes: ['1h'],
    analysisVersion: VERSION, params, exitTemplate: { stop: { atrMult: 2 }, targets: [{ r: 2 }] },
    evaluate(_s, closed) {
      const frame = closed.frames('1h', 1)[0];
      if (!frame?.warm) return null;
      const [prev, last] = closed.candles('1h', 2);
      if (!prev || !last) return null;
      const evs = closed.events('1h', 50);
      const hi = evs.find((e) => e.kind === 'swing_high');
      const lo = evs.find((e) => e.kind === 'swing_low');
      if (hi && last.close.gt(hi.price) && prev.close.lte(hi.price)) return { side: 'long', reason: 'swing_high_break', eventIds: [hi.id], features: { atr14: frame.values.atr14 ?? null } };
      if (lo && last.close.lt(lo.price) && prev.close.gte(lo.price)) return { side: 'short', reason: 'swing_low_break', eventIds: [lo.id], features: { atr14: frame.values.atr14 ?? null } };
      return null;
    },
  };
}

/**
 * trend on 4h bars (test only, not a registered family): long when the 4h close breaks the previous 4h bar's 50-bar
 * Donchian high, short below its low; trend's exit template (3 ATR(20) stop and trail). For 4h runner and placebo tests.
 */
export function trend4hFamily(version = 'trend4h@1.0.0', exitTemplate: SignalFamily<unknown>['exitTemplate'] = { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [], trail: { atrMult: 3 } }): SignalFamily<Record<string, never>> {
  return {
    id: 'trend4h', version, description: 'test: trend on 4h bars', universe: 'perp_core', timeframes: ['4h'], analysisVersion: VERSION, params: {}, exitTemplate,
    evaluate(_s, closed) {
      const [prev, cur] = closed.frames('4h', 2);
      const bar = closed.candles('4h', 1)[0];
      if (!prev || !cur || !bar || cur.closeTime !== closed.t || prev.closeTime !== closed.t - TF_MS['4h']) return null;
      const hi = prev.values.donchHi50;
      const lo = prev.values.donchLo50;
      const atr = cur.values.atr20;
      if (typeof hi !== 'number' || typeof lo !== 'number' || typeof atr !== 'number' || !(atr > 0)) return null;
      const close = bar.close.toNumber();
      if (close > hi) return { side: 'long', reason: 'close_above_50bar_high' };
      if (close < lo) return { side: 'short', reason: 'close_below_50bar_low' };
      return null;
    },
  };
}

/** Deliberately leaky: it peeks at the next bar in whatever store is current. The lookahead check must catch it. */
export function leakyFamily(store: () => MarketRepo): SignalFamily<Record<string, never>> {
  return {
    id: 'leaky', version: 'leaky@1.0.0', description: 'test: reads the next bar', universe: 'perp_core', timeframes: ['1h'],
    analysisVersion: VERSION, params: {}, exitTemplate: { stop: { atrMult: 2 }, targets: [] },
    evaluate(s, closed) {
      const next = store().candles(s.instrument, '1h', closed.t + 1, Number.MAX_SAFE_INTEGER)[0];
      const last = closed.candles('1h', 1)[0];
      if (!next || !last) return null;
      return { side: next.close.gt(last.close) ? 'long' : 'short', reason: 'next_bar' };
    },
  };
}

export const instOf = (h: HistoryStore): InstrumentId => h.candles[0]!.instrument;

/**
 * Synthetic open interest and funding for hourly bars (no OI history is stored anywhere: the venue keeps 30 days and
 * the desk collects it live). OI in contracts: 1,000,000, and from hour 30 every 36 hours a surge of +5% an hour for
 * six hours to +30%, held to hour 18, then back to the base. A sample one minute before each bar close. Funding
 * settles at 00/08/16 UTC at 0.01%; settlements within -12..+24 h of a surge cycle through -0.03%, +0.08%, +0.005% and
 * +0.03%, so the surges fall into different regimes.
 */
export function syntheticDerivs(bars: Candle[]): { oi: OiRow[]; funding: FundingRow[] } {
  const H = TF_MS['1h'];
  const CYCLE = ['-0.0003', '0.0008', '0.00005', '0.0003'];
  const oi: OiRow[] = [];
  const funding: FundingRow[] = [];
  bars.forEach((b, h) => {
    const k = h >= 30 ? Math.floor((h - 30) / 36) : -1;
    const into = h >= 30 ? (h - 30) % 36 : -1;
    const mult = into < 0 ? 1 : into <= 6 ? 1 + 0.05 * into : into <= 18 ? 1.3 : 1;
    const contracts = D(1_000_000).mul(mult);
    oi.push({ instrument: b.instrument, ts: b.closeTime - 59_999, oiContracts: contracts, oiUsd: contracts.mul(b.close) });
    if (b.openTime % (8 * H) === 0) {
      const near = [k, k + 1].find((j) => j >= 0 && h >= 30 + 36 * j - 12 && h <= 30 + 36 * j + 24);
      funding.push({ instrument: b.instrument, fundingTime: b.openTime, rate: D(near === undefined ? '0.0001' : CYCLE[near % 4]!), markPrice: b.open, intervalH: 8 });
    }
  });
  return { oi, funding };
}

/**
 * The history a family's lookahead check runs on: real engine frames and events (fixtures/history) for every
 * timeframe the family reads. Daily families get five years of ETH daily bars; 4h families get Mar-Nov 2025 4h bars
 * with the daily history around them (confluence too: it reads 4h frames); the 1h OI family gets the ETH 1h recording (fake-engine frames: it reads no
 * frame value but the ATR) with synthetic open interest and funding.
 */
/**
 * Hourly long/short ratio samples (at hh:55) over the bars' span: a slow cycle plus hourly wobble, so the 90-day z-score
 * crosses -1 often. Deterministic test data, not a model of the market.
 */
export function syntheticLongShort(bars: Candle[]): LsRow[] {
  const inst = bars[0]!.instrument;
  const out: LsRow[] = [];
  for (let h = Math.floor(bars[0]!.openTime / 3_600_000); h * 3_600_000 <= bars.at(-1)!.closeTime; h++) {
    const day = h / 24;
    out.push({ instrument: inst, ts: h * 3_600_000 + 55 * 60_000, ratio: 1.6 + 0.4 * Math.sin(day / 9) + 0.15 * Math.sin(day * 1.7) + 0.05 * Math.sin(h * 0.9) });
  }
  return out;
}

export async function familyHistory(f: SignalFamily<unknown>): Promise<HistoryStore> {
  if (f.id === 'oi_spike') {
    const bars = loadBars('ETHUSDT');
    return { ...(await analysedHistory(bars, ['1h'])), ...syntheticDerivs(bars) };
  }
  if (f.id === 'retail_ls') {
    const h = engineHistory('ETHUSDT', ['1d']);
    return { ...h, longShort: syntheticLongShort(h.candles) };
  }
  if (f.timeframes.includes('4h') || f.id === 'confluence') return engineHistory('ETHUSDT', ['1d', '4h']);
  if (f.timeframes.includes('1d')) return engineHistory('ETHUSDT', ['1d']);
  throw new Error(`no lookahead history for ${f.version}`);
}
