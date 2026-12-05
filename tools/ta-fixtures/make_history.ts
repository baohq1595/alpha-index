// Real-engine history fixtures for family tests (WP-13): every bar of a committed bars file replayed through
// AnalysisService and the analysis-talib-py worker, bar by bar, exactly as `pnpm analysis-backfill` does. The frames
// and the append-only events (with their first finalAt) are written to fixtures/history/<SYM>-<tf>.json, so family
// tests read the engine's real output without starting the worker. adapters/analysis-talib-py/test/history.test.ts
// recomputes a sample of the frames with the worker, so the file cannot drift from the engine.
//   pnpm tsx tools/ta-fixtures/make_history.ts ETHUSDT 1d        (about 1 min per 1,800 bars)
// Packages are imported by path: tools/ta-fixtures is not a pnpm package.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { D, ManualClock, type Candle, type InstrumentId, type Tf } from '../../packages/core/src/index.ts';
import { MarketRepo, openDb } from '../../packages/db/src/index.ts';
import { AnalysisService, backfillAnalysis, ANALYSIS_VERSION, ANALYSIS_WINDOW } from '../../packages/analysis/src/index.ts';
import { TalibPyEngine } from '../../adapters/analysis-talib-py/src/index.ts';

const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));

interface WireBar { openTime: number; closeTime: number; open: string; high: string; low: string; close: string; volume: string; quoteVolume: string }

const [symbol, tf] = process.argv.slice(2) as [string, Tf];
if (!symbol || !tf) throw new Error('usage: make_history.ts <SYMBOL> <tf>');
const barsFile = `bars/${symbol}-${tf}.json`;
const fx = JSON.parse(readFileSync(`${FIXTURES}${barsFile}`, 'utf8')) as { instrument: string; bars: WireBar[] };
const inst = fx.instrument as InstrumentId;
const candles: Candle[] = fx.bars.map((b) => ({
  instrument: inst, tf, openTime: b.openTime, closeTime: b.closeTime,
  open: D(b.open), high: D(b.high), low: D(b.low), close: D(b.close), volume: D(b.volume), quoteVolume: D(b.quoteVolume),
}));

const repo = new MarketRepo(openDb(':memory:', 'market'));
const [venue, sym] = inst.split(':') as [string, string];
repo.upsertVenue(venue, 'test', {}, 0);
repo.upsertInstruments([{ id: inst, venue, venueSymbol: sym, market: 'perp', canonical: sym, base: sym, quote: 'USDT', settle: 'USDT', status: 'trading', tickSize: D('0.01'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 20 }], 0);
for (const c of candles) repo.insertCandles([c], c.closeTime + 10_000);

const engine = new TalibPyEngine();
try {
  const svc = new AnalysisService({ repo, engine, clock: new ManualClock(Number.MAX_SAFE_INTEGER - 1), spec: () => engine.spec() });
  const t0 = Date.now();
  await backfillAnalysis(svc, repo, inst, tf, candles[0]!.closeTime, candles.at(-1)!.closeTime, (p) => {
    if (p.done % 200 === 0) console.log(`${symbol} ${tf}: ${p.done}/${p.total}`);
  });
  const frames = repo.frames(inst, tf, ANALYSIS_VERSION, Number.MAX_SAFE_INTEGER, 1_000_000);
  const events = repo.eventsAsOf(inst, tf, ANALYSIS_VERSION, Number.MAX_SAFE_INTEGER, 1_000_000).reverse();
  const keys = [...new Set(frames.flatMap((f) => Object.keys(f.values)))].sort();
  const out = {
    note: 'analysis@1.0.0 frames and structure events of the bars file, replayed bar by bar through AnalysisService and the analysis-talib-py worker (tools/ta-fixtures/make_history.ts)',
    version: ANALYSIS_VERSION, window: ANALYSIS_WINDOW, versions: await engine.versions(), instrument: inst, tf, barsFile,
    keys,
    frameColumns: ['closeTime', 'structure', 'warm', ...keys],
    frames: frames.map((f) => [f.closeTime, f.structure, f.warm ? 1 : 0, ...keys.map((k) => f.values[k] ?? null)]),
    eventColumns: ['id', 'kind', 'drawnAt', 'finalAt', 'price', 'top', 'bottom'],
    events: events.map((e) => [e.id, e.kind, e.drawnAt, e.finalAt, e.price.toString(), e.top?.toString() ?? null, e.bottom?.toString() ?? null]),
  };
  mkdirSync(`${FIXTURES}history`, { recursive: true });
  writeFileSync(`${FIXTURES}history/${symbol}-${tf}.json`, JSON.stringify(out));
  console.log(`${symbol} ${tf}: ${frames.length} frames, ${events.length} events in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
} finally {
  await engine.close();
}
