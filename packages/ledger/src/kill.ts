// Kill rules for a family's live (or paper) trades (design F1): checked daily by the ledger job.
// - upper 95% CI of mean net R below 0 → kill;
// - daily Sharpe below 0.25× the backtest's → kill; below 0.5× → half size;
// - drawdown (cumulative net R) beyond the 95th percentile of drawdowns of reshuffled backtest trades → pause.
// The Sharpe rules wait for MIN_SHARPE_DAYS of daily returns and the drawdown rule for MIN_DD_TRADES trades, so a
// handful of early trades cannot trip them on noise alone.
import { percentileSorted, rng, sharpe } from './stats.ts';

export const MIN_SHARPE_DAYS = 30;
export const MIN_DD_TRADES = 10;

export type KillFlag = 'kill' | 'pause' | 'half';

export interface KillInput {
  /** net R of the trades being judged, oldest first */
  netR: readonly number[];
  /** their daily returns (the family's mark-to-market series) */
  dailyRet: readonly number[];
  /** upper bound of the bootstrap 95% CI of mean net R */
  ciHigh: number;
  /** the latest backtest of the same version: its daily Sharpe and its trades' net R */
  reference?: { sharpeDaily: number; tradeR: readonly number[] };
  repeats?: number;
  seed?: number;
}

export interface KillResult {
  flag: KillFlag | null;
  reasons: string[];
  /** live daily Sharpe ÷ backtest daily Sharpe, when both exist */
  sharpeRatio: number | null;
  /** worst peak-to-trough fall of cumulative net R */
  drawdownR: number;
  /** 95th percentile of that drawdown over reshuffled backtest trades of the same count */
  drawdownP95: number | null;
}

/** worst peak-to-trough fall of the running sum, in R (≥ 0) */
export function maxDrawdown(r: readonly number[]): number {
  let cum = 0;
  let peak = 0;
  let worst = 0;
  for (const x of r) {
    cum += x;
    peak = Math.max(peak, cum);
    worst = Math.max(worst, peak - cum);
  }
  return worst;
}

/** 95th percentile of max drawdown over `repeats` sequences of n trades drawn with replacement from `pool` */
export function reshuffledDrawdownP95(pool: readonly number[], n: number, repeats = 1000, seed = 1): number {
  const next = rng(seed);
  const dd: number[] = [];
  for (let k = 0; k < repeats; k++) {
    const seq = Array.from({ length: n }, () => pool[Math.floor(next() * pool.length)]!);
    dd.push(maxDrawdown(seq));
  }
  return percentileSorted(dd.sort((a, b) => a - b), 95);
}

export function killRules(i: KillInput): KillResult {
  const reasons: string[] = [];
  const flags = new Set<KillFlag>();
  if (Number.isFinite(i.ciHigh) && i.ciHigh < 0) {
    flags.add('kill');
    reasons.push(`upper 95% CI of mean net R is ${i.ciHigh.toFixed(3)} < 0`);
  }
  let sharpeRatio: number | null = null;
  if (i.reference && i.reference.sharpeDaily > 0 && i.dailyRet.length >= MIN_SHARPE_DAYS) {
    const live = sharpe(i.dailyRet);
    if (Number.isFinite(live)) {
      sharpeRatio = live / i.reference.sharpeDaily;
      if (sharpeRatio < 0.25) { flags.add('kill'); reasons.push(`daily Sharpe ${live.toFixed(3)} is ${sharpeRatio.toFixed(2)}× the backtest's (< 0.25×)`); }
      else if (sharpeRatio < 0.5) { flags.add('half'); reasons.push(`daily Sharpe ${live.toFixed(3)} is ${sharpeRatio.toFixed(2)}× the backtest's (< 0.5×): half size`); }
    }
  }
  const drawdownR = maxDrawdown(i.netR);
  let drawdownP95: number | null = null;
  if (i.reference && i.reference.tradeR.length && i.netR.length >= MIN_DD_TRADES) {
    drawdownP95 = reshuffledDrawdownP95(i.reference.tradeR, i.netR.length, i.repeats ?? 1000, i.seed ?? 1);
    if (drawdownR > drawdownP95) { flags.add('pause'); reasons.push(`drawdown ${drawdownR.toFixed(2)} R is beyond the backtest's 95th percentile ${drawdownP95.toFixed(2)} R`); }
  }
  const flag: KillFlag | null = flags.has('kill') ? 'kill' : flags.has('pause') ? 'pause' : flags.has('half') ? 'half' : null;
  return { flag, reasons, sharpeRatio, drawdownR, drawdownP95 };
}
