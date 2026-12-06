import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AppError, type Logger } from '@alpha/core';

/** One recorded testnet run: a line of data/testnet/nights.jsonl, written by tools/testnet-nightly/run.sh. */
export interface TestnetRun {
  date: string;
  ts: string;
  green: boolean;
  exit: number;
  passed: number;
  failed: number;
  panicMs: number | null;
  secs: number;
  commit: string;
  log: string;
}

export interface TestnetStatus {
  /** the run in progress, if any (one at a time) */
  running: { startedAt: number; log: string | null } | null;
  /** newest first, at most 30 */
  runs: TestnetRun[];
  /** green days in a row, counted back from the newest day; a day counts by its last run (R3 exit: 7) */
  streak: number;
  needed: number;
}

export interface TestnetRunner {
  status(): TestnetStatus;
  start(): { startedAt: number };
  /** a run's log by its file name (`2026-12-06T18-35-15.log`); null when there is no such log */
  logText(name: string): string | null;
}

const LOG_NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.log$/;
const MAX_LOG_BYTES = 200_000;
export const GREEN_DAYS_NEEDED = 7;

/** Green days in a row, newest day first; a day with several runs counts by its last one. */
export function greenStreak(runs: readonly TestnetRun[]): number {
  const byDay = new Map<string, boolean>();
  for (const r of runs) byDay.set(r.date, r.green); // file order is run order: the last run of a day wins
  let streak = 0;
  for (const green of [...byDay.values()].reverse()) {
    if (!green) break;
    streak++;
  }
  return streak;
}

/**
 * Starts tools/testnet-nightly/run.sh from the web desk (the owner's Run button) and reads what it recorded. The
 * script takes no input from the request; one run at a time. GitHub-hosted runners cannot reach Binance (HTTP 451),
 * so the R3 testnet runs happen on the desk's own machine.
 */
export function testnetRunner(o: { repoRoot: string; log: Logger; now(): number; spawn?: typeof nodeSpawn }): TestnetRunner {
  const script = join(o.repoRoot, 'tools', 'testnet-nightly', 'run.sh');
  const nights = join(o.repoRoot, 'data', 'testnet', 'nights.jsonl');
  const logDir = join(o.repoRoot, 'data', 'testnet', 'nightly');
  const spawn = o.spawn ?? nodeSpawn;
  let running: { startedAt: number; log: string | null; child: ChildProcess } | null = null;

  const readRuns = (): TestnetRun[] => {
    if (!existsSync(nights)) return [];
    const out: TestnetRun[] = [];
    for (const line of readFileSync(nights, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line) as TestnetRun);
      } catch {
        o.log.warn({ file: nights }, 'testnet: unreadable line skipped');
      }
    }
    return out;
  };

  return {
    status() {
      const runs = readRuns();
      return {
        running: running ? { startedAt: running.startedAt, log: running.log } : null,
        runs: runs.slice(-30).reverse(),
        streak: greenStreak(runs),
        needed: GREEN_DAYS_NEEDED,
      };
    },
    start() {
      if (running) throw new AppError('TESTNET_RUNNING', 'a testnet run is already in progress');
      if (!existsSync(script)) throw new AppError('TESTNET_SCRIPT_MISSING', `no ${script}`);
      const env = { ...process.env };
      delete env.CI;
      const child = spawn('/bin/bash', [script], { cwd: o.repoRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
      const startedAt = o.now();
      const r = { startedAt, log: null as string | null, child };
      running = r;
      let out = '';
      child.stdout?.on('data', (b: Buffer) => {
        out += String(b);
        const m = /^log: (\S+)$/m.exec(out);
        if (m && !r.log) r.log = m[1]!.split('/').pop()!;
      });
      child.stderr?.on('data', (b: Buffer) => { out += String(b); });
      const done = (code: number | null, err?: Error) => {
        if (running !== r) return;
        running = null;
        o.log.info({ code, err: err?.message, summary: out.trim().split('\n').at(-1) }, 'testnet run finished');
      };
      child.on('error', (err) => done(null, err));
      child.on('close', (code) => done(code));
      o.log.info({}, 'testnet run started from the web desk');
      return { startedAt };
    },
    logText(name) {
      if (!LOG_NAME.test(name)) return null;
      const f = join(logDir, name);
      if (!existsSync(f)) return null;
      const size = statSync(f).size;
      const text = readFileSync(f, 'utf8');
      return size > MAX_LOG_BYTES ? text.slice(-MAX_LOG_BYTES) : text;
    },
  };
}
