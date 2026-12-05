// dow@1.0.0: the Dow structure scanner as a family (WP-13). Daily bars on perp_core.
// The old scanner classified 1D structure as intact / watch / broken / bear / unknown with a break floor (the last
// higher low) and a challenge ceiling (the last high). Here the classification reads only the engine: the 1d frame's
// structure state (smartmoneyconcepts break of structure / change of character on close) and the last confirmed
// swing low and high (structure events known at t). It signals when the state changes:
// - long when the state becomes `intact` from watch, broken or bear;
// - short when it becomes `bear` from intact, watch or broken.
// A change out of `unknown` (warm-up) is not a signal. Exits: 2.5 ATR(20) stop, 3 ATR(20) trail from the best close.
import { TF_MS } from '@alpha/core';
import type { SignalFamily } from '../types.ts';
import { dowReading, lastBreak, val } from './shared.ts';

export interface DowParams {
  tf: '1d';
  /** structure events read per decision (newest by finalAt); covers about three months of daily swings and gaps */
  events: number;
  /** frame key of the ATR the exits use */
  atr: 'atr20';
}

export const dow: SignalFamily<DowParams> = {
  id: 'dow',
  version: 'dow@1.0.0',
  description: 'Daily Dow structure from the engine changes state: long on a move into intact, short on a move into bear; 2.5 ATR(20) stop, 3 ATR(20) trail',
  universe: 'perp_core',
  timeframes: ['1d'],
  analysisVersion: 'analysis@1.0.0',
  params: { tf: '1d', events: 100, atr: 'atr20' },
  exitTemplate: { stop: { atrMult: 2.5 }, atrKey: 'atr20', targets: [], trail: { atrMult: 3 } },
  designTrials: 2,
  evaluate(s, closed) {
    const { tf } = this.params;
    const t = closed.t;
    const day = TF_MS[tf];
    const [prevF, curF] = closed.frames(tf, 2);
    const [prevBar, bar] = closed.candles(tf, 2);
    if (!prevF || !curF || !prevBar || !bar || curF.closeTime !== t || bar.closeTime !== t) return null;
    if (prevF.closeTime !== t - day || prevBar.closeTime !== t - day) return null; // the day before must exist
    const evs = closed.events(tf, this.params.events);
    const now = dowReading(curF, bar.close, evs, t);
    const before = dowReading(prevF, prevBar.close, evs, t - day);
    if (before.state === 'unknown' || before.state === now.state) return null;
    let side: 'long' | 'short';
    if (now.state === 'intact') side = 'long';
    else if (now.state === 'bear') side = 'short';
    else return null;
    const brk = lastBreak(evs, t);
    const eventIds = [now.floor?.id, now.ceiling?.id, brk?.id].filter((x): x is string => !!x);
    const levelIds = s.levels.items.filter((l) => l.sourceEventId !== undefined && eventIds.includes(l.sourceEventId)).map((l) => l.id);
    return {
      side,
      reason: `dow_${now.state}_from_${before.state}`,
      eventIds,
      ...(levelIds.length ? { levelIds } : {}),
      features: {
        close: bar.close.toNumber(),
        floor: now.floor ? now.floor.price.toNumber() : null,
        ceiling: now.ceiling ? now.ceiling.price.toNumber() : null,
        atr20: val(curF, this.params.atr),
      },
    };
  },
};
