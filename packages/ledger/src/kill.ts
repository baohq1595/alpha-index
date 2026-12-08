// Kill rules for a family's live (or paper) trades (design F1): checked daily by the ledger job.
// - upper 95% CI of mean net R below 0 → kill;
// - daily Sharpe below 0.25× the backtest's → kill; below 0.5× → half size;
// - drawdown (cumulative net R) beyond the 95th percentile of drawdowns of reshuffled backtest trades → pause;
// - median implementation shortfall above 50% of the backtest's gross edge → pause.
// The Sharpe rules wait for MIN_SHARPE_DAYS of daily returns, the drawdown and shortfall rules for MIN_DD_TRADES and
// MIN_IS_TRADES trades, so a handful of early trades cannot trip them on noise alone.
//
// Implementation shortfall (Perold): what executing cost against the decision prices, per trade in R. The decision
// price of each fill is the mid when the order was decided (the broker's slippage is fill vs that mid; gross PnL is
// measured mid to mid), so shortfall = (fees in and out + slippage in and out) / risk + the journal's delay cost (the
// move while the owner's tap was pending). Funding is a holding cost the backtest charges the same way, not execution.
// Gross edge = the backtest's mean gross R per trade (before every cost). The rule pauses a family whose live execution
// eats more than half of the edge the backtest found: the same bar as the promotion gate's 2× cost check (mean net R
// > 0 at 2× costs holds exactly when costs are under half the gross edge), applied to the median live trade.
import { median, percentileSorted, rng, sharpe } from './stats.ts';

export const MIN_SHARPE_DAYS = 30;
export const MIN_DD_TRADES = 10;
export const MIN_IS_TRADES = 10;
/** the design's "median implementation shortfall > 50% of gross edge" */
export const IS_EDGE_SHARE = 0.5;

export type KillFlag = 'kill' | 'pause' | 'half';

export interface KillInput {
  /** net R of the trades being judged, oldest first */
  netR: readonly number[];
  /** their daily returns (the family's mark-to-market series) */
  dailyRet: readonly number[];
  /** upper bound of the bootstrap 95% CI of mean net R */
  ciHigh: number;
  /** implementation shortfall of the same trades, in R (fees + slippage + delay cost), any order */
  shortfallR?: readonly number[];
  /** the latest backtest of the same version: its daily Sharpe, its trades' net R and its mean gross R per trade */
  reference?: { sharpeDaily: number; tradeR: readonly number[]; grossEdgeR?: number };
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
  /** median implementation shortfall in R, and the limit it is held to (IS_EDGE_SHARE × the backtest's gross edge) */
  shortfallMedianR: number | null;
  shortfallLimitR: number | null;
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
  let shortfallMedianR: number | null = null;
  let shortfallLimitR: number | null = null;
  const edge = i.reference?.grossEdgeR;
  if (i.shortfallR && i.shortfallR.length >= MIN_IS_TRADES && edge !== undefined && edge > 0) {
    shortfallMedianR = median(i.shortfallR);
    shortfallLimitR = IS_EDGE_SHARE * edge;
    if (shortfallMedianR > shortfallLimitR) {
      flags.add('pause');
      reasons.push(`median implementation shortfall ${shortfallMedianR.toFixed(3)} R is over ${IS_EDGE_SHARE * 100}% of the backtest's gross edge ${edge.toFixed(3)} R`);
    }
  }
  const flag: KillFlag | null = flags.has('kill') ? 'kill' : flags.has('pause') ? 'pause' : flags.has('half') ? 'half' : null;
  return { flag, reasons, sharpeRatio, drawdownR, drawdownP95, shortfallMedianR, shortfallLimitR };
}
