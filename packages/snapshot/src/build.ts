import {
  D, DAY_MS, lastClosedBarClose, MARKET_WIDE, OnchainBlockSchema, SentimentBlockSchema, TF_MS,
  type AnalysisFrame, type Block, type ContextBlockKind, type ContextSource, type Decimal, type InstrumentId, type Level, type StructureEvent, type Tf,
} from '@alpha/core';
import { AttentionRepo, type MarketRepo } from '@alpha/db';
import { canonicalJson, sha256 } from './canonical.ts';
import { shownPatterns } from './patterns.ts';
import { MTF_TFS, type AttentionBlock, type CandleRow, type EventFacts, type MtfRow, type PlanView, type PositionView, type RiskView, type Snapshot } from './types.ts';

export interface LevelInput {
  instrument: InstrumentId;
  t: number;
  pxRef: Decimal;
  frames: Partial<Record<Tf, AnalysisFrame>>;
  events: StructureEvent[];
}

export interface MaxAges {
  /** grace after a bar closes before its frame counts as late */
  barGraceMs: number;
  oiMs: number;
  depthMs: number;
}
export const DEFAULT_MAX_AGES: MaxAges = { barGraceMs: 60_000, oiMs: 10 * 60_000, depthMs: 5 * 60_000 };

/** Everything snapshot() reads. All lookups are point-in-time at t, so the result is pure given the stores. */
export interface SnapshotSources {
  market: MarketRepo;
  analysisVersion: string;
  /** mark price (perp) or last trade (spot) known at t; when absent the close of the finest stored timeframe is used */
  pxRef?(instrument: InstrumentId, t: number): { price: Decimal; ts: number; src: string } | undefined;
  levels(input: LevelInput): Level[];
  risk(instrument: InstrumentId, t: number): RiskView;
  position?(instrument: InstrumentId, t: number): { position?: PositionView; plan?: PlanView };
  maxAges?: Partial<MaxAges>;
  /**
   * The configured context sources (CONTEXT_SOURCES), in preference order (WP-39). Only what was stored by the sync
   * job is read, point in time; none configured or nothing stored means the block is absent (rendered "unknown").
   */
  context?: ReadonlyArray<Pick<ContextSource, 'id' | 'block' | 'maxAgeMs'>>;
}

const STRUCTURE_PER_TF = 3;
const LEVEL_EVENTS_PER_TF = 200;

/**
 * `asOf` is when the reader runs (default t): candle rows ingested after it are invisible. A scan passes its scan time
 * (bar close + lag), so the reference price is the close of the bar that just closed, not the one before.
 */
