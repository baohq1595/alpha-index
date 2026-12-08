import { describe, expect, it } from 'vitest';
import { createLogger, D, ManualClock, type InstrumentId, type LiquidationFeed, type LiquidationHandlers } from '@alpha/core';
import { CollectorRepo, LIQ_BUCKET_MS, openDb } from '@alpha/db';
import { liquidations } from '../src/collectors.ts';

const B = LIQ_BUCKET_MS;
const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 8, 3, 2); // two minutes into a bucket
const AAA = 'venue-a:AAAUSDT' as InstrumentId;

class FakeFeed implements LiquidationFeed {
  readonly venue = 'venue-a';
  readonly source = 'venue-a.stream';
  readonly sampling = 'latest_per_symbol_per_1s';
  h?: LiquidationHandlers;
  start(h: LiquidationHandlers) { this.h = h; }
  stop() { this.h = undefined; }
}

function setup() {
  const clock = new ManualClock(T0);
  const repo = new CollectorRepo(openDb(':memory:', 'market'));
  const feed = new FakeFeed();
  const health: string[] = [];
  const job = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); health.push(`${name} ok`); } catch (err) { health.push(`${name} ${(err as Error).message}`); }
  };
  const liq = liquidations({ venues: ['venue-a', 'venue-b'], repo, clock, log: createLogger({ level: 'silent' }), job, feed: (v) => (v === 'venue-a' ? feed : undefined) })!;
  return { clock, repo, feed, health, liq };
}

describe('AR-5 liquidations wiring', () => {
  it('no venue with a stream: nothing is built', () => {
    const repo = new CollectorRepo(openDb(':memory:', 'market'));
    expect(liquidations({ venues: ['venue-b'], repo, clock: new ManualClock(T0), log: createLogger({ level: 'silent' }), job: async () => {}, feed: () => undefined })).toBeUndefined();
  });

  it('the radar reads the hour just after it closes (before the 30 s tick); a partial or foreign window is unknown', () => {
    const { clock, feed, liq } = setup();
    liq.start();
    feed.h!.onStatus(true, 'connected');
    const hour = Math.ceil(T0 / H) * H;
    feed.h!.onPrint({ instrument: AAA, side: 'long', qty: D(10), price: D(3), notionalUsd: D(30), ts: hour + 11 * 60_000 });
    feed.h!.onPrint({ instrument: AAA, side: 'short', qty: D(1), price: D(5), notionalUsd: D(5), ts: hour + H - 2_000 });
    clock.set(hour + H + 10_000);
    expect(liq.window(AAA, hour, hour + H, clock.now())).toEqual({ longUsd: 30, shortUsd: 5 });
    expect(liq.window(AAA, hour - H, hour, clock.now())).toBeNull(); // includes the bucket the process started in
    expect(liq.window('venue-b:XUSDT' as InstrumentId, hour, hour + H, clock.now())).toBeNull();
    liq.stop();
    expect(feed.h).toBeUndefined();
  });

  it('job health: ok while covered, fails while the stream is down and until a full bucket is written again', async () => {
    const { clock, feed, health, liq } = setup();
    liq.start();
    feed.h!.onStatus(true, 'connected');
    clock.set(T0 + 2 * B);
    await liq.tick();
    expect(health.at(-1)).toBe('liquidations:venue-a ok'); // the partial first bucket does not count against it
    feed.h!.onStatus(false, 'closed 1006');
    await liq.tick();
    expect(health.at(-1)).toMatch(/stream down/);
    clock.advance(20_000);
    feed.h!.onStatus(true, 'connected');
    clock.set(Math.ceil(clock.now() / B) * B + 6_000); // the gapped bucket is written
    await liq.tick();
    expect(health.at(-1)).toMatch(/not fully covered/);
    clock.advance(B);
    await liq.tick();
    expect(health.at(-1)).toBe('liquidations:venue-a ok');
    liq.stop();
  });
});
