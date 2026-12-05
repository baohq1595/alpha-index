// LLM calls, spend and memo (trading.db; WP-21). One llm_calls row per provider call, memo hit or cap block. A run
// that needs several calls (fallback, a retry after a parse failure) stores them under `<key>`, `<key>#1`, `<key>#2`,
// so the idempotency key stays unique per row and still finds the whole run.
import { newId } from '@alpha/core';
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

export const LLM_OUTCOMES = ['ok', 'schema_fail', 'number_mismatch', 'timeout', 'fallback', 'cap_blocked', 'error'] as const;
export type LlmOutcome = (typeof LLM_OUTCOMES)[number];

export interface LlmCallInput {
  feature: string;
  symbol?: string | undefined;
  eventId?: string | undefined;
  idempotencyKey: string;
  provider: string;
  model: string;
  promptVersion: string;
  renderVersion?: number | undefined;
  snapshotHash?: string | undefined;
  memoHit?: boolean;
  usage?: { input: number; cachedInput: number; output: number; reasoning: number } | undefined;
  costUsd?: number | undefined;
  latencyMs?: number | undefined;
  outcome: LlmOutcome;
  ts: number;
}

export interface LlmCallRow extends LlmCallInput {
  id: string;
}

const toRow = (r: Row): LlmCallRow => ({
  id: String(r.id),
  feature: String(r.feature),
  symbol: r.symbol == null ? undefined : String(r.symbol),
  eventId: r.event_id == null ? undefined : String(r.event_id),
  idempotencyKey: String(r.idempotency_key),
  provider: String(r.provider),
  model: String(r.model),
  promptVersion: String(r.prompt_version),
  renderVersion: r.render_version == null ? undefined : Number(r.render_version),
  snapshotHash: r.snapshot_hash == null ? undefined : String(r.snapshot_hash),
  memoHit: Number(r.memo_hit) === 1,
  usage: r.input_tokens == null ? undefined : {
    input: Number(r.input_tokens), cachedInput: Number(r.cached_input_tokens), output: Number(r.output_tokens), reasoning: Number(r.reasoning_tokens),
  },
  costUsd: r.cost_usd == null ? undefined : Number(r.cost_usd),
  latencyMs: r.latency_ms == null ? undefined : Number(r.latency_ms),
  outcome: r.outcome as LlmOutcome,
  ts: Number(r.ts),
});

const marks = (n: number) => Array.from({ length: n }, () => '?').join(',');

export class LlmRepo {
  constructor(readonly db: Db) {}

  insertCall(c: LlmCallInput): string {
    const id = newId('llm', c.ts);
    this.db.prepare(
      `INSERT INTO llm_calls (id, feature, symbol, event_id, idempotency_key, provider, model, prompt_version, render_version,
         snapshot_hash, memo_hit, input_tokens, cached_input_tokens, output_tokens, reasoning_tokens, cost_usd, latency_ms, outcome, ts)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      id, c.feature, c.symbol ?? null, c.eventId ?? null, c.idempotencyKey, c.provider, c.model, c.promptVersion, c.renderVersion ?? null,
      c.snapshotHash ?? null, c.memoHit ? 1 : 0, c.usage?.input ?? null, c.usage?.cachedInput ?? null, c.usage?.output ?? null,
      c.usage?.reasoning ?? null, c.costUsd ?? null, c.latencyMs ?? null, c.outcome, c.ts,
    );
    return id;
  }

  /** Every row of the run with this idempotency key, in order. */
  callsForKey(key: string): LlmCallRow[] {
    return (this.db.prepare("SELECT * FROM llm_calls WHERE idempotency_key=? OR idempotency_key LIKE ? ESCAPE '\\' ORDER BY ts, rowid")
      .all(key, `${key.replace(/[\\%_]/g, (m) => `\\${m}`)}#%`) as Row[]).map(toRow);
  }

  /**
   * Spend in [from, to) for these features (all features when omitted): USD and the number of provider calls. Memo hits
   * and cap blocks cost nothing and are not calls.
   */
  spend(from: number, to: number, features?: readonly string[]): { usd: number; calls: number } {
    const where = features ? ` AND feature IN (${marks(features.length)})` : '';
    const r = this.db.prepare(
      `SELECT coalesce(sum(cost_usd), 0) AS usd, count(*) AS n FROM llm_calls
       WHERE ts>=? AND ts<? AND memo_hit=0 AND outcome<>'cap_blocked'${where}`,
    ).get(from, to, ...(features ?? [])) as Row;
    return { usd: Number(r.usd), calls: Number(r.n) };
  }

  /** Whether any of these features (any feature when omitted) was cap-blocked in [from, to). */
  capBlocked(from: number, to: number, features?: readonly string[]): boolean {
    const where = features ? ` AND feature IN (${marks(features.length)})` : '';
    return this.db.prepare(`SELECT 1 FROM llm_calls WHERE ts>=? AND ts<? AND outcome='cap_blocked'${where} LIMIT 1`)
      .get(from, to, ...(features ?? [])) !== undefined;
  }

  memoGet(key: string): { output: unknown; llmCallId: string } | undefined {
    const r = this.db.prepare('SELECT output_json, llm_call_id FROM llm_memo WHERE memo_key=?').get(key) as Row | undefined;
    return r ? { output: JSON.parse(String(r.output_json)), llmCallId: String(r.llm_call_id) } : undefined;
  }

  /** The output stored for a call (for an idempotent replay). */
  memoForCall(llmCallId: string): unknown {
    const r = this.db.prepare('SELECT output_json FROM llm_memo WHERE llm_call_id=? ORDER BY created_at DESC LIMIT 1').get(llmCallId) as Row | undefined;
    return r ? JSON.parse(String(r.output_json)) : undefined;
  }

  memoPut(key: string, feature: string, llmCallId: string, output: unknown, t: number): void {
    this.db.prepare('INSERT OR REPLACE INTO llm_memo (memo_key, feature, llm_call_id, output_json, created_at) VALUES (?,?,?,?,?)')
      .run(key, feature, llmCallId, JSON.stringify(output), t);
  }
}
