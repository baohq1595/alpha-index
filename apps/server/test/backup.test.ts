import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createLogger, ManualClock } from '@alpha/core';
import { listSnapshots, openDb, snapshotFileName, TradingRepo } from '@alpha/db';
import { BackupJob, RETRY_MS, slotStart, type BackupTarget, type OffsiteStep } from '../src/backup.ts';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const log = createLogger({ level: 'silent' });
const H = 3_600_000;
const M = 60_000;
/** Sunday 6 Dec 2026, 10:05 UTC */
const T0 = Date.UTC(2026, 11, 6, 10, 5);

function setup(o: { offsite?: OffsiteStep; market?: boolean; hourUtc?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'alpha-backupjob-'));
  dirs.push(dir);
  const trading = new TradingRepo(openDb(join(dir, 'paper.db'), 'trading'));
  trading.seedDefaults(0);
  if (o.market) openDb(join(dir, 'market.db'), 'market');
  const clock = new ManualClock(T0);
  const alerts: Array<{ html: string; key: string }> = [];
  const targets: BackupTarget[] = [
    { name: 'paper', path: join(dir, 'paper.db'), every: 'hour', policy: { hourly: 48, daily: 30 }, check: 'full', offsite: 'nightly' },
    ...(o.market ? [{ name: 'market', path: join(dir, 'market.db'), every: 'day' as const, policy: { hourly: 0, daily: 1 }, check: 'quick' as const, offsite: 'weekly' as const }] : []),
  ];
  // the runtime's job wrapper: job_runs rows, errors swallowed after recording
  const job = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      trading.jobOk(name, clock.now());
    } catch (err) {
      trading.jobError(name, (err as Error).message, clock.now());
    }
  };
  const backups = new BackupJob({
    dir: join(dir, 'backups'), targets, clock, log, job,
    lastOk: (name) => trading.jobs().find((j) => j.job === name)?.lastOkAt ?? null,
    alert: (html, key) => alerts.push({ html, key }),
    ...(o.offsite ? { offsite: { step: o.offsite, hourUtc: o.hourUtc ?? 1 } } : {}),
  });
  const files = (name = 'paper') => listSnapshots(join(dir, 'backups', name), name).map((f) => new Date(f.t).toISOString().slice(5, 16));
  const jobRow = (name: string) => trading.jobs().find((j) => j.job === name);
  return { dir, trading, clock, alerts, backups, files, jobRow, targets };
}

