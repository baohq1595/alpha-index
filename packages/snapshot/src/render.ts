import type { Level, StructureEvent } from '@alpha/core';
import { barsAgo } from './build.ts';
import { sha256 } from './canonical.ts';
import { D } from '@alpha/core';
import { canon, fixed, hms, iso, money, pct, pricePct } from './format.ts';
import { patternLabel } from './patterns.ts';
import { refOf } from './refs.ts';
import type { Block, CandleRow, MtfRow, Snapshot, View } from './types.ts';

/**
 * Bump on any change to the rendered text: the memo key includes it. 4 (WP-50): the structure line carries state
 * changes only (breaks, changes of character, gaps); confirmed swings reach the reader as levels. The design numbers
 * renders from 1 to 3 before the analysis engine, so the engine render is 4. 5 (WP-15): unlock_30d says "unknown" when
 * no schedule is stored (it said "none"), adds the team+investor total, and a delist notice carries its date.
 * 6 (WP-39): a `sentiment:` line (market-wide fear and greed) in the plan view and the brief; "unknown" when no context
 * source has a block. The source's name is not printed, so swapping sources leaves the text unchanged.
 * 7 (R2 step 0): level and event ids print as short refs (letter + 6 hex, longer only on a clash in the snapshot,
 * see refs.ts); stored ids are unchanged and `resolveRef` maps a ref back.
 * 8 (WP-51): a `candles:` line after the structure line in the plan and triage views, with the candle patterns of the
 * last closed bar per timeframe (the analysis version's shown list); no line when no frame has stored patterns.
 * 9 (WP-37): an `onchain:` line (holder concentration, liquidity per source, warnings) in the plan and triage views,
 * after the events line; no line for a coin with no on-chain block (every perp-only coin).
 * 10 (attention radar): an `attention:` line after the on-chain line in the plan and triage views, with the latest
 * radar event of the last 24 h (label and trading facts); no line for a coin without one.
 * 11 (open item 13): a depth band the sampled book did not reach prints as `depth_1pct=≥$10.8M` (a lower bound).
 */
export const RENDER_VERSION = 11;
export const PLAN_LEVELS = 8;
const SWING_KINDS = new Set<StructureEvent['kind']>(['swing_high', 'swing_low']);

export interface Overlay {
  /** the levels the view prints, in print order */
  levels: Level[];
  /** the structure events the view prints, in print order */
  events: StructureEvent[];
  /** the candle-pattern rows the view prints (timeframes with at least one shown pattern), WP-51 */
  candles: CandleRow[];
}

/**
 * The levels and events a view shows. The renderer prints exactly these and the chart draws exactly these, so the
 * owner sees the L and E IDs the rules and the LLM saw.
 */
export function overlay(s: Snapshot, view: 'plan' | 'triage'): Overlay {
  const states = s.structure.recent.filter((e) => !SWING_KINDS.has(e.kind));
  const candles = (s.candles?.rows ?? []).filter((r) => r.names.length);
  if (view === 'plan') return { levels: s.levels.items.slice(0, PLAN_LEVELS), events: states, candles };
  // guardian view: only the levels and events that touch the plan, plus the nearest level each side
  const ref = new Set<string>([...(s.position ? [s.position.stopLevelId, ...s.position.targetLevelIds] : []), ...(s.plan ? [s.plan.levelId] : [])]);
  const items = s.levels.items;
  const above = items.find((l) => l.price.gt(s.pxRef));
  const below = items.find((l) => l.price.lte(s.pxRef));
  return {
    levels: items.filter((l) => ref.has(l.id) || l === above || l === below),
    events: states.filter((e) => (e.levelId !== undefined && ref.has(e.levelId)) || barsAgo(e, s.t) <= 3),
    candles,
  };
}

export interface Rendered { text: string; hash: string; renderVersion: number; view: View }

const done = (lines: string[], view: View): Rendered => {
  const text = lines.join('\n');
  return { text, hash: sha256(`${RENDER_VERSION}\n${text}`), renderVersion: RENDER_VERSION, view };
};

