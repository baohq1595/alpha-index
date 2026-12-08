import type { ChartBar, LevelLine } from './types';

// The chart libraries fit the price scale to the candles only, so a level line just outside the candles' range stays
// off-screen until the owner scrolls the axis (open item 7). The adapters widen the autoscale to the span this module
// picks: every plan line, and the nearest levels around the price, but never so far that the candles shrink to a strip.

export interface ScaleHintOptions {
  /** Levels (not plan lines) kept in view on each side of the price. Default 2. */
  nearest?: number;
  /**
   * How far past the recent candles a level may sit and still be pulled into view, in multiples of their high-low
   * range: 1 lets the window grow to at most three times the candles' height. Default 1.
   */
  reach?: number;
  /** Bars that set that range (the newest ones). Default 150, as labelGap. */
  lookback?: number;
  /** Plan lines further than this % from the price are left out: a mistyped target must not flatten the chart. Default 50. */
  planBandPct?: number;
}

export interface PriceSpan {
  min: number;
  max: number;
}

/**
 * The price span the scale keeps in view besides the candles, or null when no line needs it. The reference price is
 * the newest bar's close. Plan lines (entry, stop, targets of the card, the open trade and the ticket) always count,
 * within `planBandPct`; other levels count when they are among the `nearest` above or below the price and within
 * `reach` of the recent candles.
 */
export function scaleHint(levels: readonly LevelLine[], bars: readonly Pick<ChartBar, 'high' | 'low' | 'close'>[], o: ScaleHintOptions = {}): PriceSpan | null {
  const ref = bars.at(-1)?.close;
  if (ref === undefined || !Number.isFinite(ref) || ref <= 0) return null;
  const nearest = o.nearest ?? 2;
  const reach = o.reach ?? 1;
  const planBand = (o.planBandPct ?? 50) / 100;
  const recent = bars.slice(-(o.lookback ?? 150));
  const hi = Math.max(...recent.map((b) => b.high));
  const lo = Math.min(...recent.map((b) => b.low));
  const span = Math.max(hi - lo, 0);
  const ceiling = hi + span * reach;
  const floor = lo - span * reach;

  const prices: number[] = [];
  const valid = levels.filter((l) => Number.isFinite(l.price) && l.price > 0);
  for (const l of valid) if (l.plan && Math.abs(l.price - ref) <= ref * planBand) prices.push(l.price);
  const others = valid.filter((l) => !l.plan);
  const above = others.filter((l) => l.price > ref).sort((a, b) => a.price - b.price).slice(0, nearest);
  const below = others.filter((l) => l.price < ref).sort((a, b) => b.price - a.price).slice(0, nearest);
  for (const l of [...above, ...below]) if (l.price <= ceiling && l.price >= floor) prices.push(l.price);

  if (!prices.length) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

export const sameSpan = (a: PriceSpan | null, b: PriceSpan | null): boolean => (a === null || b === null ? a === b : a.min === b.min && a.max === b.max);

/** An autoscale result widened by the hint (lightweight-charts' AutoscaleInfo shape, kept structural here). */
export function widenAutoscale<T extends { priceRange: { minValue: number; maxValue: number } | null }>(base: T | null, hint: PriceSpan | null): T | { priceRange: { minValue: number; maxValue: number } } | null {
  if (!hint) return base;
  const r = base?.priceRange;
  const priceRange = r ? { minValue: Math.min(r.minValue, hint.min), maxValue: Math.max(r.maxValue, hint.max) } : { minValue: hint.min, maxValue: hint.max };
  return base ? { ...base, priceRange } : { priceRange };
}
