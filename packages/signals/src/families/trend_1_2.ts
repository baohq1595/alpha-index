// trend@1.2.0: trend@1.1.0 plus no new SHORT in a washed-out market (edge research E024,
// knowledge/price-action/wiki/exp-024-washed-out-shorts.md). Same daily Donchian 50 breakout, stop, trail and crowded-long
// gate. New: no new SHORT when fewer than 5% of that day's perp_core members close above their EMA 200 (the same stored
// breadth read as the long gate, through closed.breadth; no indicator computed). Breadth is null (no gate either way)
// when fewer than 10 members have the value. Longs are gated as in 1.1.0.
// Why: when almost every coin is below its EMA 200 the shorts are the crowded, late side. Shorts opened there lost in
// both halves on trend (E024) and on four other short entries (E027, E031, E037 and a plain 3-day break); the exception
// is the retail trap (E033). In-sample only.
// designTrials 19: every trend-line variant tried since 1.1.0 was frozen (E017 3, E018 1, E019 12, E021 1, E023 1,
// E024 1), so the registry's count for the family matches the wiki's trial ledger (21).
// Shadow fields as 1.1.0, logged only.
import { DAY_MS, TF_MS } from '@alpha/core';
import type { SignalFamily, Universe } from '../types.ts';

export interface TrendV12Params {
  channelHigh: 'donchHi50';
  channelLow: 'donchLo50';
  atr: 'atr20';
  /** the breadth read both gates use */
  breadth: { universe: Universe; tf: '1d'; key: 'ema200DistAtr'; minMembers: number };
  /** no new long when breadth is above this (trend@1.1.0's crowded gate) */
  maxLongShare: number;
  /** no new short when breadth is below this (the washed-out gate) */
  minShortShare: number;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const trendV12: SignalFamily<TrendV12Params> = {
  id: 'trend',
  version: 'trend@1.2.0',
  description: 'trend@1.1.0 (daily close beyond the previous 50-day Donchian channel; 3 ATR(20) stop and trail; no new long when > 60% of perp_core closes above its EMA 200) with no new short when < 5% does',
  universe: 'perp_core',
  timeframes: ['1d'],
  analysisVersion: 'analysis@1.0.0',
  params: {
    channelHigh: 'donchHi50', channelLow: 'donchLo50', atr: 'atr20',
    breadth: { universe: 'perp_core', tf: '1d', key: 'ema200DistAtr', minMembers: 10 },
    maxLongShare: 0.6, minShortShare: 0.05,
  },
  exitTemplate: { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [], trail: { atrMult: 3 } },
  designTrials: 19,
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
    const b = p.breadth;
    const breadth = closed.breadth(b.universe, b.tf, b.key, b.minMembers);
    if (side === 'long' && breadth !== null && breadth > p.maxLongShare) return null;
    if (side === 'short' && breadth !== null && breadth < p.minShortShare) return null;
    // shadow fields (logged only)
    const oiNow = closed.openInterest(closed.t);
    const oi3d = closed.openInterest(closed.t - 3 * DAY_MS);
    const fresh = (r: typeof oiNow, at: number) => (r && at - r.ts <= 60 * 60_000 && r.oiContracts.gt(0) ? r.oiContracts.toNumber() : null);
    const a = fresh(oiNow, closed.t);
    const c3 = fresh(oi3d, closed.t - 3 * DAY_MS);
    const features = {
      close, channelHigh: hi, channelLow: lo, atr20: atr, breadth200: breadth,
      funding8h: s.deriv ? s.deriv.funding8h.toNumber() : null,
      fundingPctile30d: s.deriv ? s.deriv.fundingPctile30d : null,
      oiChg24hPct: s.deriv ? s.deriv.oiChg24hPct : null,
      oiChg3dPct: a !== null && c3 !== null ? (a / c3 - 1) * 100 : null,
    };
    return { side, reason: side === 'long' ? 'close_above_50d_high' : 'close_below_50d_low', features };
  },
};
