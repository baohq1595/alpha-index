import { describe, expect, it } from 'vitest';
import {
  barOpen, D, DAY_MS, ManualClock, TF_MS, type Candle, type Instrument, type InstrumentId, type Tf, type VenueArchive, type VenueData,
} from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { perpCoreUniverse } from '@alpha/marketdata';
import { gapReport, parseCli, runBackfill, summarize } from '../src/index.ts';

const V = 'test-venue';
const since = Date.UTC(2025, 0, 1);
const NOW = Date.UTC(2025, 3, 1, 5, 30);
const id = (s: string) => `${V}:${s}` as InstrumentId;
const inst = (sym: string, over: Partial<Instrument> = {}): Instrument => ({
  id: id(sym), venue: V, venueSymbol: sym, market: 'perp', canonical: sym.replace('USDT', ''), base: sym.replace('USDT', ''), quote: 'USDT',
  settle: 'USDT', status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 20, ...over,
});

/**
 * AAA trades all along; BBB lists on 1 Feb; DEAD is delisted on 1 Mar and returns flat zero-volume bars after;
 * GAP misses every bar on 10 Jan. Calls to candles() are counted to prove resumption.
 */
function fakeVenue(clock: ManualClock) {
  const list = [inst('AAAUSDT', { onboardAt: Date.UTC(2020, 0, 1) }), inst('BBBUSDT', { onboardAt: Date.UTC(2025, 1, 1, 7, 13) }),
    inst('DEADUSDT', { status: 'delisted', onboardAt: Date.UTC(2020, 0, 1) }), inst('GAPUSDT', { onboardAt: Date.UTC(2020, 0, 1) }),
    inst('XYZBTC', { quote: 'BTC' })];
  const calls: Array<{ i: InstrumentId; tf: Tf; from: number; to: number }> = [];
  const v: VenueData = {
    venue: V,
    schedule: { candleSyncDelayMs: 10_000, oiSyncMs: 300_000, fundingIntervalH: 8, exchangeInfoSyncMs: 900_000 },
    instruments: async () => list,
    candles: async (i, tf, from, to) => {
      calls.push({ i, tf, from, to });
      const sym = i.split(':')[1]!;
      const listed = list.find((x) => x.id === i)!.onboardAt!;
      const out: Candle[] = [];
      for (let t = from; t <= to && t + TF_MS[tf] - 1 < clock.now(); t += TF_MS[tf]) {
        if (t + TF_MS[tf] <= listed) continue;
        if (sym === 'GAPUSDT' && t >= Date.UTC(2025, 0, 10) && t < Date.UTC(2025, 0, 11)) continue;
        const dead = sym === 'DEADUSDT' && t >= Date.UTC(2025, 2, 1);
        const qv = sym === 'AAAUSDT' ? 5000 : sym === 'BBBUSDT' ? 9000 : 1000;
        out.push({ instrument: i, tf, openTime: t, closeTime: t + TF_MS[tf] - 1, open: D(1), high: D(1), low: D(1), close: D(1),
          volume: D(dead ? 0 : 1), quoteVolume: D(dead ? 0 : qv) });
      }
      return out;
    },
    funding: async (i, from, to) => {
      const rows = [];
      for (let t = Math.ceil(from / (8 * 3_600_000)) * 8 * 3_600_000; t <= to; t += 8 * 3_600_000) rows.push({ instrument: i, fundingTime: t, rate: D('0.0001'), intervalH: 8 });
      return rows;
    },
    openInterest: async () => { throw new Error('unused'); },
    book: async () => { throw new Error('unused'); },
    subscribe: () => () => {},
  };
  return { v, calls, list };
}