export function snapshot(src: SnapshotSources, instrument: InstrumentId, t: number, asOf = t): Snapshot {
  const m = src.market;
  const ages = { ...DEFAULT_MAX_AGES, ...src.maxAges };
  const inst = m.instrument(instrument);
  if (!inst) throw new Error(`unknown instrument ${instrument}`);
  const px = src.pxRef?.(instrument, t) ?? lastClose(m, instrument, t, asOf);
  if (!px) throw new Error(`no reference price for ${instrument} at ${t}`);
  const v = src.analysisVersion;

  // mtf: the frame of the last closed bar per timeframe
  const frames: Partial<Record<Tf, AnalysisFrame>> = {};
  const rows: MtfRow[] = [];
  let mtfStale = false;
  let mtfAsOf = 0;
  for (const tf of MTF_TFS) {
    const f = m.frameAt(instrument, tf, v, t);
    const due = lastClosedBarClose(tf, t - ages.barGraceMs);
    if (!f || f.closeTime < due) mtfStale = true;
    if (!f) continue;
    frames[tf] = f;
    mtfAsOf = Math.max(mtfAsOf, f.closeTime); // newest close; lateness per row sets stale
    rows.push(mtfRow(tf, f));
  }

  // candle patterns of the same bars the mtf rows describe; a frame stored before patterns were kept has none
  const candleRows: CandleRow[] = [];
  for (const tf of MTF_TFS) {
    const f = frames[tf];
    const p = f && m.patternsAsOf(instrument, tf, v, t, 1)[0];
    if (f && p && p.closeTime === f.closeTime && p.patterns !== null) candleRows.push({ tf, closeTime: f.closeTime, names: shownPatterns(v, p.patterns) });
  }

  const events: StructureEvent[] = [];
  const recent: StructureEvent[] = [];
  for (const tf of MTF_TFS) {
    const evs = m.eventsAsOf(instrument, tf, v, t, LEVEL_EVENTS_PER_TF);
    events.push(...evs);
    recent.push(...evs.slice(0, STRUCTURE_PER_TF));
  }
  const levels = src.levels({ instrument, t, pxRef: px.price, frames, events })
    .slice()
    .sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct) || a.id.localeCompare(b.id));

  const ab = { asOf: mtfAsOf, src: v, stale: mtfStale };
  const snap: Snapshot = {
    instrument, venue: inst.venue, market: inst.market, canonical: inst.canonical, t,
    tickSize: inst.tickSize, stepSize: inst.stepSize,
    pxRef: px.price, pxRefAt: px.ts, src: px.src, analysisVersion: v,
    mtf: { ...ab, rows },
    levels: { ...ab, items: levels },
    structure: { ...ab, recent },
    liquidity: liquidity(m, instrument, t, ages.depthMs, inst.venue),
    events: { asOf: t, src: 'listings', stale: false, ...eventFacts(m, inst, t) },
    risk: src.risk(instrument, t),
  };
  if (candleRows.length) snap.candles = { ...ab, rows: candleRows };
  const deriv = derivBlock(m, instrument, t, ages.oiMs, inst.venue);
  if (deriv) snap.deriv = deriv;
  const positioning = positioningBlock(m, instrument, t, inst.venue);
  if (positioning) snap.positioning = positioning;
  const sentiment = contextBlock(m, src.context, 'sentiment', MARKET_WIDE, t, (p) => SentimentBlockSchema.safeParse(p));
  if (sentiment) snap.sentiment = sentiment;
  const onchain = contextBlock(m, src.context, 'onchain', inst.canonical.toUpperCase(), t, (p) => OnchainBlockSchema.safeParse(p));
  if (onchain) snap.onchain = onchain;
  const att = attentionBlock(m, instrument, t);
  if (att) snap.attention = att;
  const pos = src.position?.(instrument, t);
  if (pos?.position) snap.position = pos.position;
  if (pos?.plan) snap.plan = pos.plan;
  return snap;
}

/** The latest radar event on the instrument known at t, from the last 24 h (attention_events, market.db 0006). */
function attentionBlock(m: MarketRepo, instrument: InstrumentId, t: number): Block<AttentionBlock> | undefined {
  const e = new AttentionRepo(m.db).events({ from: t - DAY_MS, to: t, instrument, limit: 1 })[0];
  if (!e) return undefined;
  const n = (k: string) => (typeof e.facts[k] === 'number' ? (e.facts[k] as number) : null);
  return {
    asOf: e.finalAt, src: e.version, stale: false,
    eventId: e.id, label: e.label, tf: e.tf, closeTime: e.closeTime, rvol: n('rvol_trigger'), tradesX: n('trades_x'), takerShare: n('taker_share'),
    oiChg24hPct: n('oi_chg_24h_pct'), funding8h: n('funding_8h'), moveAtr: n('move_atr'), mcapUsd: n('mcap_usd'),
  };
}

/** sha256 of the canonical JSON: the same inputs always give the same hash. */
export const snapshotHash = (s: Snapshot): string => sha256(canonicalJson(s));

/** The close of the finest timeframe stored (15m live; 1h, 4h or 1d in backfilled history). */
function lastClose(m: MarketRepo, instrument: InstrumentId, t: number, asOf: number): { price: Decimal; ts: number; src: string } | undefined {
  for (const tf of ['15m', '1h', '4h', '1d'] as const) {
    const c = m.lastCandles(instrument, tf, 1, t, asOf)[0];
    if (c) return { price: c.close, ts: c.closeTime, src: `candle_${c.tf}` };
  }
  return undefined;
}

