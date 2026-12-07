// The attention radar's tables in market.db (migration 0006, docs/plans/attention-radar.md): market caps per day,
// feature frames per close and events. All append-only; a frame or event, once written for a close, never changes.
import type { InstrumentId, Tf } from '@alpha/core';
import type { Db } from './sqlite.ts';
import { stableJson } from './market-repo.ts';

type Row = Record<string, unknown>;

export interface MarketCapRow {
  instrument: InstrumentId;
  asOf: number;
  supply: string | null;
  price: string | null;
  mcapUsd: string;
  source: string;
}

export interface AttentionFrameRow {
  instrument: InstrumentId;
  tf: Tf;
  closeTime: number;
  version: string;
  /** worker features plus the radar's own facts (OI change, funding, market cap, depth, cost) */
  features: Record<string, number | null>;
  finalAt: number;
}

export interface AttentionEventRow {
  id: string;
  instrument: InstrumentId;
  tf: Tf;
  closeTime: number;
  /** the label rules' version, attention@x.y.z */
  version: string;
  label: string;
  /** which threshold fired: rvol_tod_1h or rvol_1d */
  trigger: string;
  facts: Record<string, number | string | boolean | null>;
  finalAt: number;
}

const frame = (r: Row): AttentionFrameRow => ({
  instrument: r.instrument_id as InstrumentId, tf: r.tf as Tf, closeTime: Number(r.close_time), version: String(r.version),
  features: JSON.parse(String(r.features_json)) as AttentionFrameRow['features'], finalAt: Number(r.final_at),
});
const event = (r: Row): AttentionEventRow => ({
  id: String(r.id), instrument: r.instrument_id as InstrumentId, tf: r.tf as Tf, closeTime: Number(r.close_time), version: String(r.version),
  label: String(r.label), trigger: String(r.trigger), facts: JSON.parse(String(r.facts_json)) as AttentionEventRow['facts'], finalAt: Number(r.final_at),
});

export class AttentionRepo {
  constructor(readonly db: Db) {}

  /** One row per instrument and as_of; a second write for the same as_of is ignored. */
  insertMarketCaps(rows: MarketCapRow[], ingestedAt: number): number {
    const st = this.db.prepare('INSERT OR IGNORE INTO market_caps (instrument_id, as_of, supply, price, mcap_usd, source, ingested_at) VALUES (?,?,?,?,?,?,?)');
    let n = 0;
    for (const r of rows) n += Number(st.run(r.instrument, r.asOf, r.supply, r.price, r.mcapUsd, r.source, ingestedAt).changes);
    return n;
  }

  /** The latest market cap at or before t, if not older than maxAgeMs. */
  marketCapAt(instrument: InstrumentId, t: number, maxAgeMs: number): MarketCapRow | undefined {
    const r = this.db.prepare('SELECT * FROM market_caps WHERE instrument_id=? AND as_of<=? AND as_of>=? ORDER BY as_of DESC LIMIT 1')
      .get(instrument, t, t - maxAgeMs) as Row | undefined;
    return r ? { instrument, asOf: Number(r.as_of), supply: r.supply as string | null, price: r.price as string | null, mcapUsd: String(r.mcap_usd), source: String(r.source) } : undefined;
  }

  insertFrame(f: AttentionFrameRow): boolean {
    return this.db.prepare('INSERT OR IGNORE INTO attention_frames (instrument_id, tf, close_time, version, features_json, final_at) VALUES (?,?,?,?,?,?)')
      .run(f.instrument, f.tf, f.closeTime, f.version, stableJson(f.features), f.finalAt).changes > 0;
  }

  /** Every frame of one close (the radar list at that close). */
  framesAt(tf: Tf, closeTime: number, version: string): AttentionFrameRow[] {
    return (this.db.prepare('SELECT * FROM attention_frames WHERE tf=? AND close_time=? AND version=? ORDER BY instrument_id').all(tf, closeTime, version) as Row[]).map(frame);
  }

  /** The newest close with frames at or before t. */
  lastFrameClose(tf: Tf, version: string, t: number): number | null {
    const r = this.db.prepare('SELECT max(close_time) c FROM attention_frames WHERE tf=? AND version=? AND close_time<=?').get(tf, version, t) as Row;
    return r.c == null ? null : Number(r.c);
  }

  frame(instrument: InstrumentId, tf: Tf, closeTime: number, version: string): AttentionFrameRow | undefined {
    const r = this.db.prepare('SELECT * FROM attention_frames WHERE instrument_id=? AND tf=? AND close_time=? AND version=?').get(instrument, tf, closeTime, version) as Row | undefined;
    return r ? frame(r) : undefined;
  }

  insertEvent(e: AttentionEventRow): boolean {
    return this.db.prepare(`INSERT OR IGNORE INTO attention_events (id, instrument_id, tf, close_time, version, label, trigger, facts_json, final_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(e.id, e.instrument, e.tf, e.closeTime, e.version, e.label, e.trigger, stableJson(e.facts), e.finalAt).changes > 0;
  }

  event(id: string): AttentionEventRow | undefined {
    const r = this.db.prepare('SELECT * FROM attention_events WHERE id=?').get(id) as Row | undefined;
    return r ? event(r) : undefined;
  }

  /** Events with final_at in (from, to], newest first; per instrument when given. */
  events(o: { from: number; to: number; instrument?: InstrumentId; limit?: number }): AttentionEventRow[] {
    const rows = o.instrument
      ? this.db.prepare('SELECT * FROM attention_events WHERE instrument_id=? AND final_at>? AND final_at<=? ORDER BY close_time DESC LIMIT ?').all(o.instrument, o.from, o.to, o.limit ?? 500)
      : this.db.prepare('SELECT * FROM attention_events WHERE final_at>? AND final_at<=? ORDER BY close_time DESC LIMIT ?').all(o.from, o.to, o.limit ?? 500);
    return (rows as Row[]).map(event);
  }
}
