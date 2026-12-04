import { describe, expect, it } from 'vitest';
import { D, type AnalysisFrame, type InstrumentId, type StructureEvent, type Tf } from '@alpha/core';
import { buildLevels, levelId, priceBucket } from '../src/index.ts';

const inst = 'v1:BTCUSDT' as InstrumentId;
const H = 3_600_000;
const T = 1_000 * H;
const frame = (tf: Tf, values: Record<string, number | null>): AnalysisFrame => ({ instrument: inst, tf, closeTime: T, version: 'analysis@1.0.0', values, structure: 'up', warm: true });
let n = 0;
const ev = (kind: StructureEvent['kind'], price: string, drawnAt: number, finalAt = drawnAt + 3 * H, tf: Tf = '1h'): StructureEvent =>
  ({ id: `E${(n++).toString(16).padStart(12, '0')}`, instrument: inst, tf, kind, drawnAt, finalAt, price: D(price) });

describe('buildLevels', () => {
  const frames = { '1h': frame('1h', { atr14: 100, pdh: 101_000, pdl: 99_000, pwh: 104_000, pwl: 95_000, sessOpen: 100_100, poc: 99_800, vah: 100_400, val: 99_300 }) };
  const events = [
    ev('swing_high', '100500', T - 40 * H), ev('swing_high', '100510', T - 30 * H), ev('swing_high', '100520', T - 20 * H), // one zone, 3 touches
    ev('swing_low', '99500', T - 35 * H), ev('swing_low', '99600', T - 15 * H), // 100 apart > 0.25 ATR: no zone
    ev('fvg_up', '99700', T - 10 * H), ev('fvg_down', '100800', T - 9 * H), ev('fvg_filled', '100800', T - 9 * H),
    ev('swing_high', '102000', T - 2 * H, T + H), // not final at T
  ];
  const levels = buildLevels({ instrument: inst, t: T, pxRef: D('100000'), frames, events });
  const kinds = (k: string) => levels.filter((l) => l.kind === k);

  it('clusters swings within 0.25 ATR into a zone with touches', () => {
    expect(kinds('res')).toHaveLength(1);
    expect(kinds('res')[0]!.touches).toBe(3);
    expect(kinds('res')[0]!.price.toString()).toBe('100510');
    expect(kinds('sup')).toHaveLength(0);
  });

  it('adds the last swing high and low, reference levels and unfilled gaps; ignores events not final at t', () => {
    expect(kinds('swing_h')[0]!.price.toString()).toBe('100520');
    expect(kinds('swing_l')[0]!.price.toString()).toBe('99600');
    for (const k of ['pdh', 'pdl', 'pwh', 'pwl', 'sess_open', 'poc', 'vah', 'val']) expect(kinds(k)).toHaveLength(1);
    expect(kinds('fvg').map((l) => l.price.toString())).toEqual(['99700']);
    expect(levels.some((l) => l.price.eq(102_000))).toBe(false);
  });

  it('sorts by distance from pxRef and fills distances', () => {
    const d = levels.map((l) => Math.abs(l.distPct));
    expect(d).toEqual([...d].sort((a, b) => a - b));
    const pdh = kinds('pdh')[0]!;
    expect(pdh.distPct).toBeCloseTo(1, 10);
    expect(pdh.distAtr).toBeCloseTo(10, 10);
    expect(pdh.tf).toBe('1d');
  });

  it('level ids are stable across ticks and small moves within the price bucket', () => {
    const again = buildLevels({ instrument: inst, t: T + H / 2, pxRef: D('100050'), frames, events });
    expect(new Set(again.map((l) => l.id))).toEqual(new Set(levels.map((l) => l.id)));
    expect(priceBucket(D('100510'))).toBe(priceBucket(D('100490')));
    expect(levelId(inst, 'res', '1h', D('100510'))).toMatch(/^L[0-9a-f]{10}$/);
    expect(levelId(inst, 'res', '1h', D('100510'))).not.toBe(levelId(inst, 'res', '4h', D('100510')));
  });
});