const num = (f: AnalysisFrame, k: string): number | null => {
  const x = f.values[k];
  return typeof x === 'number' && Number.isFinite(x) ? x : null;
};

function mtfRow(tf: MtfRow['tf'], f: AnalysisFrame): MtfRow {
  return {
    tf, chgPct: num(f, 'chgPct'), rsi14: num(f, 'rsi14'), ema20DistAtr: num(f, 'ema20DistAtr'), ema50SlopePct: num(f, 'ema50SlopePct'),
    adx14: num(f, 'adx14'), atrPct: num(f, 'atrPct'), atrPctile180: num(f, 'atrPctile180'), bbWidthPctile: num(f, 'bbWidthPctile'),
    donchPos20: num(f, 'donchPos20'), volXAvg: num(f, 'volXAvg'), structure: f.structure, warm: f.warm, closeTime: f.closeTime,
  };
}

function liquidity(m: MarketRepo, instrument: InstrumentId, t: number, maxAge: number, venue: string): Snapshot['liquidity'] {
  const d = m.depthAt(instrument, t);
  if (!d) return { asOf: 0, src: venue, stale: true, spreadBps: 0, depth1PctUsd: D(0), depth2PctUsd: D(0) };
  return {
    asOf: d.ts, src: venue, stale: t - d.ts > maxAge, spreadBps: d.spreadBps, depth1PctUsd: D(d.depth1PctUsd), depth2PctUsd: D(d.depth2PctUsd),
    // only when set, so an uncapped snapshot (and its hash) is what it was before the flag existed
    ...(d.depth1PctCapped ? { depth1PctCapped: true as const } : {}), ...(d.depth2PctCapped ? { depth2PctCapped: true as const } : {}),
  };
}

function derivBlock(m: MarketRepo, instrument: InstrumentId, t: number, maxAge: number, venue: string): Snapshot['deriv'] {
  const rows = m.funding(instrument, t - 30 * DAY_MS, t);
  const last = rows.at(-1);
  if (!last) return undefined;
  const per8h = (r: (typeof rows)[number]) => r.rate.mul(8).div(r.intervalH);
  const cur = per8h(last);
  const below = rows.filter((r) => per8h(r).lte(cur)).length;
  const oi = m.oiAt(instrument, t);
  const oiPrev = m.oiAt(instrument, t - DAY_MS);
  const oiChg = oi && oiPrev && !oiPrev.oiUsd.isZero() ? round(oi.oiUsd.div(oiPrev.oiUsd).minus(1).mul(100).toNumber(), 2) : null;
  const asOf = Math.max(last.fundingTime, oi?.ts ?? 0);
  return {
    asOf, src: venue, stale: !oi || t - oi.ts > maxAge,
    funding8h: cur, fundingPctile30d: Math.round((below / rows.length) * 100), oiChg24hPct: oiChg, basisPct: null,
  };
}

const Z_DAYS = 90;
/** a sample older than this at t marks the block stale (samples are published 5-15 minutes after their timestamp) */
const POSITIONING_MAX_AGE_MS = 2 * 60 * 60_000;

/** Statistics of a non-price input (as fundingPctile30d above), not an indicator: no candle goes in. */
function positioningBlock(m: MarketRepo, instrument: InstrumentId, t: number, venue: string): Snapshot['positioning'] {
  const day = Math.floor(t / DAY_MS) * DAY_MS;
  // one day more than the z window: the day before also gets its z-score
  const rows = m.longShortDaily(instrument, day - Z_DAYS * DAY_MS, t);
  const today = rows.at(-1);
  if (!today || today.day !== day) return undefined;
  return {
    asOf: today.last, src: venue, stale: t - today.last > POSITIONING_MAX_AGE_MS,
    day, hours: today.hours, globalLs: round(today.mean, 4), globalLsZ90d: zOf(rows, day), globalLsZ90dPrev: zOf(rows, day - DAY_MS),
  };
}

