import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ManualClock, type AnnouncementHeader, type ParsedAnnouncement } from '@alpha/core';
import { ANNOUNCEMENT_PATHS, BinanceAnnouncements, bodyLines, classifyAnnouncement, parseAnnouncement, type FetchFn } from '../src/index.ts';
import { fixture, silent } from './fake-fetch.ts';

/**
 * S5 announcements on responses recorded from the public CMS paths on 8 Dec 2026 (no key): the two catalog lists
 * (48 listings, 161 delistings, 50 articles each) and 14 article details covering every kind the parser knows.
 */
type List = { code: string; data: { catalogs: Array<{ catalogId: number; total: number; articles: Array<{ code: string; title: string; releaseDate: number }> }> } };
type Detail = { code: string; data: { code: string; title: string; body: string; publishDate: number } };
const L48 = fixture<List>('announcements/list-48.json');
const L161 = fixture<List>('announcements/list-161.json');
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'announcements');
const DETAILS = readdirSync(DIR).filter((f) => f.startsWith('detail-')).map((f) => fixture<Detail>(`announcements/${f}`));
const detail = (code8: string) => DETAILS.find((d) => d.data.code.startsWith(code8))!.data;
const header = (d: Detail['data']): AnnouncementHeader => ({ id: d.code, catalog: 'listing', title: d.title, publishedAt: d.publishDate, url: `u/${d.code}` });
const parse = (code8: string): ParsedAnnouncement => { const d = detail(code8); return parseAnnouncement(header(d), d.body); };
const at = (s: string) => Date.parse(`${s}:00Z`);
const brief = (p: ParsedAnnouncement) => p.targets.map((t) => [t.market, t.venueSymbol ?? `${t.base}/*`, t.at === null ? null : new Date(t.at).toISOString().slice(0, 16)]);

describe('announcement titles (100 recorded)', () => {
  it('classifies every recorded title; only one is unknown', () => {
    const count: Record<string, number> = {};
    for (const a of [...L48.data.catalogs[0]!.articles, ...L161.data.catalogs[0]!.articles]) {
      const k = classifyAnnouncement(a.title);
      count[k] = (count[k] ?? 0) + 1;
    }
    expect(count).toEqual({ perp_listing: 18, ignored: 44, spot_listing: 4, spot_delist: 6, spot_pair_removal: 19, alpha_removal: 4, perp_delist: 4, unrecognised: 1 });
  });

  it('margin, loans, stocks, collateral, earn and tag notices are not market delistings or listings', () => {
    for (const t of ['Binance Margin And Loans Will Delist GLMR, PORTO on 2026-12-11', 'Notice of Removal of Margin Trading Pairs - 2026-10-30',
      'Binance Will Extend the Monitoring Tag to Include ACT, BLUR, PIVX & QKC on 2026-06-18', 'Binance Will Add Monad (MON) on Earn, Buy Crypto, Convert, VIP Loan & Margin',
      'Binance Will Add 3 bStocks Tokenized Securities as Collateral Assets - 2026-12-01', 'Binance Will Launch Stock Options on Anthropic (ANT)']) {
      expect(classifyAnnouncement(t)).toBe('ignored');
    }
    expect(classifyAnnouncement('Notice Regarding the Removal of AEUR and Conversion of AEUR to EUR')).toBe('unrecognised');
  });
});

