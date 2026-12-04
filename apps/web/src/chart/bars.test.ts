import { describe, expect, it } from 'vitest';
import { applyTick, toEventMarker, toLevelLine } from './bars';

const H = 3_600_000;
const bar = { time: 10 * H, open: 100, high: 105, low: 99, close: 101, volume: 7 };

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

describe('toLevelLine', () => {
  it('labels a level with its id and kind', () => {
    expect(toLevelLine({ id: 'L3', kind: 'res', price: '0.0012345', distPct: 2.4, tf: '4h', touches: 3 })).toMatchObject({ price: 0.0012345, label: 'L3 res' });
  });
});

describe('toEventMarker', () => {
  const ev = { id: 'E7', kind: 'bos_up', tf: '1h' as const, drawnAt: 11 * H - 1, finalAt: 12 * H - 1, price: '101.5' };
  it('labels with the same E id the render prints and sits on the bar that holds the event', () => {
    expect(toEventMarker(ev, H)).toEqual({ id: 'E7', time: 10 * H, price: 101.5, label: 'E7 bos_up 1h', color: '#22c55e', position: 'below' });
    // a 1h event on a 4h chart: the 4h bar that contains its close
    expect(toEventMarker(ev, 4 * H).time).toBe(8 * H);
  });
  it('puts bearish events above the bar', () => {
    expect(toEventMarker({ ...ev, kind: 'choch_down' }, H)).toMatchObject({ position: 'above', color: '#ef4444' });
  });
});