export function render(s: Snapshot, view: View): Rendered {
  return done(view === 'plan' ? planLines(s) : view === 'triage' ? triageLines(s) : [briefLine(s)], view);
}

export interface BriefInput {
  t: number;
  risk: Snapshot['risk'];
  equity?: string;
  openTrades: number;
  snapshots: Snapshot[];
}

/** Portfolio roll-up plus one line per instrument (R0: no ledger yet). */
export function renderBrief(b: BriefInput): Rendered {
  return done([
    `## BRIEF | render_v=${RENDER_VERSION} | as_of=${iso(b.t)}`,
    `risk_engine: ${riskText(b.risk)} | open_trades=${b.openTrades}${b.equity ? ` | equity=$${b.equity}` : ''}`,
    sentimentLine(b.t, b.snapshots[0]?.sentiment),
    'watch (sym,px_ref,chg_1d,chg_4h,struct_1d/4h,atr_1d,funding_8h,flags)',
    ...b.snapshots.slice().sort((x, y) => x.instrument.localeCompare(y.instrument)).map(briefLine),
  ], 'brief');
}

function header(s: Snapshot): string[] {
  const age = Math.max(0, Math.round((s.t - s.pxRefAt) / 1000));
  return [
    `## SNAPSHOT ${s.instrument} ${s.market} | render_v=${RENDER_VERSION} | analysis=${s.analysisVersion.replace(/^analysis@/, '')} | as_of=${iso(s.t)} | age_s=${age} | src=${s.src}`,
    `px_ref=${canon(s.pxRef)} ; all prices below are % from px_ref, + = above; computed by the analysis engine, do not recompute`,
  ];
}

const stamp = (s: Snapshot, b: Block<object>): string =>
  b.stale ? `[STALE age_s=${b.asOf ? Math.round((s.t - b.asOf) / 1000) : 'n/a'}]` : `[as_of ${hms(b.asOf)}]`;

function mtfLines(s: Snapshot): string[] {
  return [
    `mtf (rows oldest->newest timeframe; chg%,rsi14,ema20_dist_atr,adx14,atr%,atr_pctile,vol_x_avg,structure) ${stamp(s, s.mtf)}`,
    'tf,chg,rsi,ema20,adx,atr,atr_p,vol,struct',
    ...s.mtf.rows.map(mtfCsv),
  ];
}

function mtfCsv(r: MtfRow): string {
  const vol = r.volXAvg === null ? '-' : `${r.volXAvg.toFixed(1)}x`;
  const row = [r.tf, fixed(r.chgPct, 1, true), fixed(r.rsi14, 0), fixed(r.ema20DistAtr, 1, true), fixed(r.adx14, 0),
    fixed(r.atrPct, 1), fixed(r.atrPctile180, 0), vol, r.structure];
  return row.join(',') + (r.warm ? '' : ',cold');
}

function levelText(l: Level, s: Snapshot): string {
  // the source event id stays in the snapshot, not the text: at ~8 tokens an id it cost ~40 tokens per plan view (WP-50 measurement)
  const extra = l.touches > 1 ? `${l.tf},${l.touches} touches` : l.tf;
  return `${refOf(s, l.id)} ${l.kind} ${pricePct(l.price, s.pxRef)} (${extra})`;
}
const levelsLine = (s: Snapshot, items: Level[]): string =>
  `levels: ${items.length ? items.map((l) => levelText(l, s)).join(' | ') : 'none'} ${stamp(s, s.levels)}`;

function eventText(e: StructureEvent, s: Snapshot): string {
  const n = barsAgo(e, s.t);
  return `${refOf(s, e.id)} ${e.kind} ${e.tf} ${pricePct(e.price, s.pxRef)} (${n} bar${n === 1 ? '' : 's'} ago)`;
}
const structureLine = (s: Snapshot, evs: StructureEvent[]): string =>
  `structure: ${evs.length ? evs.map((e) => eventText(e, s)).join(' | ') : 'none'} ${stamp(s, s.structure)}`;

