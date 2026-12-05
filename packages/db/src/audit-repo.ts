// Audits (trading.db 0005; WP-26): bull, bear and judge on one snapshot. The arguments are stored with full level and
// event ids. status 'queued' = the audit budget had no room; it reruns the next UTC day.
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

export interface AuditRow {
  id: string;
  symbol: string;
  t: number;
  snapshotHash: string;
  renderVersion: number;
  status: 'ok' | 'queued' | 'failed';
  bull: unknown;
  bear: unknown;
  judge: unknown;
  bullCallId: string | null;
  bearCallId: string | null;
  judgeCallId: string | null;
  createdAt: number;
}

const json = (v: unknown) => (v == null ? null : JSON.stringify(v));
const parse = (v: unknown) => (v == null ? null : JSON.parse(String(v)));
const toRow = (r: Row): AuditRow => ({
  id: String(r.id), symbol: String(r.symbol), t: Number(r.t), snapshotHash: String(r.snapshot_hash), renderVersion: Number(r.render_version),
  status: r.status as AuditRow['status'], bull: parse(r.bull_json), bear: parse(r.bear_json), judge: parse(r.judge_json),
  bullCallId: (r.bull_call_id as string | null) ?? null, bearCallId: (r.bear_call_id as string | null) ?? null, judgeCallId: (r.judge_call_id as string | null) ?? null,
  createdAt: Number(r.created_at),
});

export class AuditRepo {
  constructor(readonly db: Db) {}

  /** Insert, or replace a queued audit when it reruns. */
  upsert(a: AuditRow): void {
    this.db.prepare(
      `INSERT INTO audits (id, symbol, t, snapshot_hash, render_version, status, bull_json, bear_json, judge_json, bull_call_id, bear_call_id, judge_call_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET t=excluded.t, snapshot_hash=excluded.snapshot_hash, render_version=excluded.render_version, status=excluded.status,
         bull_json=excluded.bull_json, bear_json=excluded.bear_json, judge_json=excluded.judge_json,
         bull_call_id=excluded.bull_call_id, bear_call_id=excluded.bear_call_id, judge_call_id=excluded.judge_call_id`,
    ).run(a.id, a.symbol, a.t, a.snapshotHash, a.renderVersion, a.status, json(a.bull), json(a.bear), json(a.judge), a.bullCallId, a.bearCallId, a.judgeCallId, a.createdAt);
  }

  get(id: string): AuditRow | undefined {
    const r = this.db.prepare('SELECT * FROM audits WHERE id=?').get(id) as Row | undefined;
    return r ? toRow(r) : undefined;
  }

  /** Queued audits made before `before` (the start of the current UTC day), oldest first. */
  queuedBefore(before: number): AuditRow[] {
    return (this.db.prepare("SELECT * FROM audits WHERE status='queued' AND t<? ORDER BY t").all(before) as Row[]).map(toRow);
  }
}
