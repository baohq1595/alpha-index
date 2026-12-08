// The daily ledger job (WP-18; design: Ledger stats at 00:10 UTC): per family version, the statistics, promotion gate
// and kill rules on this database's closed trades (paper.db or live.db, never mixed), stored in family_stats.
// Kill flags act only on live statuses: kill → killed, pause → paused, half → live_half (a `live` family only; a
// `live_half` one already trades at half risk). Each move writes its audit row and alerts the owner. On paper the
// flags are shown, not acted on, so a bad paper run is reported rather than silently stopped. `/scorecard` and the Ledger
// screen read the stored rows.
import { AppError, type InstrumentId, type Logger, type OutboundMessage } from '@alpha/core';
import { ALL_VENUES, type FamilyStatsRow, type FamilyStatus, type LedgerRepo, type MarketRepo, type SignalRepo } from '@alpha/db';
import type { BrokerStore, TradeRow } from '@alpha/broker';
import { applyKillRuleStatus, changeFamilyStatus, type SignalFamily } from '@alpha/signals';
import { DAY, familyReport, killRules, type FamilyReport, type KillResult, type ReportTrade } from '@alpha/ledger';
import { escapeHtml } from '@alpha/notify';
import { tradeInstrument } from './context.ts';

/** the latest backtest of a version: daily Sharpe, trades' net R, mean gross R per trade (the shortfall rule's edge) */
export interface BacktestReference { sharpeDaily: number; tradeR: number[]; grossEdgeR?: number; source: string }

export interface LedgerJobOptions {
  market: MarketRepo;
  store: BrokerStore;
  ledger: LedgerRepo;
  signals: SignalRepo;
  families: readonly SignalFamily<unknown>[];
  now: number;
  /** risk per trade in % of equity, for the daily return series */
  riskPct: number;
  benchmark: InstrumentId;
  /** the benchmark of a venue's own rows (BTC on that venue); default `benchmark` */
  benchmarkOf?: (venue: string) => InstrumentId;
  /** the latest backtest of a version: the Sharpe, drawdown and shortfall kill rules, and V[SR] across the family's versions */
  reference?: (familyVersion: string) => BacktestReference | undefined;
  placeboRepeats?: number;
  bootstrapResamples?: number;
  log?: Logger;
  /** the owner's alert for every status change a kill rule makes (the server's alert queue) */
  notify?: (m: OutboundMessage) => void;
}

/** `row`, `report` and `kill` are every venue together; `venues` has one stats row per venue the version traded on. */
export interface LedgerJobRow { familyVersionId: string; status: FamilyStatus; row: FamilyStatsRow; report: FamilyReport; kill: KillResult; action: FamilyStatus | null; venues: FamilyStatsRow[] }

const LIVE: ReadonlySet<FamilyStatus> = new Set(['live', 'live_half']);

/** what a kill flag does to a family in `status` (null: nothing; paper and research flags are shown only) */
export function killAction(status: FamilyStatus, flag: KillResult['flag']): FamilyStatus | null {
  if (!LIVE.has(status) || !flag) return null;
  if (flag === 'kill') return 'killed';
  if (flag === 'pause') return 'paused';
  return status === 'live' ? 'live_half' : null; // half: live_half already trades at half risk
}

const ACTION_WORDS: Partial<Record<FamilyStatus, string>> = {
  killed: 'This version is off for good; open trades keep their stops and exits.',
  paused: 'No new trades; open trades are managed. Review it before moving it back to live_half.',
  live_half: 'New trades now take half the normal risk (the family multiplier). Open trades are unchanged.',
};

/** A closed trade as the ledger statistics read it (the same terms the backtest runner reports). */
export function reportTrade(t: TradeRow, signalAt: number): ReportTrade | null {
  if (t.netR === null || !t.openedAt || !t.closedAt || !t.avgEntry || !t.avgExit || !t.qty || !t.grossPnl) return null;
  const risk = t.riskAmount;
  const z = (v: typeof t.feeEntry) => v ?? risk.mul(0);
  const funding = z(t.fundingTotal);
  // 2× costs: adverse terms doubled, a term that paid us stays at 1× (as the backtest runner does)
  const x2 = (v: typeof funding) => (v.gt(0) ? v.mul(2) : v);
  const total2x = x2(z(t.feeEntry)).plus(x2(z(t.feeExit))).plus(x2(z(t.slipEntry))).plus(x2(z(t.slipExit))).plus(x2(funding));
  return {
    instrument: tradeInstrument(t), side: t.side, openedAt: t.openedAt, closedAt: t.closedAt, signalAt: signalAt || t.openedAt,
    entry: t.avgEntry.toNumber(), exit: t.avgExit.toNumber(), qty: t.qty.toNumber(), riskAmount: risk.toNumber(), netR: t.netR,
    costR: { funding: funding.div(risk).toNumber() }, netR2x: t.grossPnl.minus(total2x).div(risk).toNumber(),
    // implementation shortfall: execution against the decision mids (slippage) plus fees, plus the wait for a tap
    shortfallR: z(t.feeEntry).plus(z(t.feeExit)).plus(z(t.slipEntry)).plus(z(t.slipExit)).div(risk).toNumber() + (t.delayCostR ?? 0),
  };
}

