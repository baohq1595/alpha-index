import type { Candle, CandleRow, Level, StructureEvent, Timeframe } from '../api/types';
import type { ChartBar, EventMarker, LevelLine } from './types';
import { eventName, levelName, patternName, tfName } from './names';

const MIN = 60_000;
export const TF_MS: Record<Timeframe, number> = { '15m': 15 * MIN, '1h': 60 * MIN, '4h': 240 * MIN, '1d': 1440 * MIN };

// Display boundary: the API sends decimal strings; the chart libraries draw doubles.
export function toChartBar(c: Candle): ChartBar {
  return { time: c.t, open: Number(c.o), high: Number(c.h), low: Number(c.l), close: Number(c.c), volume: Number(c.v) };
}

/**
 * The chart's bars: the closed bars in time order, then the venue's forming bar when it follows them. Stream prices
 * then move that bar; without it the chart would open the bar at the first stream price after the page loaded.
 */
export function withForming(closed: Candle[], forming: Candle | null | undefined): ChartBar[] {
  const bars = closed.map(toChartBar).sort((a, b) => a.time - b.time);
  if (forming && forming.t > (bars.at(-1)?.time ?? -Infinity)) bars.push(toChartBar(forming));
  return bars;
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
/** Whether a level kind is a ceiling (res), a floor (sup) or neither. */
export const levelSide = (kind: string): 'res' | 'sup' | null => (RES.has(kind) ? 'res' : SUP.has(kind) ? 'sup' : null);

export function levelColor(kind: string): string {
  if (kind === 'stop') return '#f43f5e';
  if (kind === 'target') return '#22c55e';
  if (kind === 'entry') return '#e4e4e7';
  if (RES.has(kind)) return '#f87171';
  if (SUP.has(kind)) return '#4ade80';
  return '#fbbf24'; // poc, sess_open, fvg, ...
}

const PLAN_KINDS = new Set(['entry', 'stop', 'target']);

/** Which of several levels at one price names the label: the plan's own lines, then tested levels, then the rest. */
const KIND_RANK: Record<string, number> = { stop: 0, target: 0, entry: 0, res: 1, sup: 1, swing_h: 2, swing_l: 2, pwh: 3, pwl: 3, pdh: 3, pdl: 3, poc: 4, vah: 4, val: 4, sess_open: 5, fvg: 6 };
const rank = (l: Level) => (KIND_RANK[l.kind] ?? 9) * 100 - l.touches;

const levelText = (l: Level) => `${levelName(l.kind)} ${tfName(l.tf)}`;

/**
 * Levels closer than `minGap` (price units) are drawn as one line with one label, so labels never sit on top of each
 * other. The line sits at the leading level's price; the label names it and counts the rest.
 */
export function toLevelLines(levels: Level[], minGap = 0): LevelLine[] {
  const sorted = [...levels].filter((l) => Number.isFinite(Number(l.price))).sort((a, b) => Number(a.price) - Number(b.price));
  const groups: Level[][] = [];
  for (const l of sorted) {
    const g = groups.at(-1);
    if (g && Number(l.price) - Number(g[0]!.price) < minGap) g.push(l);
    else groups.push([l]);
  }
  return groups.map((g) => {
    const [lead, ...rest] = [...g].sort((a, b) => rank(a) - rank(b));
    const label = rest.length === 0 ? levelText(lead!) : rest.length === 1 ? `${levelText(lead!)} · ${levelText(rest[0]!)}` : `${levelText(lead!)} +${rest.length} more`;
    const plan = PLAN_KINDS.has(lead!.kind);
    return { id: lead!.id, price: Number(lead!.price), label, color: levelColor(lead!.kind), ...(plan ? { plan } : {}) };
  });
}

/** A gap for toLevelLines that keeps labels apart on screen: about 5% of the recent bars' price range. */
export function labelGap(bars: ChartBar[] | null, lookback = 150): number {
  if (!bars?.length) return 0;
  const recent = bars.slice(-lookback);
  const hi = Math.max(...recent.map((b) => b.high));
  const lo = Math.min(...recent.map((b) => b.low));
  return (hi - lo) * 0.05;
}

/** Bullish breaks and gaps sit under the bar, bearish ones over it. */
const BULLISH = /_up$|_low$/;
const markerColor = (kind: string, up: boolean) => (kind === 'fvg_filled' ? '#a1a1aa' : up ? '#22c55e' : '#ef4444');

export function toEventMarker(e: StructureEvent, tfMs: number): EventMarker {
  const up = BULLISH.test(e.kind);
  return {
    id: e.id, time: Math.floor(e.drawnAt / tfMs) * tfMs, price: Number(e.price),
    label: `${eventName(e.kind)} ${tfName(e.tf)}`, color: markerColor(e.kind, up), position: up ? 'below' : 'above',
  };
}

/**
 * Events on the same side within `nearBars` displayed bars of each other share one label ("Gap filled 15m, 1h"),
 * so events on one bar, or a run of neighbouring bars, do not print over each other. The label sits on the group's
 * first bar; coloured events win over the grey "gap filled".
 */
export function toEventMarkers(events: StructureEvent[], tfMs: number, nearBars = 3): EventMarker[] {
  const groups: StructureEvent[][] = [];
  const start = new Map<StructureEvent[], number>();
  const bar = (e: StructureEvent) => Math.floor(e.drawnAt / tfMs) * tfMs;
  const side = (e: StructureEvent) => BULLISH.test(e.kind);
  for (const e of [...events].sort((x, y) => x.drawnAt - y.drawnAt)) {
    const g = groups.findLast((x) => side(x[0]!) === side(e));
    if (g && bar(e) - start.get(g)! <= nearBars * tfMs) g.push(e);
    else {
      const n = [e];
      groups.push(n);
      start.set(n, bar(e));
    }
  }
  return groups.map((g) => {
    const one = toEventMarker(g[0]!, tfMs);
    if (g.length === 1) return one;
    const byName = new Map<string, string[]>();
    for (const e of g) byName.set(eventName(e.kind), [...(byName.get(eventName(e.kind)) ?? []), tfName(e.tf)]);
    const label = [...byName].map(([name, tfs]) => `${name} ${[...new Set(tfs)].join(', ')}`).join(' · ');
    const lead = g.find((e) => e.kind !== 'fvg_filled') ?? g[0]!;
    const up = one.position === 'below';
    const prices = g.map((e) => Number(e.price));
    return { ...one, id: lead.id, label, color: markerColor(lead.kind, up), price: up ? Math.min(...prices) : Math.max(...prices) };
  }).sort((a, b) => a.time - b.time);
}

/**
 * Candle patterns (WP-51) as one grey marker above the bar that holds each pattern bar's close: "Engulfing 4h". The
 * plan view prints the same rows. Patterns are context, not signals, so they stay quieter than structure events.
 */
export function toPatternMarkers(rows: CandleRow[], tfMs: number, bars: ChartBar[] | null): EventMarker[] {
  const out: EventMarker[] = [];
  for (const r of rows) {
    if (!r.names.length) continue;
    const time = Math.floor(r.closeTime / tfMs) * tfMs;
    const bar = bars?.find((b) => b.time === time);
    if (!bar) continue;
    out.push({
      id: `P-${r.tf}-${r.closeTime}`, time, price: bar.high, position: 'above', color: '#a1a1aa',
      label: `${r.names.map(patternName).join(', ')} ${tfName(r.tf)}`,
    });
  }
  return out.sort((a, b) => a.time - b.time);
}
