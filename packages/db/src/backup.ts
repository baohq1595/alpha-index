// Backups (design: Observability and operations): `VACUUM INTO` snapshots of the databases, a restore check on every
// snapshot, and pruning to 48 hourly and 30 daily copies. Off-machine copies are a separate, pluggable step.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { AppError } from '@alpha/core';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** `<name>-YYYYMMDDTHHMMZ.db`, UTC, minute precision */
const SNAPSHOT_RE = /^(.+)-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})Z\.db$/;

export const snapshotStamp = (t: number): string => new Date(t).toISOString().slice(0, 16).replace(/[-:]/g, '') + 'Z';

export const snapshotFileName = (name: string, t: number): string => `${name}-${snapshotStamp(t)}.db`;

/** One snapshot file on disk. */
export interface SnapshotFile {
  name: string;
  path: string;
  /** the time in its name (UTC ms, minute precision) */
  t: number;
  bytes: number;
}

/** Snapshots of `name` in `dir`, newest first. Files that do not match the naming are ignored. */
export function listSnapshots(dir: string, name: string): SnapshotFile[] {
  if (!existsSync(dir)) return [];
  const out: SnapshotFile[] = [];
  for (const f of readdirSync(dir)) {
    const m = SNAPSHOT_RE.exec(f);
    if (!m || m[1] !== name) continue;
    const t = Date.UTC(Number(m[2]), Number(m[3]) - 1, Number(m[4]), Number(m[5]), Number(m[6]));
    const path = join(dir, f);
    out.push({ name, path, t, bytes: statSync(path).size });
  }
  return out.sort((a, b) => b.t - a.t);
}

export interface CheckResult {
  ok: boolean;
  /** the first lines `PRAGMA integrity_check` (or `quick_check`) returned; ['ok'] when fine */
  messages: string[];
  /** `PRAGMA user_version` of the snapshot: the schema it can be restored to (-1 when the file could not be read) */
  schemaVersion: number;
  /** user tables in the snapshot */
  tables: number;
}

// Runs in a worker thread, so a large database (market.db is several GB) never holds the server's event loop.
// Plain JavaScript (no loader needed); every connection is its own and read-only on the source.
const WORKER = `
const { parentPort, workerData: w } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
function check(path, mode) {
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    const rows = db.prepare(mode === 'quick' ? 'PRAGMA quick_check(20)' : 'PRAGMA integrity_check(20)').all();
    const messages = rows.map((r) => String(Object.values(r)[0]));
    const schemaVersion = Number(db.prepare('PRAGMA user_version').get().user_version);
    const tables = Number(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n);
    return { ok: messages.length === 1 && messages[0] === 'ok', messages, schemaVersion, tables };
  } catch (e) {
    // damage bad enough that the check itself cannot run (not a database, a malformed schema page) is a failed check
    return { ok: false, messages: [String(e && e.message || e)], schemaVersion: -1, tables: 0 };
  } finally {
    if (db) db.close();
  }
}
try {
  if (w.op === 'snapshot') {
    const src = new DatabaseSync(w.src, { readOnly: true });
    try {
      src.exec('PRAGMA busy_timeout = 10000');
      src.prepare('VACUUM INTO ?').run(w.dest);
    } finally {
      src.close();
    }
  }
  parentPort.postMessage({ ok: true, result: check(w.op === 'snapshot' ? w.dest : w.path, w.mode) });
} catch (e) {
  parentPort.postMessage({ ok: false, error: String(e && e.message || e) });
}
`;

function inWorker<T>(data: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { eval: true, workerData: data });
    let done = false;
    w.once('message', (m: { ok: boolean; result?: T; error?: string }) => {
      done = true;
      if (m.ok) resolve(m.result as T);
      else reject(new AppError('BACKUP_FAILED', m.error ?? 'worker failed'));
    });
    w.once('error', (e) => { done = true; reject(new AppError('BACKUP_FAILED', e.message)); });
    w.once('exit', (code) => { if (!done) reject(new AppError('BACKUP_FAILED', `backup worker exited with ${code}`)); });
  });
}

