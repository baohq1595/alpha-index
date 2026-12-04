import { describe, expect, it } from 'vitest';
import { ladder } from './ladder';

const lvl = (id: string, price: number, distPct: number, kind = 'res') => ({ id, kind, price: String(price), distPct, tf: '1h', touches: 1 });

describe('ladder', () => {
  // price 100; 9 levels above (101..109), 2 below; one pair at the same price
  const levels = [
    ...Array.from({ length: 9 }, (_, k) => lvl(`A${k}`, 101 + k, 1 + k)),
    lvl('S1', 99, -1, 'sup'), lvl('S1b', 99.03, -0.97, 'swing_l'), lvl('S2', 95, -5, 'sup'),
  ];
  it('shows the 6 nearest above (highest first, nearest next to the price) and below, and counts the rest', () => {
    const l = ladder(levels, false);
    expect(l.above.map((r) => r.price)).toEqual(['106', '105', '104', '103', '102', '101']);
    expect(l.below.map((r) => r.items.map((i) => i.id))).toEqual([['S1b', 'S1'], ['S2']]);
    expect(l.hidden).toBe(3);
  });
  it('shows everything on request', () => {
    expect(ladder(levels, true)).toMatchObject({ hidden: 0 });
    expect(ladder(levels, true).above).toHaveLength(9);
  });
});
