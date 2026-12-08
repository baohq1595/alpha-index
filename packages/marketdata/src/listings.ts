// Listing and delisting calendar from the venue's instrument list (WP-15, F4). Runs on every exchange-info sync (the
// live server) and in the backfill, so both write the same events:
// - listed: the venue's onboard date;
// - delist_notice: a scheduled delisting (Binance USDT-M sets deliveryDate when it announces one). event_at is the
//   scheduled delist time and announced_at the first sync that saw it, so a point-in-time read at t only sees notices
//   known by then;
// - delisted: the instrument has stopped trading; at the venue's delivery date when it has one (exact), else at the
//   last traded bar when the candles show it, else now.
// Events are idempotent (one row per instrument, event and time), so re-running a sync adds nothing.
import type { Instrument, InstrumentId } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';

export interface ListingSync {
  instruments: readonly Instrument[];
  /** status changes the instrument upsert reported */
  changed: ReadonlyArray<{ id: InstrumentId; from: string; to: string }>;
  now: number;
  source: string;
  /** time just after the last traded bar, when the candles show it */
  lastTraded?: (id: InstrumentId) => number | null;
}

export interface ListingSyncResult {
  added: number;
  /** delist notices seen for the first time in this sync */
  newDelistNotices: Array<{ id: InstrumentId; delistAt: number }>;
}

export function recordListingEvents(repo: MarketRepo, s: ListingSync): ListingSyncResult {
  let added = 0;
  const newDelistNotices: ListingSyncResult['newDelistNotices'] = [];
  const has = (id: InstrumentId, ev: string, at?: number) =>
    repo.listingEvents(id, Number.MAX_SAFE_INTEGER).some((e) => e.event === ev && (at === undefined || e.eventAt === at));
  const add = (id: InstrumentId, ev: 'listed' | 'delist_notice' | 'delisted', at: number, announcedAt?: number): boolean => {
    if (has(id, ev, at)) return false;
    repo.addListing(id, ev, at, s.source, announcedAt);
    added++;
    return true;
  };
  const byId = new Map(s.instruments.map((i) => [i.id, i]));

  for (const i of s.instruments) {
    if (i.onboardAt) add(i.id, 'listed', i.onboardAt);
    // a scheduled delisting the venue announced; a delist time already past is a delisting, recorded below
    if (i.delistAt && i.delistAt > s.now && add(i.id, 'delist_notice', i.delistAt, s.now)) newDelistNotices.push({ id: i.id, delistAt: i.delistAt });
  }
  for (const c of s.changed) {
    const i = byId.get(c.id);
    if (c.to === 'delisting' && !i?.delistAt && !has(c.id, 'delist_notice')) {
      // delisting without a scheduled time: the notice is known now
      if (add(c.id, 'delist_notice', s.now, s.now)) newDelistNotices.push({ id: c.id, delistAt: s.now });
    }
    if (c.to === 'delisted' && !has(c.id, 'delisted')) add(c.id, 'delisted', delistedAt(i, s.now) ?? s.lastTraded?.(c.id) ?? s.now);
  }
  return { added, newDelistNotices };
}

/** The delivery date of an instrument that has stopped trading, when the venue gave one that is already past. */
export function delistedAt(i: Pick<Instrument, 'delistAt'> | undefined, now: number): number | null {
  return i?.delistAt !== undefined && i.delistAt <= now ? i.delistAt : null;
}
