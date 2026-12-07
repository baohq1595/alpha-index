// trend@1.1.0: trend@1.0.0 plus the crowded-market gate (docs/evaluation/family-gate-2026-12/report.md §5, §8 step 3).
// Same daily Donchian 50 breakout, stop and trail. New: no new LONG when more than 60% of that day's perp_core members
// close above their EMA 200 (stored frame value ema200DistAtr > 0, read through closed.breadth; no indicator computed).
// Breadth is null (no gate) when fewer than 10 members have the value, as in the evaluation. Shorts are not gated.
// Shadow fields, logged for the 3-month paper review and never used for the decision: the breadth share, the snapshot's
// funding (8 h rate, 30-day percentile) and the stored open-interest change over 24 h and 3 days.
import { DAY_MS, TF_MS } from '@alpha/core';
import type { SignalFamily, Universe } from '../types.ts';

export interface TrendV11Params {
  channelHigh: 'donchHi50';
  channelLow: 'donchLo50';
  atr: 'atr20';
  /** the crowded-market gate on longs */
  crowded: { universe: Universe; tf: '1d'; key: 'ema200DistAtr'; maxLongShare: number; minMembers: number };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const trendV11: SignalFamily<TrendV11Params> = {
  id: 'trend',
  version: 'trend@1.1.0',
  description: 'trend@1.0.0 (daily close beyond the previous 50-day Donchian channel; 3 ATR(20) stop and trail) with no new long when > 60% of perp_core closes above its EMA 200',
  universe: 'perp_core',
  timeframes: ['1d'],
  analysisVersion: 'analysis@1.0.0',
  params: {
    channelHigh: 'donchHi50', channelLow: 'donchLo50', atr: 'atr20',
    crowded: { universe: 'perp_core', tf: '1d', key: 'ema200DistAtr', maxLongShare: 0.6, minMembers: 10 },
  },
  exitTemplate: { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [], trail: { atrMult: 3 } },
  designTrials: 1,
  evaluate(s, closed) {
    const p = this.params;
    const [prev, cur] = closed.frames('1d', 2);
    const bar = closed.candles('1d', 1)[0];
    if (!prev || !cur || !bar || cur.closeTime !== closed.t || prev.closeTime !== closed.t - TF_MS['1d']) return null;
    const hi = num(prev.values[p.channelHigh]);
    const lo = num(prev.values[p.channelLow]);
    const atr = num(cur.values[p.atr]);
    if (hi === null || lo === null || atr === null || atr <= 0) return null;
    const close = bar.close.toNumber();
    const side = close > hi ? 'long' : close < lo ? 'short' : null;
    if (!side) return null;
    const c = p.crowded;
    const breadth = closed.breadth(c.universe, c.tf, c.key, c.minMembers);
    if (side === 'long' && breadth !== null && breadth > c.maxLongShare) return null;
    // shadow fields (logged only)
    const oiNow = closed.openInterest(closed.t);
    const oi3d = closed.openInterest(closed.t - 3 * DAY_MS);
    const fresh = (r: typeof oiNow, at: number) => (r && at - r.ts <= 60 * 60_000 && r.oiContracts.gt(0) ? r.oiContracts.toNumber() : null);
    const a = fresh(oiNow, closed.t);
    const b = fresh(oi3d, closed.t - 3 * DAY_MS);
    const features = {
      close, channelHigh: hi, channelLow: lo, atr20: atr, breadth200: breadth,
      funding8h: s.deriv ? s.deriv.funding8h.toNumber() : null,
      fundingPctile30d: s.deriv ? s.deriv.fundingPctile30d : null,
      oiChg24hPct: s.deriv ? s.deriv.oiChg24hPct : null,
      oiChg3dPct: a !== null && b !== null ? (a / b - 1) * 100 : null,
    };
    return { side, reason: side === 'long' ? 'close_above_50d_high' : 'close_below_50d_low', features };
  },
};
