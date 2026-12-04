import { describe, expect, it } from 'vitest';
import { ManualClock, TF_MS } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { CandleSync, FreshnessTracker } from '../src/index.ts';
import { FakeVenue, id, VENUE } from './fake-venue.ts';

const H = TF_MS['1h'];
const T0 = Date.UTC(2026, 0, 5, 10, 0, 0); // a Monday, on an hour close

async function setup() {
  const clock = new ManualClock(T0 + 15_000);
  const venue = new FakeVenue(clock);
  const repo = new MarketRepo(openDb(':memory:', 'market'));
  repo.upsertVenue(VENUE, 'fake', {}, 0);
  repo.upsertInstruments(await venue.instruments(), 0);
  const freshness = new FreshnessTracker();
  const sync = new CandleSync({ venue, repo, clock, freshness, initialBars: 48 });
  return { clock, venue, repo, freshness, sync };
}

describe('CandleSync', () => {
  it('first run loads initialBars closed bars, then only what closed since', async () => {
    const { clock, repo, sync } = await setup();
    const r1 = await sync.sync([id('BTCUSDT'), id('ETHUSDT')], ['1h', '4h']);
    expect(r1.failed).toEqual([]);
    expect(repo.candleRange(id('BTCUSDT'), '1h')).toEqual({ first: T0 - 48 * H, last: T0 - H, count: 48 });
    expect(repo.candleRange(id('BTCUSDT'), '4h')!.last).toBe(T0 - 4 * H - 2 * H); // 04:00 bar; 08:00 bar is still forming

    clock.set(T0 + H + 10_000);
    const r2 = await sync.sync([id('BTCUSDT')], ['1h']);
    expect(r2).toMatchObject({ fetched: 2, written: 1 }); // the last stored bar is re-read; one new bar
    expect(repo.candleRange(id('BTCUSDT'), '1h')!.last).toBe(T0);
  });

  it('a venue-side correction of the last bar appends a correction row', async () => {
    const { clock, venue, repo, sync } = await setup();
    await sync.sync([id('BTCUSDT')], ['1h']);
    venue.corrections.set(`${id('BTCUSDT')}|1h|${T0 - H}`, '123.45');
    clock.advance(60_000);
    expect((await sync.sync([id('BTCUSDT')], ['1h'])).written).toBe(1);
    const bar = repo.candles(id('BTCUSDT'), '1h', T0 - 1, T0 - 1)[0]!;
    expect(bar.close.eq('123.45')).toBe(true);
    // point-in-time: as known before the correction
    expect(repo.candles(id('BTCUSDT'), '1h', T0 - 1, T0 - 1, T0 + 15_000)[0]!.close.eq('123.45')).toBe(false);
  });

  it('runs each timeframe once per close, after the venue delay', async () => {
    const { clock, sync } = await setup();
    const ids = [id('BTCUSDT')];
    expect(sync.dueTimeframes(['1h', '4h'])).toEqual(['1h', '4h']); // catch-up on start
    await sync.tick(ids, ['1h', '4h']);
    expect(sync.dueTimeframes(['1h', '4h'])).toEqual([]);
    clock.set(T0 + 30 * 60_000);
    expect(sync.nextRunAt(['1h', '4h'])).toBe(T0 + H + 10_000);
    clock.set(T0 + H + 5_000);
    expect(await sync.tick(ids, ['1h', '4h'])).toBeNull(); // before close + 10 s
    clock.set(T0 + H + 10_000);
    expect(sync.dueTimeframes(['1h', '4h'])).toEqual(['1h']);
    expect((await sync.tick(ids, ['1h', '4h']))!.written).toBe(1);
  });

  it('one failing instrument does not stop the others; freshness records the newest closed bar', async () => {
    const { venue, repo, sync, freshness, clock } = await setup();
    venue.failing.add(id('ETHUSDT'));
    const r = await sync.sync([id('BTCUSDT'), id('ETHUSDT')], ['1h']);
    expect(r.failed).toEqual([{ instrument: id('ETHUSDT'), tf: '1h', error: 'VENUE_HTTP: boom' }]);
    expect(repo.candleRange(id('BTCUSDT'), '1h')!.count).toBe(48);
    expect(freshness.lastAt(id('BTCUSDT'), 'candles:1h')).toBe(T0 - 1);
    expect(freshness.isStale(id('BTCUSDT'), 'candles:1h', clock.now())).toBe(false);
    expect(freshness.isStale(id('BTCUSDT'), 'candles:1h', T0 - 1 + H + 60_001)).toBe(true);
  });

  it('writes closed klines from the stream and ignores forming ones', async () => {
    const { venue, repo, sync, clock } = await setup();
    const [bar] = await venue.candles(id('BTCUSDT'), '1h', T0 - H, T0 - H);
    expect(sync.ingest({ kind: 'kline', candle: bar!, closed: false, ts: clock.now() })).toBeNull();
    expect(repo.candleRange(id('BTCUSDT'), '1h')).toBeNull();
    sync.ingest({ kind: 'kline', candle: bar!, closed: true, ts: clock.now() });
    expect(repo.candleRange(id('BTCUSDT'), '1h')!.count).toBe(1);
  });
});
