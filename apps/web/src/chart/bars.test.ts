import { describe, expect, it } from 'vitest';
import { applyTick, labelGap, withForming, toEventMarker, toEventMarkers, toLevelLines, toPatternMarkers } from './bars';
import { formatPrice, priceDecimals } from './names';

const H = 3_600_000;
const bar = { time: 10 * H, open: 100, high: 105, low: 99, close: 101, volume: 7 };

describe('withForming', () => {
  const c = (t: number, close: string) => ({ t, o: '1', h: '2', l: '0.5', c: close, v: '3' });
  it('sorts the closed bars and appends the venue forming bar after them', () => {
    expect(withForming([c(2, '1.5'), c(1, '1.2')], c(3, '1.9')).map((b) => [b.time, b.close])).toEqual([[1, 1.2], [2, 1.5], [3, 1.9]]);
  });
  it('drops a forming bar that is not after the last closed bar, and copes with none', () => {
    expect(withForming([c(1, '1.2'), c(2, '1.5')], c(2, '9')).map((b) => b.close)).toEqual([1.2, 1.5]);
    expect(withForming([c(1, '1.2')], null)).toHaveLength(1);
    expect(withForming([], undefined)).toEqual([]);
  });
});

describe('applyTick', () => {
  it('updates close/high/low inside the forming bar', () => {
    expect(applyTick(bar, H, 106, 10 * H + 5)).toEqual({ ...bar, close: 106, high: 106 });
    expect(applyTick(bar, H, 98, 10 * H + 5)).toEqual({ ...bar, close: 98, low: 98 });
  });
  it('opens a new bar when the tick crosses the boundary and ignores older ticks', () => {
    expect(applyTick(bar, H, 102, 11 * H + 1)).toEqual({ time: 11 * H, open: 102, high: 102, low: 102, close: 102, volume: 0 });
    expect(applyTick(bar, H, 102, 9 * H)).toBeNull();
  });
});

const lvl = (id: string, kind: string, price: string, tf = '4h', touches = 1) => ({ id, kind, price, distPct: 0, tf, touches });

describe('toLevelLines', () => {
  it('labels a level in plain words, without the id', () => {
    expect(toLevelLines([lvl('L3', 'res', '0.0012345', '4h', 3)])).toEqual([{ id: 'L3', price: 0.0012345, label: 'Resistance 4h', color: '#f87171' }]);
    expect(toLevelLines([lvl('L4', 'swing_l', '100', '1d')])[0]!.label).toBe('Swing low daily');
  });
  it('merges levels closer than the gap into one line named after the strongest', () => {
    const lines = toLevelLines([lvl('L1', 'sess_open', '52600', '1d'), lvl('L2', 'swing_h', '52640'), lvl('L3', 'val', '51500', '1d'), lvl('L4', 'swing_l', '51520'), lvl('L5', 'fvg', '51510')], 100);
    expect(lines.map((l) => l.label)).toEqual(['Swing low 4h +2 more', "Swing high 4h · Today's open daily"]);
    expect(lines[1]).toMatchObject({ id: 'L2', price: 52640 });
    // no gap: every level keeps its own line
    expect(toLevelLines([lvl('L1', 'sess_open', '52600', '1d'), lvl('L2', 'swing_h', '52640')])).toHaveLength(2);
  });
});

describe('labelGap', () => {
  it('is 5% of the recent range', () => {
    expect(labelGap([{ ...bar, high: 200, low: 100 }, bar])).toBeCloseTo(5.05);
    expect(labelGap(null)).toBe(0);
  });
});

describe('toEventMarker', () => {
  const ev = { id: 'E7', kind: 'bos_up', tf: '1h' as const, drawnAt: 11 * H - 1, finalAt: 12 * H - 1, price: '101.5' };
  it('labels in plain words and sits on the bar that holds the event', () => {
    expect(toEventMarker(ev, H)).toEqual({ id: 'E7', time: 10 * H, price: 101.5, label: 'Break up 1h', color: '#22c55e', position: 'below' });
    // a 1h event on a 4h chart: the 4h bar that contains its close
    expect(toEventMarker(ev, 4 * H).time).toBe(8 * H);
  });
  it('puts bearish events above the bar', () => {
    expect(toEventMarker({ ...ev, kind: 'choch_down' }, H)).toMatchObject({ position: 'above', color: '#ef4444', label: 'Turn down 1h' });
  });
  it('events on one bar and side share a label; a coloured event wins over a grey gap fill', () => {
    const f15 = { ...ev, id: 'E1', kind: 'fvg_filled', tf: '15m' as const, price: '103' };
    const f1h = { ...ev, id: 'E2', kind: 'fvg_filled', price: '104' };
    const down = { ...ev, id: 'E3', kind: 'bos_down', price: '102' };
    const m = toEventMarkers([f15, f1h, down, { ...ev, drawnAt: 15 * H - 1 }], H);
    expect(m).toHaveLength(2);
    expect(m[0]).toMatchObject({ id: 'E3', label: 'Gap filled 15m, 1h · Break down 1h', color: '#ef4444', price: 104, position: 'above' });
  });
  it('events on neighbouring bars (within 3) share the first bar\'s label; further apart they do not', () => {
    const f = (id: string, h: number) => ({ ...ev, id, kind: 'fvg_filled', drawnAt: h * H - 1 });
    expect(toEventMarkers([f('E1', 11), f('E2', 13), f('E3', 14)], H).map((m) => [m.time, m.label])).toEqual([[10 * H, 'Gap filled 1h']]);
    expect(toEventMarkers([f('E1', 11), f('E2', 15)], H)).toHaveLength(2);
  });
});

describe('formatPrice', () => {
  it('groups thousands and keeps or sets the decimals', () => {
    expect(formatPrice('51068.4')).toBe('51,068.4');
    expect(formatPrice('51020.19631884', 2)).toBe('51,020.20');
    expect(formatPrice('0.0012345')).toBe('0.0012345');
    expect(formatPrice('0.00123456789', 7)).toBe('0.0012346');
    expect(priceDecimals(['52825', '51400.4', '50818.9'])).toBe(1);
  });
});

describe('toPatternMarkers (WP-51)', () => {
  const H = 3_600_000;
  const bars = [0, 1, 2, 3].map((i) => ({ time: i * H, open: 1, high: 2 + i, low: 0.5, close: 1, volume: 1 }));
  it('one grey marker above the bar holding the pattern bar close, with plain names and the timeframe', () => {
    const m = toPatternMarkers([{ tf: '1h', closeTime: 3 * H - 1, names: ['CDLENGULFING', 'CDLDOJI'] }], H, bars);
    expect(m).toEqual([{ id: `P-1h-${3 * H - 1}`, time: 2 * H, price: 4, position: 'above', color: '#a1a1aa', label: 'Engulfing, Doji 1h' }]);
  });
  it('a 4h pattern on a 1h chart sits on the last 1h bar of that 4h bar; rows with no names or off-chart bars are skipped', () => {
    const m = toPatternMarkers([
      { tf: '4h', closeTime: 4 * H - 1, names: ['CDLHAMMER'] },
      { tf: '1d', closeTime: 24 * H - 1, names: ['CDLDOJI'] },
      { tf: '15m', closeTime: H - 1, names: [] },
    ], H, bars);
    expect(m.map((x) => [x.time, x.label])).toEqual([[3 * H, 'Hammer 4h']]);
  });
});
