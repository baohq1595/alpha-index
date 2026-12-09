// Guardian events (trading.db; WP-17). One row per typed event on an open trade. `key` in detail_json makes an event
// fire once (a structure event id, a funding settlement, a stop price); `notified` says whether an alert went out or
// the per-symbol cooldown held it back.
import { newId } from '@alpha/core';
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

export const GUARDIAN_KINDS = [
  'stop_near', 'invalidation_hit', 'invalidation_near', 'target_touched', 'funding_flip', 'funding_extreme', 'vol_anomaly',
  'delist_notice', 'unlock_near', 'risk_state', 'stale_feed', 'fading',
] as const;
export type GuardianKind = (typeof GUARDIAN_KINDS)[number];

export interface GuardianEventRow {
  id: string;
  tradeId: string;
  kind: GuardianKind;
  key: string;
  detail: Record<string, unknown>;
  ts: number;
  notified: boolean;
}

const toRow = (r: Row): GuardianEventRow => {
  const detail = JSON.parse(String(r.detail_json)) as Record<string, unknown>;
  return { id: String(r.id), tradeId: String(r.trade_id), kind: r.kind as GuardianKind, key: String(detail.key ?? ''), detail, ts: Number(r.ts), notified: Number(r.notified) === 1 };
};

export class GuardianRepo {
  constructor(readonly db: Db) {}

  /** Store an event; returns its id. */
  insert(tradeId: string, kind: GuardianKind, key: string, detail: Record<string, unknown>, ts: number): string {
    const id = newId('evt', ts);
    this.db.prepare('INSERT INTO guardian_events (id, trade_id, kind, detail_json, ts) VALUES (?,?,?,?,?)')
      .run(id, tradeId, kind, JSON.stringify({ ...detail, key }), ts);
    return id;
  }

  /** Whether this trade already has this event (same kind and key). */
  has(tradeId: string, kind: GuardianKind, key: string): boolean {
    return this.db.prepare("SELECT 1 FROM guardian_events WHERE trade_id=? AND kind=? AND json_extract(detail_json, '$.key')=? LIMIT 1")
      .get(tradeId, kind, key) !== undefined;
  }

  /**
   * The verdict on these events and the llm_calls row of the note that explained it (null when the note failed).
   * Since guardian@3 the verdict is a rule in code (HOLD or INVALIDATED); the column keeps its WP-24 name.
   */
  setVerdict(ids: readonly string[], verdict: 'HOLD' | 'TIGHTEN' | 'TAKE_PARTIAL' | 'INVALIDATED', llmCallId: string | null): void {
    const st = this.db.prepare('UPDATE guardian_events SET llm_verdict=?, llm_call_id=? WHERE id=?');
    for (const id of ids) st.run(verdict, llmCallId, id);
  }

  verdictOf(id: string): { verdict: string; llmCallId: string | null } | undefined {
    const r = this.db.prepare('SELECT llm_verdict, llm_call_id FROM guardian_events WHERE id=? AND llm_verdict IS NOT NULL').get(id) as Row | undefined;
    return r ? { verdict: String(r.llm_verdict), llmCallId: r.llm_call_id == null ? null : String(r.llm_call_id) } : undefined;
  }

  markNotified(ids: readonly string[]): void {
    const st = this.db.prepare('UPDATE guardian_events SET notified=1 WHERE id=?');
    for (const id of ids) st.run(id);
  }

  /** Time of the last alert sent for any trade on this symbol, for the per-symbol cooldown. */
  lastNotifiedAt(symbol: string): number | null {
    const r = this.db.prepare('SELECT max(g.ts) AS t FROM guardian_events g JOIN trades t ON t.id = g.trade_id WHERE t.symbol=? AND g.notified=1')
      .get(symbol) as Row | undefined;
    return r?.t == null ? null : Number(r.t);
  }

  events(tradeId: string): GuardianEventRow[] {
    return (this.db.prepare('SELECT * FROM guardian_events WHERE trade_id=? ORDER BY ts, rowid').all(tradeId) as Row[]).map(toRow);
  }

  /** The latest trading-state transition (risk_state_log), for the risk_state event. */
  lastStateChange(): { id: number; from: string; to: string; reason: string; ts: number } | null {
    const r = this.db.prepare('SELECT id, from_state, to_state, reason, ts FROM risk_state_log ORDER BY id DESC LIMIT 1').get() as Row | undefined;
    return r ? { id: Number(r.id), from: String(r.from_state), to: String(r.to_state), reason: String(r.reason), ts: Number(r.ts) } : null;
  }
}
