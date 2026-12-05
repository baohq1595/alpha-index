// Where replay-eval reads its inputs: the backtest runs and a built replay set.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReplayItem } from './replay-set.ts';

/** the newest run of each family under DATA_DIR/backtests that has a backtest.db and a summary */
export function latestRuns(dataDir: string): string[] {
  const dir = join(dataDir, 'backtests');
  const byFamily = new Map<string, string>();
  for (const n of readdirSync(dir).sort()) {
    if (!existsSync(join(dir, n, 'backtest.db')) || !existsSync(join(dir, n, 'summary.json'))) continue;
    byFamily.set(n.replace(/_\d{4}-\d{2}-\d{2}_.*$/, ''), join(dir, n));
  }
  return [...byFamily.values()];
}

export function readSet(file: string): ReplayItem[] {
  return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as ReplayItem);
}
