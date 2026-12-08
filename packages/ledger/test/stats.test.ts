import { readFileSync } from 'node:fs';
import { describe as group, expect, it } from 'vitest';
import {
  betaAlpha, blockBootstrapCi, deflatedSharpe, describe, expectedMaxSharpe, median, moments, percentileOf, percentileSorted,
  promotionGate, rng, sharpe, topShare, trialSharpeVariance, trimmedMean,
} from '../src/index.ts';

const REF = JSON.parse(readFileSync(new URL('./fixtures/stats-reference.json', import.meta.url), 'utf8')) as {
  x: number[]; y: number[]; lags: number; params: [number, number]; bse: [number, number]; tvalues: [number, number];
  moments: { xs: number[]; skew: number; kurtosis: number; trimMean10: number; p2_5: number };
};

group('descriptive statistics', () => {
  it('matches scipy on skew, kurtosis, trimmed mean and percentiles', () => {
    const xs = REF.moments.xs;
    const m = moments(xs);
    expect(m.skew).toBeCloseTo(REF.moments.skew, 12);
    expect(m.kurtosis).toBeCloseTo(REF.moments.kurtosis, 12);
    expect(trimmedMean(xs, 0.1)).toBeCloseTo(REF.moments.trimMean10, 12);
    expect(percentileSorted([...xs].sort((a, b) => a - b), 2.5)).toBeCloseTo(REF.moments.p2_5, 12);
  });

  it('describes a small set of trades worked by hand', () => {
    // 20 trades: ten −1 R stops, six +0.5, three +2 and one +10
    const r = [...Array(10).fill(-1), ...Array(6).fill(0.5), 2, 2, 2, 10];
    const d = describe(r);
    expect(d.n).toBe(20);
    expect(d.mean).toBeCloseTo((-10 + 3 + 6 + 10) / 20, 12); // 0.45
    expect(d.median).toBe(-0.25); // (−1 + 0.5) / 2
    expect(d.trimmedMean10).toBeCloseTo((-8 + 3 + 4) / 16, 12); // two dropped from each end: two −1, the 10 and one 2
    expect(d.winRate).toBe(0.5);
    expect(d.top5Share).toBeCloseTo(10 / 9, 12); // the one best trade made more than the whole total
    expect(topShare([-1, -2])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
  });

  it('places a value among others with ties counted half', () => {
    expect(percentileOf(5, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBe(45);
    expect(percentileOf(11, [1, 2, 3])).toBe(100);
  });
});

group('block bootstrap on calendar days', () => {
  it('is reproducible, collapses to the value when every trade is equal, and keeps a day together', () => {
    const same = Array.from({ length: 50 }, (_, i) => ({ day: i % 7, r: 0.3 }));
    const ci = blockBootstrapCi(same, { resamples: 500 });
    expect(ci.lo).toBeCloseTo(0.3, 12);
    expect(ci.hi).toBeCloseTo(0.3, 12);
    expect(ci.blocks).toBe(7);

    const next = rng(3);
    const trades = Array.from({ length: 400 }, (_, i) => ({ day: Math.floor(i / 4), r: next() * 4 - 1.5 }));
    const a = blockBootstrapCi(trades, { resamples: 2000, seed: 9 });
    expect(blockBootstrapCi(trades, { resamples: 2000, seed: 9 })).toEqual(a);
    expect(a.lo).toBeLessThan(0.5);
    expect(a.hi).toBeGreaterThan(0.5);
  });

  it('gives the textbook width for independent days: about mean ± 1.96 σ/√n', () => {
    const next = rng(11);
    // Box–Muller normals, one trade per day
    const r = Array.from({ length: 2000 }, () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()));
    const m = r.reduce((s, x) => s + x, 0) / r.length;
    const sd = Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / (r.length - 1));
    const ci = blockBootstrapCi(r.map((x, i) => ({ day: i, r: x })), { resamples: 10_000, seed: 2 });
    const half = (1.96 * sd) / Math.sqrt(r.length);
    expect(ci.lo).toBeCloseTo(m - half, 2);
    expect(ci.hi).toBeCloseTo(m + half, 2);
  });

  it('is wider when the trades of a day move together than when they are independent', () => {
    const next = rng(5);
    const dayShock = Array.from({ length: 200 }, () => next() * 2 - 1);
    const clustered = Array.from({ length: 1000 }, (_, i) => ({ day: Math.floor(i / 5), r: 0.1 + dayShock[Math.floor(i / 5)]! }));
    const spread = clustered.map((t, i) => ({ day: i, r: t.r })); // the same returns, each on its own day
    const w = (c: { lo: number; hi: number }) => c.hi - c.lo;
    expect(w(blockBootstrapCi(clustered, { resamples: 3000 }))).toBeGreaterThan(1.8 * w(blockBootstrapCi(spread, { resamples: 3000 })));
  });
});

group('deflated Sharpe ratio', () => {
  it("reproduces Bailey & López de Prado's worked example (DSR ≈ 0.9004)", () => {
    // annual SR 2.5 over 1,250 daily returns, 100 trials whose annual Sharpes have variance 0.5, skew −3, kurtosis 10
    const sr = 2.5 / Math.sqrt(250);
    const out = deflatedSharpe({ sr, T: 1250, skew: -3, kurtosis: 10, nTrials: 100, varianceOfTrialSharpes: 0.5 / 250 });
    expect(out.sr0 * Math.sqrt(250)).toBeCloseTo(1.7898, 3); // SR₀ annualised
    expect(out.dsr).toBeCloseTo(0.9004, 3);
    expect(out.varianceSource).toBe('trials');
  });

  it('V[SR] across trials: the sample variance of the trial Sharpes, floored at the estimator variance (hand-checked)', () => {
    expect(trialSharpeVariance([0.02, 0.04, 0.06])).toBeCloseTo(0.0004, 15); // (0.02² + 0 + 0.02²) / 2
    expect(trialSharpeVariance([0.05])).toBeUndefined();
    expect(trialSharpeVariance([0.05, Number.NaN])).toBeUndefined();
    // SR 0.05 a day over T = 1001 normal returns: term 1 + (3 − 1)/4 × 0.05² = 1.00125, estimator variance 0.00100125
    const base = { sr: 0.05, T: 1001, skew: 0, kurtosis: 3, nTrials: 2 };
    // trials 0.00 and 0.10: variance 0.005 > the estimator's. N = 2: Φ⁻¹(1/2) = 0, Φ⁻¹(1 − 1/(2e)) = 0.900453, so
    // SR₀ = √0.005 × 0.577216 × 0.900453 = 0.036752 and DSR = Φ((0.05 − 0.036752) √1000 / √1.00125) = 0.66227
    const wide = deflatedSharpe({ ...base, varianceOfTrialSharpes: trialSharpeVariance([0, 0.1]) });
    expect(wide.varianceSource).toBe('trials');
    expect(wide.variance).toBeCloseTo(0.005, 15);
    expect(wide.sr0).toBeCloseTo(0.0367523, 6);
    expect(wide.dsr).toBeCloseTo(0.662271, 5);
    // near-identical trials (variance 0.0004 < 0.00100125): the estimator floor, SR₀ = √0.00100125 × 0.519762 = 0.016446
    const close = deflatedSharpe({ ...base, varianceOfTrialSharpes: trialSharpeVariance([0.02, 0.04, 0.06]) });
    expect(close.varianceSource).toBe('estimator');
    expect(close.variance).toBeCloseTo(0.00100125, 15);
    expect(close.trialVariance).toBeCloseTo(0.0004, 15);
    expect(close.sr0).toBeCloseTo(0.0164464, 6);
    expect(close.dsr).toBeCloseTo(0.855518, 5);
    expect(close.dsr).toBe(deflatedSharpe(base).dsr); // the same as with no trial data
  });

  it('with one trial is the probabilistic Sharpe against zero, and more trials only lower it', () => {
    const sr = 0.08;
    const one = deflatedSharpe({ sr, T: 1000, skew: 0, kurtosis: 3, nTrials: 1 });
    expect(one.sr0).toBe(0);
    // PSR(0) for normal returns: Φ(SR √(T − 1) / √(1 + SR²/2))
    expect(one.dsr).toBeCloseTo(0.99421, 4); // Φ(0.08 × √999 / √1.0032) = Φ(2.5245)
    const many = deflatedSharpe({ sr, T: 1000, skew: 0, kurtosis: 3, nTrials: 20 });
    expect(many.varianceSource).toBe('estimator');
    expect(many.dsr).toBeLessThan(one.dsr);
    expect(expectedMaxSharpe(20, 0.001)).toBeGreaterThan(expectedMaxSharpe(5, 0.001));
  });

  it('computes a per-period Sharpe', () => {
    expect(sharpe([0.01, 0.03, -0.01, 0.01])).toBeCloseTo(0.01 / Math.sqrt(0.0008 / 3), 12);
  });
});

group('beta-adjusted alpha with Newey–West errors', () => {
  it('matches statsmodels OLS with HAC standard errors', () => {
    const a = betaAlpha(REF.y, REF.x, { periodsPerYear: 365 });
    expect(a.lags).toBe(REF.lags);
    expect(a.alpha).toBeCloseTo(REF.params[0], 12);
    expect(a.beta).toBeCloseTo(REF.params[1], 12);
    expect(a.seAlpha).toBeCloseTo(REF.bse[0], 10);
    expect(a.tAlpha).toBeCloseTo(REF.tvalues[0], 8);
    expect(a.tBeta).toBeCloseTo(REF.tvalues[1], 8);
    expect(a.alphaAnnual).toBeCloseTo(REF.params[0] * 365, 10);
  });
});

group('promotion gate', () => {
  const base = { n: 400, meanNetR: 0.2, sdNetR: 1.5, ciLow: 0.05, placeboPercentile: 97, alphaAnnual: 0.04, dsr: 0.97, meanNetR2x: 0.08 };
  it('passes only when every check holds', () => {
    const g = promotionGate(base);
    expect(g.pass).toBe(true);
    expect(g.nRequired).toBe(225); // (2 × 1.5 / 0.2)²
    expect(promotionGate({ ...base, n: 224 }).pass).toBe(false);
    expect(promotionGate({ ...base, dsr: null }).checks.find((c) => c.name === 'dsr')!.pass).toBe(false);
    expect(promotionGate({ ...base, meanNetR2x: -0.01 }).pass).toBe(false);
  });
  it('never passes a family that loses money on average', () => {
    const g = promotionGate({ ...base, meanNetR: -0.1 });
    expect(g.nRequired).toBe(Infinity);
    expect(g.pass).toBe(false);
  });
});
