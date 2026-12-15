// Plan cards and approvals (trading.db; WP-16). A card is stored whatever the risk verdict, so the journal shows what
// was refused and why; approvals record every decision with its latency (the delay-cost metric, WP-20).
import type { Side, VenueId } from '@alpha/core';
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

/** approvals.channel: the chat adapter's id, 'web' or 'auto'; the schema's CHECK lists the allowed values (packages name no provider) */
export type ApprovalChannel = string;

export const CARD_STATUSES = ['rejected', 'pending', 'executed', 'refused', 'expired', 'declined'] as const;
export type CardStatus = (typeof CARD_STATUSES)[number];

export interface CardRow {
  id: string;
  signalId: string | null;
  familyVersionId: string | null;
  instrument: string;
  venue: VenueId;
  side: Side;
  entryRef: string;
  stopRef: string;
  targetRefs: string[];
  entryPrice: string;
  stopPrice: string;
  targetPrices: string[];
  qty: string | null;
  leverage: number | null;
  riskPct: number | null;
  riskAmount: string | null;
  expCostR: number | null;
  liqDistPct: number | null;
  verdict: 'ok' | 'rejected';
  rejectCodes: string[];
  draftedBy: 'rule' | 'owner' | 'llm';
  snapshotHash: string;
  riskConfigVersion: number;
  createdAt: number;
  expiresAt: number;
  nonce: string | null;
  status: CardStatus;
  tradeId: string | null;
  detail: Record<string, unknown>;
}

export type ApprovalDecision = 'approve' | 'reject' | 'expired' | 'auto_paper';

const toCard = (r: Row): CardRow => ({
  id: r.id as string, signalId: (r.signal_id as string | null) ?? null, familyVersionId: (r.family_version_id as string | null) ?? null,
  instrument: r.symbol as string, venue: r.venue as VenueId, side: r.side as Side,
  entryRef: r.entry_ref as string, stopRef: r.stop_ref as string, targetRefs: JSON.parse(r.target_refs_json as string),
  entryPrice: r.entry_price as string, stopPrice: r.stop_price as string, targetPrices: JSON.parse(r.target_prices_json as string),
  qty: (r.qty as string | null) ?? null, leverage: (r.leverage as number | null) ?? null, riskPct: (r.risk_pct as number | null) ?? null,
  riskAmount: (r.risk_amount as string | null) ?? null, expCostR: (r.exp_cost_r as number | null) ?? null, liqDistPct: (r.liq_dist_pct as number | null) ?? null,
  verdict: r.verdict as 'ok' | 'rejected', rejectCodes: r.reject_codes_json ? JSON.parse(r.reject_codes_json as string) : [],
  draftedBy: r.drafted_by as CardRow['draftedBy'], snapshotHash: r.snapshot_hash as string, riskConfigVersion: r.risk_config_version as number,
  createdAt: r.created_at as number, expiresAt: r.expires_at as number, nonce: (r.nonce as string | null) ?? null, status: r.status as CardStatus,
  tradeId: (r.trade_id as string | null) ?? null, detail: r.detail_json ? JSON.parse(r.detail_json as string) : {},
});

export class CardRepo {
  constructor(readonly db: Db) {}