describe('runBackfill', () => {
  it('loads klines, funding, listings and the weekly perp_core; resumes from the last stored bar', async () => {
    const clock = new ManualClock(NOW);
    const { v, calls, list } = fakeVenue(clock);
    const repo = new MarketRepo(openDb(':memory:', 'market'));
    const opts = { venue: v, repo, clock, tfs: ['4h', '1d'] as Tf[], since, adapter: 'fake', chunkBars: 200 };
    const r1 = await runBackfill(opts);
    expect(r1.failed).toEqual([]);
    expect(r1).toMatchObject({ instruments: 5, selected: 4 }); // XYZBTC is not USDT-quoted

    const lastClosed1d = barOpen('1d', NOW) - DAY_MS;
    expect(repo.candleRange(id('AAAUSDT'), '1d')).toEqual({ first: since, last: lastClosed1d, count: 90 });
    expect(repo.candleRange(id('BBBUSDT'), '1d')!.first).toBe(Date.UTC(2025, 1, 1)); // the listing day's bar
    expect(repo.candleRange(id('DEADUSDT'), '1d')!.last).toBe(Date.UTC(2025, 1, 28)); // flat bars after delist dropped
    expect(repo.funding(id('AAAUSDT'), since, NOW).length).toBeGreaterThan(260);

    // listings: onboard dates, and 'delisted' at the last traded bar
    expect(repo.listingEvents(id('BBBUSDT'), NOW)).toEqual([{ event: 'listed', eventAt: Date.UTC(2025, 1, 1, 7, 13) }]);
    expect(repo.listingEvents(id('DEADUSDT'), NOW).map((e) => e.event)).toEqual(['listed', 'delisted']);
    expect(repo.listingEvents(id('DEADUSDT'), NOW)[1]!.eventAt).toBe(Date.UTC(2025, 2, 1));

    // point-in-time universe: DEAD in before its delist, out after; BBB only once it has 20 daily bars
    const u = perpCoreUniverse(V);
    expect(r1.universeWeeks).toBeGreaterThan(5);
    expect(repo.universeAt(u, Date.UTC(2025, 1, 10))).toEqual([id('AAAUSDT'), id('DEADUSDT'), id('GAPUSDT')]);
    expect(repo.universeAt(u, Date.UTC(2025, 2, 25))).toEqual([id('AAAUSDT'), id('BBBUSDT'), id('GAPUSDT')]);

    // gap report: only GAP misses bars (one day = 6 x 4h, 1 x 1d)
    const rows = gapReport(repo, list.filter((i) => i.quote === 'USDT'), ['4h', '1d'], since, NOW);
    const gap = rows.filter((r) => r.missingPct > 0);
    expect(gap.map((r) => [r.instrument, r.tf, r.expected - r.have])).toEqual([[id('GAPUSDT'), '1d', 1], [id('GAPUSDT'), '4h', 6]]);
    expect(rows.find((r) => r.instrument === id('DEADUSDT') && r.tf === '1d')).toMatchObject({ expected: 59, have: 59 });
    expect(summarize(rows).missingPct).toBeLessThan(1);

    // resume: a day later only the new bars are requested
    calls.length = 0;
    clock.advance(DAY_MS);
    const r2 = await runBackfill(opts);
    expect(r2.candles).toBe(3 * (1 + 6)); // AAA, BBB, GAP: 1 daily + 6 four-hour bars each; DEAD stays put
    const aaa = calls.filter((c) => c.i === id('AAAUSDT') && c.tf === '1d');
    expect(aaa).toEqual([{ i: id('AAAUSDT'), tf: '1d', from: lastClosed1d + DAY_MS, to: lastClosed1d + DAY_MS }]);
    expect(r2.funding).toBe(3 * 3); // three 8h settlements per live perp; none for DEAD after its delist
    expect(repo.funding(id('DEADUSDT'), since, NOW + DAY_MS).at(-1)!.fundingTime).toBeLessThanOrEqual(Date.UTC(2025, 2, 1));
    // the weekly universe is recomputed for the window and comes out the same
    expect(r2.universeWeeks).toBe(r1.universeWeeks);
    expect(repo.universeAt(u, Date.UTC(2025, 1, 10))).toEqual([id('AAAUSDT'), id('DEADUSDT'), id('GAPUSDT')]);
    expect((repo.db.prepare('SELECT count(*) c FROM universe_members WHERE universe=?').get(u) as { c: number }).c).toBe(4);
  });

  it("records 'delisted' at the venue's delivery date when the instrument has one; funding stops there", async () => {
    const clock = new ManualClock(NOW);
    const { v, list } = fakeVenue(clock);
    const delivery = Date.UTC(2025, 1, 28, 9); // inside DEAD's last traded day
    const k = list.findIndex((i) => i.venueSymbol === 'DEADUSDT');
    list[k] = { ...list[k]!, delistAt: delivery };
    const repo = new MarketRepo(openDb(':memory:', 'market'));
    expect((await runBackfill({ venue: v, repo, clock, tfs: ['4h', '1d'], since, adapter: 'fake' })).failed).toEqual([]);
    expect(repo.lastTradedClose(id('DEADUSDT'))).toBe(Date.UTC(2025, 2, 1) - 1); // the bars bound it to the day only
    expect(repo.listingEvents(id('DEADUSDT'), NOW).find((e) => e.event === 'delisted')!.eventAt).toBe(delivery);
    expect(repo.funding(id('DEADUSDT'), since, NOW).at(-1)!.fundingTime).toBeLessThanOrEqual(delivery);
  });
});

