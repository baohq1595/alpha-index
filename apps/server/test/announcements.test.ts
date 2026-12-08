import { describe, expect, it } from 'vitest';
import {
  createLogger, D, ManualClock,
  type AnnouncementCatalog, type AnnouncementHeader, type AnnouncementSource, type Instrument, type InstrumentId, type OutboundMessage, type ParsedAnnouncement,
} from '@alpha/core';
import { AnnouncementRepo, MarketRepo, openDb } from '@alpha/db';
import { eventFacts } from '@alpha/snapshot';
import { announcementWatcher } from '../src/announcements.ts';

const NOW = Date.UTC(2026, 11, 8, 3);
const inst = (base: string): Instrument => ({
  id: `vs:${base}USDT` as InstrumentId, venue: 'vs', venueSymbol: `${base}USDT`, market: 'spot', canonical: base, base, quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.001'), stepSize: D('1'), minNotional: D('5'), maxLeverage: 1, onboardAt: NOW - 400 * 86_400_000,
});
const ARTS: ParsedAnnouncement[] = [
  { id: 'a', catalog: 'delisting', title: 'Will Delist GLMR, HEI', publishedAt: NOW - 3_600_000, url: 'u/a', kind: 'spot_delist', status: 'parsed', note: null,
    targets: ['GLMR', 'HEI'].map((base) => ({ venue: 'vs', market: 'spot' as const, base, quote: null, venueSymbol: null, at: NOW + 14 * 86_400_000 })) },
  { id: 'b', catalog: 'delisting', title: 'Will Delist <ZZZ>', publishedAt: NOW - 3_600_000, url: 'u/b', kind: 'spot_delist', status: 'failed', note: 'no symbol could be read', targets: [] },
];
const source: AnnouncementSource = {
  id: 'src',
  list: async (c: AnnouncementCatalog): Promise<AnnouncementHeader[]> => ARTS.filter((a) => a.catalog === c),
  classify: (h) => ARTS.find((a) => a.id === h.id)!.kind,
  parse: async (h) => ARTS.find((a) => a.id === h.id)!,
};

describe('announcements watcher (server wiring)', () => {
  it('blocks entries through event facts, alerts the held or watched coin once, and flags a notice it could not read', async () => {
    const market = new MarketRepo(openDb(':memory:', 'market'));
    market.upsertVenue('vs', 'test', {}, 0);
    market.upsertInstruments([inst('GLMR'), inst('HEI')], 0);
    const sent: Array<OutboundMessage & { key: string }> = [];
    const health: string[] = [];
    const w = announcementWatcher({
      source, repo: new AnnouncementRepo(market.db), market, clock: new ManualClock(NOW), log: createLogger({ level: 'silent' }), pollMs: 300_000,
      job: async (n, f) => { try { await f(); health.push(`${n} ok`); } catch (e) { health.push(`${n} ${(e as Error).message}`); } },
      alert: (m) => sent.push(m),
      interest: (i) => ({ watched: false, held: i === 'vs:GLMRUSDT' }),
    });
    await w.tick();
    expect(health).toEqual(['announcements ok']);
    expect(eventFacts(market, inst('HEI'), NOW)).toMatchObject({ delistNotice: true, delistAt: NOW + 14 * 86_400_000 });
    expect(sent.map((m) => [m.key, m.severity])).toEqual([['delist:vs:GLMRUSDT', 'high'], ['announcement:b', 'info']]);
    expect(sent[0]!.html).toContain('an open trade is on it');
    await w.tick();
    expect(sent).toHaveLength(2); // nothing read twice
  });
});
