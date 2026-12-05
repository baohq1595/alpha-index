// Briefs (trading.db 0005; WP-27): 07:05 and 19:05 ICT (00:05 and 12:05 UTC), plus ad hoc. source = 'template' when
// the LLM was off, capped or failed; the text is then the rendered brief.
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

export type BriefSlot = 'am' | 'pm' | 'adhoc';
export interface BriefRow {
  id: string;
  slot: BriefSlot;
  t: number;
  renderVersion: number;
  text: string;
  source: 'llm' | 'template';
  llmCallId: string | null;
  createdAt: number;
}

const toRow = (r: Row): BriefRow => ({
  id: String(r.id), slot: r.slot as BriefSlot, t: Number(r.t), renderVersion: Number(r.render_version), text: String(r.text),
  source: r.source as BriefRow['source'], llmCallId: r.llm_call_id == null ? null : String(r.llm_call_id), createdAt: Number(r.created_at),
});

export class BriefRepo {
  constructor(readonly db: Db) {}

  insert(b: BriefRow): void {
    this.db.prepare('INSERT INTO briefs (id, slot, t, render_version, text, source, llm_call_id, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(b.id, b.slot, b.t, b.renderVersion, b.text, b.source, b.llmCallId, b.createdAt);
  }

  /** The newest brief (any slot). */
  latest(): BriefRow | undefined {
    const r = this.db.prepare('SELECT * FROM briefs ORDER BY t DESC, rowid DESC LIMIT 1').get() as Row | undefined;
    return r ? toRow(r) : undefined;
  }

  /** The brief of a scheduled slot on a UTC day, if it was made. */
  forSlot(slot: Exclude<BriefSlot, 'adhoc'>, dayStart: number, dayEnd: number): BriefRow | undefined {
    const r = this.db.prepare('SELECT * FROM briefs WHERE slot=? AND t>=? AND t<? ORDER BY t DESC LIMIT 1').get(slot, dayStart, dayEnd) as Row | undefined;
    return r ? toRow(r) : undefined;
  }
}