export function runLedgerJob(o: LedgerJobOptions): LedgerJobRow[] {
  const asOfDay = Math.floor(o.now / DAY) * DAY;
  const out: LedgerJobRow[] = [];
  for (const v of o.signals.versions()) {
    const sig = o.ledger.closedTradeSignalTimes(v.id);
    const closed = o.ledger.closedTradeIds(v.id).map((id) => o.store.trade(id)).flatMap((t) => {
      const r = t ? reportTrade(t, sig.get(t.id) ?? 0) : null;
      return t && r ? [{ venue: t.venue, r }] : [];
    });
    if (!closed.length) continue;
    const fam = o.families.find((f) => f.version === v.id);
    const ref = o.reference?.(v.id);
    // V[SR] across trials: the backtest daily Sharpes of the family's versions that have one, this version's included
    const trialSharpes = o.reference ? o.signals.versions().filter((x) => x.familyId === v.familyId)
      .map((x) => (x.id === v.id ? ref : o.reference!(x.id))?.sharpeDaily).filter((x): x is number => typeof x === 'number' && Number.isFinite(x)) : [];
    // every venue together (the row the kill rules act on), then one row per venue (WP-45: the gate per venue)
    const all = statsRow(o, v.id, v.familyId, ALL_VENUES, closed.map((c) => c.r), fam, ref, trialSharpes, asOfDay, o.benchmark);
    const venues = [...new Set(closed.map((c) => c.venue))].sort().map((venue) =>
      statsRow(o, v.id, v.familyId, venue, closed.filter((c) => c.venue === venue).map((c) => c.r), fam, ref, trialSharpes, asOfDay, o.benchmarkOf?.(venue) ?? o.benchmark).row);
    o.ledger.upsertStats(all.row);
    for (const row of venues) o.ledger.upsertStats(row);
    const action = killAction(v.status, all.kill.flag);
    if (action) {
      const reasons = all.kill.reasons.join('; ');
      applyKillRuleStatus(o.signals, v.id, action, reasons, o.now);
      o.log?.warn({ family: v.id, from: v.status, to: action, reasons: all.kill.reasons }, 'ledger: kill rule acted');
      o.notify?.({
        html: `<b>Kill rule: ${escapeHtml(v.id)} ${v.status} → ${action}</b>\n${escapeHtml(reasons)}\n${ACTION_WORDS[action]}`,
        severity: 'high', key: `family_status:${v.id}:${action}`, audience: 'owner',
      });
    }
    out.push({ familyVersionId: v.id, status: v.status, row: all.row, report: all.report, kill: all.kill, action, venues });
  }
  o.log?.info({ families: out.length, asOfDay }, 'ledger job');
  return out;
}

/** The statistics, gate and kill rules of one family version on a set of its closed trades. */
function statsRow(
  o: LedgerJobOptions, versionId: string, familyId: string, venue: string, trades: ReportTrade[], fam: SignalFamily<unknown> | undefined,
  ref: BacktestReference | undefined, trialSharpes: number[], asOfDay: number, benchmark: InstrumentId,
): { row: FamilyStatsRow; report: FamilyReport; kill: KillResult } {
  const tpl = fam?.exitTemplate;
  const from = Math.floor(Math.min(...trades.map((t) => t.openedAt)) / DAY) * DAY;
  const report = familyReport({
    trades, market: o.market, from, to: o.now, riskPct: o.riskPct, nTrials: o.signals.nTrials(familyId), benchmark,
    bootstrap: { resamples: o.bootstrapResamples ?? 2000, seed: 1 }, keepReturns: true, trialSharpes: { sharpes: trialSharpes, includeOwn: false },
    // the placebo simulator replays families with an ATR stop and no targets on their own timeframe; the desk's cards
    // round the stop to the tick (buildDraft), so the simulator does too
    ...(fam && tpl && typeof tpl.stop === 'object' && !tpl.targets.length ? { placebo: { template: { stopAtrMult: tpl.stop.atrMult, trailAtrMult: tpl.trail?.atrMult ?? null, atrKey: tpl.atrKey ?? 'atr14', roundStop: true, ...(tpl.maxHoldBars ? { maxHoldBars: tpl.maxHoldBars } : {}) }, analysisVersion: fam.analysisVersion, tf: fam.timeframes[0]!, repeats: o.placeboRepeats ?? 200, seed: 1 } } : {}),
  });
  const sorted = [...trades].sort((a, b) => a.closedAt - b.closedAt);
  const dailyRet = report.daily.returns ?? [];
  const shortfallR = trades.map((t) => t.shortfallR).filter((x): x is number => x !== undefined && Number.isFinite(x));
  const kill = killRules({ netR: sorted.map((t) => t.netR), dailyRet, ciHigh: report.ci.hi, shortfallR, ...(ref ? { reference: ref } : {}) });
  const row: FamilyStatsRow = {
    familyVersionId: versionId, venue, asOfDay, n: report.describe.n, meanR: report.describe.mean, medianR: report.describe.median,
    trimmedMeanR: report.describe.trimmedMean10, winRate: report.describe.winRate, ciLow: report.ci.lo, ciHigh: report.ci.hi,
    placeboPctile: report.placebo?.percentile ?? null, betaAlphaAnn: report.alpha?.alphaAnnual ?? null, betaAlphaT: report.alpha?.tAlpha ?? null,
    dsr: report.dsr.dsr, meanR2xCost: report.costs2x.describe.mean, sharpeLive: report.daily.sharpe, gatePass: report.gate.pass, killFlag: kill.flag,
    detail: { gate: report.gate, kill, nTrials: report.dsr.nTrials, dsrVariance: { source: report.dsr.varianceSource, trialSharpes: report.dsr.trialSharpes, trialVariance: report.dsr.trialVariance }, days: report.daily.days, reference: ref ? { sharpeDaily: ref.sharpeDaily, trades: ref.tradeR.length, grossEdgeR: ref.grossEdgeR ?? null, source: ref.source } : null },
  };
  return { row, report, kill };
}

