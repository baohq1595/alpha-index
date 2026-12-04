// S16, end to end on the server path: SQLite candles -> AnalysisService.onBarClose -> analysis-talib-py adapter ->
// worker -> putFrame + appendEvents. 100 instruments x 15m/1h/4h/1d, window 1,000, one worker.
//   pnpm tsx tools/ta-fixtures/s16_service.ts
// Packages are imported by path: tools/ta-fixtures is not a pnpm package.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { D, ManualClock, type Candle, type InstrumentId, type Tf } from '../../packages/core/src/index.ts';
import { MarketRepo, openDb } from '../../packages/db/src/index.ts';
import { AnalysisService } from '../../packages/analysis/src/index.ts';
import { TalibPyEngine } from '../../adapters/analysis-talib-py/src/index.ts';

const DATA = fileURLToPath(new URL('./data/', import.meta.url));
const TF_MS: Record<string, number> = { '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000 };
const TFS: Tf[] = ['15m', '1h', '4h', '1d'];
const W = 1000;

type Raw = { open: string; high: string; low: string; close: string; volume: string; quoteVolume: string };
const series = ['BTCUSDT', 'ETHUSDT'].map((s) =>
  readFileSync(`${DATA}${s}-1h.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Raw));

const repo = new MarketRepo(openDb(':memory:', 'market'));
repo.upsertVenue('x', 'test', {}, 0);
const insts: InstrumentId[] = [];
const lastClose: Record<string, number> = {};
for (let i = 0; i < 100; i++) {
  const id = `x:SYM${String(i).padStart(3, '0')}USDT` as InstrumentId;
  insts.push(id);
  repo.upsertInstruments([{ id, venue: 'x', venueSymbol: id.slice(2), market: 'perp', canonical: id.slice(2), base: id.slice(2), quote: 'USDT', settle: 'USDT', status: 'trading', tickSize: D('0.01'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 20 }], 0);
  const win = series[i % 2]!.slice(Math.floor(i / 2) * 300, Math.floor(i / 2) * 300 + W);
  for (const tf of TFS) {
    const ms = TF_MS[tf]!;
    const t0 = Math.floor(1_700_000_000_000 / ms) * ms;
    const candles: Candle[] = win.map((b, j) => ({
      instrument: id, tf, openTime: t0 + j * ms, closeTime: t0 + (j + 1) * ms - 1,
      open: D(b.open), high: D(b.high), low: D(b.low), close: D(b.close), volume: D(b.volume), quoteVolume: D(b.quoteVolume),
    }));
    repo.insertCandles(candles, 1);
    lastClose[`${id}|${tf}`] = candles.at(-1)!.closeTime;
  }
}

const engine = new TalibPyEngine();
const svc = new AnalysisService({ repo, engine, clock: new ManualClock(2_000_000_000_000) });
await engine.ping();
await svc.init();
const lat: number[] = [];
const t0 = performance.now();
for (const id of insts) {
  for (const tf of TFS) {
    const t = performance.now();
    await svc.onBarClose(id, tf, lastClose[`${id}|${tf}`]!);
    lat.push(performance.now() - t);
  }
}
const total = (performance.now() - t0) / 1000;
lat.sort((a, b) => a - b);
console.log(JSON.stringify({
  path: 'SQLite -> AnalysisService -> adapter -> worker -> SQLite', requests: lat.length, total_s: +total.toFixed(2),
  per_request_ms: { p50: +lat[lat.length >> 1]!.toFixed(1), p90: +lat[Math.floor(lat.length * 0.9)]!.toFixed(1), max: +lat.at(-1)!.toFixed(1) },
}));
await engine.close();
