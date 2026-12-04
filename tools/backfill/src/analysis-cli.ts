// Analysis backfill: frames and structure events over stored history, through the same AnalysisService path live
// trading uses (so a backtest and live read identical frames). Instruments: every member a universe ever had.
//   pnpm analysis-backfill -- --venue binance-usdm --tf 1d --universe perp_core [--workers 4] [--data-dir ./data]
// Resumable: bars that already have a frame of the version are skipped.
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createLogger, isTf, systemClock, TF_MS, type InstrumentId, type Tf } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { AnalysisService } from '@alpha/analysis';
import { DEFAULT_COMMAND, TalibPyEngine } from '@alpha/adapter-analysis-talib-py';
import { forEachLimit } from '@alpha/marketdata';

const USAGE = 'usage: pnpm analysis-backfill -- --venue <venue id> --tf 1d [--universe perp_core] [--version analysis@1.0.0] [--workers 4] [--data-dir ./data] [--symbols A,B]';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const { values } = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: {
      venue: { type: 'string' }, tf: { type: 'string', default: '1d' }, universe: { type: 'string', default: 'perp_core' },
      version: { type: 'string', default: 'analysis@1.0.0' }, workers: { type: 'string', default: '4' }, 'data-dir': { type: 'string', default: './data' }, symbols: { type: 'string' },
    },
    strict: true,
  });
  if (!values.venue) throw new Error(USAGE);
  const tfs = values.tf.split(',').map((s) => s.trim());
  if (!tfs.every(isTf)) throw new Error(`unknown timeframe in ${values.tf}\n${USAGE}`);
  const version = values.version;
  // the server's ANALYSIS_WORKER_CMD when set, else the adapter's default (uv run ... worker)
  const command = process.env.ANALYSIS_WORKER_CMD?.split(/\s+/).filter(Boolean) ?? DEFAULT_COMMAND;
  const log = createLogger({ name: 'analysis-backfill', level: process.env.LOG_LEVEL ?? 'info' });
  const repo = new MarketRepo(openDb(resolve(join(values['data-dir'], 'market.db')), 'market'));
  const workers = Math.max(1, Number(values.workers) || 4);

  // members over the whole history, with the span each needs frames for: first membership to the last bar
  const uni = `${values.universe}@${values.venue}`;
  const rows = repo.db.prepare('SELECT instrument_id id, min(valid_from) first FROM universe_members WHERE universe=? GROUP BY instrument_id ORDER BY instrument_id')
    .all(uni) as Array<{ id: string; first: number }>;
  const wanted = values.symbols ? new Set(values.symbols.split(',').map((s) => `${values.venue}:${s.trim().toUpperCase()}`)) : null;
  const members = rows.filter((r) => !wanted || wanted.has(r.id));
  if (!members.length) throw new Error(`no members in ${uni}; run the backfill first`);

  const jobs: Array<{ id: InstrumentId; tf: Tf; closes: number[] }> = [];
  for (const m of members) {
    for (const tf of tfs as Tf[]) {
      // one bar before the first membership: a family may read the previous frame
      const from = m.first - TF_MS[tf];
      const have = new Set((repo.db.prepare('SELECT close_time c FROM ta_frames WHERE instrument_id=? AND tf=? AND version=? AND close_time>=?')
        .all(m.id, tf, version, from) as Array<{ c: number }>).map((r) => r.c));
      const closes = repo.candles(m.id as InstrumentId, tf, from, Number.MAX_SAFE_INTEGER).map((c) => c.closeTime).filter((c) => !have.has(c));
      if (closes.length) jobs.push({ id: m.id as InstrumentId, tf, closes });
    }
  }
  const total = jobs.reduce((n, j) => n + j.closes.length, 0);
  log.info({ universe: uni, members: members.length, jobs: jobs.length, frames: total, workers, version }, 'analysis backfill start');

  // one engine and service per worker; jobs are whole (instrument, tf) series so each worker keeps its cache warm
  const engines = Array.from({ length: workers }, () => new TalibPyEngine({
    command,
    onStderr: (line) => log.debug({ worker: line }, 'worker stderr'),
  }));
  const services = engines.map((engine) => new AnalysisService({ repo, engine, clock: systemClock, version, spec: () => engine.spec() }));
  const free = [...services];
  const t0 = Date.now();
  let done = 0;
  let mismatches = 0;
  const failed: string[] = [];
  try {
    await forEachLimit(jobs, workers, async (j) => {
      const svc = free.pop()!;
      try {
        for (const t of j.closes) {
          const out = await svc.onBarClose(j.id, j.tf, t);
          if (out?.mismatch) mismatches++;
          if (++done % 2000 === 0) {
            const rate = done / ((Date.now() - t0) / 1000);
            log.info({ done, of: total, perSec: Math.round(rate), etaMin: Math.round((total - done) / rate / 60) }, 'analysis progress');
          }
        }
      } catch (err) {
        failed.push(`${j.id} ${j.tf}: ${(err as Error).message}`);
        log.warn({ instrument: j.id, tf: j.tf, err: (err as Error).message }, 'analysis job failed');
      } finally {
        free.push(svc);
      }
    });
  } finally {
    await Promise.all(engines.map((e) => e.close()));
  }
  console.log(`\nanalysis backfill ${uni} ${tfs.join(',')} done in ${((Date.now() - t0) / 60_000).toFixed(1)} min: ${done} frames, ${mismatches} mismatches, ${failed.length} failed jobs`);
  if (failed.length) console.log(failed.slice(0, 20).map((f) => `  ${f}`).join('\n'));
  repo.db.close();
}

main().catch((err: unknown) => {
  console.error((err as Error).message ?? err);
  process.exit(1);
});