/** Patterns that fired on the last closed bar of each timeframe; timeframes with none are left out. */
function candleLines(s: Snapshot, rows: CandleRow[]): string[] {
  const b = s.candles;
  if (!b) return [];
  return [`candles: ${rows.length ? rows.map((r) => `${r.tf} ${r.names.map(patternLabel).join(',')}`).join(' | ') : 'none'} (last closed bar) ${stamp(s, b)}`];
}

function derivLines(s: Snapshot): string[] {
  const d = s.deriv;
  if (!d) return [];
  const oi = d.oiChg24hPct === null ? 'n/a' : pct(d.oiChg24hPct);
  const basis = d.basisPct === null ? 'n/a' : pct(d.basisPct);
  return [`deriv: funding_8h=${pct(d.funding8h.mul(100).toNumber())} pctile_30d=${d.fundingPctile30d} | oi_chg_24h=${oi} | basis=${basis} ${stamp(s, d)}`];
}

const liqLine = (s: Snapshot): string =>
  `liq: spread=${s.liquidity.spreadBps.toFixed(1)}bps depth_1pct=${s.liquidity.depth1PctCapped ? '≥' : ''}${money(s.liquidity.depth1PctUsd)} depth_2pct=${s.liquidity.depth2PctCapped ? '≥' : ''}${money(s.liquidity.depth2PctUsd)} ${stamp(s, s.liquidity)}`;

function eventsLine(s: Snapshot): string {
  const e = s.events;
  // no stored schedule is "unknown", never "none": the reader must not take missing data for no unlock
  const unlock = e.unlockPct30d === null ? 'unknown'
    : e.nextUnlock ? `${iso(e.nextUnlock.at).slice(0, 10)} ${e.nextUnlock.pctSupply}% ${e.nextUnlock.kind} (team+investor ${e.unlockPct30d}%)` : 'none';
  const delist = e.delistNotice ? `yes${e.delistAt ? `(${iso(e.delistAt).slice(0, 16)}Z)` : ''}` : 'no';
  return `events: listing_age_d=${e.listingAgeDays === null ? 'n/a' : Math.floor(e.listingAgeDays)} delist_notice=${delist} unlock_30d=${unlock}`;
}

/**
 * Market-wide sentiment. The value is daily, so as_of carries the date. Missing is "unknown", never a guessed value;
 * a block older than its source's max age prints STALE with its age.
 */
function sentimentLine(t: number, b: Snapshot['sentiment']): string {
  if (!b) return 'sentiment: fear_greed=unknown';
  const when = b.stale ? `[STALE age_s=${Math.round((t - b.asOf) / 1000)}]` : `[as_of ${iso(b.asOf).slice(0, 16)}Z]`;
  return `sentiment: fear_greed=${b.fearGreed} (${b.label}) ${when}`;
}

/**
 * On-chain facts of the coin: warnings first (holder concentration leads), the adjusted top-10 share (contracts,
 * locked, LP, burn and tagged holders left out) next to the raw one, and liquidity per source: the sources can
 * disagree by orders of magnitude, so each is shown by name.
 */
function onchainLines(s: Snapshot): string[] {
  const b = s.onchain;
  if (!b) return [];
  const warn = b.warnings.length ? `WARN=${b.warnings.join(',')} ` : '';
  const share = (x: number | null) => (x === null ? 'unknown' : `${x}%`);
  const liq = b.liquidity.length ? b.liquidity.map((l) => `${l.src}=${money(D(l.usd))}`).join(' ') : 'unknown';
  return [`onchain: ${warn}top10_adj=${share(b.top10AdjPct)} top_holder=${share(b.topHolderAdjPct)} top10_raw=${share(b.top10RawPct)} (${b.excludedHolders}/10 left out) holders=${b.holderCount ?? 'n/a'} liq ${liq} ${stamp(s, b)}`];
}

