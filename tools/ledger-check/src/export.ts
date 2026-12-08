// The TypeScript ledger's statistics for every family version in a trading DB, as flat named numbers: the side of the
// WP-19 check that the Python sidecar (tools/ledger-sidecar) recomputes and compares. Read-only on both DBs.
//
// Settings both sides resolve from the DB with the same rules (the export prints them, the check compares them):
//   window: --from (UTC day) else the version's registration time (a backtest registers at its window start);
//           --to (exclusive day, as in `pnpm backtest`) else the end of the UTC day of the last exit (an exit a minute
//           or less after midnight belongs to the day before, as in dailySeries)
//   n_trials: --n-trials else families.n_trials of the same DB (at least 1); benchmark: <venue>:BTCUSDT
//   placebo: the version's exitTemplate on its first timeframe, taker fee from fee_schedule at the window start, slippage 2 + backtest extra bps
//   trial_sharpes: --trial-sharpes (comma-separated daily Sharpes of the family's other versions) else none; the
//           version's own daily Sharpe is added, and V[SR] across them (floored at the estimator's) feeds the DSR
import type { InstrumentId, Tf, VenueId } from '@alpha/core';
import { MarketRepo, openDbReadOnly, TradingRepo } from '@alpha/db';
import { backtestExtraBps, type Universe } from '@alpha/broker';
import { DAY, familyReport, ledgerTrades, ledgerVersions, type FamilyReport, type LedgerVersion } from '@alpha/ledger';

export interface ExportOptions {
  tradingDb: string;
  marketDb: string;
  /** one version id; default every version with closed trades */
  family?: string;
  from?: string;
  to?: string;
  riskPct?: number;
  nTrials?: number;
  /** placebo repeats (0 skips it) and bootstrap resamples */
  placebo?: number;
  bootstrap?: number;
  seed?: number;
  /** daily Sharpes of the family's other versions, comma-separated (the setting is compared as this string) */
  trialSharpes?: string;
}

export type Value = number | boolean | string | null;

export interface VersionExport {
  version: string;
  settings: Record<string, Value>;
  stats: Record<string, Value>;
}

export interface LedgerExport {
  side: 'ts';
  versions: VersionExport[];
}

const day = (s: string) => Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s);
/** non-finite numbers (NaN, Infinity) export as null, as JSON would */
const num = (x: number | null | undefined): number | null => (x === null || x === undefined || !Number.isFinite(x) ? null : x);

export function exportLedger(o: ExportOptions): LedgerExport {
  const tdb = openDbReadOnly(o.tradingDb, 'trading');
  const mdb = openDbReadOnly(o.marketDb, 'market');
  try {
    const market = new MarketRepo(mdb);
    const fees = new TradingRepo(tdb);
    const versions = ledgerVersions(tdb).filter((v) => !o.family || v.id === o.family);
    if (o.family && !versions.length) throw new Error(`no closed trades for ${o.family} in ${o.tradingDb}`);
    return {
      side: 'ts',
      versions: versions.map((v) => {
        const settings = resolveSettings(v, o, fees);
        const trades = ledgerTrades(tdb, v.id);
        const tpl = v.definition.exitTemplate as { stop?: unknown; targets?: unknown[]; trail?: { atrMult: number }; atrKey?: string; maxHoldBars?: number } | undefined;
        // the simulator replays an ATR stop with no targets (as pnpm backtest and the ledger job)
        const stop = tpl && typeof tpl.stop === 'object' && !tpl.targets?.length ? (tpl.stop as { atrMult: number }) : undefined;
        const report = familyReport({
          trades, market, from: settings.from as number, to: settings.to as number, riskPct: settings.risk_pct as number,
          nTrials: settings.n_trials as number, benchmark: settings.benchmark as InstrumentId,
          bootstrap: { resamples: settings.bootstrap as number, seed: settings.seed as number },
          trialSharpes: { sharpes: parseSharpes(settings.trial_sharpes as string), includeOwn: true },
          ...(stop && v.analysisVersion && (settings.placebo as number) > 0
            ? {
              placebo: {
                template: { stopAtrMult: stop.atrMult, trailAtrMult: tpl!.trail?.atrMult ?? null, atrKey: tpl!.atrKey ?? 'atr14', ...(tpl!.maxHoldBars ? { maxHoldBars: tpl!.maxHoldBars } : {}) },
                analysisVersion: v.analysisVersion, repeats: settings.placebo as number, seed: settings.seed as number,
                ...(Array.isArray(v.definition.timeframes) && v.definition.timeframes[0] ? { tf: v.definition.timeframes[0] as Tf } : {}),
                feeRate: settings.fee_rate as number, slipBps: settings.slip_bps as number,
              },
            }
            : {}),
        });
        return { version: v.id, settings, stats: flatten(report) };
      }),
    };
  } finally {
    tdb.close();
    mdb.close();
  }
}

