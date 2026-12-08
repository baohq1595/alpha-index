// The backup job (design: Observability and operations, "Backup | Hourly"). Each database has a slot; when a slot
// passes without a snapshot, the job takes one (VACUUM INTO in a worker thread, restore check, prune). Once a UTC day
// the newest snapshots go off the machine through the configured step. A failure is a job_runs error and an alert.
import { join } from 'node:path';
import { DAY_MS, type Clock, type Logger } from '@alpha/core';
import { listSnapshots, pruneSnapshots, snapshotDb, type RetentionPolicy } from '@alpha/db';

const HOUR_MS = 3_600_000;
/** hourly snapshots at :30, away from the bar closes at :00 (candle sync, scans, exits) */
export const HOURLY_AT_MS = 30 * 60_000;
/** the daily snapshot (market.db) at 02:30 UTC, a quiet hour */
export const DAILY_AT_MS = 2.5 * HOUR_MS;
/** after a failure, the same database is tried again this much later (not every minute) */
export const RETRY_MS = 15 * 60_000;

export interface BackupTarget {
  /** the snapshot name and folder (`paper`, `live`, `market`) */
  name: string;
  /** the live database file */
  path: string;
  every: 'hour' | 'day';
  policy: RetentionPolicy;
  /** restore check: `full` integrity_check, `quick` for a large database */
  check: 'full' | 'quick';
  /** which runs of the off-machine step take this database's newest snapshot */
  offsite: 'nightly' | 'weekly' | false;
}

/** The off-machine step (adapters/backup-command): encrypt and upload one file. */
export interface OffsiteStep {
  ship(file: string): Promise<{ remoteName: string; bytes: number; ms: number }>;
}

export interface BackupJobOptions {
  dir: string;
  targets: BackupTarget[];
  clock: Clock;
  log: Logger;
  /** the runtime's job wrapper: records job_runs ok / error */
  job: (name: string, fn: () => Promise<void>) => Promise<void>;
  /** the last ok time of a job (job_runs), so a restart does not ship twice in a day */
  lastOk: (job: string) => number | null;
  /** an owner alert for a failure */
  alert: (html: string, key: string) => void;
  offsite?: { step: OffsiteStep; hourUtc: number };
}

/** the start of the slot that contains t: hourly slots start at :30, daily ones at 02:30 UTC */
export function slotStart(every: 'hour' | 'day', t: number): number {
  const [len, at] = every === 'hour' ? [HOUR_MS, HOURLY_AT_MS] : [DAY_MS, DAILY_AT_MS];
  return Math.floor((t - at) / len) * len + at;
}

export class BackupJob {
  private busy = false;
  private readonly failedAt = new Map<string, number>();

  constructor(private readonly o: BackupJobOptions) {}

  dirOf(t: BackupTarget): string {
    return join(this.o.dir, t.name);
  }

  /** Every minute: each database whose slot has no snapshot yet, then the off-machine step when due. */
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const t of this.o.targets) {
        const now = this.o.clock.now();
        if (!this.due(t, now)) continue;
        await this.o.job(`backup:${t.name}`, () => this.backup(t));
      }
      if (this.o.offsite && this.offsiteDue(this.o.clock.now())) await this.o.job('backup-offsite', () => this.shipAll());
    } finally {
      this.busy = false;
    }
  }

  due(t: BackupTarget, now: number): boolean {
    const failed = this.failedAt.get(t.name);
    if (failed !== undefined && now - failed < RETRY_MS) return false;
    const newest = listSnapshots(this.dirOf(t), t.name)[0];
    return !newest || newest.t < slotStart(t.every, now);
  }

  /** One snapshot of a database, checked, then pruning. Throws (after the alert) on any failure. */
  async backup(t: BackupTarget): Promise<void> {
    const now = this.o.clock.now();
    try {
      const s = await snapshotDb({ src: t.path, dir: this.dirOf(t), name: t.name, t: now, check: t.check });
      const p = pruneSnapshots(this.dirOf(t), t.name, t.policy, now);
      this.failedAt.delete(t.name);
      this.o.log.info({ db: t.name, file: s.path, bytes: s.bytes, ms: s.ms, check: s.check.messages[0], schema: s.check.schemaVersion, kept: p.kept.length, deleted: p.deleted.length }, 'backup: snapshot');
    } catch (err) {
      this.failedAt.set(t.name, now);
      const msg = (err as Error).message;
      this.o.alert(`<b>Backup failed</b>: ${t.name}.db: ${msg.slice(0, 300)}. Retry in ${RETRY_MS / 60_000} min.`, `backup:${t.name}`);
      throw err;
    }
  }

  offsiteDue(now: number): boolean {
    const off = this.o.offsite;
    if (!off) return false;
    const today = Math.floor(now / DAY_MS) * DAY_MS;
    const at = today + off.hourUtc * HOUR_MS;
    if (now < at) return false;
    const last = this.o.lastOk('backup-offsite');
    const failed = this.failedAt.get('backup-offsite');
    if (failed !== undefined && now - failed < RETRY_MS) return false;
    return last === null || last < at;
  }

  /** The newest snapshot of each database whose turn it is: nightly ones every day, weekly ones on Sundays (UTC). */
  async shipAll(): Promise<void> {
    const step = this.o.offsite!.step;
    const now = this.o.clock.now();
    const sunday = new Date(now).getUTCDay() === 0;
    try {
      for (const t of this.o.targets) {
        if (!t.offsite || (t.offsite === 'weekly' && !sunday)) continue;
        const newest = listSnapshots(this.dirOf(t), t.name)[0];
        if (!newest) throw new Error(`no snapshot of ${t.name} to ship`);
        const r = await step.ship(newest.path);
        this.o.log.info({ db: t.name, file: newest.path, remote: r.remoteName, bytes: r.bytes, ms: r.ms }, 'backup: shipped off the machine');
      }
      this.failedAt.delete('backup-offsite');
    } catch (err) {
      this.failedAt.set('backup-offsite', now);
      this.o.alert(`<b>Off-machine backup failed</b>: ${(err as Error).message.slice(0, 300)}. Retry in ${RETRY_MS / 60_000} min.`, 'backup-offsite');
      throw err;
    }
  }
}
