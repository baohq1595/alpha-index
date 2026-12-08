import { describe, expect, it } from 'vitest';
import {
  D, type AnnouncementCatalog, type AnnouncementHeader, type AnnouncementKind, type AnnouncementSource, type AnnouncementTarget,
  type Instrument, type InstrumentId, type ParsedAnnouncement,
} from '@alpha/core';
import { AnnouncementRepo, MarketRepo, openDb, type AlphaTokenRow } from '@alpha/db';
import { runAnnouncements } from '../src/index.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 8, 3);
const PERP = 'venue-p';
const SPOT = 'venue-s';

const inst = (venue: string, base: string, quote: string, market: 'perp' | 'spot', status: Instrument['status'] = 'trading'): Instrument => ({
  id: `${venue}:${base}${quote}` as InstrumentId, venue, venueSymbol: `${base}${quote}`, market, canonical: base, base, quote, settle: quote,
  status, tickSize: D('0.001'), stepSize: D('1'), minNotional: D('5'), maxLeverage: 20, onboardAt: NOW - 400 * DAY,
});
const alpha = (alphaId: string, symbol: string, o: Partial<AlphaTokenRow> = {}): AlphaTokenRow => ({
  alphaId, instrument: `alpha:${alphaId}USDT` as InstrumentId, symbol, name: symbol, chain: '56', contract: null, listedAt: NOW - 5 * DAY, live: true, onCex: false,
  stock: false, spotSymbol: null, perpSymbol: null, liquidityUsd: null, holders: null, firstSeen: NOW - 5 * DAY, updatedAt: NOW, ...o,
});

type Art = ParsedAnnouncement;
const art = (id: string, catalog: AnnouncementCatalog, kind: AnnouncementKind, publishedAt: number, targets: AnnouncementTarget[], status: Art['status'] = 'parsed'): Art =>
  ({ id, catalog, title: `title ${id}`, publishedAt, url: `u/${id}`, kind, status, note: null, targets });
const perpT = (sym: string, at: number | null): AnnouncementTarget => ({ venue: PERP, market: 'perp', base: sym.replace(/USDT$/, ''), quote: 'USDT', venueSymbol: sym, at });
const coinT = (base: string, at: number | null): AnnouncementTarget => ({ venue: SPOT, market: 'spot', base, quote: null, venueSymbol: null, at });

class FakeSource implements AnnouncementSource {
  readonly id = 'venue.announcements';
  bodies = 0;
  failing = new Set<string>();
  constructor(public arts: Art[]) {}
  async list(catalog: AnnouncementCatalog): Promise<AnnouncementHeader[]> {
    return this.arts.filter((a) => a.catalog === catalog).map(({ id, catalog: c, title, publishedAt, url }) => ({ id, catalog: c, title, publishedAt, url }));
  }
  classify(h: AnnouncementHeader): AnnouncementKind { return this.arts.find((a) => a.id === h.id)!.kind; }
  async parse(h: AnnouncementHeader): Promise<ParsedAnnouncement> {
    const a = this.arts.find((x) => x.id === h.id)!;
    if (a.kind !== 'ignored') this.bodies++;
    if (this.failing.has(a.id)) throw new Error('timeout');
    return a;
  }
}

function setup(arts: Art[]) {
  const market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue(PERP, 'test', {}, 0);
  market.upsertVenue(SPOT, 'test', {}, 0);
  market.upsertInstruments([inst(PERP, 'PTB', 'USDT', 'perp'), inst(PERP, 'GLMR', 'USDT', 'perp'), inst(PERP, 'OLD', 'USDT', 'perp')], 0);
  market.upsertInstruments([inst(SPOT, 'GLMR', 'USDT', 'spot'), inst(SPOT, 'GLMR', 'BTC', 'spot'), inst(SPOT, 'HEI', 'USDT', 'spot'), inst(SPOT, 'KSM', 'TRY', 'spot')], 0);
  const repo = new AnnouncementRepo(market.db);
  const source = new FakeSource(arts);
  const run = (now = NOW, o: { maxBodies?: number } = {}) => runAnnouncements({ source, repo, market, now, ...o });
  return { market, repo, source, run };
}
const ev = (m: MarketRepo, id: string, t = Number.MAX_SAFE_INTEGER) => m.listingEvents(id as InstrumentId, t);

