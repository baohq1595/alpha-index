// confluence@1.0.0: the A+ confluence leaderboard as a family (WP-13). Daily bars on perp_core, long only.
// The old board scored 0-100 by fusing closed HTF candles, OI squeeze regimes, the 1D Dow state, 4h candlestick
// patterns, the smart-money bias and venue liquidity. Here the score fuses the other WP-13 families' readings and
// engine features at the daily close, with frozen weights (sum 100):
//   dow1d        30 when the daily Dow state is intact, 10 when it is watch            (dow's reading)
//   htf1w        20 when the last closed week is power_green or wick_reversal          (htf_candle's shapes)
//   trend1d      15 when the close is above the 1d EMA 50 and the EMA 50 rises         (ema50DistAtr > 0, ema50SlopePct > 0)
//   structure4h  15 when the 4h structure state is up                                  (4h frame structure)
//   rejection4h  10 when the 4h bar closing with the day is a long level rejection     (pattern_4h's trigger, no gate)
//   momentum1d   10 when the daily RSI 14 is between 50 and 70                          (rsi14)
// Long when the score is 70 or more. OI regimes and venue liquidity are left out so a backtest and live trading
// compute the same score (no OI history exists; depth is sampled live only; liquidity is the risk engine's check).
// Needs 4h frames as well as daily ones. Exits: 2 ATR(20) stop, 3 ATR(20) trail from the best close, no target.
import { barClose, barOpen, type Level } from '@alpha/core';
import type { SignalFamily } from '../types.ts';
import { dowReading, levelRejection, val, weekFromDays, weeklyShape } from './shared.ts';

export interface ConfluenceParams {
  weights: { dow1dIntact: number; dow1dWatch: number; htf1w: number; trend1d: number; structure4h: number; rejection4h: number; momentum1d: number };
  /** the level kinds and timeframes of the 4h rejection (pattern_4h@1.0.0's, copied so this version stays frozen) */
  rejectionLevelKinds: Array<Level['kind']>;
  rejectionLevelTfs: string[];
  rsiBand: [number, number];
  threshold: number;
  dowEvents: number;
  atr: 'atr20';
}

export const confluence: SignalFamily<ConfluenceParams> = {
  id: 'confluence',
  version: 'confluence@1.0.0',
  description: 'Daily 0-100 score of the Dow state, the last weekly candle shape, 1d trend and momentum, 4h structure and a 4h level rejection; long at 70+; 2 ATR(20) stop, 3 ATR(20) trail',
  universe: 'perp_core',
  timeframes: ['1d'],
  analysisVersion: 'analysis@1.0.0',
  params: {
    weights: { dow1dIntact: 30, dow1dWatch: 10, htf1w: 20, trend1d: 15, structure4h: 15, rejection4h: 10, momentum1d: 10 },
    rejectionLevelKinds: ['sup', 'res', 'swing_h', 'swing_l', 'pdh', 'pdl', 'pwh', 'pwl'], rejectionLevelTfs: ['4h', '1d', '1w'],
    rsiBand: [50, 70], threshold: 70, dowEvents: 100, atr: 'atr20',
  },
  exitTemplate: { stop: { atrMult: 2 }, atrKey: 'atr20', targets: [], trail: { atrMult: 3 } },
  designTrials: 1,
  evaluate(s, closed) {
    const p = this.params;
    const w = p.weights;
    const t = closed.t;
    const frames1d = closed.frames('1d', 8);
    const f1d = frames1d.at(-1);
    const days = closed.candles('1d', 14);
    const day = days.at(-1);
    const f4h = closed.frames('4h', 1)[0];
    const bar4h = closed.candles('4h', 1)[0];
    if (!f1d || !day || f1d.closeTime !== t || day.closeTime !== t) return null;
    if (!f4h || !bar4h || f4h.closeTime !== t || bar4h.closeTime !== t) return null; // needs the 4h frame of the same close
    const atr = val(f1d, p.atr);
    if (atr === null) return null;

    const dow = dowReading(f1d, day.close, closed.events('1d', p.dowEvents), t).state;
    const dowPts = dow === 'intact' ? w.dow1dIntact : dow === 'watch' ? w.dow1dWatch : 0;

    // the last closed week: the one ending today, else the one that ended last Sunday
    const weekEnd = barClose('1w', t) === t ? t : barOpen('1w', t) - 1;
    const weekFrame = frames1d.find((f) => f.closeTime === weekEnd);
    const week = weekFromDays(days, barOpen('1w', weekEnd), weekEnd);
    const shape = week && weekFrame ? weeklyShape(week, val(weekFrame, 'pwh'), val(weekFrame, 'pwl')) : null;
    const htfPts = shape ? w.htf1w : 0;

    const dist = val(f1d, 'ema50DistAtr');
    const slope = val(f1d, 'ema50SlopePct');
    const trendPts = dist !== null && slope !== null && dist > 0 && slope > 0 ? w.trend1d : 0;
    const structPts = f4h.structure === 'up' ? w.structure4h : 0;
    const rej = levelRejection(bar4h, s.levels.items, p.rejectionLevelKinds, p.rejectionLevelTfs);
    const rejPts = rej?.side === 'long' ? w.rejection4h : 0;
    const rsi = val(f1d, 'rsi14');
    const momPts = rsi !== null && rsi >= p.rsiBand[0] && rsi <= p.rsiBand[1] ? w.momentum1d : 0;

    const score = dowPts + htfPts + trendPts + structPts + rejPts + momPts;
    if (score < p.threshold) return null;
    return {
      side: 'long',
      reason: 'confluence_a_plus',
      ...(rej?.side === 'long' ? { levelIds: [rej.level.id] } : {}),
      features: { score, dow1d: dowPts, htf1w: htfPts, trend1d: trendPts, structure4h: structPts, rejection4h: rejPts, momentum1d: momPts, rsi14: rsi, atr20: atr },
    };
  },
};