/**
 * The restore check: open the file read-only and run `PRAGMA integrity_check` (`quick` for a large database: the
 * same page and row checks without comparing every index to its table). Never writes to the file.
 */
export function checkSnapshot(path: string, mode: 'full' | 'quick' = 'full'): Promise<CheckResult> {
  if (!existsSync(path)) return Promise.reject(new AppError('BACKUP_MISSING', `${path} does not exist`));
  return inWorker<CheckResult>({ op: 'check', path, mode });
}

export interface SnapshotResult extends SnapshotFile {
  check: CheckResult;
  ms: number;
}

/**
 * `VACUUM INTO` a consistent copy of `src` (a live WAL database is fine: the copy is one read transaction), then the
 * restore check on the copy. The copy is written under a `.tmp` name and renamed only when the check passes, so a
 * file with the snapshot name is always a checked one. A failed check deletes the copy and throws.
 */
export async function snapshotDb(o: { src: string; dir: string; name: string; t: number; check?: 'full' | 'quick' }): Promise<SnapshotResult> {
  if (!existsSync(o.src)) throw new AppError('BACKUP_MISSING', `${o.src} does not exist`);
  mkdirSync(o.dir, { recursive: true });
  const file = snapshotFileName(o.name, o.t);
  const path = join(o.dir, file);
  const tmp = `${path}.tmp`;
  if (existsSync(path)) throw new AppError('BACKUP_EXISTS', `${file} already exists`);
  rmSync(tmp, { force: true }); // a leftover from a run that died
  const t0 = performance.now();
  let check: CheckResult;
  try {
    check = await inWorker<CheckResult>({ op: 'snapshot', src: o.src, dest: tmp, mode: o.check ?? 'full' });
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
  if (!check.ok) {
    rmSync(tmp, { force: true });
    throw new AppError('BACKUP_CHECK_FAILED', `${file}: ${check.messages.slice(0, 3).join('; ')}`);
  }
  renameSync(tmp, path);
  return { name: o.name, path, t: o.t, bytes: statSync(path).size, check, ms: Math.round(performance.now() - t0) };
}

export interface RetentionPolicy {
  /** the newest this many snapshots are kept (hourly copies) */
  hourly: number;
  /** and the first snapshot of each of the newest this many UTC days that have one (daily copies) */
  daily: number;
}

/** Which snapshots a policy keeps. Pure: `files` newest first, as `listSnapshots` returns them. */
export function retained(files: readonly SnapshotFile[], p: RetentionPolicy): Set<string> {
  const keep = new Set(files.slice(0, Math.max(0, p.hourly)).map((f) => f.path));
  const firstOfDay = new Map<number, SnapshotFile>();
  for (const f of files) firstOfDay.set(Math.floor(f.t / DAY_MS), f); // newest first: the last write per day is its earliest
  const days = [...firstOfDay.keys()].sort((a, b) => b - a).slice(0, Math.max(0, p.daily));
  for (const d of days) keep.add(firstOfDay.get(d)!.path);
  return keep;
}

/** Delete the snapshots of `name` the policy does not keep, and `.tmp` leftovers older than an hour. */
export function pruneSnapshots(dir: string, name: string, p: RetentionPolicy, now: number): { kept: SnapshotFile[]; deleted: SnapshotFile[] } {
  const files = listSnapshots(dir, name);
  const keep = retained(files, p);
  const kept: SnapshotFile[] = [];
  const deleted: SnapshotFile[] = [];
  for (const f of files) {
    if (keep.has(f.path)) kept.push(f);
    else {
      rmSync(f.path, { force: true });
      deleted.push(f);
    }
  }
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) {
      if (!f.startsWith(`${name}-`) || !f.endsWith('.db.tmp')) continue;
      const path = join(dir, f);
      if (now - statSync(path).mtimeMs > HOUR_MS) rmSync(path, { force: true });
    }
  }
  return { kept, deleted };
}

/** the database name of a file (`paper.db` → `paper`) */
export const dbName = (path: string): string => basename(path).replace(/\.db$/, '');
