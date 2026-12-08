// The radar's rules as pure functions over facts: band membership, floors, the event trigger, labels, rank, cost
// and the protection facts the risk engine reads. Every number comes from exchange data (no social sources).
import type { AttentionFeatures } from '@alpha/core';
import { RADAR_CONFIG, type AttentionLabel, type RadarConfig } from './config.ts';

/** Everything the rules read for one instrument at one close. */
export interface RadarFacts {
  instrument: string;
  canonical: string;
  tf: '1h' | '1d';
  closeTime: number;
  features: AttentionFeatures;
  /** perp: can be shorted. Spot-only and Alpha tokens cannot. */
  shortable: boolean;
  isAlpha: boolean;
  mcapUsd: number | null;
  /** coin (contract) open interest change over 24 h, %; null without a sample ~24 h ago (spot) */
  oiChgPct24h: number | null;
  oiUsd: number | null;
  /** last funding, per 8 h, signed (positive = longs pay) */
  funding8h: number | null;
  /** long liquidations over the hour before the close, USD (a lower bound: the stream is sampled); null = unknown */
  liqLong1hUsd: number | null;
  /** short liquidations over the same hour, USD; shown with the facts, no rule reads it */
  liqShort1hUsd?: number | null;
  listingAgeDays: number | null;
  delistNotice: boolean;
  spreadBps: number | null;
  depth2PctUsd: number | null;
  /** taker fee per side, fraction */
  feeRate: number;
  /** the bar's high (for the short stop rule) */
  high?: number | null;
}

export type Trigger = 'rvol_tod_1h' | 'rvol_1d';

/** The RVOL the trigger and rank use: same-hour RVOL on 1h, RVOL against 20 days on 1d. */
export const triggerRvol = (f: RadarFacts): number | null => (f.tf === '1h' ? f.features.rvol_tod : f.features.rvol);

const LEVERAGED = /(UP|DOWN|BULL|BEAR)$/;

/** Stablecoins and leveraged tokens are never in the band. */
export function excludedAsset(canonical: string, c: RadarConfig = RADAR_CONFIG): boolean {
  const a = canonical.toUpperCase();
  return (c.stablecoins as readonly string[]).includes(a) || (a.length > 4 && LEVERAGED.test(a));
}

/**
 * Next band membership from today's market caps, with hysteresis: a member stays while its cap is within
 * [leaveLo, leaveHi]; a new coin enters at [enterLo, enterHi). A coin without a cap today drops out.
 */
export function nextBand(current: ReadonlySet<string>, caps: ReadonlyMap<string, number | null>, c: RadarConfig = RADAR_CONFIG): string[] {
  const out: string[] = [];
  for (const [id, cap] of caps) {
    if (cap === null || !Number.isFinite(cap)) continue;
    const keep = current.has(id) ? cap >= c.band.leaveLo && cap <= c.band.leaveHi : cap >= c.band.enterLo && cap < c.band.enterHi;
    if (keep) out.push(id);
  }
  return out.sort();
}

/** Floors a coin must pass before it can fire an event or rank. Returns the reasons it fails (empty = passes). */
export function floorFailures(f: RadarFacts, c: RadarConfig = RADAR_CONFIG): string[] {
  const out: string[] = [];
  const vol = f.features.qv_24h;
  if (vol === null || vol < c.floors.vol24hUsd) out.push(`24h volume ${vol === null ? 'unknown' : `$${Math.round(vol).toLocaleString('en-US')}`} < $${c.floors.vol24hUsd.toLocaleString('en-US')}`);
  if (!f.isAlpha) {
    if (f.spreadBps === null || f.spreadBps > c.floors.spreadMaxBps) out.push(`spread ${f.spreadBps === null ? 'unknown' : `${f.spreadBps.toFixed(1)} bp`} > ${c.floors.spreadMaxBps} bp`);
    if (f.depth2PctUsd === null || f.depth2PctUsd < c.floors.depth2PctMinUsd) out.push(`±2% depth ${f.depth2PctUsd === null ? 'unknown' : `$${Math.round(f.depth2PctUsd).toLocaleString('en-US')}`} < $${c.floors.depth2PctMinUsd.toLocaleString('en-US')}`);
  }
  if (f.shortable && (f.oiUsd === null || f.oiUsd < c.floors.perpOiMinUsd)) out.push(`open interest ${f.oiUsd === null ? 'unknown' : `$${Math.round(f.oiUsd).toLocaleString('en-US')}`} < $${c.floors.perpOiMinUsd.toLocaleString('en-US')}`);
  if (f.delistNotice) out.push('delisting notice');
  return out;
}

