// Readers shared by the scanner families (WP-13). Everything here reads engine outputs (frame values, the frame's
// structure state, structure events) or compares stored prices with each other; nothing computes an indicator.
import type { AnalysisFrame, Candle, Decimal, StructureEvent } from '@alpha/core';

/** a frame value as a finite number, else null */
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** the frame value under `key` */
export const val = (f: AnalysisFrame | undefined, key: string): number | null => (f ? num(f.values[key]) : null);

export type DowState = 'intact' | 'watch' | 'broken' | 'bear' | 'unknown';

export interface DowReading {
  state: DowState;
  /** the break floor: the last confirmed swing low (engine event) */
  floor: StructureEvent | null;
  /** the challenge ceiling: the last confirmed swing high (engine event) */
  ceiling: StructureEvent | null;
}

/** the swing of `kind` with the latest pivot among events known at `t` (finalAt <= t) */
export function lastSwing(events: readonly StructureEvent[], kind: 'swing_high' | 'swing_low', t: number): StructureEvent | null {
  let best: StructureEvent | null = null;
  for (const e of events) if (e.kind === kind && e.finalAt <= t && (!best || e.drawnAt > best.drawnAt)) best = e;
  return best;
}

/**
 * Dow structure of one timeframe at t, from the engine only (design: Feature set, Structure and Swings):
 * - unknown: the frame has no structure yet;
 * - bear: the frame's structure is `down`, or `range` after a downward break (a reclaimed low is not an uptrend
 *   until an upward break);
 * - broken: structure `up`, or `range` after an upward break, with the close at or below the break floor (the last
 *   confirmed swing low);
 * - intact: structure `up` and the close above the floor;
 * - watch: structure `range` after an upward break (the close fell back below the broken level), still above the floor.
 * The direction of the last break is the latest bos/choch event known at t. `events` must hold the timeframe's
 * events known at t; a read for an earlier bar passes that bar's close time as `t`.
 */
export function dowReading(frame: AnalysisFrame, close: Decimal, events: readonly StructureEvent[], t: number): DowReading {
  const floor = lastSwing(events, 'swing_low', t);
  const ceiling = lastSwing(events, 'swing_high', t);
  const s = frame.structure;
  const brk = lastBreak(events, t);
  const lastUp = brk !== null && brk.kind.endsWith('_up');
  let state: DowState;
  if (s === 'unknown') state = 'unknown';
  else if (s === 'down' || (s === 'range' && !lastUp)) state = 'bear';
  else if (floor && close.lte(floor.price)) state = 'broken';
  else state = s === 'up' ? 'intact' : 'watch';
  return { state, floor, ceiling };
}

/** the latest break of structure or change of character known at t */
export function lastBreak(events: readonly StructureEvent[], t: number): StructureEvent | null {
  let best: StructureEvent | null = null;
  for (const e of events) {
    if (e.finalAt > t || !/^(bos|choch)_/.test(e.kind)) continue;
    if (!best || e.finalAt > best.finalAt || (e.finalAt === best.finalAt && e.drawnAt > best.drawnAt)) best = e;
  }
  return best;
}

/** True when two candles are consecutive bars of the same timeframe. */
export const consecutive = (bars: readonly Candle[]): boolean => bars.every((b, i) => i === 0 || b.openTime === bars[i - 1]!.closeTime + 1);
