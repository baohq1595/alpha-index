// Signal families, their frozen versions and the signals they emit (trading.db; WP-11).
import type { InstrumentId, Side, Tf, VenueId } from '@alpha/core';
import { tx, type Db } from './sqlite.ts';

type Row = Record<string, unknown>;

export const FAMILY_STATUSES = ['research', 'paper', 'live_half', 'live', 'paused', 'killed'] as const;
export type FamilyStatus = (typeof FAMILY_STATUSES)[number];

export interface FamilyVersionRow {
  id: string;
  familyId: string;
  /** canonical JSON of the frozen definition: params, timeframes, exit template, universe, analysis version */
  definitionJson: string;
  universe: string;
  analysisVersion: string | null;
  status: FamilyStatus;
  backtestSharpe: number | null;
  createdAt: number;
  statusChangedAt: number;
}

export interface SignalRow {
  id: string;
  familyVersionId: string;
  instrument: InstrumentId;
  venue: VenueId;
  side: Side;
  tf: Tf;
  barCloseTime: number;
  snapshotHash: string;
  payload: unknown;
  createdAt: number;
}

export class FrozenFamilyError extends Error {
  constructor(versionId: string) {
    super(`family version ${versionId} is frozen and its definition changed; bump the version instead`);
    this.name = 'FrozenFamilyError';
  }
}

const toVersion = (r: Row): FamilyVersionRow => ({
  id: r.id as string, familyId: r.family_id as string, definitionJson: r.params_json as string, universe: r.universe as string,
  analysisVersion: (r.analysis_version as string | null) ?? null, status: r.status as FamilyStatus,
  backtestSharpe: (r.backtest_sharpe as number | null) ?? null, createdAt: r.created_at as number, statusChangedAt: r.status_changed_at as number,
});

const toSignal = (r: Row): SignalRow => ({
  id: r.id as string, familyVersionId: r.family_version_id as string, instrument: r.symbol as InstrumentId, venue: r.venue as VenueId,
  side: r.side as Side, tf: r.tf as Tf, barCloseTime: r.bar_close_time as number, snapshotHash: r.snapshot_hash as string,
  payload: JSON.parse(r.payload_json as string), createdAt: r.created_at as number,
});

export class SignalRepo {
  constructor(readonly db: Db) {}

  /**
   * Register a family version. A new version starts in `research` and adds `trials` (default 1: the variants tried
   * while designing it) to the family's n_trials (every variant tried counts against the deflated Sharpe). Registering an existing version with a different definition throws:
   * a version is frozen once written.
   */
  registerVersion(
    v: { familyId: string; description: string; versionId: string; definitionJson: string; universe: string; analysisVersion: string; trials?: number },
    now: number,
  ): { created: boolean; nTrials: number } {
    return tx(this.db, () => {
      this.db.prepare('INSERT OR IGNORE INTO families (id, description, n_trials) VALUES (?,?,0)').run(v.familyId, v.description);
      const prev = this.version(v.versionId);
      if (prev) {
        if (prev.familyId !== v.familyId || prev.definitionJson !== v.definitionJson) throw new FrozenFamilyError(v.versionId);
        return { created: false, nTrials: this.nTrials(v.familyId) };
      }
      this.db.prepare(`INSERT INTO family_versions (id, family_id, params_json, universe, analysis_version, status, created_at, status_changed_at)
        VALUES (?,?,?,?,?,'research',?,?)`).run(v.versionId, v.familyId, v.definitionJson, v.universe, v.analysisVersion, now, now);
      this.db.prepare('UPDATE families SET n_trials = n_trials + ? WHERE id=?').run(v.trials ?? 1, v.familyId);
      this.audit('system', 'family.register', { version: v.versionId }, now);
      return { created: true, nTrials: this.nTrials(v.familyId) };
    });
  }

  version(id: string): FamilyVersionRow | undefined {
    const r = this.db.prepare('SELECT * FROM family_versions WHERE id=?').get(id) as Row | undefined;
    return r && toVersion(r);
  }

  versions(status?: readonly FamilyStatus[]): FamilyVersionRow[] {
    const rows = this.db.prepare('SELECT * FROM family_versions ORDER BY id').all() as Row[];
    return rows.map(toVersion).filter((v) => !status || status.includes(v.status));
  }

  nTrials(familyId: string): number {
    const r = this.db.prepare('SELECT n_trials FROM families WHERE id=?').get(familyId) as Row | undefined;
    return (r?.n_trials as number | undefined) ?? 0;
  }

  /** Write a status change and its audit row. The caller checks the transition is allowed. */
  setStatus(versionId: string, to: FamilyStatus, actor: string, reason: string, now: number): void {
    tx(this.db, () => {
      const prev = this.version(versionId);
      if (!prev) throw new Error(`unknown family version ${versionId}`);
      this.db.prepare('UPDATE family_versions SET status=?, status_changed_at=? WHERE id=?').run(to, now, versionId);
      this.audit(actor, 'family.status', { version: versionId, from: prev.status, to, reason }, now);
    });
  }

  /** Idempotent on the signal id: a re-run of the same bar returns false and writes nothing. */
  insertSignal(sig: SignalRow): boolean {
    const r = this.db.prepare(`INSERT OR IGNORE INTO signals (id, family_version_id, symbol, venue, side, tf, bar_close_time, snapshot_hash, payload_json, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(sig.id, sig.familyVersionId, sig.instrument, sig.venue, sig.side, sig.tf, sig.barCloseTime,
      sig.snapshotHash, JSON.stringify(sig.payload ?? null), sig.createdAt);
    return Number(r.changes) === 1;
  }

  signals(q: { familyVersionId?: string; from?: number; to?: number; limit?: number } = {}): SignalRow[] {
    const rows = this.db.prepare(`SELECT * FROM signals WHERE (? IS NULL OR family_version_id=?) AND bar_close_time BETWEEN ? AND ?
        ORDER BY bar_close_time DESC, id LIMIT ?`)
      .all(q.familyVersionId ?? null, q.familyVersionId ?? null, q.from ?? 0, q.to ?? Number.MAX_SAFE_INTEGER, q.limit ?? 1000) as Row[];
    return rows.map(toSignal);
  }

  signal(id: string): SignalRow | undefined {
    const r = this.db.prepare('SELECT * FROM signals WHERE id=?').get(id) as Row | undefined;
    return r ? toSignal(r) : undefined;
  }

  private audit(actor: string, action: string, detail: unknown, now: number): void {
    this.db.prepare('INSERT INTO audit_log (actor, action, detail_json, ts) VALUES (?,?,?,?)').run(actor, action, JSON.stringify(detail ?? null), now);
  }
}
