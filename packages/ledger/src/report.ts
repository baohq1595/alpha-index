// One family's statistics and promotion-gate result from its closed trades (design: Statistics per family).
import type { InstrumentId, Tf } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { benchmarkReturns, DAY, dailySeries, type MarkedTrade } from './daily.ts';
import { runPlacebo, type PlaceboResult, type PlaceboTemplate } from './placebo.ts';
import {
  betaAlpha, blockBootstrapCi, deflatedSharpe, describe, moments, promotionGate, sharpe, trialSharpeVariance,
  type Alpha, type BootstrapCi, type Describe, type Dsr, type GateCheck,
} from './stats.ts';

export interface ReportTrade extends MarkedTrade {
  signalAt: number;
  netR2x: number;
  /** implementation shortfall in R: (fees + slippage in and out) / risk + delay cost (kill.ts); absent when unknown */
  shortfallR?: number;
}

export interface FamilyReportOptions {
  trades: readonly ReportTrade[];
  market: MarketRepo;
  from: number;
  to: number;
  riskPct: number;
  /** versions tried for this family, every variant counted (SignalRepo.nTrials); 1 when unknown */
  nTrials: number;
  /** variance of the daily Sharpes of those trials, when known (overrides `trialSharpes`) */
  varianceOfTrialSharpes?: number;
  /**
   * daily Sharpes of the family's trials that have one (each version's backtest), for V[SR] across trials. With
   * `includeOwn`, this report's own daily Sharpe is one of the trials (a backtest of a new version: the others are the
   * family's earlier versions); without, the caller's list already holds this version's trial Sharpe (the ledger job
   * judges paper trades against the versions' backtests). Fewer than two Sharpes: the estimator variance is used.
   */
  trialSharpes?: { sharpes: readonly number[]; includeOwn: boolean };
  benchmark: InstrumentId;
  /** placebo settings; omit to skip the placebo (its gate check then fails) */
  placebo?: { template: PlaceboTemplate; analysisVersion: string; tf?: Tf; pathTf?: Tf; repeats?: number; seed?: number; feeRate?: number; slipBps?: number; before?: number; after?: number };
  bootstrap?: { resamples?: number; seed?: number };
  asOf?: number;
  /** also return the daily return series itself (the kill rules need it) */
  keepReturns?: boolean;
}

export interface FamilyReport {
  describe: Describe;
  ci: BootstrapCi;
  costs2x: { describe: Describe; ci: BootstrapCi };
  daily: { days: number; sharpe: number; sharpeAnnual: number; skew: number; kurtosis: number; meanReturn: number; totalReturn: number; returns?: number[] };
  /** nTrials: N; trialSharpes: how many trial Sharpes fed V[SR] (0 when the variance was given or unknown) */
  dsr: Dsr & { nTrials: number; trialSharpes: number };
  alpha: Alpha | null;
  placebo: Omit<PlaceboResult, 'means'> | null;
  gate: { pass: boolean; checks: GateCheck[]; nRequired: number };
}

export function familyReport(o: FamilyReportOptions): FamilyReport {
  const asOf = o.asOf ?? Number.MAX_SAFE_INTEGER;
  const net = o.trades.map((t) => t.netR);
  const net2x = o.trades.map((t) => t.netR2x);
  const day = (t: ReportTrade) => Math.floor(t.openedAt / DAY);
  const bs = { resamples: o.bootstrap?.resamples ?? 10_000, seed: o.bootstrap?.seed ?? 1 };
  const d = describe(net);
  const ci = blockBootstrapCi(o.trades.map((t) => ({ day: day(t), r: t.netR })), bs);
  const ci2x = blockBootstrapCi(o.trades.map((t) => ({ day: day(t), r: t.netR2x })), bs);

  // daily closes, one query per symbol
  const closes = new Map<string, Map<number, number>>();
  const closeAt = (i: string, t: number): number | undefined => {
    let m = closes.get(i);
    if (!m) {
      m = new Map(o.market.candles(i as InstrumentId, '1d', o.from - 2 * DAY, o.to, asOf).map((c) => [c.closeTime, c.close.toNumber()]));
      closes.set(i, m);
    }
    return m.get(t);
  };
  const series = dailySeries(o.trades, closeAt, { from: o.from, to: o.to, riskPct: o.riskPct });
  const ret = series.ret;
  const sr = sharpe(ret);
  const mo = moments(ret);
  const nTrials = Math.max(1, o.nTrials);
  const trialSharpes = o.trialSharpes ? [...o.trialSharpes.sharpes, ...(o.trialSharpes.includeOwn ? [sr] : [])].filter(Number.isFinite) : [];
  const trialVar = o.varianceOfTrialSharpes ?? trialSharpeVariance(trialSharpes);
  const dsr = deflatedSharpe({ sr, T: ret.length, skew: mo.skew, kurtosis: mo.kurtosis, nTrials, ...(trialVar !== undefined ? { varianceOfTrialSharpes: trialVar } : {}) });
  const bench = benchmarkReturns(series.days, (t) => closeAt(o.benchmark, t));
  const alpha = ret.length >= 3 && bench.some((x) => x !== 0) ? betaAlpha(ret, bench, { periodsPerYear: 365 }) : null;

  let placebo: FamilyReport['placebo'] = null;
  if (o.placebo && o.trades.length) {
    const { means: _means, ...rest } = runPlacebo({
      market: o.market, trades: o.trades, template: o.placebo.template, analysisVersion: o.placebo.analysisVersion,
      from: o.from, to: o.to, asOf, repeats: o.placebo.repeats ?? 1000, seed: o.placebo.seed ?? 1,
      ...(o.placebo.feeRate !== undefined ? { feeRate: o.placebo.feeRate } : {}), ...(o.placebo.slipBps !== undefined ? { slipBps: o.placebo.slipBps } : {}),
      ...(o.placebo.before !== undefined ? { before: o.placebo.before } : {}), ...(o.placebo.after !== undefined ? { after: o.placebo.after } : {}),
      ...(o.placebo.tf ? { tf: o.placebo.tf } : {}), ...(o.placebo.pathTf ? { pathTf: o.placebo.pathTf } : {}),
    });
    placebo = rest;
  }

  const gate = promotionGate({
    n: d.n, meanNetR: d.mean, sdNetR: d.stdev, ciLow: ci.lo, placeboPercentile: placebo?.percentile ?? null,
    alphaAnnual: alpha?.alphaAnnual ?? null, dsr: dsr.dsr, meanNetR2x: describe(net2x).mean,
  });
  return {
    describe: d, ci, costs2x: { describe: describe(net2x), ci: ci2x },
    daily: {
      days: ret.length, sharpe: sr, sharpeAnnual: sr * Math.sqrt(365), skew: mo.skew, kurtosis: mo.kurtosis,
      meanReturn: ret.reduce((a, b) => a + b, 0) / ret.length, totalReturn: ret.reduce((a, b) => a * (1 + b), 1) - 1,
      ...(o.keepReturns ? { returns: ret } : {}),
    },
    dsr: { ...dsr, nTrials, trialSharpes: o.varianceOfTrialSharpes === undefined && trialVar !== undefined ? trialSharpes.length : 0 }, alpha, placebo, gate,
  };
}
