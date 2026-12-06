// Family statistics rows (trading.db family_stats; WP-18). One row per family version, venue and UTC day, written by
// the daily ledger job from that database's closed trades (paper.db and live.db are never mixed). Venue '*' is every
// venue together (WP-45): the row the kill rules and owner status changes read.
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

/** the family_stats venue that stands for every venue together */
export const ALL_VENUES = '*';

export interface FamilyStatsRow {
  familyVersionId: string;
  /** a venue id, or '*' for every venue together */
  venue: string;
  asOfDay: number;
  n: number;
  meanR: number | null;
  medianR: number | null;
  trimmedMeanR: number | null;
  winRate: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  placeboPctile: number | null;
  betaAlphaAnn: number | null;
  betaAlphaT: number | null;
  dsr: number | null;
  meanR2xCost: number | null;
  sharpeLive: number | null;
  gatePass: boolean;
  killFlag: string | null;
  detail: Record<string, unknown>;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export class LedgerRepo {
  constructor(readonly db: Db) {}

  upsertStats(r: FamilyStatsRow): void {
    this.db.prepare(`INSERT INTO family_stats (family_version_id, venue, as_of_day, n, mean_r, median_r, trimmed_mean_r, win_rate, ci_low, ci_high,
      placebo_pctile, beta_alpha_ann, beta_alpha_t, dsr, mean_r_2x_cost, sharpe_live, gate_pass, kill_flag, detail_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT (family_version_id, venue, as_of_day) DO UPDATE SET n=excluded.n, mean_r=excluded.mean_r, median_r=excluded.median_r,
      trimmed_mean_r=excluded.trimmed_mean_r, win_rate=excluded.win_rate, ci_low=excluded.ci_low, ci_high=excluded.ci_high,
      placebo_pctile=excluded.placebo_pctile, beta_alpha_ann=excluded.beta_alpha_ann, beta_alpha_t=excluded.beta_alpha_t, dsr=excluded.dsr,
      mean_r_2x_cost=excluded.mean_r_2x_cost, sharpe_live=excluded.sharpe_live, gate_pass=excluded.gate_pass, kill_flag=excluded.kill_flag,
      detail_json=excluded.detail_json`)
      .run(r.familyVersionId, r.venue, r.asOfDay, r.n, num(r.meanR), num(r.medianR), num(r.trimmedMeanR), num(r.winRate), num(r.ciLow), num(r.ciHigh),
        num(r.placeboPctile), num(r.betaAlphaAnn), num(r.betaAlphaT), num(r.dsr), num(r.meanR2xCost), num(r.sharpeLive), r.gatePass ? 1 : 0, r.killFlag,
        JSON.stringify(r.detail));
  }

  /** The newest row of every family version (or of one) on one venue; default every venue together. */
  latest(familyVersionId?: string, venue: string = ALL_VENUES): FamilyStatsRow[] {
    return this.newest(familyVersionId, venue);
  }

  /** The newest row of every family version (or of one) on each venue, the '*' row included. */
  latestByVenue(familyVersionId?: string): FamilyStatsRow[] {
    return this.newest(familyVersionId);
  }

  private newest(familyVersionId?: string, venue?: string): FamilyStatsRow[] {
    const where = [familyVersionId ? 's.family_version_id = ?' : '', venue ? 's.venue = ?' : ''].filter(Boolean);
    const rows = this.db.prepare(`SELECT s.* FROM family_stats s JOIN (SELECT family_version_id, venue, max(as_of_day) d FROM family_stats GROUP BY family_version_id, venue) m
      ON m.family_version_id = s.family_version_id AND m.venue = s.venue AND m.d = s.as_of_day ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY s.family_version_id, s.venue = '*' DESC, s.venue`)
      .all(...[familyVersionId, venue].filter((x): x is string => !!x)) as Row[];
    return rows.map((r) => ({
      familyVersionId: String(r.family_version_id), venue: String(r.venue), asOfDay: Number(r.as_of_day), n: Number(r.n),
      meanR: num(r.mean_r), medianR: num(r.median_r), trimmedMeanR: num(r.trimmed_mean_r), winRate: num(r.win_rate),
      ciLow: num(r.ci_low), ciHigh: num(r.ci_high), placeboPctile: num(r.placebo_pctile), betaAlphaAnn: num(r.beta_alpha_ann),
      betaAlphaT: num(r.beta_alpha_t), dsr: num(r.dsr), meanR2xCost: num(r.mean_r_2x_cost), sharpeLive: num(r.sharpe_live),
      gatePass: Number(r.gate_pass) === 1, killFlag: r.kill_flag == null ? null : String(r.kill_flag),
      detail: r.detail_json ? (JSON.parse(String(r.detail_json)) as Record<string, unknown>) : {},
    }));
  }

  /** Closed trades of a family version with the time of the signal behind them (the card's signal, else the card). */
  closedTradeSignalTimes(familyVersionId: string): Map<string, number> {
    const rows = this.db.prepare(`SELECT t.id, s.bar_close_time AS sig_at, c.created_at AS card_at FROM trades t
      LEFT JOIN plan_cards c ON c.id = t.card_id LEFT JOIN signals s ON s.id = c.signal_id
      WHERE t.family_version_id = ? AND t.state = 'closed'`).all(familyVersionId) as Row[];
    return new Map(rows.map((r) => [String(r.id), Number(r.sig_at ?? r.card_at ?? 0)]));
  }

  /** Closed trades of a family version with a net R, on one venue or (default) every venue. */
  closedTradeIds(familyVersionId: string, venue?: string): string[] {
    return (this.db.prepare(`SELECT id FROM trades WHERE family_version_id=? AND state='closed' AND net_r IS NOT NULL ${venue ? 'AND venue=?' : ''} ORDER BY closed_at`)
      .all(...[familyVersionId, venue].filter((x): x is string => !!x)) as Row[]).map((r) => String(r.id));
  }
}
