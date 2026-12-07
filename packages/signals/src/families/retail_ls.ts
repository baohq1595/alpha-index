// retail_ls@1.0.0: fade the crowd's short side (docs/evaluation/family-gate-2026-12/report.md §14, scripts/19).
// When a coin's global long/short ACCOUNT ratio (all accounts, mostly retail) is at least 1 standard deviation below its
// own 90-day mean at the daily close, buy at the next open; 3 ATR(20) stop, no target, no trail, exit at the close 7
// days after entry counting the entry day. Long only: the short side's information was weak in 2024-26.
// The ratio's daily mean and 90-day z-score come from the snapshot's positioning block (no statistic computed here).
// Research: +0.071 R per trade net, t 3.7, correlation 0.17 with trend, but the per-year edge faded to about 0 in
// 2025-26; paper decides. designTrials 4: the evaluation looked at four positioning features (OI change, global and
// top-trader long/short, taker ratio) before fixing this rule.
import { TF_MS } from '@alpha/core';
import type { SignalFamily } from '../types.ts';

export interface RetailLsParams {
  /** long when the positioning block's globalLsZ90d is at or below this */
  zMax: number;
  atr: 'atr20';
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const retailLs: SignalFamily<RetailLsParams> = {
  id: 'retail_ls',
  version: 'retail_ls@1.0.0',
  description: 'long when the global long/short account ratio is >= 1 sd below its 90-day mean at the daily close; 3 ATR(20) stop, exit after 7 days',
  universe: 'perp_core',
  timeframes: ['1d'],
  analysisVersion: 'analysis@1.0.0',
  params: { zMax: -1, atr: 'atr20' },
  exitTemplate: { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [], maxHoldBars: 7 },
  designTrials: 4,
  evaluate(s, closed) {
    const p = this.params;
    const cur = closed.frames('1d', 1)[0];
    if (!cur || cur.closeTime !== closed.t) return null;
    const atr = num(cur.values[p.atr]);
    const pos = s.positioning;
    // the block must describe the day that just closed
    if (atr === null || atr <= 0 || !pos || pos.day !== closed.t + 1 - TF_MS['1d']) return null;
    const z = pos.globalLsZ90d;
    if (z === null || z > p.zMax) return null;
    return {
      side: 'long', reason: 'retail_short_crowded',
      features: { globalLs: pos.globalLs, globalLsZ90d: z, hours: pos.hours, atr20: atr },
    };
  },
};