function resolveSettings(v: LedgerVersion, o: ExportOptions, fees: TradingRepo): Record<string, Value> {
  const from = o.from ? day(o.from) : v.createdAt;
  const to = o.to ? day(o.to) - 1 : (Math.floor((v.lastClosedAt - 60_000) / DAY) + 1) * DAY - 1;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) throw new Error(`bad window ${o.from ?? from} .. ${o.to ?? to}`);
  const taker = fees.feeRate(v.venue as VenueId, 'taker', from);
  return {
    from, to, risk_pct: o.riskPct ?? 0.5, n_trials: Math.max(1, o.nTrials ?? v.nTrials), benchmark: `${v.venue}:BTCUSDT`,
    fee_rate: taker ? taker.rate.toNumber() : 0.0005, slip_bps: 2 + backtestExtraBps(v.universe as Universe),
    placebo: o.placebo ?? 1000, bootstrap: o.bootstrap ?? 10_000, seed: o.seed ?? 1, trial_sharpes: (o.trialSharpes ?? '').replace(/\s+/g, ''),
  };
}

/** the --trial-sharpes list: comma-separated numbers; empty for none */
export function parseSharpes(s: string): number[] {
  if (!s) return [];
  return s.split(',').map((x) => {
    const v = Number(x);
    if (!x || !Number.isFinite(v)) throw new Error(`--trial-sharpes: '${x}' is not a number`);
    return v;
  });
}

/** every statistic of a FamilyReport under a flat snake_case name (the names the sidecar uses) */
export function flatten(r: FamilyReport): Record<string, Value> {
  const s: Record<string, Value> = {
    n: r.describe.n, mean_r: num(r.describe.mean), median_r: num(r.describe.median), trimmed_mean_r: num(r.describe.trimmedMean10),
    stdev_r: num(r.describe.stdev), win_rate: num(r.describe.winRate), top5_share: num(r.describe.top5Share),
    ci_low: num(r.ci.lo), ci_high: num(r.ci.hi), ci_blocks: r.ci.blocks,
    mean_r_2x: num(r.costs2x.describe.mean), median_r_2x: num(r.costs2x.describe.median), ci_low_2x: num(r.costs2x.ci.lo), ci_high_2x: num(r.costs2x.ci.hi),
    daily_days: r.daily.days, sharpe_daily: num(r.daily.sharpe), sharpe_annual: num(r.daily.sharpeAnnual), skew: num(r.daily.skew),
    kurtosis: num(r.daily.kurtosis), mean_return: num(r.daily.meanReturn), total_return: num(r.daily.totalReturn),
    dsr: num(r.dsr.dsr), dsr_sr0: num(r.dsr.sr0), dsr_variance: num(r.dsr.variance), dsr_n_trials: r.dsr.nTrials,
    dsr_variance_source: r.dsr.varianceSource, dsr_trial_sharpes: r.dsr.trialSharpes, dsr_trial_variance: num(r.dsr.trialVariance),
    alpha_daily: num(r.alpha?.alpha), alpha_annual: num(r.alpha?.alphaAnnual), beta: num(r.alpha?.beta), alpha_se: num(r.alpha?.seAlpha),
    alpha_t: num(r.alpha?.tAlpha), beta_t: num(r.alpha?.tBeta), alpha_lags: r.alpha?.lags ?? null,
    placebo_percentile: num(r.placebo?.percentile), placebo_mean_of_means: num(r.placebo?.meanOfMeans), placebo_drawn_per_repeat: num(r.placebo?.drawnPerRepeat),
    gate_pass: r.gate.pass, gate_n_required: num(r.gate.nRequired),
  };
  for (const c of r.gate.checks) s[`gate_${c.name}`] = c.pass;
  return s;
}