describe('backup job (fake clock, temp databases)', () => {
  it('slots: hourly at :30, daily at 02:30 UTC', () => {
    expect(new Date(slotStart('hour', Date.UTC(2026, 11, 6, 10, 29))).toISOString()).toBe('2026-12-06T09:30:00.000Z');
    expect(new Date(slotStart('hour', Date.UTC(2026, 11, 6, 10, 30))).toISOString()).toBe('2026-12-06T10:30:00.000Z');
    expect(new Date(slotStart('day', Date.UTC(2026, 11, 6, 2, 29))).toISOString()).toBe('2026-12-05T02:30:00.000Z');
    expect(new Date(slotStart('day', Date.UTC(2026, 11, 6, 2, 30))).toISOString()).toBe('2026-12-06T02:30:00.000Z');
  });

  it('first tick takes a snapshot; then one per hourly slot; a job_runs row per run; a restart finds the files', async () => {
    const s = setup();
    await s.backups.tick();
    expect(s.files()).toEqual(['12-06T10:05']);
    expect(s.jobRow('backup:paper')).toMatchObject({ lastOkAt: T0, lastError: null });
    s.clock.set(Date.UTC(2026, 11, 6, 10, 29));
    await s.backups.tick(); // same slot (09:30-10:30)
    expect(s.files()).toEqual(['12-06T10:05']);
    s.clock.set(Date.UTC(2026, 11, 6, 10, 30));
    await s.backups.tick();
    s.clock.set(Date.UTC(2026, 11, 6, 11, 0));
    await s.backups.tick();
    expect(s.files()).toEqual(['12-06T10:30', '12-06T10:05']);
    // a new job object (a restart) reads the slot from the files on disk
    const again = new BackupJob({ dir: join(s.dir, 'backups'), targets: s.targets, clock: s.clock, log, job: async (_n, fn) => fn(), lastOk: () => null, alert: () => {} });
    expect(again.due(s.targets[0]!, s.clock.now())).toBe(false);
    expect(s.alerts).toEqual([]);
  });

  it('prunes to 48 hourly + 30 daily as it goes (three days of hourly runs)', async () => {
    const s = setup();
    for (let k = 0; k < 72; k++) {
      s.clock.set(Date.UTC(2026, 11, 6, 10, 30) + k * H);
      await s.backups.tick();
    }
    const left = s.files();
    // 48 newest plus the first of each older day: 6 Dec 10:30 (the first of 6 Dec) and 7 Dec 00:30
    expect(left).toHaveLength(50);
    expect(left.slice(-2)).toEqual(['12-07T00:30', '12-06T10:30']);
  });

  it('a failure is a job error and an alert, retried after 15 minutes, not every minute', async () => {
    const s = setup();
    rmSync(join(s.dir, 'paper.db'));
    rmSync(join(s.dir, 'paper.db-wal'), { force: true });
    rmSync(join(s.dir, 'paper.db-shm'), { force: true });
    await s.backups.tick();
    expect(s.jobRow('backup:paper')?.lastError).toMatch(/BACKUP_MISSING/);
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]!.key).toBe('backup:paper');
    expect(s.alerts[0]!.html).toMatch(/Backup failed.*paper\.db/);
    s.clock.advance(RETRY_MS - M);
    await s.backups.tick();
    expect(s.alerts).toHaveLength(1);
    s.clock.advance(M);
    await s.backups.tick();
    expect(s.alerts).toHaveLength(2);
  });

  it('market.db: once a day after 02:30, keep 1, quick check', async () => {
    const s = setup({ market: true });
    await s.backups.tick();
    expect(s.files('market')).toEqual(['12-06T10:05']);
    s.clock.set(Date.UTC(2026, 11, 7, 2, 29));
    await s.backups.tick();
    expect(s.files('market')).toEqual(['12-06T10:05']);
    s.clock.set(Date.UTC(2026, 11, 7, 2, 30));
    await s.backups.tick();
    expect(s.files('market')).toEqual(['12-07T02:30']);
  });

  it('off-machine: once a day after the configured hour, the newest snapshot; weekly ones on Sunday; a restart does not ship twice', async () => {
    const shipped: string[] = [];
    const step: OffsiteStep = { ship: async (f) => { shipped.push(f.slice(f.lastIndexOf('/') + 1)); return { remoteName: `${f}.enc`, bytes: 1, ms: 1 }; } };
    const s = setup({ offsite: step, market: true, hourUtc: 1 });
    await s.backups.tick(); // Sunday 10:05: snapshots, then the day's copy (after 01:00); market is weekly, on Sundays
    expect(shipped).toEqual(['paper-20261206T1005Z.db', 'market-20261206T1005Z.db']);
    s.clock.set(Date.UTC(2026, 11, 6, 23, 59));
    await s.backups.tick();
    expect(shipped).toHaveLength(2);
    s.clock.set(Date.UTC(2026, 11, 7, 0, 59)); // Monday, before 01:00
    await s.backups.tick();
    expect(shipped).toHaveLength(2);
    s.clock.set(Date.UTC(2026, 11, 7, 1, 0));
    await s.backups.tick();
    expect(shipped.slice(2)).toEqual(['paper-20261207T0059Z.db']); // the newest (taken at the 00:59 tick); not market on a Monday
    expect(s.jobRow('backup-offsite')?.lastOkAt).toBe(Date.UTC(2026, 11, 7, 1, 0));
    // a restart the same day: the job_runs row says it is done
    const again = new BackupJob({
      dir: join(s.dir, 'backups'), targets: s.targets, clock: s.clock, log, job: async (_n, fn) => fn(), alert: () => {},
      lastOk: (name) => s.trading.jobs().find((j) => j.job === name)?.lastOkAt ?? null, offsite: { step, hourUtc: 1 },
    });
    expect(again.offsiteDue(s.clock.now() + H)).toBe(false);
  });

  it('off-machine failure: job error, alert, retried after 15 minutes', async () => {
    let fail = true;
    const step: OffsiteStep = { ship: async () => { if (fail) throw new Error('OFFSITE_FAILED: upload exited 1: no route'); return { remoteName: 'x', bytes: 1, ms: 1 }; } };
    const s = setup({ offsite: step });
    await s.backups.tick();
    expect(s.jobRow('backup-offsite')?.lastError).toMatch(/upload exited 1/);
    expect(s.alerts.map((a) => a.key)).toEqual(['backup-offsite']);
    fail = false;
    s.clock.advance(5 * M);
    await s.backups.tick();
    expect(s.jobRow('backup-offsite')?.lastOkAt).toBeNull();
    s.clock.advance(RETRY_MS);
    await s.backups.tick();
    expect(s.jobRow('backup-offsite')?.lastOkAt).toBe(s.clock.now());
  });

  it('ignores files it did not write', async () => {
    const s = setup();
    const d = join(s.dir, 'backups', 'paper');
    await s.backups.tick();
    writeFileSync(join(d, 'paper-pre-r5.db'), 'x');
    writeFileSync(join(d, snapshotFileName('other', T0)), 'x');
    s.clock.advance(2 * H);
    await s.backups.tick();
    expect(s.files()).toHaveLength(2);
  });
});
