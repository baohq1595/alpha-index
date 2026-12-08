// Family statistics on net R (design: Ledger → Statistics per family). Pure functions on plain numbers.
import cdf from '@stdlib/stats-base-dists-normal-cdf';
import quantile from '@stdlib/stats-base-dists-normal-quantile';

/** standard normal Φ and Φ⁻¹ */
export const phi = (x: number): number => cdf(x, 0, 1);
export const phiInv = (p: number): number => quantile(p, 0, 1);

export const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: readonly number[]): number => (xs.length ? sum(xs) / xs.length : NaN);

export function median(xs: readonly number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** mean after dropping floor(n × cut) values from each end (scipy.stats.trim_mean) */
export function trimmedMean(xs: readonly number[], cut = 0.1): number {
  const s = [...xs].sort((a, b) => a - b);
  const k = Math.floor(s.length * cut);
  return mean(s.slice(k, s.length - k));
}

/** sample standard deviation (n − 1) */
export function stdev(xs: readonly number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

/** population moments: skew γ₃ and kurtosis γ₄ (not excess: a normal has 3), as the DSR paper uses them */
export function moments(xs: readonly number[]): { skew: number; kurtosis: number } {
  const m = mean(xs);
  const n = xs.length;
  const m2 = xs.reduce((a, x) => a + (x - m) ** 2, 0) / n;
  const m3 = xs.reduce((a, x) => a + (x - m) ** 3, 0) / n;
  const m4 = xs.reduce((a, x) => a + (x - m) ** 4, 0) / n;
  return { skew: m3 / m2 ** 1.5, kurtosis: m4 / m2 ** 2 };
}

/** share of the total net R that the best 5% of trades (at least one) made; null when the total is not positive */
export function topShare(xs: readonly number[], top = 0.05): number | null {
  const total = sum(xs);
  if (!xs.length || total <= 0) return null;
  const k = Math.max(1, Math.ceil(xs.length * top));
  return sum([...xs].sort((a, b) => b - a).slice(0, k)) / total;
}

export interface Describe {
  n: number;
  mean: number;
  median: number;
  trimmedMean10: number;
  stdev: number;
  winRate: number;
  /** share of the total net R from the top 5% of trades; null when the total is not positive */
  top5Share: number | null;
}

export function describe(netR: readonly number[]): Describe {
  return {
    n: netR.length, mean: mean(netR), median: median(netR), trimmedMean10: trimmedMean(netR, 0.1), stdev: stdev(netR),
    winRate: netR.length ? netR.filter((x) => x > 0).length / netR.length : NaN, top5Share: topShare(netR),
  };
}

/** mulberry32: a small seeded generator, so every bootstrap and placebo run is reproducible */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** linear-interpolated percentile of sorted values (numpy's default), p in [0, 100] */
export function percentileSorted(s: readonly number[], p: number): number {
  if (!s.length) return NaN;
  const h = (s.length - 1) * (p / 100);
  const lo = Math.floor(h);
  return s[lo]! + (h - lo) * ((s[Math.min(lo + 1, s.length - 1)] ?? s[lo]!) - s[lo]!);
}

/** where `x` falls among `xs`, 0–100: the share below it, ties counted half */
export function percentileOf(x: number, xs: readonly number[]): number {
  if (!xs.length) return NaN;
  let below = 0;
  let ties = 0;
  for (const v of xs) {
    if (v < x) below++;
    else if (v === x) ties++;
  }
  return (100 * (below + ties / 2)) / xs.length;
}

export interface BootstrapCi {
  lo: number;
  hi: number;
  resamples: number;
  /** number of blocks (calendar days with at least one trade) */
  blocks: number;
}

/**
 * 95% CI of mean net R by block bootstrap on calendar days: trades are grouped by the UTC day they opened, whole days
 * are drawn with replacement (as many as there are), and each resample's mean is the pooled mean of the trades in
 * the drawn days. Trades opened together (a market-wide breakout) stay together, so their correlation is kept.
 */
export function blockBootstrapCi(
  trades: ReadonlyArray<{ day: number; r: number }>,
  o: { resamples?: number; seed?: number; level?: number } = {},
): BootstrapCi {
  const resamples = o.resamples ?? 10_000;
  const level = o.level ?? 0.95;
  const byDay = new Map<number, { s: number; n: number }>();
  for (const t of trades) {
    const b = byDay.get(t.day) ?? { s: 0, n: 0 };
    b.s += t.r;
    b.n += 1;
    byDay.set(t.day, b);
  }
  const blocks = [...byDay.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  const k = blocks.length;
  if (!k) return { lo: NaN, hi: NaN, resamples, blocks: 0 };
  const next = rng(o.seed ?? 1);
  const means = new Float64Array(resamples);
  for (let i = 0; i < resamples; i++) {
    let s = 0;
    let n = 0;
    for (let j = 0; j < k; j++) {
      const b = blocks[Math.floor(next() * k)]!;
      s += b.s;
      n += b.n;
    }
    means[i] = s / n;
  }
  means.sort();
  const tail = ((1 - level) / 2) * 100;
  return { lo: percentileSorted(means as unknown as number[], tail), hi: percentileSorted(means as unknown as number[], 100 - tail), resamples, blocks: k };
}

/** Sharpe ratio per period: mean over sample standard deviation, not annualised */
export const sharpe = (returns: readonly number[]): number => mean(returns) / stdev(returns);

/** the denominator term of the PSR/DSR: the variance of the SR estimate × (T − 1) for non-normal returns */
const srVarianceTerm = (sr: number, skew: number, kurtosis: number) => 1 - skew * sr + ((kurtosis - 1) / 4) * sr * sr;

const EULER_GAMMA = 0.5772156649015329;

/**
 * Expected maximum Sharpe among N independent trials with zero true Sharpe (Bailey & López de Prado 2014, eq. 4):
 * SR₀ = √V · ((1 − γ) Φ⁻¹(1 − 1/N) + γ Φ⁻¹(1 − 1/(N e))). With one trial there is nothing to deflate: SR₀ = 0.
 */
export function expectedMaxSharpe(nTrials: number, varianceOfTrialSharpes: number): number {
  if (nTrials <= 1) return 0;
  return Math.sqrt(varianceOfTrialSharpes) * ((1 - EULER_GAMMA) * phiInv(1 - 1 / nTrials) + EULER_GAMMA * phiInv(1 - 1 / (nTrials * Math.E)));
}

export interface DsrInput {
  /** observed Sharpe ratio, per period (daily) */
  sr: number;
  /** number of returns */
  T: number;
  skew: number;
  /** not excess: a normal has 3 */
  kurtosis: number;
  nTrials: number;
  /** variance of the Sharpe ratios across the trials, per period; floored at (and, when unknown, replaced by) the estimator's own variance */
  varianceOfTrialSharpes?: number;
}

export interface Dsr {
  dsr: number;
  sr0: number;
  /** the variance of trial Sharpes used, and where it came from */
  variance: number;
  varianceSource: 'trials' | 'estimator';
  /** the across-trial variance that was offered (null: none), even when the estimator floor was used instead */
  trialVariance: number | null;
}

/**
 * Deflated Sharpe Ratio (Bailey & López de Prado 2014): the probability that the true Sharpe beats the best of N
 * zero-skill trials, after skew and fat tails. DSR = Φ((SR − SR₀)√(T − 1) / √(1 − γ₃SR + (γ₄ − 1)/4 SR²)).
 * V is the variance of the Sharpes across the trials (`varianceOfTrialSharpes`, from trialSharpeVariance) floored at
 * the estimator variance of SR itself, (1 − γ₃SR + (γ₄ − 1)/4 SR²)/(T − 1): the spread pure noise would give a trial
 * of this length. Without the trials' Sharpes (one version so far) the floor is all there is.
 *
 * Why the floor (the design is silent): n_trials counts every variant tried, most of which have no stored Sharpe, while
 * the observed versions are few and often near copies (trend@1.1.0 adds a gate to trend@1.0.0 and shares most trades).
 * Two near-identical Sharpes give a variance near zero, SR₀ near zero, and a DSR higher than with no trial data at all.
 * The floor keeps the deflation at least as strict as before; a wider spread across trials deflates more.
 */
export function deflatedSharpe(i: DsrInput): Dsr {
  const term = srVarianceTerm(i.sr, i.skew, i.kurtosis);
  const estimator = term / (i.T - 1);
  const trial = i.varianceOfTrialSharpes;
  const fromTrials = trial !== undefined && Number.isFinite(trial) && trial >= estimator;
  const variance = fromTrials ? trial : estimator;
  const sr0 = expectedMaxSharpe(i.nTrials, variance);
  return {
    dsr: phi(((i.sr - sr0) * Math.sqrt(i.T - 1)) / Math.sqrt(term)), sr0, variance, varianceSource: fromTrials ? 'trials' : 'estimator',
    trialVariance: trial !== undefined && Number.isFinite(trial) ? trial : null,
  };
}

/** V[SR] across trials: the sample variance (n − 1) of the trials' daily Sharpes; undefined with fewer than two */
export function trialSharpeVariance(sharpes: readonly number[]): number | undefined {
  const xs = sharpes.filter(Number.isFinite);
  if (xs.length < 2) return undefined;
  return stdev(xs) ** 2;
}

export interface Alpha {
  /** intercept per period, and annualised (× periodsPerYear) */
  alpha: number;
  alphaAnnual: number;
  beta: number;
  /** Newey–West (Bartlett) standard error and t-stat of the intercept */
  seAlpha: number;
  tAlpha: number;
  tBeta: number;
  lags: number;
  n: number;
}

/**
 * Beta-adjusted alpha: OLS of family returns y on benchmark returns x, intercept annualised, with Newey–West HAC
 * standard errors (Bartlett weights, lag floor(4 (T/100)^(2/9)) by default, small-sample factor T/(T − 2)) — the same
 * numbers as statsmodels OLS(...).fit(cov_type='HAC', cov_kwds={'maxlags': L, 'use_correction': True}).
 */
export function betaAlpha(y: readonly number[], x: readonly number[], o: { periodsPerYear?: number; lags?: number } = {}): Alpha {
  const n = y.length;
  if (n !== x.length) throw new Error(`betaAlpha: ${n} returns vs ${x.length} benchmark returns`);
  if (n < 3) throw new Error('betaAlpha: need at least 3 returns');
  const lags = o.lags ?? Math.floor(4 * (n / 100) ** (2 / 9));
  const mx = mean(x);
  const my = mean(y);
  let sxx = 0;
  let sxy = 0;
  for (let t = 0; t < n; t++) {
    sxx += (x[t]! - mx) ** 2;
    sxy += (x[t]! - mx) * (y[t]! - my);
  }
  const beta = sxy / sxx;
  const alpha = my - beta * mx;
  const e = y.map((v, t) => v - alpha - beta * x[t]!);
  // (X'X)⁻¹ for X = [1, x]
  const sx = sum(x);
  const sx2 = x.reduce((a, v) => a + v * v, 0);
  const det = n * sx2 - sx * sx;
  const inv = [[sx2 / det, -sx / det], [-sx / det, n / det]] as const;
  // S = Σ_l w_l Σ_t e_t e_{t−l} (z_t z_{t−l}' + z_{t−l} z_t'), z_t = [1, x_t]; l = 0 counted once
  const S = [[0, 0], [0, 0]];
  for (let l = 0; l <= lags; l++) {
    const w = l === 0 ? 1 : 1 - l / (lags + 1);
    for (let t = l; t < n; t++) {
      const k = w * e[t]! * e[t - l]!;
      const a = [1, x[t]!];
      const b = [1, x[t - l]!];
      for (let i = 0; i < 2; i++) {
        for (let j = 0; j < 2; j++) S[i]![j]! += l === 0 ? k * a[i]! * b[j]! : k * (a[i]! * b[j]! + b[i]! * a[j]!);
      }
    }
  }
  const scale = n / (n - 2);
  const V = [[0, 0], [0, 0]];
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      let v = 0;
      for (let p = 0; p < 2; p++) for (let q = 0; q < 2; q++) v += inv[i]![p]! * S[p]![q]! * inv[q]![j]!;
      V[i]![j] = v * scale;
    }
  }
  const seAlpha = Math.sqrt(V[0]![0]!);
  const ppy = o.periodsPerYear ?? 365;
  return { alpha, alphaAnnual: alpha * ppy, beta, seAlpha, tAlpha: alpha / seAlpha, tBeta: beta / Math.sqrt(V[1]![1]!), lags, n };
}

export interface GateInput {
  n: number;
  meanNetR: number;
  sdNetR: number;
  ciLow: number;
  placeboPercentile: number | null;
  alphaAnnual: number | null;
  dsr: number | null;
  meanNetR2x: number;
}

export interface GateCheck {
  name: 'ci_low' | 'placebo' | 'alpha' | 'dsr' | 'costs_2x' | 'sample_size';
  value: number | null;
  threshold: number;
  pass: boolean;
}

/** the promotion gate (design: Family lifecycle): every check must hold; a missing statistic fails its check */
export function promotionGate(g: GateInput): { pass: boolean; checks: GateCheck[]; nRequired: number } {
  const nRequired = g.meanNetR > 0 ? Math.max(100, Math.ceil(((2 * g.sdNetR) / g.meanNetR) ** 2)) : Infinity;
  const ok = (v: number | null, f: (v: number) => boolean) => v !== null && Number.isFinite(v) && f(v);
  const checks: GateCheck[] = [
    { name: 'ci_low', value: g.ciLow, threshold: 0, pass: ok(g.ciLow, (v) => v > 0) },
    { name: 'placebo', value: g.placeboPercentile, threshold: 95, pass: ok(g.placeboPercentile, (v) => v >= 95) },
    { name: 'alpha', value: g.alphaAnnual, threshold: 0, pass: ok(g.alphaAnnual, (v) => v > 0) },
    { name: 'dsr', value: g.dsr, threshold: 0.95, pass: ok(g.dsr, (v) => v >= 0.95) },
    { name: 'costs_2x', value: g.meanNetR2x, threshold: 0, pass: ok(g.meanNetR2x, (v) => v > 0) },
    { name: 'sample_size', value: g.n, threshold: nRequired, pass: g.n >= nRequired },
  ];
  return { pass: checks.every((c) => c.pass), checks, nRequired };
}
