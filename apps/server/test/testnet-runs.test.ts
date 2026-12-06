import { describe, expect, it } from 'vitest';
import { createLogger } from '@alpha/core';
import { greenStreak, testnetRunner, type TestnetRun } from '../src/testnet-runs.ts';
import { fakeRepo } from './testnet-fake.ts';

const run = (date: string, green: boolean): TestnetRun => ({ date, ts: `${date}T00:00:00Z`, green, exit: green ? 0 : 1, passed: 5, failed: 0, panicMs: 1300, secs: 9, commit: 'abc1234', log: 'x.log' });

const until = async (f: () => boolean, ms = 5_000) => {
  const t0 = Date.now();
  while (!f()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
};

describe('testnet runs (WP-32)', () => {
  it('the streak counts green days back from the newest; a day counts by its last run', () => {
    expect(greenStreak([])).toBe(0);
    expect(greenStreak([run('2026-12-01', true), run('2026-12-02', false), run('2026-12-03', true), run('2026-12-04', true)])).toBe(2);
    expect(greenStreak([run('2026-12-03', false), run('2026-12-03', true)])).toBe(1); // re-run the same day: the last one counts
    expect(greenStreak([run('2026-12-03', true), run('2026-12-03', false)])).toBe(0);
  });

  it('starts the script once, shows it running with its log, refuses a second start, then lists the recorded run', async () => {
    const root = fakeRepo();
    const r = testnetRunner({ repoRoot: root, log: createLogger({ level: 'silent' }), now: () => 42 });
    expect(r.status()).toEqual({ running: null, runs: [], streak: 0, needed: 7 });
    expect(r.start()).toEqual({ startedAt: 42 });
    expect(() => r.start()).toThrow(/already in progress/);
    await until(() => r.status().running?.log !== null);
    expect(r.status().running).toEqual({ startedAt: 42, log: '2026-12-06T18-00-00.log' });
    expect(r.logText('2026-12-06T18-00-00.log')).toContain('5 passed');
    await until(() => r.status().running === null);
    const s = r.status();
    expect([s.runs.length, s.runs[0]!.green, s.runs[0]!.panicMs, s.streak]).toEqual([1, true, 1300, 1]);
  });

  it('serves only log files by their run-time name (no paths)', () => {
    const r = testnetRunner({ repoRoot: fakeRepo(), log: createLogger({ level: 'silent' }), now: () => 0 });
    for (const bad of ['../../.env', '..%2F.env', 'nights.jsonl', '2026-12-06T18-00-00.log/../x']) expect(r.logText(bad)).toBeNull();
    expect(r.logText('2026-12-06T18-00-01.log')).toBeNull(); // well formed, not there
  });
});
