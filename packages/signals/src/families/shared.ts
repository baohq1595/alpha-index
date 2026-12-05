// Readers shared by the scanner families (WP-13). Everything here reads engine outputs (frame values, the frame's
// structure state, structure events) or compares stored prices with each other; nothing computes an indicator.
import type { AnalysisFrame, Candle, Decimal, Level, StructureEvent } from '@alpha/core';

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

/** One higher-timeframe candle aggregated from stored lower-timeframe bars (plain OHLC aggregation, no indicator). */
export interface AggCandle {
  openTime: number;
  closeTime: number;
  open: Decimal;
  high: Decimal;
  low: Decimal;
  close: Decimal;
}

/**
 * The UTC week (Monday 00:00 to Sunday close, the venue's weekly bar) that closes at `t`, from its seven stored daily
 * bars: open of the first, highest high, lowest low, close of the last. Null unless all seven are there.
 */
export function weekFromDays(days: readonly Candle[], weekOpen: number, t: number): AggCandle | null {
  const week = days.filter((d) => d.openTime >= weekOpen && d.closeTime <= t);
  if (week.length !== 7 || week[0]!.openTime !== weekOpen || week[6]!.closeTime !== t || !consecutive(week)) return null;
  let high = week[0]!.high;
  let low = week[0]!.low;
  for (const d of week) {
    if (d.high.gt(high)) high = d.high;
    if (d.low.lt(low)) low = d.low;
  }
  return { openTime: weekOpen, closeTime: t, open: week[0]!.open, high, low, close: week[6]!.close };
}

export type WeeklyShape = 'power_green' | 'wick_reversal';

/**
 * Bullish shapes of a closed weekly candle against the previous week's high and low (the engine's `pwh`/`pwl`):
 * - power_green: a green week that closes above the previous week's high;
 * - wick_reversal: a green week that trades below the previous week's low and closes back above it.
 * Comparisons of stored prices only; null when neither holds.
 */
export function weeklyShape(w: AggCandle, pwh: number | null, pwl: number | null): WeeklyShape | null {
  if (!w.close.gt(w.open)) return null;
  if (pwh !== null && w.close.gt(pwh)) return 'power_green';
  if (pwl !== null && w.low.lt(pwl) && w.close.gt(pwl)) return 'wick_reversal';
  return null;
}

/**
 * A level rejection on one closed bar, by comparison only: long when the bar is green, opens above the level, trades
 * below it and closes above it; short when it is red, opens below, trades above and closes below. Among the levels of
 * the given kinds and timeframes that qualify, the most touched wins, then the nearest to the close, then the id.
 */
export function levelRejection(
  bar: Candle, levels: readonly Level[], kinds: readonly Level['kind'][], tfs: readonly string[],
): { side: 'long' | 'short'; level: Level } | null {
  const green = bar.close.gt(bar.open);
  const red = bar.close.lt(bar.open);
  if (!green && !red) return null;
  const hits = levels.filter((l) => kinds.includes(l.kind) && tfs.includes(l.tf) && (green
    ? bar.open.gt(l.price) && bar.low.lt(l.price) && bar.close.gt(l.price)
    : bar.open.lt(l.price) && bar.high.gt(l.price) && bar.close.lt(l.price)));
  if (!hits.length) return null;
  hits.sort((a, b) => b.touches - a.touches || a.price.sub(bar.close).abs().comparedTo(b.price.sub(bar.close).abs()) || a.id.localeCompare(b.id));
  return { side: green ? 'long' : 'short', level: hits[0]! };
}
