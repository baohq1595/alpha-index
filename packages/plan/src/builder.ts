// The plan builder (design: Data flow → "applies the family's exit template to produce entry, stop and targets, then
// calls the risk engine"; Market analysis → "ExitTemplate resolves atrMult and 'level' from the frame's ATR and the
// levels"). Entry is a market order at the current mark. An ATR stop or target comes from the family's ATR at the
// signal's close; a 'level' stop or target comes from the snapshot's levels at decision time, and the card keeps the
// level's ID (D6: cards carry level IDs).
import { D, floorToStep, type Decimal, type Instrument, type InstrumentId, type Level, type Side, type Tf } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import type { FamilyStatus, RiskDraft } from '@alpha/risk';
import type { ExitTemplate, SignalFamily } from '@alpha/signals';

export const VOL_MULTIPLIER_FAMILIES = new Set(['trend']);
/** A level stop sits this many ATR beyond its level, so a wick that only touches the level does not stop the trade. */
export const LEVEL_STOP_BUFFER_ATR = 0.1;
/** A level target must be at least this many R from the entry; a nearer level is skipped for the next one out. */
export const LEVEL_TARGET_MIN_R = 1;
/** Plan-layer kinds are not market levels and never anchor an exit. */
const PLAN_KINDS = new Set<Level['kind']>(['entry', 'stop', 'target']);

export interface BuiltDraft {
  draft: RiskDraft;
  refs: { entry: string; stop: string; targets: string[] };
}

export type BuildError = { error: 'NO_ATR' | 'NO_PRICE' | 'NO_LEVEL'; detail: string };

/** round a price onto the tick grid away from the entry (a long's stop down, a long's r-target up) */
export function roundAway(px: Decimal, side: Side, tick: Decimal, kind: 'stop' | 'target'): Decimal {
  const down = floorToStep(px, tick);
  const up = down.eq(px) ? down : down.plus(tick);
  const towardLoss = kind === 'stop' ? side === 'long' : side === 'short';
  return towardLoss ? down : up;
}

/** round a level target toward the entry: it fills a tick early rather than a tick past the level */
export const roundToward = (px: Decimal, side: Side, tick: Decimal): Decimal => {
  const down = floorToStep(px, tick);
  const up = down.eq(px) ? down : down.plus(tick);
  return side === 'long' ? down : up;
};

/** market levels beyond the entry on one side, nearest first (ties by id, so the pick is deterministic) */
function beyond(levels: readonly Level[], entry: Decimal, below: boolean): Level[] {
  return levels
    .filter((l) => !PLAN_KINDS.has(l.kind) && (below ? l.price.lt(entry) : l.price.gt(entry)))
    .sort((a, b) => a.price.minus(entry).abs().comparedTo(b.price.minus(entry).abs()) || a.id.localeCompare(b.id));
}

/**
 * Level stop: the nearest market level on the loss side whose stop (the level ∓ LEVEL_STOP_BUFFER_ATR × ATR) is at
 * least `minStopDist` from the entry. Nearer levels are skipped (the risk engine would refuse them as too close).
 */
export function levelStop(levels: readonly Level[], side: Side, entry: Decimal, atr: Decimal, minStopDist: Decimal): { price: Decimal; level: Level } | null {
  const buf = atr.mul(LEVEL_STOP_BUFFER_ATR);
  for (const l of beyond(levels, entry, side === 'long')) {
    const price = side === 'long' ? l.price.minus(buf) : l.price.plus(buf);
    if (price.gt(0) && price.minus(entry).abs().gte(minStopDist)) return { price, level: l };
  }
  return null;
}

/** Level targets: the nearest distinct market levels on the profit side, each at least LEVEL_TARGET_MIN_R from the entry. */
export function levelTargets(levels: readonly Level[], side: Side, entry: Decimal, riskDist: Decimal, n: number): Level[] {
  const min = riskDist.mul(LEVEL_TARGET_MIN_R);
  return beyond(levels, entry, side === 'short').filter((l) => l.price.minus(entry).abs().gte(min)).slice(0, n);
}

