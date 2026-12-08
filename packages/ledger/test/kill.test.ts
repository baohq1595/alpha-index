import { describe, expect, it } from 'vitest';
import { killRules, maxDrawdown, reshuffledDrawdownP95 } from '../src/index.ts';

describe('kill rules', () => {
  it('max drawdown of cumulative R, by hand', () => {
    expect(maxDrawdown([1, -0.5, -1, 2, -3, 0.5])).toBe(3); // peak 2.5 (after +2) → trough -0.5
    expect(maxDrawdown([1, 1, 1])).toBe(0);
  });
  it('a pool of identical losers has a drawdown of n × loss at every percentile', () => {
    expect(reshuffledDrawdownP95([-1], 12)).toBe(12);
  });
  it('upper CI below zero kills', () => {
    expect(killRules({ netR: [-1, -1], dailyRet: [], ciHigh: -0.2 })).toMatchObject({ flag: 'kill' });
    expect(killRules({ netR: [1, -1], dailyRet: [], ciHigh: 0.4 }).flag).toBeNull();
  });
  it('Sharpe vs the backtest: < 0.5× halves, < 0.25× kills, and both wait for 30 days', () => {
    const days = (m: number) => Array.from({ length: 40 }, (_, k) => m + (k % 2 ? 0.01 : -0.01));
    const ref = { sharpeDaily: 0.2, tradeR: [1, -1] };
    // daily sharpe of days(m) = m / 0.01005 (sample sd of ±0.01)
    expect(killRules({ netR: [], dailyRet: days(0.0008), ciHigh: 1, reference: ref }).flag).toBe('half'); // ≈0.08 → 0.40×
    expect(killRules({ netR: [], dailyRet: days(0.0003), ciHigh: 1, reference: ref }).flag).toBe('kill'); // ≈0.03 → 0.15×
    expect(killRules({ netR: [], dailyRet: days(0.003), ciHigh: 1, reference: ref }).flag).toBeNull();
    expect(killRules({ netR: [], dailyRet: days(0.0003).slice(0, 20), ciHigh: 1, reference: ref }).flag).toBeNull();
  });
  it('a drawdown deeper than reshuffled backtest drawdowns pauses', () => {
    const ref = { sharpeDaily: 0, tradeR: [2, -1, 2, -1, 2, -1] };
    const bad = Array.from({ length: 12 }, () => -1);
    const r = killRules({ netR: bad, dailyRet: [], ciHigh: 1, reference: ref });
    expect(r.flag).toBe('pause');
    expect(r.drawdownR).toBe(12);
    expect(r.drawdownP95).toBeLessThan(12);
    expect(killRules({ netR: bad.slice(0, 5), dailyRet: [], ciHigh: 1, reference: ref }).flag).toBeNull(); // too few trades
  });
  it('implementation shortfall: the median over half the backtest gross edge pauses, after 10 trades', () => {
    // gross edge 0.12 R → limit 0.06 R. Shortfalls 0.01..0.11 (11 trades): median 0.06, not over the limit
    const ref = { sharpeDaily: 0, tradeR: [5, -1], grossEdgeR: 0.12 };
    const steps = Array.from({ length: 11 }, (_, k) => 0.01 * (k + 1));
    const ok = killRules({ netR: [], dailyRet: [], ciHigh: 1, shortfallR: steps, reference: ref });
    expect(ok.flag).toBeNull();
    expect(ok.shortfallMedianR).toBeCloseTo(0.06, 12);
    expect(ok.shortfallLimitR).toBeCloseTo(0.06, 12);
    // one more costly fill moves the median to (0.06 + 0.07) / 2 = 0.065 > 0.06: pause
    const bad = killRules({ netR: [], dailyRet: [], ciHigh: 1, shortfallR: [...steps, 0.5], reference: ref });
    expect(bad.flag).toBe('pause');
    expect(bad.shortfallMedianR).toBeCloseTo(0.065, 12);
    expect(bad.reasons[0]).toMatch(/median implementation shortfall 0\.065 R is over 50% of the backtest's gross edge 0\.120 R/);
    // fewer than 10 trades, no backtest edge, or a backtest with no gross edge: the rule does not run
    expect(killRules({ netR: [], dailyRet: [], ciHigh: 1, shortfallR: Array(9).fill(1), reference: ref }).shortfallMedianR).toBeNull();
    expect(killRules({ netR: [], dailyRet: [], ciHigh: 1, shortfallR: Array(20).fill(1), reference: { sharpeDaily: 0, tradeR: [1] } }).flag).toBeNull();
    expect(killRules({ netR: [], dailyRet: [], ciHigh: 1, shortfallR: Array(20).fill(1), reference: { ...ref, grossEdgeR: -0.1 } }).flag).toBeNull();
    // a kill flag still wins over the pause
    expect(killRules({ netR: [], dailyRet: [], ciHigh: -0.1, shortfallR: [...steps, 0.5], reference: ref }).flag).toBe('kill');
  });
});
