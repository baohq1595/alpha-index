// trend@1.0.0, the benchmark family (design: Signal families → trend@1.0.0).
// Daily Donchian breakout on perp_core: long when the close breaks above the highest high of the previous 50 days,
// short when it breaks below their lowest low. Stop 3 × ATR(20) from the entry, trailed at 3 × ATR(20) from the best
// close since entry, no target. The design text says "highest close"; the version pins analysis@1.0.0's Donchian 50,
// which is TA-Lib MAX(high) / MIN(low), and families never compute indicators, so the breakout is on highs and lows.
import { TF_MS } from '@alpha/core';
import type { SignalFamily } from '../types.ts';

export interface TrendParams {
  /** frame keys of the previous bar's channel (lookback 50) and the ATR used for stop and trail */
  channelHigh: 'donchHi50';
  channelLow: 'donchLo50';
  atr: 'atr20';
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const trend: SignalFamily<TrendParams> = {
  id: 'trend',
  version: 'trend@1.0.0',
  description: 'Daily close breaks the previous 50-day Donchian channel; 3 ATR(20) stop, 3 ATR(20) trail from the best close',
  universe: 'perp_core',
  timeframes: ['1d'],
  analysisVersion: 'analysis@1.0.0',
  params: { channelHigh: 'donchHi50', channelLow: 'donchLo50', atr: 'atr20' },
  exitTemplate: { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [], trail: { atrMult: 3 } },
  evaluate(_s, closed) {
    const [prev, cur] = closed.frames('1d', 2);
    const bar = closed.candles('1d', 1)[0];
    // the channel must come from the bar right before t (a missing day would widen the lookback silently)
    if (!prev || !cur || !bar || cur.closeTime !== closed.t || prev.closeTime !== closed.t - TF_MS['1d']) return null;
    const hi = num(prev.values[this.params.channelHigh]);
    const lo = num(prev.values[this.params.channelLow]);
    const atr = num(cur.values[this.params.atr]);
    if (hi === null || lo === null || atr === null || atr <= 0) return null;
    const close = bar.close.toNumber();
    const features = { close, channelHigh: hi, channelLow: lo, atr20: atr };
    if (close > hi) return { side: 'long', reason: 'close_above_50d_high', features };
    if (close < lo) return { side: 'short', reason: 'close_below_50d_low', features };
    return null;
  },
};