/** OLD traded 1 Jan-14 Feb 2025 and is gone from the live API; the archive also lists AAA (known live) and ZZZBTC. */
function fakeArchive(clock: ManualClock) {
  const calls: Array<{ i: InstrumentId; tf: Tf }> = [];
  const old = inst('OLDUSDT', { status: 'delisted', onboardAt: Date.UTC(2024, 5, 1) });
  const lastBar = Date.UTC(2025, 1, 14);
  const a: VenueArchive = {
    venue: V,
    missingInstruments: async (known, quote) => [old, inst('AAAUSDT', { status: 'delisted' }), inst('ZZZBTC', { quote: 'BTC', status: 'delisted' })]
      .filter((i) => !known.has(i.venueSymbol) && i.quote === quote),
    candles: async (i, tf, from, to) => {
      calls.push({ i, tf });
      const out: Candle[] = [];
      for (let t = from; t <= to && t <= lastBar && t + TF_MS[tf] - 1 < clock.now(); t += TF_MS[tf])
        out.push({ instrument: i, tf, openTime: t, closeTime: t + TF_MS[tf] - 1, open: D(1), high: D(1), low: D(1), close: D(1), volume: D(1), quoteVolume: D(20000) });
      return out;
    },
    funding: async (i, from, to) => {
      const rows = [];
      for (let t = Math.ceil(from / (8 * 3_600_000)) * 8 * 3_600_000; t <= to && t <= lastBar; t += 8 * 3_600_000) rows.push({ instrument: i, fundingTime: t, rate: D('0.0003'), intervalH: 8 });
      return rows;
    },
  };
  return { a, calls };
}

describe('runBackfill with an archive', () => {
  it('adds perps only the archive knows as delisted, with candles, funding, listings and point-in-time membership', async () => {
    const clock = new ManualClock(NOW);
    const { v } = fakeVenue(clock);
    const { a, calls } = fakeArchive(clock);
    const repo = new MarketRepo(openDb(':memory:', 'market'));
    const opts = { venue: v, archive: a, repo, clock, tfs: ['1d'] as Tf[], since, adapter: 'fake', chunkBars: 200 };
    const r = await runBackfill(opts);
    expect(r.failed).toEqual([]);
    expect(r).toMatchObject({ archived: 1, instruments: 6, selected: 5 });
    expect(repo.instrument(id('OLDUSDT'))).toMatchObject({ status: 'delisted' });
    expect(repo.candleRange(id('OLDUSDT'), '1d')).toEqual({ first: since, last: Date.UTC(2025, 1, 14), count: 45 });
    expect(calls.every((c) => c.i === id('OLDUSDT'))).toBe(true); // live symbols never read from the archive
    expect(repo.listingEvents(id('OLDUSDT'), NOW)).toEqual([
      { event: 'listed', eventAt: Date.UTC(2024, 5, 1) }, { event: 'delisted', eventAt: Date.UTC(2025, 1, 15) },
    ]);
    const f = repo.funding(id('OLDUSDT'), since, NOW);
    expect(f.length).toBeGreaterThan(130);
    expect(f.at(-1)!.fundingTime).toBeLessThanOrEqual(Date.UTC(2025, 1, 15));
    // in perp_core while it traded (highest volume), out after the delist: history for backtests only
    const u = perpCoreUniverse(V);
    expect(repo.universeAt(u, Date.UTC(2025, 1, 10))).toContain(id('OLDUSDT'));
    expect(repo.universeAt(u, Date.UTC(2025, 2, 25))).not.toContain(id('OLDUSDT'));

    // a second run adds nothing for the dead symbol
    clock.advance(DAY_MS);
    calls.length = 0;
    const r2 = await runBackfill(opts);
    expect(r2.failed).toEqual([]);
    expect(repo.candleRange(id('OLDUSDT'), '1d')!.count).toBe(45);
    expect(calls.length).toBeLessThanOrEqual(1);
  });
});

describe('cli args', () => {
  it('parses the documented form, with or without the -- separator', () => {
    const a = parseCli(['--', '--venue', 'x-usdm', '--tf', '1h,4h,1d', '--since', '2021-01-01', '--symbols', 'btcusdt,ETHUSDT', '--data-dir', '/tmp/d']);
    expect(a).toMatchObject({ venue: 'x-usdm', tfs: ['1h', '4h', '1d'], since: Date.UTC(2021, 0, 1), symbols: ['BTCUSDT', 'ETHUSDT'], dataDir: '/tmp/d', universe: true, archive: true });
    expect(parseCli(['--venue', 'x', '--no-archive']).archive).toBe(false);
    expect(() => parseCli(['--venue', 'x', '--tf', '2h'])).toThrow(/unknown timeframe/);
    expect(() => parseCli([])).toThrow(/usage/);
  });
});