/** The latest radar event: a label is what happened (not a direction call), then the trading facts behind it. */
function attentionLines(s: Snapshot): string[] {
  const a = s.attention;
  if (!a) return [];
  const x = (v: number | null, dp: number, suffix = '') => (v === null ? 'n/a' : `${v.toFixed(dp)}${suffix}`);
  const sg = (v: number | null, dp: number, suffix = '') => (v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(dp)}${suffix}`);
  const ago = Math.max(0, Math.round((s.t - a.closeTime) / 3_600_000));
  return [`attention: ${a.label} ${a.tf} close ${iso(a.closeTime + 1).slice(0, 16)}Z (${ago}h ago) rvol=${x(a.rvol, 1, 'x')} trades=${x(a.tradesX, 1, 'x')} taker_buy=${x(a.takerShare, 2)} oi_chg_24h=${sg(a.oiChg24hPct, 1, '%')} funding_8h=${sg(a.funding8h === null ? null : a.funding8h * 100, 3, '%')} move=${sg(a.moveAtr, 1, 'atr')} mcap=${a.mcapUsd === null ? 'n/a' : money(D(a.mcapUsd))}`];
}

function riskText(r: Snapshot['risk']): string {
  const ne = r.newEntry === 'ALLOWED' ? 'ALLOWED' : `BLOCKED(${r.newEntry.blocked.join(',')})`;
  return `state=${r.state} heat=${r.heatPct.toFixed(1)}%/${r.heatCapPct.toFixed(1)}% new_entry=${ne}`;
}

/** Decisive state goes last, next to the question. */
function decisive(s: Snapshot): string[] {
  const out: string[] = [];
  const p = s.position;
  if (p) {
    const liq = p.liqDistPct === null ? 'n/a' : pct(p.liqDistPct);
    const tgts = p.targetLevelIds.map((id, i) => ` tgt${i + 1}=${refOf(s, id)}`).join('');
    out.push(`position: ${p.id} ${p.side} entry=${pricePct(p.entry, s.pxRef)} stop=${refOf(s, p.stopLevelId)}${tgts} R_open=${fixed(p.rOpen, 2, true)} liq_dist=${liq} risk=${p.riskPct.toFixed(2)}%`);
  }
  if (s.plan) out.push(`invalidation: ${JSON.stringify(s.plan.invalidation)} (${refOf(s, s.plan.levelId)})`);
  return out;
}

function planLines(s: Snapshot): string[] {
  const o = overlay(s, 'plan');
  return [
    ...header(s), ...mtfLines(s),
    levelsLine(s, o.levels),
    structureLine(s, o.events), ...candleLines(s, o.candles),
    ...derivLines(s), liqLine(s), eventsLine(s), ...onchainLines(s), ...attentionLines(s), sentimentLine(s.t, s.sentiment), `risk_engine: ${riskText(s.risk)}`,
    ...decisive(s),
  ];
}

/** Guardian view: only the levels and events that touch the plan, plus the nearest level each side. */
function triageLines(s: Snapshot): string[] {
  const o = overlay(s, 'triage');
  return [
    ...header(s), ...mtfLines(s),
    levelsLine(s, o.levels), structureLine(s, o.events), ...candleLines(s, o.candles),
    ...derivLines(s), liqLine(s), eventsLine(s), ...onchainLines(s), ...attentionLines(s), `risk_engine: ${riskText(s.risk)}`,
    ...decisive(s),
  ];
}

function briefLine(s: Snapshot): string {
  const r = (tf: string) => s.mtf.rows.find((x) => x.tf === tf);
  const d1 = r('1d');
  const h4 = r('4h');
  const flags = [s.mtf.stale ? 'stale' : '', s.events.delistNotice ? 'delist' : '', s.liquidity.stale ? 'liq_stale' : ''].filter(Boolean).join('+') || '-';
  const funding = s.deriv ? pct(s.deriv.funding8h.mul(100).toNumber()) : '-';
  return [s.instrument, canon(s.pxRef), fixed(d1?.chgPct ?? null, 1, true), fixed(h4?.chgPct ?? null, 1, true),
    `${d1?.structure ?? 'unknown'}/${h4?.structure ?? 'unknown'}`, fixed(d1?.atrPct ?? null, 1), funding, flags].join(',');
}
