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
});
