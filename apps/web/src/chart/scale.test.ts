import { describe, expect, it } from 'vitest';
import { toLevelLines } from './bars';
import { sameSpan, scaleHint, widenAutoscale } from './scale';
import type { LevelLine } from './types';

// candles between 98 and 102 (range 4), last close 100: with reach 1 a level may pull the scale to 94..106
const bars = [
  { high: 102, low: 99, close: 101 },
  { high: 101, low: 98, close: 100 },
];
const lv = (id: string, price: number, plan = false): LevelLine => ({ id, price, label: id, color: '#fff', ...(plan ? { plan } : {}) });

describe('scaleHint (open item 7)', () => {
  it('keeps the nearest levels on each side of the price, within reach of the candles', () => {
    const levels = [lv('r1', 103), lv('r2', 105), lv('r3', 105.5), lv('s1', 97), lv('s2', 95)];
    expect(scaleHint(levels, bars)).toEqual({ min: 95, max: 105 }); // r3 is the third above: left out
    expect(scaleHint(levels, bars, { nearest: 1 })).toEqual({ min: 97, max: 103 });
  });

  it('leaves out a level beyond reach, so far levels never flatten the candles', () => {
    expect(scaleHint([lv('r1', 130), lv('s1', 60)], bars)).toBeNull();
    expect(scaleHint([lv('r1', 106), lv('r2', 106.01)], bars, { nearest: 2 })).toEqual({ min: 106, max: 106 });
    expect(scaleHint([lv('r1', 108)], bars, { reach: 2 })).toEqual({ min: 108, max: 108 });
  });

  it('always keeps plan lines (entry, stop, targets) in view, even past the reach, within the plan band', () => {
    const levels = [lv('tp', 115, true), lv('sl', 92, true), lv('far', 130)];
    expect(scaleHint(levels, bars)).toEqual({ min: 92, max: 115 });
    // a mistyped target ten times the price is left out (default band 50%)
    expect(scaleHint([lv('tp', 1000, true), lv('sl', 92, true)], bars)).toEqual({ min: 92, max: 92 });
    expect(scaleHint([lv('tp', 140, true)], bars, { planBandPct: 50 })).toEqual({ min: 140, max: 140 });
  });

  it('plan lines do not use up the nearest-level slots', () => {
    const levels = [lv('en', 100.5, true), lv('tp', 101, true), lv('r1', 103), lv('r2', 104)];
    expect(scaleHint(levels, bars)).toEqual({ min: 100.5, max: 104 });
  });

  it('is null without bars, without a usable price or without levels', () => {
    expect(scaleHint([lv('r1', 103)], [])).toBeNull();
    expect(scaleHint([lv('r1', 103)], [{ high: 1, low: 1, close: Number.NaN }])).toBeNull();
    expect(scaleHint([], bars)).toBeNull();
    expect(scaleHint([lv('bad', Number.NaN), lv('zero', 0)], bars)).toBeNull();
  });

  it('only looks at the recent bars for the reach', () => {
    const old = { high: 200, low: 50, close: 100 };
    expect(scaleHint([lv('r1', 150)], [old, ...bars])).toEqual({ min: 150, max: 150 });
    expect(scaleHint([lv('r1', 150)], [old, ...bars], { lookback: 2 })).toBeNull();
  });

  it('toLevelLines marks a card entry, stop or target as a plan line', () => {
    const l = (id: string, kind: string, price: string) => ({ id, kind, price, distPct: 0, tf: '4h', touches: 1 });
    const lines = toLevelLines([l('L1', 'stop', '95'), l('L2', 'res', '104'), l('L3', 'target', '110')]);
    expect(lines.map((x) => [x.id, x.plan ?? false])).toEqual([['L1', true], ['L2', false], ['L3', true]]);
  });
});

describe('widenAutoscale', () => {
  it('widens the candles range to the hint and keeps the margins', () => {
    const base = { priceRange: { minValue: 98, maxValue: 102 }, margins: { above: 4, below: 4 } };
    expect(widenAutoscale(base, { min: 95, max: 110 })).toEqual({ priceRange: { minValue: 95, maxValue: 110 }, margins: { above: 4, below: 4 } });
    expect(widenAutoscale(base, { min: 99, max: 101 })).toEqual(base);
    expect(widenAutoscale(base, null)).toBe(base);
    expect(widenAutoscale(null, { min: 95, max: 110 })).toEqual({ priceRange: { minValue: 95, maxValue: 110 } });
    expect(widenAutoscale({ priceRange: null }, { min: 95, max: 110 })).toEqual({ priceRange: { minValue: 95, maxValue: 110 } });
  });

  it('sameSpan compares spans and nulls', () => {
    expect(sameSpan({ min: 1, max: 2 }, { min: 1, max: 2 })).toBe(true);
    expect(sameSpan({ min: 1, max: 2 }, { min: 1, max: 3 })).toBe(false);
    expect(sameSpan(null, null)).toBe(true);
    expect(sameSpan(null, { min: 1, max: 2 })).toBe(false);
  });
});
