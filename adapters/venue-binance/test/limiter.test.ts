import { describe, expect, it } from 'vitest';
import { ManualClock } from '@alpha/core';
import { HttpClient, RateLimiter, type BannedEvent, type FetchFn } from '../src/index.ts';
import { silent } from './fake-fetch.ts';

const T0 = Date.UTC(2026, 11, 4, 0, 0, 0);

/** Sleeping advances the manual clock, so waits are deterministic and instant. */
function harness(weightLimit = 2400) {
  const clock = new ManualClock(T0);
  const sleeps: number[] = [];
  const sleep = async (ms: number) => {
    sleeps.push(ms);
    clock.advance(ms);
  };
  const banned: BannedEvent[] = [];
  const limiter = new RateLimiter({ venue: 'v', clock, weightLimit, sleep, onBanned: (e) => banned.push(e), logger: silent });
  return { clock, sleeps, sleep, limiter, banned };
}

const headers = (h: Record<string, string>) => new Headers(h);

describe('RateLimiter', () => {
  it('a 429 pauses data requests for Retry-After but not order requests', async () => {
    const { clock, limiter, sleeps } = harness();
    limiter.onResponse(1, 429, headers({ 'retry-after': '7', 'x-mbx-used-weight-1m': '100' }));
    expect(limiter.waitMs(1, 'data', clock.now())).toBe(7000);
    expect(limiter.waitMs(1, 'order', clock.now())).toBe(0);

    await limiter.acquire(1, 'order');
    expect(sleeps).toEqual([]); // the order went straight through
    await limiter.acquire(1, 'data');
    expect(sleeps).toEqual([7000]); // the data call waited out the pause
  });

  it('a 418 pauses everything and raises banned', () => {
    const { clock, limiter, banned } = harness();
    limiter.onResponse(1, 418, headers({ 'retry-after': '120' }));
    expect(limiter.waitMs(1, 'order', clock.now())).toBe(120_000);
    expect(limiter.waitMs(1, 'data', clock.now())).toBe(120_000);
    expect(banned).toEqual([{ venue: 'v', until: T0 + 120_000, retryAfterMs: 120_000 }]);
  });

  it('data stops at 70% minus the order reserve; orders may use the reserved share', () => {
    const { clock, limiter } = harness(1000);
    limiter.onResponse(0, 200, headers({ 'x-mbx-used-weight-1m': '555' })); // data budget = 1000 * 0.7 * 0.8 = 560
    expect(limiter.waitMs(5, 'data', clock.now())).toBe(0);
    expect(limiter.waitMs(6, 'data', clock.now())).toBe(60_000); // wait for the next minute
    expect(limiter.waitMs(100, 'order', clock.now())).toBe(0); // 655 <= 700
    expect(limiter.waitMs(200, 'order', clock.now())).toBeGreaterThan(0); // never past 70%
  });

  it('reads limits from exchangeInfo and order-count headers', () => {
    const { clock, limiter } = harness(1);
    limiter.setLimits([
      { rateLimitType: 'REQUEST_WEIGHT', interval: 'MINUTE', intervalNum: 1, limit: 2400 },
      { rateLimitType: 'ORDERS', interval: 'SECOND', intervalNum: 10, limit: 300 },
    ]);
    expect(limiter.snapshot().weightLimit).toBe(2400);
    limiter.onResponse(1, 200, headers({ 'x-mbx-order-count-10s': '210' }));
    expect(limiter.snapshot().orderCounts).toEqual({ '10S': 210 });
    expect(limiter.waitMs(1, 'order', clock.now(), { newOrder: true })).toBeGreaterThan(0); // 211 > 70% of 300
    expect(limiter.waitMs(1, 'order', clock.now())).toBe(0); // cancels do not count orders
  });

  it('caps a shared endpoint bucket at 70% of its own limit', async () => {
    const { limiter, sleeps } = harness();
    const bucket = { key: 'funding', limit: 10, windowMs: 300_000 };
    for (let k = 0; k < 7; k++) await limiter.acquire(1, 'data', { bucket });
    expect(sleeps).toEqual([]);
    await limiter.acquire(1, 'data', { bucket });
    expect(sleeps).toEqual([300_000]);
  });
});

