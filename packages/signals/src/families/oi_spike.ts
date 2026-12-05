// oi_spike@1.0.0: the low-cap perp OI spike scanner as a family (WP-13). 1h bars on perp_all, both sides.
// Reads stored open interest (contracts, so a price move alone is not a build-up), stored 1h closes and the stored
// funding in the snapshot; no indicator. At each 1h close:
// - spike: open interest up >= 25% over 24 h, or >= 15% over 12 h, and not already a spike at the previous close
//   (one signal per surge, not one an hour);
// - regime, from the 24 h price change of the stored closes and the last funding settlement (per 8 h):
//   crowded_long_trap: price +10% or more and funding >= 0.05% → short;
//   short_squeeze_fuel: price flat or down and funding below zero → long;
//   spot_led_build: price up and funding at or below the 0.01% base rate → long (no spot data: neutral funding while
//   price rises stands in for spot-led buying);
//   anything else (stealth_build and mixed cases) → no signal.
// Every open-interest reading must be a sample at most 30 minutes older than the time it stands for.
// Exits: 2 ATR(14, 1h) stop, one target at 2 R, no trail (squeezes are fast and give back).
import { TF_MS, type Decimal } from '@alpha/core';
import type { ClosedBars, SignalFamily } from '../types.ts';
import { consecutive, val } from './shared.ts';

export interface OiSpikeParams {
  tf: '1h';
  oiField: 'oiContracts';
  spike: { chg24hPct: number; chg12hPct: number };
  maxSampleAgeMs: number;
  crowdedLongTrap: { minPriceChgPct: number; minFunding8h: number };
  shortSqueezeFuel: { maxPriceChgPct: number; maxFunding8hExclusive: number };
  spotLedBuild: { minPriceChgPctExclusive: number; maxFunding8h: number };
  atr: 'atr14';
}

const H = TF_MS['1h'];

/** stored open interest (contracts) standing for time `at`, or null when no sample is recent enough */
function oiAt(closed: ClosedBars, at: number, maxAge: number): Decimal | null {
  const r = closed.openInterest(at);
  return r && at - r.ts <= maxAge && r.oiContracts.gt(0) ? r.oiContracts : null;
}

/** percent change of stored OI over `back` ms ending at `at` */
function oiChgPct(closed: ClosedBars, at: number, back: number, maxAge: number): number | null {
  const now = oiAt(closed, at, maxAge);
  const then = oiAt(closed, at - back, maxAge);
  return now && then ? now.div(then).minus(1).mul(100).toNumber() : null;
}

export const oiSpike: SignalFamily<OiSpikeParams> = {
  id: 'oi_spike',
  version: 'oi_spike@1.0.0',
  description: 'Open interest surge (24h >= 25% or 12h >= 15%) classified by 24h price change and funding: crowded long trap short, short squeeze fuel and spot-led build long; 2 ATR(14) stop, 2R target',
  universe: 'perp_all',
  timeframes: ['1h'],
  analysisVersion: 'analysis@1.0.0',
  params: {
    tf: '1h', oiField: 'oiContracts', spike: { chg24hPct: 25, chg12hPct: 15 }, maxSampleAgeMs: 30 * 60_000,
    crowdedLongTrap: { minPriceChgPct: 10, minFunding8h: 0.0005 },
    shortSqueezeFuel: { maxPriceChgPct: 0, maxFunding8hExclusive: 0 },
    spotLedBuild: { minPriceChgPctExclusive: 0, maxFunding8h: 0.0001 },
    atr: 'atr14',
  },
  exitTemplate: { stop: { atrMult: 2 }, atrKey: 'atr14', targets: [{ r: 2 }] },
  designTrials: 1,
  evaluate(s, closed) {
    const p = this.params;
    const t = closed.t;
    const age = p.maxSampleAgeMs;
    const spikeAt = (at: number): { c24: number; c12: number; on: boolean } | null => {
      const c24 = oiChgPct(closed, at, 24 * H, age);
      const c12 = oiChgPct(closed, at, 12 * H, age);
      if (c24 === null || c12 === null) return null;
      return { c24, c12, on: c24 >= p.spike.chg24hPct || c12 >= p.spike.chg12hPct };
    };
    const now = spikeAt(t);
    if (!now?.on) return null;
    const before = spikeAt(t - H);
    if (!before || before.on) return null; // the surge started earlier (or the previous hour is unknown)
    const bars = closed.candles(p.tf, 25);
    if (bars.length !== 25 || bars[24]!.closeTime !== t || !consecutive(bars)) return null;
    const pxChg = bars[24]!.close.div(bars[0]!.close).minus(1).mul(100).toNumber();
    const funding = s.deriv ? s.deriv.funding8h.toNumber() : null;
    if (funding === null) return null;
    let side: 'long' | 'short';
    let regime: string;
    if (pxChg >= p.crowdedLongTrap.minPriceChgPct && funding >= p.crowdedLongTrap.minFunding8h) [side, regime] = ['short', 'crowded_long_trap'];
    else if (pxChg <= p.shortSqueezeFuel.maxPriceChgPct && funding < p.shortSqueezeFuel.maxFunding8hExclusive) [side, regime] = ['long', 'short_squeeze_fuel'];
    else if (pxChg > p.spotLedBuild.minPriceChgPctExclusive && funding <= p.spotLedBuild.maxFunding8h) [side, regime] = ['long', 'spot_led_build'];
    else return null;
    const frame = closed.frames(p.tf, 1)[0];
    return {
      side,
      reason: `oi_spike_${regime}`,
      features: { oiChg24hPct: now.c24, oiChg12hPct: now.c12, priceChg24hPct: pxChg, funding8h: funding, atr14: val(frame, p.atr) },
    };
  },
};
