// Long potential: one score per radar row, to order the list from "could enter long early and make money" down to
// "possible rug, flush, or the move is over". Owner request 8 Dec 2026.
//
// It is a transparent points table over facts the radar already has at the last closed bar (no future data), plus the
// coin's daily trend from its stored closed 1d bars. Every point it gives or takes is listed as a reason, so the panel
// can say why. It is NOT validated: the plan's research says chasing small-cap volume spikes has lost on average, so
// this orders what to look at; it does not say a long will pay. The event study (plan §5) scores it by decile before
// anyone relies on it. The points are frozen per POTENTIAL_VERSION: a change to a number below is a new version.
import type { Candle } from '@alpha/core';
import type { AttentionLabel } from './config.ts';

export const POTENTIAL_VERSION = 'potential@1.1.0';
// 1.1.0 (9 Dec 2026, replay of the first 25 radar hours, apps/server/scripts/radar-potential-replay.ts):
//  - no score without this hour's frame: the list fell back to the last event's facts, up to 24 h old (ACT, 8 Dec)
//  - the breakout bonus only while the breakout is at most 2 h old (fresh breakouts beat the hour by +2.7% over 4 h,
//    older ones lagged it by -0.9%)
//  - a pop that faded: 8% or more under the 24 h high once the attention run is over (MARSCOIN, 8-9 Dec, scored 0)

export type PotentialTier = 'early' | 'building' | 'neutral' | 'late' | 'avoid';

export interface PotentialReason {
  pts: number;
  text: string;
}

export interface Potential {
  version: string;
  score: number;
  tier: PotentialTier;
  /** biggest effect first */
  reasons: PotentialReason[];
}

/** The coin's daily trend from closed 1d bars. Null fields: not enough history. */
export interface DailyTrend {
  /** close above its 20-day average, and that average higher than 5 days ago */
  up: boolean | null;
  /** close below its 20-day average, and that average lower than 5 days ago */
  down: boolean | null;
  /** close under the lowest low of the 20 days before it */
  breakdown: boolean | null;
  ret7dPct: number | null;
  ret30dPct: number | null;
  /** close vs the highest high of the last 30 days, in % (0 = at the high, -20 = 20% below it) */
  offHigh30dPct: number | null;
}

/** Facts for one row: the radar frame's features (by worker key) and what the list already knows. */
export interface PotentialInput {
  features: Record<string, unknown>;
  label: AttentionLabel | null;
  /** a risk rule blocks longs on it now (chase block, delisting, unshortable spike) */
  blockedReason: string | null;
  shortable: boolean;
  daily: DailyTrend | null;
  /** the coin has a radar frame at this close; false: the features are the last event's, up to 24 h old. Default true. */
  fresh?: boolean;
  /** hours since the latest attention event's bar (null: no event in the last 24 h) */
  eventAgeH?: number | null;
  /** last close vs the highest high of the last 24 1h bars, in % (0 = at the high) */
  offHigh24hPct?: number | null;
}

export const POTENTIAL_CONFIG = {
  tiers: { early: 40, building: 15, late: -15, avoid: -40 },
} as const;

const num = (f: Record<string, unknown>, k: string): number | null => (typeof f[k] === 'number' && Number.isFinite(f[k]) ? (f[k] as number) : null);
const pct = (x: number, d = 0) => `${x > 0 ? '+' : ''}${x.toFixed(d)}%`;

/** The daily trend from closed 1d bars in time order (the last one is the latest close). */
export function dailyTrend(bars: Candle[]): DailyTrend | null {
  if (bars.length < 21) return null;
  const close = bars.map((b) => b.close.toNumber());
  const n = close.length;
  const last = close[n - 1]!;
  const sma = (end: number) => (end >= 20 ? close.slice(end - 20, end).reduce((a, b) => a + b, 0) / 20 : null);
  const smaNow = sma(n);
  const sma5 = sma(n - 5);
  const lowPrev20 = Math.min(...bars.slice(n - 21, n - 1).map((b) => b.low.toNumber()));
  const high30 = Math.max(...bars.slice(Math.max(0, n - 30)).map((b) => b.high.toNumber()));
  const ago = (k: number) => (n > k && close[n - 1 - k]! > 0 ? (last / close[n - 1 - k]! - 1) * 100 : null);
  return {
    up: smaNow !== null && sma5 !== null ? last > smaNow && smaNow > sma5 : null,
    down: smaNow !== null && sma5 !== null ? last < smaNow && smaNow < sma5 : null,
    breakdown: last < lowPrev20,
    ret7dPct: ago(7),
    ret30dPct: n > 30 ? ago(30) : null,
    offHigh30dPct: high30 > 0 ? (last / high30 - 1) * 100 : null,
  };
}

