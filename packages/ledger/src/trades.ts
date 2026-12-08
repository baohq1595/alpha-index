// A family version's closed trades read back from a trading DB (paper.db, live.db or a backtest's backtest.db), in the
// shape familyReport() takes. The ledger's numbers come from the DB rows, so an independent reader (the Python sidecar,
// WP-19) can recompute them from the same rows.
import { D } from '@alpha/core';
import type { Db } from '@alpha/db';
import type { ReportTrade } from './report.ts';

type Row = Record<string, unknown>;

export interface LedgerVersion {
  id: string;
  familyId: string;
  universe: string;
  analysisVersion: string | null;
  /** registration time; a backtest registers its version at the window start */
  createdAt: number;
  /** the frozen definition (params_json): params, timeframes, exitTemplate… */
  definition: Record<string, unknown>;
  /** versions tried for the family (families.n_trials) */
  nTrials: number;
  venue: string;
  closedTrades: number;
  lastClosedAt: number;
}

/** family versions with at least one closed trade, by id */
export function ledgerVersions(db: Db): LedgerVersion[] {
  const rows = db.prepare(`SELECT v.id, v.family_id, v.universe, v.analysis_version, v.created_at, v.params_json, f.n_trials,
      min(t.venue) AS venue, count(*) AS n, max(t.closed_at) AS last_closed
    FROM family_versions v JOIN families f ON f.id = v.family_id JOIN trades t ON t.family_version_id = v.id AND t.state = 'closed'
    GROUP BY v.id ORDER BY v.id`).all() as Row[];
  return rows.map((r) => ({
    id: r.id as string, familyId: r.family_id as string, universe: r.universe as string, analysisVersion: (r.analysis_version as string | null) ?? null,
    createdAt: r.created_at as number, definition: JSON.parse(r.params_json as string) as Record<string, unknown>, nTrials: r.n_trials as number,
    venue: r.venue as string, closedTrades: r.n as number, lastClosedAt: r.last_closed as number,
  }));
}

/**
 * The closed trades of one version, by open time then id. Net R is the stored trades.net_r; net R at 2× costs is
 * gross PnL less every adverse cost term doubled (costs.ts scaleCosts), as the backtest runner reports it.
 * shortfallR: fees and slippage in and out over the risk, plus the journal's delay cost (kill.ts).
 * instrument: `<venue>:<symbol>` (trades keep the venue symbol). signalAt: the card's signal bar when the trade came from a card, else the version's latest signal on the symbol
 * before the entry (a backtest enters at the open after its signal close), else one ms before the entry.
 */
export function ledgerTrades(db: Db, versionId: string): ReportTrade[] {
  // trades.symbol is the venue symbol (or a full instrument id); signals.symbol is the instrument id
  const rows = db.prepare(`SELECT x.*, (SELECT s.bar_close_time FROM plan_cards c JOIN signals s ON s.id = c.signal_id WHERE c.id = x.card_id) AS card_signal_at,
      (SELECT max(s.bar_close_time) FROM signals s WHERE s.family_version_id = x.family_version_id AND s.symbol = x.instrument AND s.bar_close_time < x.opened_at) AS prior_signal_at
    FROM (SELECT t.*, CASE WHEN instr(t.symbol, ':') > 0 THEN t.symbol ELSE t.venue || ':' || t.symbol END AS instrument FROM trades t
          WHERE t.family_version_id = ? AND t.state = 'closed') x ORDER BY x.opened_at, x.id`).all(versionId) as Row[];
  return rows.map((r) => {
    const risk = D(r.risk_amount as string);
    const dec = (k: string) => D((r[k] as string | null) ?? '0');
    const x2 = (k: string) => (dec(k).gt(0) ? dec(k).mul(2) : dec(k));
    const total2x = x2('fee_entry').plus(x2('fee_exit')).plus(x2('slip_entry')).plus(x2('slip_exit')).plus(x2('funding_total'));
    const openedAt = r.opened_at as number;
    return {
      instrument: r.instrument as string, side: r.side as 'long' | 'short', openedAt, closedAt: r.closed_at as number,
      signalAt: (r.card_signal_at as number | null) ?? (r.prior_signal_at as number | null) ?? openedAt - 1,
      entry: D(r.avg_entry as string).toNumber(), exit: D(r.avg_exit as string).toNumber(), qty: D(r.qty as string).toNumber(),
      riskAmount: risk.toNumber(), netR: r.net_r as number, costR: { funding: dec('funding_total').div(risk).toNumber() },
      netR2x: dec('gross_pnl').minus(total2x).div(risk).toNumber(),
      shortfallR: dec('fee_entry').plus(dec('fee_exit')).plus(dec('slip_entry')).plus(dec('slip_exit')).div(risk).toNumber() + ((r.delay_cost_r as number | null) ?? 0),
    };
  });
}