describe('announcement bodies (recorded details)', () => {
  it('perp listing: symbol and launch time per line (CT: announced 06:30, opens 07:45)', () => {
    const p = parse('6bd26ade');
    expect([p.kind, p.status]).toEqual(['perp_listing', 'parsed']);
    expect(brief(p)).toEqual([['perp', 'CTUSDT', '2026-10-01T07:45']]);
    expect(p.targets[0]!.at! - detail('6bd26ade').publishDate).toBeGreaterThan(70 * 60_000);
    expect(brief(parse('13229760')).map((x) => x[1])).toEqual(['DAMDUSDT', 'NVDUSDT', 'ANDDUSDT', 'ANUUUSDT']);
    expect(brief(parse('2d89a596'))).toEqual([['perp', 'HYPEUSDC', '2026-11-16T08:30'], ['perp', 'TRXUSDC', '2026-11-16T08:35']]);
    // pre-market and pre-IPO: the contract in the title, the one start time in the text
    expect(brief(parse('5ef55cf8'))).toEqual([['perp', 'PREDICTUSDT', '2026-10-25T08:15']]);
    expect(brief(parse('8bd2b3a7'))).toEqual([['perp', 'OURAUSDT', '2026-09-23T08:30']]);
  });

  it('perp delisting: the settlement time, not the earlier reduce-only cut-off', () => {
    expect(brief(parse('c30e6891'))).toEqual([['perp', 'PTBUSDT', '2026-10-23T09:00'], ['perp', 'MITOUSDT', '2026-10-23T09:00']]);
    const multi = parse('2f1a7433');
    expect(brief(multi)).toEqual([['perp', 'PROMPTUSDT', '2026-10-05T09:00'], ['perp', 'PUMPBTCUSDT', '2026-10-05T09:00'], ['perp', '1000000BOBUSDT', '2026-10-05T09:00']]);
    expect(multi.targets[2]).toMatchObject({ base: '1000000BOB', quote: 'USDT', venue: 'binance-usdm' });
  });

  it('spot: a coin delisting covers every pair of the coin; a pair removal names its pairs; a listing its new pairs', () => {
    const d = parse('a9b5f94d');
    expect([d.kind, d.status]).toEqual(['spot_delist', 'parsed']);
    expect(brief(d)).toEqual(['GLMR', 'GNS', 'HEI', 'MOVR'].map((b) => ['spot', `${b}/*`, '2026-12-22T03:00']));
    expect(brief(parse('1c44ea17')).map((x) => x[1])).toEqual(['GASTRY', 'HBARBNB', 'HIVETRY', 'KSMTRY', 'ZAMATRY']);
    // a local time with an offset: 09:00 (UTC+2) is 07:00 UTC
    expect(brief(parse('7d17add1'))).toEqual([['spot', 'USDTUAH', '2026-09-28T07:00']]);
    expect(brief(parse('05eeda9d'))).toEqual([['spot', 'MONUSDT', '2026-12-02T10:00'], ['spot', 'MONUSDC', '2026-12-02T10:00'], ['spot', 'MONTRY', '2026-12-02T10:00']]);
    expect(brief(parse('a259777e'))[0]).toEqual(['spot', 'PREDICTUSDT', '2026-10-30T10:00']);
  });

  it('Alpha removals keep the venue symbols as written; margin notices are ignored without a body', () => {
    const a = parse('ab3a0eac');
    expect(a.kind).toBe('alpha_removal');
    expect(a.targets.map((t) => t.base)).toEqual(['PTB', 'AA', 'OWL', 'DORA', 'ELIZAOS', 'MEMES', '哭哭马']);
    expect(a.targets.every((t) => t.at === at('2026-10-23T09:30'))).toBe(true);
    const m = parse('4ac62a4f');
    expect([m.kind, m.status, m.targets]).toEqual(['ignored', 'ignored', []]);
  });

  it('never guesses: no time read is partial, no symbol is failed, a broken body is failed', () => {
    const h: AnnouncementHeader = { id: 'x', catalog: 'delisting', title: 'Binance Will Delist AAA, BBB on 2026-12-30', publishedAt: 1, url: '' };
    const two = JSON.stringify({ node: 'root', child: [{ node: 'element', tag: 'p', child: [{ node: 'text', text: 'Trading stops 2026-12-30 03:00 (UTC), withdrawals 2027-03-01 03:00 (UTC).' }] }] });
    const p = parseAnnouncement(h, two);
    expect([p.status, p.targets.map((t) => t.at)]).toEqual(['partial', [null, null]]);
    expect(p.note).toBe('no time read for AAA, BBB');
    expect(parseAnnouncement({ ...h, title: 'Binance Will Delist on 2026-12-30' }, two).status).toBe('failed');
    // a broken body: the title still names the coins (partial, time unknown); a title without them fails
    expect(parseAnnouncement(h, '{not json').status).toBe('partial');
    expect(parseAnnouncement({ ...h, title: 'Binance Futures Will Launch Multiple USDⓈ-Margined Perpetual Contracts (2026-12-30)' }, '{not json')).toMatchObject({ status: 'failed', note: 'empty or unreadable body' });
    expect(parseAnnouncement({ ...h, title: 'Binance Will List RWUSD and Introduce RWUSD Zero Trading Fee Promotion' }, two).status).toBe('failed'); // no pair named
    expect(bodyLines(null)).toEqual([]);
  });
});

describe('BinanceAnnouncements (recorded responses, fake fetch)', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  function source() {
    const calls: URL[] = [];
    const fetch: FetchFn = async (url) => {
      const u = new URL(url);
      calls.push(u);
      if (u.pathname === ANNOUNCEMENT_PATHS.list) return json(u.searchParams.get('catalogId') === '48' ? L48 : L161);
      if (u.pathname === ANNOUNCEMENT_PATHS.detail) {
        const d = DETAILS.find((x) => x.data.code === u.searchParams.get('articleCode'));
        return d ? json(d) : json({ code: '000002', message: 'not found', data: null });
      }
      return json({}, 404);
    };
    return { calls, src: new BinanceAnnouncements({ clock: new ManualClock(Date.UTC(2026, 11, 8, 3)), logger: silent, fetch, sleep: async () => undefined, retries: 0 }) };
  }

  it('lists a catalog newest first with release times, and reads a body only for kinds that need one', async () => {
    const { calls, src } = source();
    const l = await src.list('delisting', 50);
    expect(l).toHaveLength(50);
    expect(l[0]).toMatchObject({ id: 'a9b5f94d2f3b4c8c9acf1ce01aae75de', catalog: 'delisting', title: 'Binance Will Delist GLMR, GNS, HEI, MOVR on 2026-12-22', publishedAt: 1796698811092 });
    expect(l[0]!.url).toBe('https://www.binance.com/en/support/announcement/detail/a9b5f94d2f3b4c8c9acf1ce01aae75de');
    expect(calls[0]!.searchParams.get('catalogId')).toBe('161');
    const p = await src.parse(l[0]!);
    expect(p.targets).toHaveLength(4);
    expect(calls.at(-1)!.pathname).toBe(ANNOUNCEMENT_PATHS.detail);
    const n = calls.length;
    expect((await src.parse(l[1]!)).kind).toBe('ignored'); // margin: no body request
    expect(calls).toHaveLength(n);
  });

  it('a bad envelope is an error', async () => {
    const { src } = source();
    await expect(src.parse({ id: 'missing', catalog: 'delisting', title: 'Binance Will Delist ZZZ on 2026-12-30', publishedAt: 1, url: '' })).rejects.toMatchObject({ code: 'ANNOUNCEMENTS_BAD_RESPONSE' });
  });
});
