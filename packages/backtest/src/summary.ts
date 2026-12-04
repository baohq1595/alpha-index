// Plain summary of a backtest run, in R. The ledger statistics (bootstrap CI, placebo, DSR, beta alpha) are WP-18.
import type { BacktestResult, BacktestTrade } from './runner.ts';

export interface Summary {
  trades: number;
  longs: number;
  shorts: number;
  winRate: number;
  avgNetR: number;
  sumNetR: number;
  sumGrossR: number;
  /** total with every adverse cost doubled */
  sumNetR2x: number;
  avgCostR: { fees: number; slippage: number; funding: number; total: number };
  /** worst peak-to-trough of the cumulative net R, trades in exit order */
  maxDrawdownR: number;
  avgHoldDays: number;
  exitReasons: Record<string, number>;
  byYear: Array<{ year: number; trades: number; sumNetR: number; sumNetR2x: number }>;
  equityStart: number;
  equityEnd: number;
  signals: number;
  skipped: Record<string, number>;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

export function summarize(r: BacktestResult): Summary {
  const t = r.trades;
  const byExit = [...t].sort((a, b) => a.closedAt - b.closedAt);
  let cum = 0;
  let peak = 0;
  let dd = 0;
  for (const x of byExit) {
    cum += x.netR;
    peak = Math.max(peak, cum);
    dd = Math.min(dd, cum - peak);
  }
  const years = new Map<number, BacktestTrade[]>();
  for (const x of byExit) {
    const y = new Date(x.closedAt).getUTCFullYear();
    years.set(y, [...(years.get(y) ?? []), x]);
  }
  const exitReasons: Record<string, number> = {};
  for (const x of t) exitReasons[x.exitReason] = (exitReasons[x.exitReason] ?? 0) + 1;
  const sum = (xs: BacktestTrade[], k: 'netR' | 'grossR' | 'netR2x') => round(xs.reduce((a, x) => a + x[k], 0), 2);
  return {
    trades: t.length,
    longs: t.filter((x) => x.side === 'long').length,
    shorts: t.filter((x) => x.side === 'short').length,
    winRate: round(t.length ? t.filter((x) => x.netR > 0).length / t.length : 0),
    avgNetR: round(mean(t.map((x) => x.netR))),
    sumNetR: sum(t, 'netR'),
    sumGrossR: sum(t, 'grossR'),
    sumNetR2x: sum(t, 'netR2x'),
    avgCostR: {
      fees: round(mean(t.map((x) => x.costR.fees))), slippage: round(mean(t.map((x) => x.costR.slippage))),
      funding: round(mean(t.map((x) => x.costR.funding))), total: round(mean(t.map((x) => x.costR.total))),
    },
    maxDrawdownR: round(dd, 2),
    avgHoldDays: round(mean(t.map((x) => (x.closedAt - x.openedAt) / 86_400_000)), 1),
    exitReasons,
    byYear: [...years].sort((a, b) => a[0] - b[0]).map(([year, xs]) => ({ year, trades: xs.length, sumNetR: sum(xs, 'netR'), sumNetR2x: sum(xs, 'netR2x') })),
    equityStart: r.equityStart,
    equityEnd: round(r.equityEnd, 2),
    signals: r.signals,
    skipped: r.skipped,
  };
}