  /** Insert a card. A rule card is unique per signal: inserting a second one for the same signal returns false. */
  insert(c: Omit<CardRow, 'tradeId'>): boolean {
    const r = this.db.prepare(`INSERT OR IGNORE INTO plan_cards (id, signal_id, family_version_id, symbol, venue, side, entry_ref, stop_ref, target_refs_json,
        entry_price, stop_price, target_prices_json, qty, leverage, risk_pct, risk_amount, exp_cost_r, liq_dist_pct, verdict, reject_codes_json,
        drafted_by, snapshot_hash, risk_config_version, created_at, expires_at, nonce, status, detail_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      c.id, c.signalId, c.familyVersionId, c.instrument, c.venue, c.side, c.entryRef, c.stopRef, JSON.stringify(c.targetRefs),
      c.entryPrice, c.stopPrice, JSON.stringify(c.targetPrices), c.qty, c.leverage, c.riskPct, c.riskAmount, c.expCostR, c.liqDistPct,
      c.verdict, c.rejectCodes.length ? JSON.stringify(c.rejectCodes) : null, c.draftedBy, c.snapshotHash, c.riskConfigVersion, c.createdAt, c.expiresAt,
      c.nonce, c.status, JSON.stringify(c.detail),
    );
    return Number(r.changes) === 1;
  }

  /**
   * Draft a rule card again in place: only a card still `rejected` with STALE_FEED among its codes (a decision that was
   * never made, because a feed was stale). The id, signal and drafter stay; everything the draft decided is replaced.
   * Returns false if the card is not such a card any more.
   */
  redraftStale(id: string, c: Omit<CardRow, 'tradeId' | 'id' | 'signalId' | 'familyVersionId' | 'instrument' | 'venue' | 'side' | 'draftedBy'>): boolean {
    const cur = this.get(id);
    if (!cur || cur.status !== 'rejected' || !cur.rejectCodes.includes('STALE_FEED')) return false;
    const r = this.db.prepare(`UPDATE plan_cards SET entry_ref=?, stop_ref=?, target_refs_json=?, entry_price=?, stop_price=?, target_prices_json=?,
        qty=?, leverage=?, risk_pct=?, risk_amount=?, exp_cost_r=?, liq_dist_pct=?, verdict=?, reject_codes_json=?, snapshot_hash=?,
        risk_config_version=?, created_at=?, expires_at=?, nonce=?, status=?, detail_json=?
      WHERE id=? AND status='rejected'`).run(
      c.entryRef, c.stopRef, JSON.stringify(c.targetRefs), c.entryPrice, c.stopPrice, JSON.stringify(c.targetPrices),
      c.qty, c.leverage, c.riskPct, c.riskAmount, c.expCostR, c.liqDistPct, c.verdict, c.rejectCodes.length ? JSON.stringify(c.rejectCodes) : null,
      c.snapshotHash, c.riskConfigVersion, c.createdAt, c.expiresAt, c.nonce, c.status, JSON.stringify(c.detail), id,
    );
    return Number(r.changes) === 1;
  }

  get(id: string): CardRow | undefined {
    const r = this.db.prepare('SELECT * FROM plan_cards WHERE id=?').get(id) as Row | undefined;
    return r && toCard(r);
  }

  /** the rule card drafted for a signal, if any */
  bySignal(signalId: string): CardRow | undefined {
    const r = this.db.prepare("SELECT * FROM plan_cards WHERE signal_id=? AND drafted_by='rule'").get(signalId) as Row | undefined;
    return r && toCard(r);
  }

  /** Move a card out of `pending` (only from pending, so two taps cannot both act). Returns false if it was not pending. */
  settle(id: string, status: Exclude<CardStatus, 'pending' | 'rejected'>, patch: { tradeId?: string; detail?: Record<string, unknown> } = {}): boolean {
    const cur = this.get(id);
    if (!cur || cur.status !== 'pending') return false;
    const r = this.db.prepare("UPDATE plan_cards SET status=?, trade_id=COALESCE(?, trade_id), detail_json=? WHERE id=? AND status='pending'")
      .run(status, patch.tradeId ?? null, JSON.stringify({ ...cur.detail, ...patch.detail }), id);
    return Number(r.changes) === 1;
  }

  /** pending cards whose TTL has passed */
  byTrade(tradeId: string): CardRow | undefined {
    const r = this.db.prepare('SELECT * FROM plan_cards WHERE trade_id=?').get(tradeId) as Row | undefined;
    return r ? toCard(r) : undefined;
  }

  expiredPending(now: number): CardRow[] {
    return (this.db.prepare("SELECT * FROM plan_cards WHERE status='pending' AND expires_at < ? ORDER BY expires_at").all(now) as Row[]).map(toCard);
  }

  recent(limit = 50): CardRow[] {
    return (this.db.prepare('SELECT * FROM plan_cards ORDER BY created_at DESC, id LIMIT ?').all(limit) as Row[]).map(toCard);
  }

  addApproval(a: { cardId: string; decision: ApprovalDecision; channel: ApprovalChannel; decidedAt: number; latencyMs: number | null; refusedReason?: string | null }): void {
    this.db.prepare('INSERT INTO approvals (card_id, decision, channel, decided_at, latency_ms, refused_reason) VALUES (?,?,?,?,?,?)')
      .run(a.cardId, a.decision, a.channel, a.decidedAt, a.latencyMs, a.refusedReason ?? null);
  }

  approvals(cardId: string): Array<{ decision: ApprovalDecision; channel: string; decidedAt: number; latencyMs: number | null; refusedReason: string | null }> {
    return (this.db.prepare('SELECT * FROM approvals WHERE card_id=? ORDER BY id').all(cardId) as Row[]).map((r) => ({
      decision: r.decision as ApprovalDecision, channel: r.channel as string, decidedAt: r.decided_at as number,
      latencyMs: (r.latency_ms as number | null) ?? null, refusedReason: (r.refused_reason as string | null) ?? null,
    }));
  }
}
