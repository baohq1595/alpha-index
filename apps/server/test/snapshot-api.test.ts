// Open item 8: /api/snapshot reads at the latest closed bar's close, as a scan at that close does.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger, D, ManualClock, type Instrument } from '@alpha/core';
import { MarketRepo, openDb, TradingRepo } from '@alpha/db';
import { canonicalJson, snapshot, type SnapshotSources } from '@alpha/snapshot';
import { createApp } from '../src/http.ts';
import { SseHub } from '../src/sse.ts';

const TOKEN = 'y'.repeat(40);
const M15 = 15 * 60_000;
const OPEN = Date.UTC(2026, 11, 8, 9, 0, 0);
/** two 15m bars: 09:00-09:15 (close 100.5) and 09:15-09:30 (close 101.5), each stored 10 s after its close */
const C1 = OPEN + M15 - 1;
const C2 = C1 + M15;
const inst: Instrument = {
  id: 'v1:ETHUSDT', venue: 'v1', venueSymbol: 'ETHUSDT', market: 'perp', canonical: 'ETH', base: 'ETH', quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.01'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 50,
};

const clock = new ManualClock(C2 + 5_000);
let server: Server;
let base: string;
let hub: SseHub;
let market: MarketRepo;
let scanSources: SnapshotSources;

beforeAll(async () => {
  market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue('v1', 'test', {}, 0);
  market.upsertInstruments([inst], 0);
  for (const [i, close] of [C1, C2].entries()) {
    market.insertCandles([{
      instrument: inst.id, tf: '15m', openTime: close - M15 + 1, closeTime: close,
      open: D('100'), high: D('110'), low: D('90'), close: D(`10${i}.5`), volume: D('1'), quoteVolume: D('100'),
    }], close + 10_000);
  }
  const trading = new TradingRepo(openDb(':memory:', 'trading'));
  trading.seedDefaults(0);
  // the scanner's sources: no live mark (a signal's snapshot is rebuilt identically in replays)
  scanSources = { market, analysisVersion: 'analysis@1.0.0', levels: () => [], risk: () => ({ state: 'ACTIVE', heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' }) };
  hub = new SseHub(clock, { flushMs: 20, pingMs: 1_000 });
  const app = createApp({
    mode: 'paper', adminToken: TOKEN, clock, log: createLogger({ level: 'silent' }), market, trading, hub,
    // the server's sources add the live mark price
    snapshotSources: { ...scanSources, pxRef: () => ({ price: D('999'), ts: clock.now(), src: 'v1.mark' }) },
    feeds: () => [], analysisHealthy: () => true,
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { hub.stop(); server.close(); });

const get = async (path: string): Promise<{ status: number; body: any }> => {
  const r = await fetch(base + path, { headers: { authorization: `Bearer ${TOKEN}` } });
  return { status: r.status, body: await r.json() };
};
const url = (q = '') => `/api/snapshot/${encodeURIComponent(inst.id)}?view=plan${q}`;

describe('GET /api/snapshot at a bar close', () => {
  it('before the bar is stored: t is its close, the reference is the bar before (the scan would skip)', async () => {
    const { body } = await get(url());
    expect(body.snapshot.t).toBe(C2);
    expect(body.snapshot.pxRef).toBe('100.5');
    expect(body.snapshot.pxRefAt).toBe(C1);
  });

  it('once stored: the bar that just closed is the reference, and the snapshot equals the scan\'s at that close', async () => {
    clock.set(C2 + 20_000);
    const { body } = await get(url());
    expect(body.snapshot.t).toBe(C2);
    expect(body.snapshot.pxRef).toBe('101.5');
    expect(body.snapshot.pxRefAt).toBe(C2);
    // what the scan at C2 (run 15 s after the close) builds
    const scan = snapshot(scanSources, inst.id, C2, C2 + 15_000);
    expect(body.snapshot).toEqual(JSON.parse(canonicalJson(scan)));
    // the old read (asOf = t) hides the bar, which was stored after its close
    expect(snapshot(scanSources, inst.id, C2).pxRef.toFixed()).toBe('100.5');
  });

  it('stays on that close until the next 15m bar closes', async () => {
    clock.set(C2 + M15 - 1_000);
    const { body } = await get(url());
    expect(body.snapshot.t).toBe(C2);
    expect(body.snapshot.pxRef).toBe('101.5');
  });

  it('at=now reads now with the live mark; a bad value is a 400', async () => {
    const { body } = await get(url('&at=now'));
    expect(body.snapshot.t).toBe(clock.now());
    expect(body.snapshot.pxRef).toBe('999');
    expect((await get(url('&at=later'))).status).toBe(400);
  });
});
