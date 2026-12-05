// tools/replay-eval (WP-28). Commands:
//   pnpm replay-eval build [--limit-trades N]       guardian replay set from DATA_DIR/backtests (no LLM calls)
//   pnpm replay-eval estimate [--repeats 3]         token and USD estimate of a run, per feature (no LLM calls)
//   pnpm replay-eval run --max-usd X [--repeats 3] [--limit N] [--features guardian,audit,brief,chat] [--baseline]
//                                                   the eval on the configured backend; stops before X is spent
import { existsSync, mkdirSync, writeFileSync, createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { createLogger, loadConfig } from '@alpha/core';
import { openDbReadOnly, MarketRepo } from '@alpha/db';
import { buildGuardianSet, SET_VERSION } from './replay-set.ts';
import { latestRuns, readSet } from './runs.ts';

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name: string) => {
  const k = args.indexOf(`--${name}`);
  return k >= 0 ? args[k + 1] : undefined;
};

if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig({ ...process.env, NOTIFIERS: '' });
const log = createLogger({ level: 'info', name: 'replay-eval' });
const replayDir = join(cfg.DATA_DIR, 'replay');
const setDir = join(replayDir, 'sets');
const setFile = join(setDir, `${SET_VERSION}.jsonl`);
const statsFile = join(setDir, `${SET_VERSION}.stats.json`);

async function main(): Promise<void> {
  if (cmd === 'build') {
    const market = new MarketRepo(openDbReadOnly(join(cfg.DATA_DIR, 'market.db'), 'market'));
    const runs = latestRuns(cfg.DATA_DIR);
    mkdirSync(setDir, { recursive: true });
    const out = createWriteStream(setFile);
    const t0 = Date.now();
    const limit = flag('limit-trades');
    const stats = buildGuardianSet({
      market, runs, analysisVersion: cfg.ANALYSIS_VERSION, log, ...(limit ? { limitTrades: Number(limit) } : {}),
      onItem: (it) => out.write(`${JSON.stringify(it)}\n`),
    });
    await new Promise((r) => out.end(r));
    writeFileSync(statsFile, `${JSON.stringify({ ...stats, builtAt: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000) }, null, 2)}\n`);
    console.log(JSON.stringify({ file: setFile, seconds: Math.round((Date.now() - t0) / 1000), trades: stats.trades, items: stats.items, events: stats.events, byLabel: stats.byLabel, skippedTrades: stats.skippedTrades, skippedItems: stats.skippedItems }, null, 2));
    console.table(Object.fromEntries(Object.entries(stats.byKind).map(([k, v]) => [k, { events: v.events, items: v.items, ...v.labels }])));
    return;
  }
  const { runCommand } = await import('./run.ts');
  await runCommand(cmd, { cfg, log, flag, has: (n: string) => args.includes(`--${n}`), setFile, replayDir, readSet: () => readSet(setFile) });
}

await main();