/** Did this close fire an event? 1h: same-hour RVOL >= 4; 1d: RVOL >= 3. */
export function trigger(f: RadarFacts, c: RadarConfig = RADAR_CONFIG): Trigger | null {
  const r = triggerRvol(f);
  if (r === null) return null;
  if (f.tf === '1h') return r >= c.trigger.rvolTod1h ? 'rvol_tod_1h' : null;
  return r >= c.trigger.rvol1d ? 'rvol_1d' : null;
}

/**
 * One label per event, first match in this order (attention@1.0.0). A label describes what happened; it is not a
 * direction call. `turnoverTopQuintile`: this coin's 24h volume / market cap is in the band's top fifth at this close.
 */
export function label(f: RadarFacts, turnoverTopQuintile: boolean, c: RadarConfig = RADAR_CONFIG): AttentionLabel {
  const x = f.features;
  const L = c.labels;
  const rvol = triggerRvol(f) ?? 0;
  const oiUp = f.oiChgPct24h !== null && f.oiChgPct24h > 0;
  // thin or possibly manipulated: big prints without more traders, or a spike on a coin nobody can short
  if ((x.avg_trade_x !== null && x.avg_trade_x >= L.pumpRisk.avgTradeX && x.trades_x !== null && x.trades_x < L.pumpRisk.tradesXBelow)
    || (!f.shortable && rvol >= L.pumpRisk.unshortableRvol)) return 'pump_risk';
  // forced sellers out: coin OI down 8%+, price down, long liquidations (when the AR-5 collector covered the hour;
  // unknown, as before AR-5 or across a stream gap, does not block the label)
  if (f.oiChgPct24h !== null && f.oiChgPct24h <= L.flush.oiChgPct && (x.chg_pct ?? 0) < 0 && (f.liqLong1hUsd === null || f.liqLong1hUsd > 0)) return 'flush';
  if (x.move_atr !== null && x.move_atr >= L.blowOff.moveAtr && (x.taker_share ?? 0) >= L.blowOff.takerShare && oiUp
    && ((f.funding8h ?? 0) >= L.blowOff.funding8h || (x.upper_wick ?? 0) >= L.blowOff.upperWick)) return 'blow_off';
  if (x.donchian !== null && x.donchian !== 0 && rvol >= L.breakout.rvol && (x.trades_x ?? 0) >= L.breakout.tradesX && oiUp) return 'breakout';
  if (f.oiChgPct24h !== null && f.oiChgPct24h >= L.quietBuild.oiChgPct && x.move_atr !== null && Math.abs(x.move_atr) < L.quietBuild.moveAtrAbs) return 'quiet_build';
  if (f.listingAgeDays !== null && f.listingAgeDays < L.newListing.maxAgeDays && turnoverTopQuintile) return 'new_listing';
  return 'unusual_volume';
}

/** turnover = 24h volume / market cap */
export const turnover = (f: RadarFacts): number | null =>
  f.features.qv_24h !== null && f.mcapUsd !== null && f.mcapUsd > 0 ? f.features.qv_24h / f.mcapUsd : null;

/** The value at quantile q (0..1) of the finite values, nearest-rank; null when empty. */
export function quantile(xs: number[], q: number): number | null {
  const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  return v[Math.min(v.length - 1, Math.max(0, Math.ceil(q * v.length) - 1))]!;
}

/**
 * Estimated round trip in basis points for `notional`: taker fee both ways, the spread once, and book impact both
 * ways assuming the ±2% depth is spread evenly over 200 bp (impact ≈ notional / depth2 × 200 bp / 2 per side).
 */
export function roundTripCostBps(f: Pick<RadarFacts, 'feeRate' | 'spreadBps' | 'depth2PctUsd'>, notional: number = RADAR_CONFIG.costRefNotionalUsd): number | null {
  if (f.spreadBps === null || f.depth2PctUsd === null || f.depth2PctUsd <= 0) return null;
  const impactPerSide = (notional / (f.depth2PctUsd / 2)) * 200 / 2;
  return 2 * f.feeRate * 10_000 + f.spreadBps + 2 * impactPerSide;
}

/** Stop-width multiple for an OI build: 1.0 with OI flat or down, up to 1.3 at +30% coin OI in 24 h. */
export function oiStopScale(oiChgPct24h: number | null, c: RadarConfig = RADAR_CONFIG): number {
  const s = c.protection.oiStopScale;
  if (oiChgPct24h === null || oiChgPct24h <= 0) return s.min;
  return Math.min(s.max, s.min + (s.max - s.min) * Math.min(1, oiChgPct24h / s.fullAtOiChgPct));
}
