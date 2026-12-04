// The plan builder (design: Data flow → "applies the family's exit template to produce entry, stop and targets, then
// calls the risk engine"). Entry is a market order at the current mark; the stop and r-multiple targets come from the
// template and the family's ATR at the signal's close. Level stops and targets wait for WP-50's level resolution.
import { D, floorToStep, type Decimal, type Instrument, type InstrumentId, type Side, type Tf } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import type { FamilyStatus, RiskDraft } from '@alpha/risk';
import type { ExitTemplate, SignalFamily } from '@alpha/signals';

export const VOL_MULTIPLIER_FAMILIES = new Set(['trend']);

export interface BuiltDraft {
  draft: RiskDraft;
  refs: { entry: string; stop: string; targets: string[] };
}

export type BuildError = { error: 'LEVEL_EXIT_UNSUPPORTED' | 'NO_ATR' | 'NO_PRICE'; detail: string };

/** round a stop away from the entry onto the tick grid (a long's stop down, a short's up) */
export function roundAway(px: Decimal, side: Side, tick: Decimal, kind: 'stop' | 'target'): Decimal {
  const down = floorToStep(px, tick);
  const up = down.eq(px) ? down : down.plus(tick);
  const towardLoss = kind === 'stop' ? side === 'long' : side === 'short';
  return towardLoss ? down : up;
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
}): BuiltDraft | BuildError {
  const tpl: ExitTemplate = o.family.exitTemplate;
  if (tpl.stop === 'level' || tpl.targets.some((t) => t === 'level')) {
    return { error: 'LEVEL_EXIT_UNSUPPORTED', detail: `${o.family.version} uses level stops or targets; level resolution comes with WP-50` };
  }
  if (!o.mid.gt(0)) return { error: 'NO_PRICE', detail: `no mark price for ${o.instrument.venueSymbol}` };
  const atrKey = tpl.atrKey ?? 'atr14';
  const frame = o.market.frameAt(o.instrument.id as InstrumentId, o.tf, o.family.analysisVersion, o.signalAt);
  const atr = frame?.closeTime === o.signalAt ? frame.values[atrKey] : undefined;
  if (typeof atr !== 'number' || !(atr > 0)) return { error: 'NO_ATR', detail: `no ${atrKey} frame at the signal close for ${o.instrument.venueSymbol}` };
  const sign = o.side === 'long' ? 1 : -1;
  const tick = o.instrument.tickSize;
  const entry = floorToStep(o.mid, tick);
  const dist = D(atr).mul(tpl.stop.atrMult);
  const stop = roundAway(entry.minus(dist.mul(sign)), o.side, tick, 'stop');
  const targets = tpl.targets.map((t) => roundAway(entry.plus(entry.minus(stop).abs().mul((t as { r: number }).r).mul(sign)), o.side, tick, 'target'));
  return {
    draft: {
      instrument: o.instrument, side: o.side, entry, stop, targets, broker: o.broker, draftedBy: o.draftedBy, medianHoldHours: o.medianHoldHours,
      // the design applies the volatility multiplier to trend and lets others opt in; families carry no opt-in flag
      // yet (adding one would change frozen definitions), so it is trend's id here
      family: { id: o.family.id, versionId: o.family.version, status: o.status, volMultiplier: VOL_MULTIPLIER_FAMILIES.has(o.family.id) },
    },
    refs: { entry: 'mark', stop: `atr:${atrKey}x${tpl.stop.atrMult}@${o.signalAt}`, targets: tpl.targets.map((t) => `r:${(t as { r: number }).r}`) },
  };
}