export function buildDraft(o: {
  market: MarketRepo;
  instrument: Instrument;
  family: SignalFamily<unknown>;
  status: FamilyStatus;
  side: Side;
  /** close of the signal bar: the ATR comes from the frame at this close */
  signalAt: number;
  tf: Tf;
  mid: Decimal;
  broker: 'paper' | 'live';
  draftedBy: 'rule' | 'owner';
  medianHoldHours: number;
  /** the snapshot's levels at decision time; required when the template uses 'level' */
  levels?: readonly Level[];
  /** the risk engine's minimum stop distance at this entry (a nearer level stop is skipped) */
  minStopDist?: Decimal;
}): BuiltDraft | BuildError {
  const tpl: ExitTemplate = o.family.exitTemplate;
  if (!o.mid.gt(0)) return { error: 'NO_PRICE', detail: `no mark price for ${o.instrument.venueSymbol}` };
  const atrKey = tpl.atrKey ?? 'atr14';
  const frame = o.market.frameAt(o.instrument.id as InstrumentId, o.tf, o.family.analysisVersion, o.signalAt);
  const atrNum = frame?.closeTime === o.signalAt ? frame.values[atrKey] : undefined;
  if (typeof atrNum !== 'number' || !(atrNum > 0)) return { error: 'NO_ATR', detail: `no ${atrKey} frame at the signal close for ${o.instrument.venueSymbol}` };
  const atr = D(atrNum);
  const sign = o.side === 'long' ? 1 : -1;
  const tick = o.instrument.tickSize;
  const entry = floorToStep(o.mid, tick);
  const usesLevels = tpl.stop === 'level' || tpl.targets.some((t) => t === 'level');
  if (usesLevels && !o.levels) return { error: 'NO_LEVEL', detail: `${o.family.version} needs levels and none were given` };
  const levels = o.levels ?? [];

  let stop: Decimal;
  let stopRef: string;
  if (tpl.stop === 'level') {
    const s = levelStop(levels, o.side, entry, atr, o.minStopDist ?? tick);
    if (!s) return { error: 'NO_LEVEL', detail: `no level ${o.side === 'long' ? 'below' : 'above'} the entry for a stop on ${o.instrument.venueSymbol}` };
    stop = roundAway(s.price, o.side, tick, 'stop');
    stopRef = `level:${s.level.id}`;
  } else {
    stop = roundAway(entry.minus(atr.mul(tpl.stop.atrMult).mul(sign)), o.side, tick, 'stop');
    stopRef = `atr:${atrKey}x${tpl.stop.atrMult}@${o.signalAt}`;
  }

  const riskDist = entry.minus(stop).abs();
  const wantLevels = tpl.targets.filter((t) => t === 'level').length;
  const lvTargets = wantLevels ? levelTargets(levels, o.side, entry, riskDist, wantLevels) : [];
  if (lvTargets.length < wantLevels) {
    return { error: 'NO_LEVEL', detail: `${wantLevels} level target(s) wanted, ${lvTargets.length} level(s) ≥ ${LEVEL_TARGET_MIN_R}R ${o.side === 'long' ? 'above' : 'below'} the entry on ${o.instrument.venueSymbol}` };
  }
  const targets: Decimal[] = [];
  const targetRefs: string[] = [];
  let k = 0;
  for (const t of tpl.targets) {
    if (t === 'level') {
      const l = lvTargets[k++]!;
      targets.push(roundToward(l.price, o.side, tick));
      targetRefs.push(`level:${l.id}`);
    } else {
      targets.push(roundAway(entry.plus(riskDist.mul(t.r).mul(sign)), o.side, tick, 'target'));
      targetRefs.push(`r:${t.r}`);
    }
  }
  return {
    draft: {
      instrument: o.instrument, side: o.side, entry, stop, targets, broker: o.broker, draftedBy: o.draftedBy, medianHoldHours: o.medianHoldHours,
      // the design applies the volatility multiplier to trend and lets others opt in; families carry no opt-in flag
      // yet (adding one would change frozen definitions), so it is trend's id here
      family: { id: o.family.id, versionId: o.family.version, status: o.status, volMultiplier: VOL_MULTIPLIER_FAMILIES.has(o.family.id) },
    },
    refs: { entry: 'mark', stop: stopRef, targets: targetRefs },
  };
}
