import { DAY_MS, type Decimal, type InstrumentId, type VenueId } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';

export const perpCoreUniverse = (venue: VenueId): string => `perp_core@${venue}`;
export const perpAllUniverse = (venue: VenueId): string => `perp_all@${venue}`;

export interface PerpCoreOptions {
  size?: number; // 30
  lookbackDays?: number; // 30
  minDays?: number; // daily bars needed inside the lookback (20): skips listings younger than ~3 weeks
  settle?: string; // collateral asset of eligible perps ('USDT')
  maxGapDays?: number; // the newest daily bar must close within this many days before t (2): drops delisted symbols
  asOf?: number; // read candles as ingested by this time (replays); default: everything stored
}

export interface RankedInstrument {
  instrument: InstrumentId;
  medianQuoteVolume: Decimal;
  days: number;
}

export function medianDecimal(xs: Decimal[]): Decimal {
  if (!xs.length) throw new Error('median of nothing');
  const s = [...xs].sort((a, b) => a.comparedTo(b));
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : s[m - 1]!.plus(s[m]!).div(2);
}

/**
 * Rank the venue's perps by median daily quote volume over the lookback, using only daily bars closed before t
 * (point-in-time: delisted symbols that traded at t are eligible, later listings are not).
 */
export function rankPerps(repo: MarketRepo, venue: VenueId, t: number, o: PerpCoreOptions = {}): RankedInstrument[] {
  const lookback = o.lookbackDays ?? 30;
  const minDays = o.minDays ?? 20;
  const settle = o.settle ?? 'USDT';
  const maxGap = (o.maxGapDays ?? 2) * DAY_MS;
  const out: RankedInstrument[] = [];
  for (const i of repo.instruments(venue)) {
    if (i.market !== 'perp' || i.settle !== settle) continue;
    if (i.onboardAt !== undefined && i.onboardAt > t) continue;
    if (repo.listingEvents(i.id, t).some((e) => e.event === 'delisted' && e.eventAt <= t)) continue;
    const bars = repo.candles(i.id, '1d', t - lookback * DAY_MS, t - 1, o.asOf);
    if (bars.length < minDays || bars.at(-1)!.closeTime < t - maxGap) continue;
    out.push({ instrument: i.id, medianQuoteVolume: medianDecimal(bars.map((b) => b.quoteVolume)), days: bars.length });
  }
  return out.sort((a, b) => b.medianQuoteVolume.comparedTo(a.medianQuoteVolume) || a.instrument.localeCompare(b.instrument));
}

/** perp_core: the top `size` perps at t, written as the universe's membership from t. */
export function buildPerpCore(repo: MarketRepo, venue: VenueId, t: number, o: PerpCoreOptions = {}): RankedInstrument[] {
  const top = rankPerps(repo, venue, t, o).slice(0, o.size ?? 30);
  repo.setUniverse(perpCoreUniverse(venue), top.map((r) => r.instrument), t);
  return top;
}

/** perp_all: every perp the venue lists as trading now (live use; status is current, not historical). */
export function buildPerpAll(repo: MarketRepo, venue: VenueId, t: number): InstrumentId[] {
  const ids = repo.instruments(venue).filter((i) => i.market === 'perp' && i.status === 'trading').map((i) => i.id);
  repo.setUniverse(perpAllUniverse(venue), ids, t);
  return ids;
}

/** Weekly recompute times: every Monday 00:00 UTC in [from, to]. */
export function weeklyTimes(from: number, to: number): number[] {
  const WEEK = 7 * DAY_MS;
  const MONDAY = 4 * DAY_MS; // 1970-01-01 was a Thursday
  let t = Math.ceil((from - MONDAY) / WEEK) * WEEK + MONDAY;
  const out: number[] = [];
  for (; t <= to; t += WEEK) out.push(t);
  return out;
}