describe('HttpClient + limiter against a simulated venue', () => {
  /** A venue that counts weight per fixed minute (including another process on the same IP) and returns the header. */
  function venue(clock: ManualClock, opts: { foreignPerMinute?: number; limit?: number } = {}) {
    const perMinute = new Map<number, number>();
    const fetchFn: FetchFn = async () => {
      const m = Math.floor(clock.now() / 60_000);
      const used = (perMinute.get(m) ?? opts.foreignPerMinute ?? 0) + 5;
      perMinute.set(m, used);
      if (used > (opts.limit ?? 2400)) return new Response('{"code":-1003}', { status: 429, headers: { 'retry-after': '30', 'x-mbx-used-weight-1m': String(used) } });
      clock.advance(20); // 20 ms latency
      return new Response('[]', { status: 200, headers: { 'x-mbx-used-weight-1m': String(used) } });
    };
    return { fetchFn, perMinute };
  }

  it('a 10-minute soak of data calls stays under 70% of the weight limit, with another client sharing the IP', async () => {
    const { clock, limiter, sleep } = harness(2400);
    const { fetchFn, perMinute } = venue(clock, { foreignPerMinute: 300 });
    const http = new HttpClient({ venue: 'v', baseUrl: 'http://x', limiter, logger: silent, fetch: fetchFn, sleep });
    let n = 0;
    while (clock.now() < T0 + 10 * 60_000) {
      await http.get('/klines', {}, { weight: 5 });
      n++;
    }
    const peak = Math.max(...perMinute.values());
    expect(peak).toBeLessThanOrEqual(2400 * 0.7);
    expect(peak).toBeGreaterThan(2400 * 0.5); // and it is not idle: it uses the data budget
    expect(n).toBeGreaterThan(1500);
    expect(limiter.snapshot().peakUsage).toBeLessThanOrEqual(0.7);
  });

  it('after a 429 the data call retries once the pause is over, while an order call goes immediately', async () => {
    const { clock, limiter, sleep, sleeps } = harness();
    let first = true;
    const seen: Array<{ path: string; at: number }> = [];
    const fetchFn: FetchFn = async (url) => {
      seen.push({ path: new URL(url).pathname, at: clock.now() });
      if (first && url.includes('/data')) {
        first = false;
        return new Response('{"code":-1003,"msg":"Too many requests"}', { status: 429, headers: { 'retry-after': '15' } });
      }
      return new Response('{}', { status: 200, headers: { 'x-mbx-used-weight-1m': '10' } });
    };
    const http = new HttpClient({ venue: 'v', baseUrl: 'http://x', limiter, logger: silent, fetch: fetchFn, sleep });
    await expect(http.get('/data', {}, { weight: 1 })).resolves.toEqual({});
    expect(sleeps).toEqual([15_000]);
    expect(seen.map((s) => s.at - T0)).toEqual([0, 15_000]);

    limiter.onResponse(0, 429, headers({ 'retry-after': '60' }));
    const before = clock.now();
    await http.get('/order', {}, { weight: 1, priority: 'order' });
    expect(clock.now()).toBe(before);
  });

  it('times out a hung request and reports VENUE_UNAVAILABLE after retries', async () => {
    const { limiter, sleep } = harness();
    const hung: FetchFn = (_url, init) => new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(new Error('timeout'))));
    const http = new HttpClient({ venue: 'v', baseUrl: 'http://x', limiter, logger: silent, fetch: hung, sleep, timeoutMs: 20, retries: 1 });
    await expect(http.get('/slow', {}, { weight: 1 })).rejects.toThrow(/VENUE_UNAVAILABLE/);
    expect(limiter.snapshot().inflight).toBe(0);
  });

  it('turns a venue error body into VENUE_HTTP with the code', async () => {
    const { limiter, sleep } = harness();
    const bad: FetchFn = async () => new Response('{"code":-1121,"msg":"Invalid symbol."}', { status: 400 });
    const http = new HttpClient({ venue: 'v', baseUrl: 'http://x', limiter, logger: silent, fetch: bad, sleep });
    await expect(http.get('/klines', { symbol: 'NOPE' }, { weight: 1 })).rejects.toMatchObject({ code: 'VENUE_HTTP', details: { code: -1121 } });
  });
});
