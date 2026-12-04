import type { Candle, Level, StructureEvent, Timeframe } from '../api/types';
import type { ChartBar, EventMarker, LevelLine } from './types';

const MIN = 60_000;
export const TF_MS: Record<Timeframe, number> = { '15m': 15 * MIN, '1h': 60 * MIN, '4h': 240 * MIN, '1d': 1440 * MIN };

// Display boundary: the API sends decimal strings; the chart libraries draw doubles.
export function toChartBar(c: Candle): ChartBar {
  return { time: c.t, open: Number(c.o), high: Number(c.h), low: Number(c.l), close: Number(c.c), volume: Number(c.v) };
}

/**
 * Apply a trade price at `ts` to the series' forming bar. Returns the bar to show, or null when
 * the tick is older than the forming bar. Crossing the bar boundary opens a new bar at the price.
 */
export function applyTick(last: ChartBar | undefined, tfMs: number, price: number, ts: number): ChartBar | null {
  if (!Number.isFinite(price)) return null;
  const open = Math.floor(ts / tfMs) * tfMs;
  if (!last || open > last.time) return { time: open, open: price, high: price, low: price, close: price, volume: 0 };
  if (open < last.time) return null;
  return { ...last, close: price, high: Math.max(last.high, price), low: Math.min(last.low, price) };
}

const RES = new Set(['res', 'swing_h', 'pdh', 'pwh', 'vah']);
const SUP = new Set(['sup', 'swing_l', 'pdl', 'pwl', 'val']);
export function levelColor(kind: string): string {
  if (kind === 'stop') return '#f43f5e';
  if (kind === 'target') return '#22c55e';
  if (kind === 'entry') return '#e4e4e7';
  if (RES.has(kind)) return '#f87171';
  if (SUP.has(kind)) return '#4ade80';
  return '#fbbf24'; // poc, sess_open, fvg, ...
}

/** Bullish breaks and gaps sit under the bar, bearish ones over it. */
const BULLISH = /_up$|_low$/;
export function toEventMarker(e: StructureEvent, tfMs: number): EventMarker {
  const up = BULLISH.test(e.kind);
  const color = e.kind === 'fvg_filled' ? '#a1a1aa' : up ? '#22c55e' : '#ef4444';
  return {
    id: e.id, time: Math.floor(e.drawnAt / tfMs) * tfMs, price: Number(e.price),
    label: `${e.id} ${e.kind} ${e.tf}`, color, position: up ? 'below' : 'above',
  };
}

export function toLevelLine(l: Level): LevelLine {
  return { id: l.id, price: Number(l.price), label: `${l.id} ${l.kind}`, color: levelColor(l.kind) };
}
