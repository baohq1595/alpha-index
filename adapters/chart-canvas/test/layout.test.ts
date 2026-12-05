import { describe, expect, it } from 'vitest';
import { D } from '@alpha/core';
import { formatPrice, formatTick, groupClose, groupThousands, niceStep, priceRange, priceTicks, spreadLabels, stepDecimals, timeLabel, timeLabelIndexes } from '../src/index.ts';
import { walk } from './helpers.ts';

describe('chart layout', () => {
  it('ticks are 1/2/2.5/5 × 10^k steps inside the range, printed at the step decimals', () => {
    expect(niceStep(100, 5)).toBe(20);
    expect(niceStep(0.0000011, 5)).toBeCloseTo(0.00000025, 15);
    expect(priceTicks(97.3, 104.9, 4)).toEqual({ step: 2, ticks: [98, 100, 102, 104] });
    expect(stepDecimals(0.25)).toBe(2);
    expect(stepDecimals(50)).toBe(0);
    expect(stepDecimals(0.00000005)).toBe(8);
    expect(formatTick(100000, 20000)).toBe('100,000');
    expect(formatTick(0.0000125, 0.0000005)).toBe('0.0000125');
  });

  it('prices print from the Decimal, grouped, without float noise', () => {
    expect(groupThousands('51068.40')).toBe('51,068.40');
    expect(groupThousands('-1234567')).toBe('-1,234,567');
    expect(formatPrice(D('0.1').plus(D('0.2')))).toBe('0.3');
    expect(formatPrice(D('103038.3'))).toBe('103,038.3');
    expect(formatPrice(D('0.00001234'))).toBe('0.00001234');
    expect(formatPrice(D('2.123456789012'))).toBe('2.1234568');
  });

  it('the range holds the candles and the plan; far levels become edge notes', () => {
    const candles = walk({ n: 50, tf: '1h', start: 0, px: 100, vol: 0.01, seed: 1, dp: 2 });
    const hi = Math.max(...candles.map((c) => c.high.toNumber()));
    const lo = Math.min(...candles.map((c) => c.low.toNumber()));
    const r = priceRange({
      candles, plan: { stop: D(lo - 5) },
      levels: [{ id: 'a', kind: 'res', price: D(hi + 1) }, { id: 'b', kind: 'res', price: D(hi * 3) }, { id: 'c', kind: 'sup', price: D(1) }],
    });
    expect(r.lo).toBeLessThan(lo - 5);
    expect(r.hi).toBeGreaterThan(hi + 1);
    expect(r.hi).toBeLessThan(hi * 2);
    expect(r).toMatchObject({ above: [1], below: [2] });
    expect(priceRange({ candles: [], levels: [] })).toMatchObject({ lo: 0, hi: 1 });
    const flat = priceRange({ candles: [], levels: [], plan: { entry: D(5) } });
    expect(flat.lo).toBeLessThan(5);
    expect(flat.hi).toBeGreaterThan(5);
  });

  it('labels never overlap and stay inside the plot', () => {
    const ys = [50, 52, 51, 200, 395];
    const out = spreadLabels(ys, 16, 8, 392);
    const sorted = [...out].sort((a, b) => a - b);
    for (let k = 1; k < sorted.length; k++) expect(sorted[k]! - sorted[k - 1]!).toBeGreaterThanOrEqual(16 - 1e-9);
    expect(Math.min(...out)).toBeGreaterThanOrEqual(8);
    expect(Math.max(...out)).toBeLessThanOrEqual(392);
    expect(out[3]).toBe(200); // a label with room keeps its line's y
  });

  it('close level lines share a label; groups do not chain', () => {
    expect(groupClose([100, 105, 300], 10)).toEqual([[0, 1], [2]]);
    expect(groupClose([100, 108, 116, 124], 10)).toEqual([[0, 1], [2, 3]]);
  });

  it('time labels are UTC and locale-free, counted back from the newest bar', () => {
    expect(timeLabel(Date.UTC(2026, 11, 4), '1d')).toBe('04 Dec');
    expect(timeLabel(Date.UTC(2026, 11, 4, 13, 45), '15m')).toBe('04 Dec 13:45');
    expect(timeLabelIndexes(10, 3)).toEqual([1, 5, 9]);
    expect(timeLabelIndexes(0)).toEqual([]);
  });
});
