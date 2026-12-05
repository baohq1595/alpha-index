// htf_candle@1.0.0: the HTF candle screener as a family (WP-13). Daily bars on perp_core, long only.
// The old screener looked for bullish shapes on closed 1d/3d/1w/1M/3M candles. The candle store holds 15m/1h/4h/1d
// (no weekly or monthly bars), so the family builds the closed weekly candle from its seven stored daily bars (plain
// OHLC aggregation) at the daily close that ends a UTC week, and compares it with the previous week's high and low
// from the engine (`pwh`/`pwl` in that day's 1d frame, smartmoneyconcepts previous_high_low):
// - power_green: a green week closing above the previous week's high;
// - wick_reversal: a green week that trades below the previous week's low and closes back above it.
// Exits: 2 ATR(20) stop, 4 ATR(20) trail from the best close (a weekly setup gets room), no target.
import { barClose, barOpen } from '@alpha/core';
import type { SignalFamily } from '../types.ts';
import { val, weekFromDays, weeklyShape } from './shared.ts';

export interface HtfCandleParams {
  /** the candle built from stored daily bars */
  candle: '1w_from_1d';
  shapes: ['power_green', 'wick_reversal'];
  /** frame keys of the previous week's high and low, and the ATR the exits use */
  prevHigh: 'pwh';
  prevLow: 'pwl';
  atr: 'atr20';
}

export const htfCandle: SignalFamily<HtfCandleParams> = {
  id: 'htf_candle',
  version: 'htf_candle@1.0.0',
  description: 'Closed weekly candle (from 7 daily bars) is green and closes above the previous week high, or reclaims the previous week low; 2 ATR(20) stop, 4 ATR(20) trail',
  universe: 'perp_core',
  timeframes: ['1d'],
  analysisVersion: 'analysis@1.0.0',
  params: { candle: '1w_from_1d', shapes: ['power_green', 'wick_reversal'], prevHigh: 'pwh', prevLow: 'pwl', atr: 'atr20' },
  exitTemplate: { stop: { atrMult: 2 }, atrKey: 'atr20', targets: [], trail: { atrMult: 4 } },
  designTrials: 1,
  evaluate(s, closed) {
    const t = closed.t;
    if (barClose('1w', t) !== t) return null; // only the daily close that ends a week
    const frame = closed.frames('1d', 1)[0];
    if (!frame || frame.closeTime !== t) return null;
    const week = weekFromDays(closed.candles('1d', 7), barOpen('1w', t), t);
    if (!week) return null;
    const pwh = val(frame, this.params.prevHigh);
    const pwl = val(frame, this.params.prevLow);
    const shape = weeklyShape(week, pwh, pwl);
    if (!shape) return null;
    const kind = shape === 'power_green' ? 'pwh' : 'pwl';
    const levelIds = s.levels.items.filter((l) => l.kind === kind).map((l) => l.id);
    return {
      side: 'long',
      reason: `htf_1w_${shape}`,
      ...(levelIds.length ? { levelIds } : {}),
      features: {
        weekOpen: week.open.toNumber(), weekHigh: week.high.toNumber(), weekLow: week.low.toNumber(), weekClose: week.close.toNumber(),
        pwh, pwl, atr20: val(frame, this.params.atr),
      },
    };
  },
};