describe('announcements witness', () => {
  it('a spot coin delisting notices every spot pair of the coin (not its perp), at the stated time, known from publication', async () => {
    const pub = NOW - 2 * DAY;
    const { market, run } = setup([art('d1', 'delisting', 'spot_delist', pub, [coinT('GLMR', NOW + 14 * DAY), coinT('HEI', NOW + 14 * DAY), coinT('NOPE', NOW + 14 * DAY)])]);
    const r = await run();
    expect(r.delistNotices.map((n) => n.instrument).sort()).toEqual([`${SPOT}:GLMRBTC`, `${SPOT}:GLMRUSDT`, `${SPOT}:HEIUSDT`]);
    expect(ev(market, `${SPOT}:GLMRUSDT`)).toEqual([{ event: 'delist_notice', eventAt: NOW + 14 * DAY }]);
    expect(ev(market, `${PERP}:GLMRUSDT`)).toEqual([]);
    // point in time: not seen before the notice was published
    expect(ev(market, `${SPOT}:GLMRUSDT`, pub - 1)).toEqual([]);
    expect(ev(market, `${SPOT}:GLMRUSDT`, pub)).toHaveLength(1);
  });

  it('perp delisting notices the named contracts only; an instrument with a notice already gets no second one', async () => {
    const { market, run } = setup([art('d2', 'delisting', 'perp_delist', NOW - DAY, [perpT('PTBUSDT', NOW + DAY), perpT('OLDUSDT', NOW + DAY), perpT('MISSINGUSDT', NOW + DAY)])]);
    market.addListing(`${PERP}:OLDUSDT` as InstrumentId, 'delist_notice', NOW + DAY, 'venue.exchangeInfo', NOW - DAY + 60_000);
    const r = await run();
    expect(r.delistNotices.map((n) => n.instrument)).toEqual([`${PERP}:PTBUSDT`]);
    expect(ev(market, `${PERP}:OLDUSDT`)).toHaveLength(1);
  });

  it('a delisting whose time was not read is stamped at its publish time (the notice is out); a listing without a time writes nothing', async () => {
    const pub = NOW - 3_600_000;
    const { market, repo, run } = setup([
      art('d3', 'delisting', 'spot_delist', pub, [coinT('HEI', null)], 'partial'),
      art('l1', 'listing', 'perp_listing', pub, [perpT('NEWUSDT', null)], 'partial'),
    ]);
    const r = await run();
    expect(ev(market, `${SPOT}:HEIUSDT`)).toEqual([{ event: 'delist_notice', eventAt: pub }]);
    expect(ev(market, `${PERP}:NEWUSDT`)).toEqual([]);
    expect(r.flagged.map((f) => f.id).sort()).toEqual(['d3', 'l1']);
    expect(repo.list(0, NOW, ['partial']).map((x) => [x.id, x.applied.length]).sort()).toEqual([['d3', 1], ['l1', 0]]);
  });

  it('a listing writes `listed` at the open time and, for a live Alpha token, the graduation (alert only when it opens later)', async () => {
    const pub = NOW - 75 * 60_000;
    const { market, run } = setup([
      art('l2', 'listing', 'perp_listing', pub, [perpT('CTUSDT', NOW + 3_600_000)]),
      art('l3', 'listing', 'perp_listing', NOW - 20 * DAY, [perpT('OLDCOINUSDT', NOW - 19 * DAY)]),
      art('l4', 'listing', 'perp_listing', pub, [perpT('SHAREUSDT', NOW + 3_600_000)]),
    ]);
    market.putAlphaTokens([alpha('ALPHA_1228', 'CT'), alpha('ALPHA_9', 'OLDCOIN'), alpha('ALPHA_1287', 'SHARE'), alpha('ALPHA_956', 'SHARE')]);
    const r = await run();
    expect(ev(market, `${PERP}:CTUSDT`)).toEqual([{ event: 'listed', eventAt: NOW + 3_600_000 }]);
    expect(ev(market, 'alpha:ALPHA_1228USDT')).toEqual([{ event: 'alpha_to_perp', eventAt: NOW + 3_600_000 }]);
    expect(r.graduations).toEqual([expect.objectContaining({ alphaId: 'ALPHA_1228', kind: 'alpha_to_perp', venueSymbol: 'CTUSDT', opensAt: NOW + 3_600_000 })]);
    // an old listing is recorded without an alert
    expect(ev(market, 'alpha:ALPHA_9USDT')).toHaveLength(1);
    // two live tokens share the symbol: no graduation is written, the row says why
    expect(ev(market, 'alpha:ALPHA_1287USDT')).toEqual([]);
  });

  it('reads each article once, bodies within the budget (the rest next run), and retries a failed body', async () => {
    const arts = Array.from({ length: 8 }, (_, k) => art(`p${k}`, 'delisting', 'perp_delist', NOW - k * 60_000, [perpT('PTBUSDT', NOW + DAY)]));
    arts.push(art('ign', 'delisting', 'ignored', NOW, [], 'ignored'), art('old', 'delisting', 'perp_delist', NOW - 40 * DAY, [perpT('PTBUSDT', NOW)]));
    const { source, run, repo } = setup(arts);
    source.failing.add('p1');
    const r1 = await run(NOW, { maxBodies: 6 });
    expect([r1.read, r1.pending, r1.bodyErrors, source.bodies]).toEqual([6, 3, 1, 6]); // p0, p2-p5 and the ignored one (no body)
    source.failing.clear();
    const r2 = await run(NOW, { maxBodies: 6 });
    expect([r2.read, r2.pending]).toEqual([3, 0]);
    expect(repo.list(0, NOW).map((x) => x.id).sort()).toEqual(['ign', ...Array.from({ length: 8 }, (_, k) => `p${k}`)]); // the 40-day-old one is never read
    expect((await run()).read).toBe(0);
  });
});
