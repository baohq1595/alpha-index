// Levels builder (design: Feature set analysis@1.0.0, Levels; Snapshot, Level ids). Pure: stored frames and events in,
// Level[] out. No indicator maths here: swings, ATR and the reference prices come from the engine.
import { createHash } from 'node:crypto';
import {
  D, Decimal, TF_MS, TIMEFRAMES,
  type AnalysisFrame, type InstrumentId, type Level, type LevelKind, type StructureEvent, type Tf,
} from '@alpha/core';

/** Swings within this many ATR (of their timeframe) of each other form one support/resistance zone. */
export const CLUSTER_ATR = 0.25;
/** Swings older than this many bars of their timeframe are not clustered (the newer half of the window). */
export const SWING_LOOKBACK_BARS = 500;
/** Price bucket for level ids: 4 significant digits, so a zone that moves slightly keeps its id. */
const BUCKET_SIG_DIGITS = 4;

export interface LevelsInput {
  instrument: InstrumentId;
  t: number;
  /** mark price (perp) or last trade: distances are measured from it */
  pxRef: Decimal;
  /** the latest frame per timeframe with closeTime <= t */
  frames: Partial<Record<Tf, AnalysisFrame>>;
  /** stored structure events; only those with finalAt <= t are used (D15) */
  events: StructureEvent[];
}

export function priceBucket(price: Decimal): string {
  if (price.isZero()) return '0';
  const step = D(10).pow(price.abs().e - (BUCKET_SIG_DIGITS - 1));
  return price.div(step).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).mul(step).toString();
}

/** 'L' + a stable short hash of (instrument, kind, tf, price bucket). */
export function levelId(instrument: InstrumentId, kind: LevelKind, tf: string, price: Decimal): string {
  return 'L' + createHash('sha256').update(`${instrument}|${kind}|${tf}|${priceBucket(price)}`).digest('hex').slice(0, 10);
}

// reference prices the worker puts in frame.values, with the timeframe their level belongs to
const REF_LEVELS: Array<{ key: string; kind: LevelKind; tf: Tf }> = [
  { key: 'pdh', kind: 'pdh', tf: '1d' }, { key: 'pdl', kind: 'pdl', tf: '1d' },
  { key: 'pwh', kind: 'pwh', tf: '1w' }, { key: 'pwl', kind: 'pwl', tf: '1w' },
  { key: 'sessOpen', kind: 'sess_open', tf: '1d' },
  { key: 'poc', kind: 'poc', tf: '1d' }, { key: 'vah', kind: 'vah', tf: '1d' }, { key: 'val', kind: 'val', tf: '1d' },
];

type Draft = { kind: LevelKind; price: Decimal; tf: Tf; touches: number; sourceEventId?: string };

function atrOf(frames: Partial<Record<Tf, AnalysisFrame>>, tf: Tf): number | null {
  const own = frames[tf]?.values.atr14;
  if (typeof own === 'number' && own > 0) return own;
  for (const k of TIMEFRAMES) {
    const v = frames[k]?.values.atr14;
    if (typeof v === 'number' && v > 0) return v; // the finest timeframe with an ATR
  }
  return null;
}

/** Support/resistance zones: confirmed swings of one timeframe within CLUSTER_ATR x ATR, at least two touches. */
function clusters(swings: StructureEvent[], atr: number, pxRef: Decimal, tf: Tf): Draft[] {
  const width = D(atr).mul(CLUSTER_ATR);
  const sorted = [...swings].sort((a, b) => a.price.comparedTo(b.price) || a.drawnAt - b.drawnAt);
  const out: Draft[] = [];
  let group: StructureEvent[] = [];
  const flush = () => {
    if (group.length >= 2) {
      const sum = group.reduce((s, e) => s.add(e.price), D(0));
      // the mean, at the price precision of the swings themselves
      const dp = Math.max(...group.map((e) => e.price.decimalPlaces()));
      const price = sum.div(group.length).toDecimalPlaces(dp, Decimal.ROUND_HALF_EVEN);
      const latest = group.reduce((a, b) => (b.drawnAt > a.drawnAt ? b : a));
      out.push({ kind: price.lt(pxRef) ? 'sup' : 'res', price, tf, touches: group.length, sourceEventId: latest.id });
    }
    group = [];
  };
  for (const e of sorted) {
    if (group.length && e.price.sub(group[0]!.price).gt(width)) flush();
    group.push(e);
  }
  flush();
  return out;
}

export function buildLevels(input: LevelsInput): Level[] {
  const { instrument, t, pxRef, frames } = input;
  const known = input.events.filter((e) => e.instrument === instrument && e.finalAt <= t);
  const drafts: Draft[] = [];

  // previous day/week high and low, session open, prior-session POC/VAH/VAL: from the finest frame that has them
  for (const r of REF_LEVELS) {
    for (const tf of TIMEFRAMES) {
      const v = frames[tf]?.values[r.key];
      if (typeof v === 'number' && Number.isFinite(v)) {
        drafts.push({ kind: r.kind, price: D(v), tf: r.tf, touches: 0 });
        break;
      }
    }
  }

  for (const tf of TIMEFRAMES) {
    const evs = known.filter((e) => e.tf === tf);
    if (!evs.length) continue;
    const minDrawn = t - SWING_LOOKBACK_BARS * TF_MS[tf];
    const swings = evs.filter((e) => (e.kind === 'swing_high' || e.kind === 'swing_low') && e.drawnAt >= minDrawn);
    // last confirmed swing high and low
    for (const [kind, lk] of [['swing_high', 'swing_h'], ['swing_low', 'swing_l']] as const) {
      const last = swings.filter((e) => e.kind === kind).reduce<StructureEvent | null>((a, b) => (!a || b.drawnAt > a.drawnAt ? b : a), null);
      if (last) drafts.push({ kind: lk, price: last.price, tf, touches: 1, sourceEventId: last.id });
    }
    const atr = atrOf(frames, tf);
    if (atr !== null) drafts.push(...clusters(swings, atr, pxRef, tf));
    // unfilled fair value gaps (lowest priority; the snapshot keeps the nearest levels)
    const filled = new Set(evs.filter((e) => e.kind === 'fvg_filled').map((e) => e.drawnAt));
    for (const e of evs) {
      if ((e.kind === 'fvg_up' || e.kind === 'fvg_down') && e.drawnAt >= minDrawn && !filled.has(e.drawnAt)) {
        drafts.push({ kind: 'fvg', price: e.price, tf, touches: 0, sourceEventId: e.id });
      }
    }
  }

  const seen = new Set<string>();
  const levels: Level[] = [];
  for (const d of drafts) {
    const id = levelId(instrument, d.kind, d.tf, d.price);
    if (seen.has(id)) continue;
    seen.add(id);
    const atr = atrOf(frames, d.tf);
    const diff = d.price.sub(pxRef);
    levels.push({
      id, kind: d.kind, price: d.price, tf: d.tf, touches: d.touches,
      distPct: diff.div(pxRef).mul(100).toNumber(),
      distAtr: atr === null ? 0 : diff.div(atr).toNumber(),
      ...(d.sourceEventId ? { sourceEventId: d.sourceEventId } : {}),
    });
  }
  return levels.sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct) || a.id.localeCompare(b.id));
}