/** z-score of day `end`'s mean ratio against the 90 daily means ending that day; null unless all 90 days have samples */
function zOf(rows: ReadonlyArray<{ day: number; mean: number }>, end: number): number | null {
  const win = rows.filter((r) => r.day > end - Z_DAYS * DAY_MS && r.day <= end);
  if (win.length !== Z_DAYS || win.at(-1)!.day !== end) return null; // one row per day: all 90 days have samples
  let sum = 0;
  for (const r of win) sum += r.mean;
  const mean = sum / Z_DAYS;
  let ss = 0;
  for (const r of win) ss += (r.mean - mean) ** 2;
  const sd = Math.sqrt(ss / (Z_DAYS - 1));
  return sd > 0 ? (win.at(-1)!.mean - mean) / sd : null; // not rounded: families compare it with a threshold
}

/**
 * A context block at t from the first configured source of that kind that has a fresh one, else the first stale one.
 * A stored payload that no longer parses with the kind's schema is skipped, never patched up.
 */
export function contextBlock<B>(
  m: MarketRepo, sources: SnapshotSources['context'], kind: ContextBlockKind, canonical: string, t: number,
  parse: (payload: unknown) => { success: true; data: B } | { success: false },
): Block<B> | undefined {
  let stale: Block<B> | undefined;
  for (const c of sources ?? []) {
    if (c.block !== kind) continue;
    const b = m.contextBlockAt(c.id, kind, canonical, t, c.maxAgeMs);
    if (!b) continue;
    const p = parse(b);
    if (!p.success) continue;
    const block = { ...p.data, asOf: b.asOf, src: b.src, stale: b.stale };
    if (!b.stale) return block;
    stale ??= block;
  }
  return stale;
}

export const UNLOCK_HORIZON_MS = 30 * DAY_MS;
const SUPPLY_UNLOCK_KINDS = new Set(['team', 'investor']);

/**
 * Event risk at t, point in time: the listing date from the listings calendar (else the venue's onboard date), a
 * delisting notice once announced, and the coin's unlocks in (t, t + 30 days]. Unlocks are by coin, not instrument,
 * so every venue's pair of a coin sees the same schedule.
 */
export function eventFacts(m: MarketRepo, inst: { id: InstrumentId; canonical: string; onboardAt?: number }, t: number): EventFacts {
  const evs = m.listingEvents(inst.id, t);
  const listedAt = evs.find((e) => e.event === 'listed')?.eventAt ?? inst.onboardAt;
  const notice = evs.find((e) => e.event === 'delist_notice' || e.event === 'delisted');
  const unlocks = m.unlocks(inst.canonical, t, t + UNLOCK_HORIZON_MS);
  const known = unlocks.length > 0 || m.hasUnlockSchedule(inst.canonical);
  const next = unlocks[0];
  const pct = unlocks.filter((u) => SUPPLY_UNLOCK_KINDS.has(u.kind)).reduce((a, u) => a + u.pctSupply, 0);
  return {
    listingAgeDays: listedAt !== undefined && listedAt <= t ? (t - listedAt) / DAY_MS : null,
    delistNotice: notice !== undefined,
    ...(notice ? { delistAt: notice.eventAt } : {}),
    unlockPct30d: known ? Math.round(pct * 1000) / 1000 : null,
    ...(next ? { nextUnlock: { at: next.unlockAt, pctSupply: next.pctSupply, kind: next.kind } } : {}),
  };
}

const round = (x: number, dp: number): number => Math.round(x * 10 ** dp) / 10 ** dp;

/** Bars between an event's drawnAt and t on its timeframe (used by renderers). */
export const barsAgo = (e: StructureEvent, t: number): number => Math.max(0, Math.floor((t - e.drawnAt) / TF_MS[e.tf]));
