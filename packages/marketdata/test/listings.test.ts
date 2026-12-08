import { describe, expect, it } from 'vitest';
import { DAY_MS } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { recordListingEvents } from '../src/index.ts';
import { id, perp, VENUE } from './fake-venue.ts';

const NOW = Date.UTC(2026, 11, 4);

function repo() {
  const r = new MarketRepo(openDb(':memory:', 'market'));
  r.upsertVenue(VENUE, 'fake', {}, 0);
  return r;
}

describe('recordListingEvents', () => {
  it('records the listing date and a scheduled delisting, announced at the sync that first saw it', () => {
    const r = repo();
    const list = [perp('NEWUSDT', { onboardAt: NOW - 5 * DAY_MS }), perp('BYEUSDT', { onboardAt: NOW - 400 * DAY_MS, delistAt: NOW + 7 * DAY_MS })];
    r.upsertInstruments(list, NOW);
    const first = recordListingEvents(r, { instruments: list, changed: [], now: NOW, source: 'test' });
    expect(first.added).toBe(3);
    expect(first.newDelistNotices).toEqual([{ id: id('BYEUSDT'), delistAt: NOW + 7 * DAY_MS }]);
    // point in time: the notice is invisible before the sync that saw it, visible from then on
    expect(r.listingEvents(id('BYEUSDT'), NOW - 1).map((e) => e.event)).toEqual(['listed']);
    expect(r.listingEvents(id('BYEUSDT'), NOW).map((e) => e.event)).toEqual(['listed', 'delist_notice']);
    // the next sync adds nothing and alerts nothing
    const again = recordListingEvents(r, { instruments: list, changed: [], now: NOW + 900_000, source: 'test' });
    expect(again).toEqual({ added: 0, newDelistNotices: [] });
  });

  it('a delist time already past is not a notice; the delisting is recorded at the delivery date', () => {
    const r = repo();
    const gone = perp('OLDUSDT', { status: 'delisted', delistAt: NOW - 2 * DAY_MS - 3_600_000 });
    const res = recordListingEvents(r, {
      instruments: [gone], changed: [{ id: gone.id, from: 'trading', to: 'delisted' }], now: NOW, source: 'test', lastTraded: () => NOW - 2 * DAY_MS,
    });
    expect(res.newDelistNotices).toEqual([]);
    expect(r.listingEvents(gone.id, NOW)).toEqual([{ event: 'delisted', eventAt: NOW - 2 * DAY_MS - 3_600_000 }]);
  });

  it('without a delivery date the delisting is recorded at the last traded bar, else now', () => {
    const r = repo();
    const a = perp('AUSDT', { status: 'delisted' });
    const b = perp('BUSDT', { status: 'delisted' });
    const changed = [a, b].map((i) => ({ id: i.id, from: 'trading', to: 'delisted' }));
    recordListingEvents(r, { instruments: [a, b], changed, now: NOW, source: 'test', lastTraded: (i) => (i === a.id ? NOW - 3 * DAY_MS : null) });
    expect(r.listingEvents(a.id, NOW)).toEqual([{ event: 'delisted', eventAt: NOW - 3 * DAY_MS }]);
    expect(r.listingEvents(b.id, NOW)).toEqual([{ event: 'delisted', eventAt: NOW }]);
  });

  it('a move to delisting without a scheduled time is a notice known now, once', () => {
    const r = repo();
    const i = perp('WOBUSDT', { status: 'delisting' });
    const changed = [{ id: i.id, from: 'trading', to: 'delisting' }];
    expect(recordListingEvents(r, { instruments: [i], changed, now: NOW, source: 'test' }).newDelistNotices).toEqual([{ id: i.id, delistAt: NOW }]);
    expect(recordListingEvents(r, { instruments: [i], changed, now: NOW + 1, source: 'test' }).newDelistNotices).toEqual([]);
  });
});