/** Last close vs the highest high of these 1h bars (the last 24), in %; null without bars. */
export function offHigh24hPct(bars: Candle[]): number | null {
  if (!bars.length) return null;
  const high = Math.max(...bars.map((b) => b.high.toNumber()));
  const last = bars.at(-1)!.close.toNumber();
  return high > 0 ? (last / high - 1) * 100 : null;
}

/** Score one radar row. Higher = earlier, cleaner long; lower = late, crowded, or breaking down. */
export function longPotential(i: PotentialInput): Potential {
  const f = i.features;
  if (i.fresh === false && !i.blockedReason) {
    return { version: POTENTIAL_VERSION, score: 0, tier: 'neutral', reasons: [{ pts: 0, text: 'No radar data this hour: scored again when it is back' }] };
  }
  const out: PotentialReason[] = [];
  const add = (pts: number, text: string) => void out.push({ pts, text });
  let avoid = false;

  const moveAtr = num(f, 'move_atr');
  const chg = num(f, 'chg_pct');
  const runBars = num(f, 'run_bars') ?? 0;
  const runChg = num(f, 'run_chg_pct');
  const offRunHigh = num(f, 'run_off_high_pct');
  const tradesX = num(f, 'trades_x');
  const avgTradeX = num(f, 'avg_trade_x');
  const taker = num(f, 'taker_share');
  const oiChg = num(f, 'oi_chg_24h_pct');
  const funding = num(f, 'funding_8h');
  const upperWick = num(f, 'upper_wick');
  const donchian = num(f, 'donchian');
  const cost = num(f, 'cost_bps');
  const rvolTod = num(f, 'rvol_tod') ?? num(f, 'rvol');
  const liqLong = num(f, 'liq_long_1h_usd');
  const ageDays = num(f, 'listing_age_days');

  // --- red flags: rug, flush, pump, late crowd ---
  if (i.blockedReason) { add(-60, `Blocked for longs: ${i.blockedReason}`); avoid = true; }
  if (i.label === 'pump_risk') { add(-50, 'Pump risk: few big prints or no way to short it'); avoid = true; }
  if (i.label === 'flush') { add(-40, 'Flush: positions closing as price falls'); avoid = true; }
  if (i.label === 'blow_off') add(-40, 'Blow-off: late crowd, prime fade setup');
  if (i.label === 'new_listing' || (ageDays !== null && ageDays < 30)) add(-30, 'Listed under 30 days: new listings tend to fade');
  if (moveAtr !== null && moveAtr <= -2 && oiChg !== null && oiChg <= -5) { add(-40, `Sharp drop (${moveAtr.toFixed(1)} ATR) with open interest down ${pct(oiChg)}`); avoid = true; }
  if (liqLong !== null && liqLong >= 50_000) add(-15, `Longs liquidated in the last hour: $${Math.round(liqLong / 1000)}k`);
  if (avgTradeX !== null && avgTradeX >= 3 && (tradesX === null || tradesX < 1.5)) add(-25, 'Trade size jumped while trade count did not: whale or wash prints');

  // --- the move is over or stretched ---
  if (runBars > 0 && offRunHigh !== null && offRunHigh <= -10) add(-25, `Fell ${pct(offRunHigh)} off the high of this move`);
  else if (runBars > 0 && offRunHigh !== null && offRunHigh <= -5) add(-10, `Slipping off the move's high (${pct(offRunHigh)})`);
  if (runChg !== null && runChg >= 30) add(-25, `Already ${pct(runChg)} since the move started`);
  else if (runChg !== null && runChg >= 15) add(-10, `Stretched: ${pct(runChg)} since the move started`);
  if (runBars >= 12) add(-10, `Attention has lasted ${runBars} hours`);
  // after the run: the pop is over and price gave it back (the run fields reset to zero, so they no longer see it)
  const off24 = i.offHigh24hPct ?? null;
  if (runBars === 0 && i.label !== null && off24 !== null && off24 <= -8) add(off24 <= -15 ? -30 : -20, `Faded ${pct(off24)} from its 24h high after the pop`);
  if (moveAtr !== null && moveAtr >= 3) add(-15, `One-bar jump of ${moveAtr.toFixed(1)} ATR`);
  if (upperWick !== null && upperWick >= 0.4 && (chg ?? 0) >= 0) add(-10, 'Long upper wick: sold into the high');
  if (funding !== null && funding >= 0.0005) add(-20, `Longs crowded: funding ${(funding * 100).toFixed(3)}%/8h`);
  else if (funding !== null && funding >= 0.0003) add(-10, `Funding getting hot: ${(funding * 100).toFixed(3)}%/8h`);
  if (taker !== null && taker >= 0.7) add(-5, `Buying frenzy: ${Math.round(taker * 100)}% taker buys`);
  if (oiChg !== null && oiChg >= 60) add(-5, `Open interest up ${pct(oiChg)} in 24h: crowded`);

  // --- daily trend ---
  const d = i.daily;
  if (d) {
    if (d.breakdown) add(-25, 'Daily close under the 20-day low: trend broken');
    else if (d.down) add(-15, 'Daily downtrend: under a falling 20-day average');
    if (d.ret30dPct !== null && d.ret30dPct >= 150) add(-25, `Already ${pct(d.ret30dPct)} in 30 days`);
    else if (d.ret30dPct !== null && d.ret30dPct >= 80) add(-10, `Up ${pct(d.ret30dPct)} in 30 days`);
    if (d.up) add(12, 'Daily uptrend: over a rising 20-day average');
    if (d.offHigh30dPct !== null && d.offHigh30dPct >= -10 && (d.ret30dPct ?? 0) < 80 && !d.breakdown) add(5, 'Near its 30-day high, not stretched');
  } else {
    add(0, 'No daily trend yet (under 21 daily bars)');
  }

  // --- early, broad, uncrowded ---
  if (i.label === 'quiet_build') add(25, 'Quiet build: positions loading while price is flat');
  if (i.label === 'breakout' && (i.eventAgeH ?? 0) <= 2) add(20, 'Breakout on volume with broad participation');
  else if (donchian === 1) add(10, 'Closed above its 20-bar high');
  if (runBars >= 1 && runBars <= 3 && runChg !== null && runChg >= 0 && runChg < 10) add(20, `Early: ${runBars}h into the move, ${pct(runChg)}`);
  else if (runBars >= 4 && runBars <= 8 && runChg !== null && runChg >= 0 && runChg < 15) add(8, `${runBars}h into the move, ${pct(runChg)}`);
  if (tradesX !== null && tradesX >= 2 && (avgTradeX === null || avgTradeX <= 1.5)) add(10, `Many traders (${tradesX.toFixed(1)}x trades), normal trade size`);
  if (taker !== null && taker >= 0.53 && taker < 0.7) add(8, `Buyers in control: ${Math.round(taker * 100)}% taker buys`);
  if (oiChg !== null && oiChg >= 5 && oiChg < 60 && moveAtr !== null && moveAtr >= 0 && moveAtr < 2) add(12, `New positions (${pct(oiChg)} OI) while price rises calmly`);
  if (funding !== null && funding <= 0 && (chg ?? 0) > 0) add(8, 'Shorts paying funding into a rise: squeeze fuel');
  if (rvolTod !== null && rvolTod >= 2 && rvolTod < 8) add(5, `Volume ${rvolTod.toFixed(1)}x the usual for this hour`);
  if (cost !== null && cost <= 15) add(5, `Cheap to trade: ${Math.round(cost)} bp round trip`);
  else if (cost !== null && cost >= 40) add(-15, `Expensive to trade: ${Math.round(cost)} bp round trip`);
  else if (cost !== null && cost >= 25) add(-5, `Costly to trade: ${Math.round(cost)} bp round trip`);
  if (!i.shortable) add(-10, 'Cannot be shorted: spikes there underperform');

  const score = out.reduce((a, r) => a + r.pts, 0);
  const t = POTENTIAL_CONFIG.tiers;
  let tier: PotentialTier = avoid || score <= t.avoid ? 'avoid' : score >= t.early ? 'early' : score >= t.building ? 'building' : score <= t.late ? 'late' : 'neutral';
  // a pop inside a falling or broken daily trend is a bounce, not an early long: it is never 'early'
  if (tier === 'early' && d && (d.down || d.breakdown)) tier = 'building';
  const reasons = out.filter((r) => r.pts !== 0 || !d).sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts));
  return { version: POTENTIAL_VERSION, score, tier, reasons };
}