/**
 * Owner status changes from the API or chat. Moving a family to live_half or live needs the promotion gate to have
 * passed in this database's latest stats row (F1: only the gate can make a family live).
 */
export function ownerStatusChange(signals: SignalRepo, ledger: LedgerRepo, version: string, to: FamilyStatus, reason: string, now: number): void {
  if (to === 'live_half' || to === 'live') {
    const s = ledger.latest(version)[0];
    if (!s?.gatePass) throw new AppError('GATE_FAILED', `${version} has not passed the promotion gate${s ? ` (stats of ${new Date(s.asOfDay).toISOString().slice(0, 10)})` : ' (no stats yet)'}`);
  }
  changeFamilyStatus(signals, version, to, 'owner', reason, now);
}

const r2 = (x: number | null) => (x === null ? 'n/a' : `${x >= 0 ? '+' : ''}${x.toFixed(2)}`);

/** /scorecard: one block per family version that has stats, in plain words. */
export function scorecardHtml(ledger: LedgerRepo, signals: SignalRepo): string {
  const rows = ledger.latest();
  if (!rows.length) return 'No closed trades yet, so no scorecard.';
  const status = new Map(signals.versions().map((v) => [v.id, v.status]));
  const perVenue = ledger.latestByVenue().filter((r) => r.venue !== ALL_VENUES);
  return rows.map((s) => {
    const gate = (s.detail.gate as FamilyReport['gate'] | undefined)?.checks ?? [];
    const passed = gate.filter((c) => c.pass).length;
    const failed = gate.filter((c) => !c.pass).map((c) => c.name).join(', ');
    const kill = s.detail.kill as KillResult | undefined;
    return [
      `<b>${escapeHtml(s.familyVersionId)}</b> · ${status.get(s.familyVersionId) ?? '?'} · ${s.n} trades`,
      `Average ${r2(s.meanR)} R per trade (95% range ${r2(s.ciLow)} to ${r2(s.ciHigh)}), win rate ${s.winRate === null ? 'n/a' : `${Math.round(s.winRate * 100)}%`}, at 2× costs ${r2(s.meanR2xCost)} R`,
      `Gate: ${s.gatePass ? '<b>PASS</b>' : 'not passed'} (${passed}/${gate.length} checks${failed ? `; failing: ${failed}` : ''})`,
      kill?.flag ? `<b>Warning:</b> ${kill.flag} (${escapeHtml(kill.reasons.join('; '))})` : 'No kill rule tripped.',
      // WP-45: a family goes live on a venue only when the gate passes on that venue's trades
      ...perVenue.filter((v) => v.familyVersionId === s.familyVersionId).map((v) =>
        `On ${escapeHtml(v.venue)}: ${v.n} trades, average ${r2(v.meanR)} R, gate ${v.gatePass ? '<b>PASS</b>' : 'not passed'}`),
    ].join('\n');
  }).join('\n\n');
}

/** Every family version with its status, trials, latest stats row and the rows per venue (the Ledger screen and /api/ledger/families). */
export function ledgerFamilies(signals: SignalRepo, ledger: LedgerRepo) {
  const stats = new Map(ledger.latest().map((s) => [s.familyVersionId, s]));
  const byVenue = ledger.latestByVenue().filter((r) => r.venue !== ALL_VENUES);
  return signals.versions().map((v) => ({
    version: v.id, family: v.familyId, status: v.status, universe: v.universe, analysisVersion: v.analysisVersion,
    nTrials: signals.nTrials(v.familyId), statusChangedAt: v.statusChangedAt, stats: stats.get(v.id) ?? null,
    // WP-45: the same statistics and gate on each venue's trades alone
    venues: byVenue.filter((r) => r.familyVersionId === v.id),
  }));
}
