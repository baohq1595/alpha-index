import { barOpen, ManualClock, TF_MS, type Candle, type InstrumentId, type Tf } from '@alpha/core';
import { openDb, SignalRepo, type MarketRepo } from '@alpha/db';
import { AnalysisService, backfillAnalysis } from '@alpha/analysis';
import { FakeEngine, marketRepo } from '../../analysis/test/helpers.ts';
import { storeHistory, type HistoryStore, type SignalFamily } from '../src/index.ts';

export { loadBars, marketRepo } from '../../analysis/test/helpers.ts';

export const VERSION = 'analysis@1.0.0';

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
