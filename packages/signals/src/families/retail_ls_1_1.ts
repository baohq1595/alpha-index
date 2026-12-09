// retail_ls@1.1.0: retail_ls@1.0.0 with a price proof, both sides (edge research E033,
// knowledge/price-action/wiki/exp-033-retail-crowd-break.md). The crowd is read at the previous close: the positioning
// block's z-score of the day before the day that just closed. Long when it is at or below -1 (retail unusually short) and
// the day's close is above the highest high of the 3 days before; short when it is at or above +1 (retail unusually long)
// and the close is below their lowest low. Same exit as 1.0.0: 3 ATR(20) stop, no target, no trail, exit at the close 7
// days after entry counting the entry day.
// The 3-day extreme compares stored prices with each other (as weekFromDays does); no indicator is computed here, and the
// z-scores come from the snapshot.
// Research (edgecheck replica, 29 top coins, 2022-04 to 2026-12): +0.077 R per trade net, halves +0.098 / +0.061; its longs
// beat 1.0.0's entries in both halves. In-sample only. designTrials 23: E033 (rule, plain-break comparator, 20 context
// buckets) and E034, so the family line stands at 27 with 1.0.0's 4.
import { TF_MS } from '@alpha/core';
import type { SignalFamily } from '../types.ts';
import { consecutive, num } from './shared.ts';

export interface RetailLsV11Params {
  /** long when the positioning block's globalLsZ90dPrev is at or below this */
  zLongMax: number;
  /** short when it is at or above this */
  zShortMin: number;
  /** daily bars before the decision bar whose extreme the close must clear */
  lookback: number;
  atr: 'atr20';
}

export const retailLsV11: SignalFamily<RetailLsV11Params> = {
  id: 'retail_ls',
  version: 'retail_ls@1.1.0',
  description: 'fade the retail crowd after a price proof: long when the global long/short account ratio was >= 1 sd below its 90-day mean at the previous close and the close is above the prior 3 days\' high; short on the mirror; 3 ATR(20) stop, exit after 7 days',
  universe: 'perp_core',
  timeframes: ['1d'],
  analysisVersion: 'analysis@1.0.0',
  params: { zLongMax: -1, zShortMin: 1, lookback: 3, atr: 'atr20' },
  exitTemplate: { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [], maxHoldBars: 7 },
  designTrials: 23,
  evaluate(s, closed) {
    const p = this.params;
    const cur = closed.frames('1d', 1)[0];
    if (!cur || cur.closeTime !== closed.t) return null;
    const atr = num(cur.values[p.atr]);
    const pos = s.positioning;
    // the block must describe the day that just closed; its Prev z-score is the day before
    if (atr === null || atr <= 0 || !pos || pos.day !== closed.t + 1 - TF_MS['1d']) return null;
    const z = pos.globalLsZ90dPrev;
    if (z === null || (z > p.zLongMax && z < p.zShortMin)) return null;
    const bars = closed.candles('1d', p.lookback + 1);
    const bar = bars.at(-1);
    if (bars.length !== p.lookback + 1 || !bar || bar.closeTime !== closed.t || !consecutive(bars)) return null;
    let hi = bars[0]!.high;
    let lo = bars[0]!.low;
    for (const b of bars.slice(0, -1)) {
      if (b.high.gt(hi)) hi = b.high;
      if (b.low.lt(lo)) lo = b.low;
    }
    const side = z <= p.zLongMax && bar.close.gt(hi) ? 'long' : z >= p.zShortMin && bar.close.lt(lo) ? 'short' : null;
    if (!side) return null;
    return {
      side, reason: side === 'long' ? 'retail_short_trapped' : 'retail_long_trapped',
      features: {
        globalLsZ90dPrev: z, globalLsZ90d: pos.globalLsZ90d, globalLs: pos.globalLs, hours: pos.hours,
        close: bar.close.toNumber(), priorHigh: hi.toNumber(), priorLow: lo.toNumber(), atr20: atr,
      },
    };
  },
};
