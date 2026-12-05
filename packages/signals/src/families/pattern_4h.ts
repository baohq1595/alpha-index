// pattern_4h@1.0.0: the context-gated 4h pattern scanner as a family (WP-13). 4h bars on perp_core, both sides.
// The old scanner took TA-Lib-style 4h candlestick patterns and kept those at a multi-timeframe support/resistance
// level, agreeing with the daily Dow state, on a retest. analysis@1.0.0 computes CDL* patterns but they are not stored
// (no `patterns_json` in ta_frames; open item 4), and writing a pattern in TypeScript is not allowed. So the trigger is
// a level rejection defined only by comparing the stored 4h bar with a stored level (no body/wick ratios):
// - long: a green bar that opens above a support level, trades below it and closes back above it (a wick through
//   the level, the body above it); the daily Dow state (engine) is not bear;
// - short: a red bar that opens below a resistance level, trades above it and closes back below it; the daily Dow
//   state is not intact.
// Levels: the snapshot's swing, swing-cluster, previous day and previous week levels of the 4h, 1d and 1w timeframes.
// When several qualify, the most-touched, then the nearest to the close. Exits: 1.5 ATR(14, 4h) stop, 2 ATR(14, 4h)
// trail, no target.
import type { Level } from '@alpha/core';
import type { SignalFamily } from '../types.ts';
import { dowReading, levelRejection, val } from './shared.ts';

export interface Pattern4hParams {
  tf: '4h';
  levelKinds: Array<Level['kind']>;
  levelTfs: string[];
  /** daily Dow states that block each side */
  blockLong: ['bear'];
  blockShort: ['intact'];
  dowEvents: number;
  atr: 'atr14';
}

export const pattern4h: SignalFamily<Pattern4hParams> = {
  id: 'pattern_4h',
  version: 'pattern_4h@1.0.0',
  description: '4h bar wicks through a 4h/1d/1w level and closes back with its body beyond it, gated by the daily Dow state; 1.5 ATR(14) stop, 2 ATR(14) trail',
  universe: 'perp_core',
  timeframes: ['4h'],
  analysisVersion: 'analysis@1.0.0',
  params: {
    tf: '4h', levelKinds: ['sup', 'res', 'swing_h', 'swing_l', 'pdh', 'pdl', 'pwh', 'pwl'], levelTfs: ['4h', '1d', '1w'],
    blockLong: ['bear'], blockShort: ['intact'], dowEvents: 100, atr: 'atr14',
  },
  exitTemplate: { stop: { atrMult: 1.5 }, atrKey: 'atr14', targets: [], trail: { atrMult: 2 } },
  designTrials: 1,
  evaluate(s, closed) {
    const p = this.params;
    const t = closed.t;
    const frame = closed.frames(p.tf, 1)[0];
    const bar = closed.candles(p.tf, 1)[0];
    if (!frame || !bar || frame.closeTime !== t || bar.closeTime !== t) return null;
    const atr = val(frame, p.atr);
    if (atr === null) return null; // the exits need the ATR
    const hit = levelRejection(bar, s.levels.items, p.levelKinds, p.levelTfs);
    if (!hit) return null;
    // the daily Dow state known at t: the last closed daily frame and bar
    const dFrame = closed.frames('1d', 1)[0];
    const dBar = closed.candles('1d', 1)[0];
    if (!dFrame || !dBar || dFrame.closeTime !== dBar.closeTime) return null;
    const dow = dowReading(dFrame, dBar.close, closed.events('1d', p.dowEvents), dFrame.closeTime);
    const blocked: readonly string[] = hit.side === 'long' ? p.blockLong : p.blockShort;
    if (blocked.includes(dow.state)) return null;
    return {
      side: hit.side,
      reason: `level_rejection_${hit.level.kind}_${hit.level.tf}`,
      levelIds: [hit.level.id],
      ...(hit.level.sourceEventId ? { eventIds: [hit.level.sourceEventId] } : {}),
      features: {
        open: bar.open.toNumber(), high: bar.high.toNumber(), low: bar.low.toNumber(), close: bar.close.toNumber(),
        level: hit.level.price.toNumber(), touches: hit.level.touches, atr14: atr,
      },
    };
  },
};
