// Pure layout for the chart: price range, ticks, number formats, time labels and label spreading. No canvas here, so
// every rule is unit-tested without drawing. Prices arrive as Decimal; they become numbers only for pixel positions.
import type { ChartSpec, Decimal } from '@alpha/core';

/** Levels beyond the candles and the plan by more than this share of their span are not zoomed to: drawn as edge notes. */
export const LEVEL_REACH = 0.25;
/** Empty space above and below the prices, as a share of the span. */
export const PAD = 0.06;

export interface PriceRange {
  lo: number;
  hi: number;
  /** indexes into spec.levels of levels outside [lo, hi], drawn at the edge with an arrow */
  above: number[];
  below: number[];
}

/**
 * The y range: candles and the plan layer always fit; a market level fits when it lies within LEVEL_REACH of their
 * span, else it is listed as above or below the chart (a far level would squash the candles into a thin band).
 */
export function priceRange(spec: Pick<ChartSpec, 'candles' | 'levels' | 'plan'>): PriceRange {
  const core: number[] = [];
  for (const c of spec.candles) core.push(c.high.toNumber(), c.low.toNumber());
  const p = spec.plan;
  for (const d of [p?.entry, p?.stop, ...(p?.targets ?? [])]) if (d) core.push(d.toNumber());
  const lv = spec.levels.map((l) => l.price.toNumber());
  const base = core.length ? core : lv;
  if (!base.length) return { lo: 0, hi: 1, above: [], below: [] };
  let lo = Math.min(...base);
  let hi = Math.max(...base);
  const span0 = hi - lo || Math.abs(hi) * 0.02 || 1;
  const reachLo = lo - LEVEL_REACH * span0;
  const reachHi = hi + LEVEL_REACH * span0;
  const above: number[] = [];
  const below: number[] = [];
  lv.forEach((x, i) => {
    if (x > reachHi) above.push(i);
    else if (x < reachLo) below.push(i);
    else {
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
  });
  const span = hi - lo || Math.abs(hi) * 0.02 || 1;
  if (hi === lo) {
    lo -= span / 2;
    hi += span / 2;
  }
  return { lo: lo - PAD * span, hi: hi + PAD * span, above, below };
}

/** A 1, 2, 2.5 or 5 × 10^k step giving about `target` ticks over the span. */
export function niceStep(span: number, target: number): number {
  const raw = span / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * mag;
}

/** Tick prices inside [lo, hi], each a multiple of the step. */
export function priceTicks(lo: number, hi: number, target = 6): { step: number; ticks: number[] } {
  const step = niceStep(hi - lo, target);
  const ticks: number[] = [];
  for (let k = Math.ceil(lo / step); k * step <= hi + step * 1e-9; k++) ticks.push(Number((k * step).toPrecision(12)));
  return { step, ticks };
}

/** Decimals that show a step exactly (0.25 → 2, 50 → 0, 0.0005 → 4). */
export function stepDecimals(step: number): number {
  for (let d = 0; d <= 12; d++) {
    const v = step * 10 ** d;
    if (v >= 0.999 && Math.abs(Math.round(v) - v) < 1e-6 * v) return d;
  }
  return 12;
}

/** "51068.40" → "51,068.40"; prices under 1 are left alone. */
export function groupThousands(s: string): string {
  const neg = s.startsWith('-');
  const [int, frac] = (neg ? s.slice(1) : s).split('.');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${grouped}${frac !== undefined ? `.${frac}` : ''}`;
}

/** A tick price at the step's decimals. */
export const formatTick = (x: number, step: number): string => groupThousands(x.toFixed(stepDecimals(step)));

/** A level or plan price from its Decimal (no float rounding); more than 8 decimals are cut to 8 significant digits. */
export function formatPrice(d: Decimal): string {
  const s = d.toFixed();
  const dec = s.includes('.') ? s.split('.')[1]!.length : 0;
  return groupThousands(dec > 8 ? d.toSignificantDigits(8).toFixed() : s);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number) => String(n).padStart(2, '0');

/** UTC, locale-free: "04 Dec" on daily and weekly bars, "04 Dec 12:00" intraday. */
export function timeLabel(t: number, tf: string): string {
  const d = new Date(t);
  const day = `${pad2(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]}`;
  return tf === '1d' || tf === '1w' ? day : `${day} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** Candle indexes that carry a time label: about `target` of them, counted back from the newest bar. */
export function timeLabelIndexes(n: number, target = 6): number[] {
  if (n <= 0) return [];
  const step = Math.max(1, Math.ceil(n / target));
  const out: number[] = [];
  for (let i = n - 1; i >= 0; i -= step) out.unshift(i);
  return out;
}

/**
 * Move label centres apart so no two are closer than `gap`, keeping them inside [top, bottom] and in their order.
 * Input order is any; the result is index-aligned with the input.
 */
export function spreadLabels(ys: number[], gap: number, top: number, bottom: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y || a.i - b.i);
  const pos = order.map((o) => Math.min(bottom, Math.max(top, o.y)));
  for (let k = 1; k < pos.length; k++) pos[k] = Math.max(pos[k]!, pos[k - 1]! + gap);
  if (pos.length && pos[pos.length - 1]! > bottom) {
    pos[pos.length - 1] = bottom;
    for (let k = pos.length - 2; k >= 0; k--) pos[k] = Math.min(pos[k]!, pos[k + 1]! - gap);
  }
  const out = new Array<number>(ys.length);
  order.forEach((o, k) => (out[o.i] = pos[k]!));
  return out;
}

/**
 * Levels whose lines sit within `gap` pixels of a group's top line share one label, named after the first of them in
 * spec order (the snapshot orders levels nearest first). Groups do not chain, so a ladder of levels keeps its names;
 * spreadLabels then moves the group labels apart. Returns groups of indexes, top to bottom.
 */
export function groupClose(ys: number[], gap: number): number[][] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y || a.i - b.i);
  const groups: number[][] = [];
  let anchor = -Infinity;
  for (const o of order) {
    if (groups.length && o.y - anchor < gap) groups[groups.length - 1]!.push(o.i);
    else {
      groups.push([o.i]);
      anchor = o.y;
    }
  }
  return groups.map((g) => g.sort((a, b) => a - b));
}
