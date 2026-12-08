import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { checkSnapshot, listSnapshots, openDb, pruneSnapshots, retained, snapshotDb, snapshotFileName, snapshotStamp, TradingRepo, type SnapshotFile } from '../src/index.ts';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'alpha-backup-'));
  dirs.push(d);
  return d;
};
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const T = Date.UTC(2026, 11, 8, 10, 30, 12);
const H = 3_600_000;
const DAY = 24 * H;

describe('snapshots (VACUUM INTO + restore check)', () => {
  it('names files by UTC minute', () => {
    expect(snapshotStamp(T)).toBe('20261208T1030Z');
    expect(snapshotFileName('paper', T)).toBe('paper-20261208T1030Z.db');
  });

  it('copies a live WAL database, without a write still in progress, and checks the copy read-only', async () => {
    const dir = tmp();
    const src = join(dir, 'paper.db');
    const repo = new TradingRepo(openDb(src, 'trading'));
    repo.seedDefaults(0);
    repo.jobOk('candle-sync', 123);
    // a write transaction open on the server's connection: the snapshot must not see it, and must not wait for it
    repo.db.exec('BEGIN IMMEDIATE');
    repo.db.prepare("INSERT INTO job_runs (job, last_ok_at) VALUES ('uncommitted', 1)").run();
    const s = await snapshotDb({ src, dir: join(dir, 'backups', 'paper'), name: 'paper', t: T });
    repo.db.exec('COMMIT');
    expect(s.path).toBe(join(dir, 'backups', 'paper', 'paper-20261208T1030Z.db'));
    expect(s.check).toMatchObject({ ok: true, messages: ['ok'] });
    expect(s.check.schemaVersion).toBe(Number((repo.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version));
    expect(s.check.tables).toBeGreaterThan(5);
    const copy = new DatabaseSync(s.path, { readOnly: true });
    const jobs = (copy.prepare('SELECT job FROM job_runs ORDER BY job').all() as Array<{ job: string }>).map((r) => r.job);
    copy.close();
    expect(jobs).toEqual(['candle-sync']);
    expect(listSnapshots(join(dir, 'backups', 'paper'), 'paper').map((f) => [f.t, f.bytes > 0])).toEqual([[Date.UTC(2026, 11, 8, 10, 30), true]]);
    // the same minute again is refused, not overwritten
    await expect(snapshotDb({ src, dir: join(dir, 'backups', 'paper'), name: 'paper', t: T })).rejects.toMatchObject({ code: 'BACKUP_EXISTS' });
    await expect(snapshotDb({ src: join(dir, 'nope.db'), dir, name: 'nope', t: T })).rejects.toMatchObject({ code: 'BACKUP_MISSING' });
  });

  it('the restore check finds a damaged file; a file that is not a database fails', async () => {
    const dir = tmp();
    const src = join(dir, 'market.db');
    const db = openDb(src, 'market');
    db.exec('CREATE TABLE filler (k INTEGER PRIMARY KEY, v TEXT); CREATE INDEX filler_v ON filler (v);');
    const ins = db.prepare('INSERT INTO filler (v) VALUES (?)');
    for (let i = 0; i < 3000; i++) ins.run(`row-${i}-${'x'.repeat(40)}`);
    const s = await snapshotDb({ src, dir, name: 'market', t: T, check: 'quick' });
    expect(s.check.ok).toBe(true);
    expect((await checkSnapshot(s.path)).ok).toBe(true);
    // flip bytes in the middle of the copy: pages of the table and its index
    const bytes = readFileSync(s.path);
    for (let i = Math.floor(bytes.length / 2); i < Math.floor(bytes.length / 2) + 4096; i++) bytes[i] = 0xa5;
    const bad = join(dir, 'damaged.db');
    writeFileSync(bad, bytes);
    const r = await checkSnapshot(bad);
    expect(r.ok).toBe(false);
    expect(r.messages[0]).not.toBe('ok');
    writeFileSync(join(dir, 'junk.db'), 'not a database at all, just text '.repeat(200));
    expect(await checkSnapshot(join(dir, 'junk.db'))).toMatchObject({ ok: false, messages: [expect.stringMatching(/not a database/)], schemaVersion: -1 });
    await expect(checkSnapshot(join(dir, 'missing.db'))).rejects.toMatchObject({ code: 'BACKUP_MISSING' });
  });
});

describe('retention: 48 hourly and 30 daily', () => {
  /** an hourly snapshot (at :30) for `days` days back from T, newest first, as names only */
  const hourly = (dir: string, days: number): SnapshotFile[] => {
    const out: SnapshotFile[] = [];
    for (let k = 0; k < days * 24; k++) {
      const t = Date.UTC(2026, 11, 8, 10, 30) - k * H;
      const path = join(dir, snapshotFileName('paper', t));
      writeFileSync(path, 'x');
      out.push({ name: 'paper', path, t, bytes: 1 });
    }
    return out;
  };

  it('keeps the newest 48 and the first snapshot of each of the newest 30 days, deletes the rest', () => {
    const dir = tmp();
    const files = hourly(dir, 40);
    writeFileSync(join(dir, 'market-20261201T0230Z.db'), 'x'); // another database's file: never touched
    writeFileSync(join(dir, 'notes.txt'), 'x');
    const keep = retained(files, { hourly: 48, daily: 30 });
    const p = pruneSnapshots(dir, 'paper', { hourly: 48, daily: 30 }, T);
    expect(p.kept.map((f) => f.path).sort()).toEqual([...keep].sort());
    expect(p.kept.length + p.deleted.length).toBe(40 * 24);
    // newest 48 (2 days) plus one per day for the 28 days before them: the days' first snapshot is 00:30
    const left = listSnapshots(dir, 'paper');
    expect(left.slice(0, 48).map((f) => f.t)).toEqual(files.slice(0, 48).map((f) => f.t));
    const older = left.slice(48);
    expect(older).toHaveLength(28);
    expect(older.every((f) => new Date(f.t).getUTCHours() === 0 && new Date(f.t).getUTCMinutes() === 30)).toBe(true);
    // the oldest kept day is the 30th newest day that has a snapshot
    expect(Math.floor(older.at(-1)!.t / DAY)).toBe(Math.floor(T / DAY) - 29);
    expect(listSnapshots(dir, 'market').map((f) => f.name)).toEqual(['market']);
    // pruning again changes nothing
    expect(pruneSnapshots(dir, 'paper', { hourly: 48, daily: 30 }, T).deleted).toEqual([]);
  });

  it('daily counts days that have a snapshot (a gap does not eat the history); a .tmp older than an hour is removed', () => {
    const dir = tmp();
    // one snapshot a day for 10 days, but none on days 3-5
    for (let d = 0; d < 10; d++) if (d < 3 || d > 5) writeFileSync(join(dir, snapshotFileName('market', T - d * DAY)), 'x');
    const p = pruneSnapshots(dir, 'market', { hourly: 0, daily: 5 }, T);
    expect(p.kept.map((f) => Math.round((T - f.t) / DAY))).toEqual([0, 1, 2, 6, 7]);
    const oldTmp = join(dir, 'market-20261207T0230Z.db.tmp');
    const newTmp = join(dir, 'market-20261208T0230Z.db.tmp');
    writeFileSync(oldTmp, 'x');
    writeFileSync(newTmp, 'x');
    utimesSync(oldTmp, (T - 2 * H) / 1000, (T - 2 * H) / 1000);
    utimesSync(newTmp, (T - 60_000) / 1000, (T - 60_000) / 1000);
    pruneSnapshots(dir, 'market', { hourly: 0, daily: 5 }, T);
    expect([() => readFileSync(oldTmp), () => readFileSync(newTmp)].map((f) => { try { f(); return true; } catch { return false; } })).toEqual([false, true]);
  });

  it('keep 1: only the newest day survives', () => {
    const dir = tmp();
    for (let d = 0; d < 3; d++) writeFileSync(join(dir, snapshotFileName('market', T - d * DAY)), 'x');
    expect(pruneSnapshots(dir, 'market', { hourly: 0, daily: 1 }, T).kept.map((f) => f.t)).toEqual([Date.UTC(2026, 11, 8, 10, 30)]);
  });
});
