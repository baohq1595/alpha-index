import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger, ManualClock, MARKET_WIDE } from '@alpha/core';
import { contextSourceContract } from '@alpha/contract-tests';
import { FearGreedSource, WindowLimiter, type FetchFn } from '../src/index.ts';

/** One real response of GET /fng/, recorded on 4 Dec 2026 09:21:18 UTC (public data, no key). */
const RAW = readFileSync(join(import.meta.dirname, 'fixtures', 'fng-latest-2026-12-04.json'), 'utf8');
const RECORDED_AT = Date.UTC(2026, 11, 4, 9, 21, 18);
const DAY_START = Date.UTC(2026, 11, 4);
const silent = createLogger({ level: 'silent' });

const serve = (body: string, status = 200, headers: Record<string, string> = {}): { fetch: FetchFn; urls: string[] } => {
  const urls: string[] = [];
  return { urls, fetch: async (url) => { urls.push(url); return new Response(body, { status, headers: { 'content-type': 'application/json', ...headers } }); } };
};

contextSourceContract('fear-greed (recorded response)', {
  make: () => new FearGreedSource({ clock: new ManualClock(RECORDED_AT), logger: silent, fetch: serve(RAW).fetch }),
  makeFailing: () => new FearGreedSource({ clock: new ManualClock(RECORDED_AT), logger: silent, fetch: serve('bad gateway', 502).fetch }),
  canonical: MARKET_WIDE,
  t: RECORDED_AT,
});

describe('fear-greed adapter', () => {
  it('maps the recorded response to the sentiment block', async () => {
    const f = serve(RAW);
    const s = new FearGreedSource({ clock: new ManualClock(RECORDED_AT), logger: silent, fetch: f.fetch });
    expect(await s.fetch(MARKET_WIDE, RECORDED_AT)).toEqual({ fearGreed: 6, label: 'extreme_fear', asOf: DAY_START, src: 'fear-greed', stale: false });
    expect(f.urls).toEqual(['https://api.alternative.me/fng/?limit=1']);
  });

  it('logs {source, endpoint, status, latency_ms} for every call and sends no key or user data', async () => {
    const lines: Array<Record<string, unknown>> = [];
    const sink = new Writable({ write(chunk, _e, cb) { lines.push(JSON.parse(String(chunk))); cb(); } });
    const log = createLogger({ level: 'debug' }, sink);
    let init: RequestInit | undefined;
    const s = new FearGreedSource({ clock: new ManualClock(RECORDED_AT), logger: log, fetch: async (_u, i) => { init = i; return new Response(RAW, { status: 200 }); } });
    await s.fetch(MARKET_WIDE, RECORDED_AT);
    expect(lines.at(-1)).toMatchObject({ source: 'fear-greed', endpoint: '/fng/', status: 200, msg: 'context request' });
    expect(typeof lines.at(-1)!.latency_ms).toBe('number');
    expect(init?.headers).toEqual({ accept: 'application/json' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('a timeout or network error is CONTEXT_UNAVAILABLE', async () => {
    const s = new FearGreedSource({
      clock: new ManualClock(RECORDED_AT), logger: silent, timeoutMs: 20,
      fetch: (_u, i) => new Promise((_res, rej) => i?.signal?.addEventListener('abort', () => rej(new Error('The operation was aborted due to timeout')))),
    });
    await expect(s.fetch(MARKET_WIDE, RECORDED_AT)).rejects.toMatchObject({ code: 'CONTEXT_UNAVAILABLE' });
  });

  it('a provider error, an unknown band or an out-of-range value is refused, not stored', async () => {
    const at = (body: object) => new FearGreedSource({ clock: new ManualClock(RECORDED_AT), logger: silent, fetch: serve(JSON.stringify(body)).fetch }).fetch(MARKET_WIDE, RECORDED_AT);
    const row = { value: '6', value_classification: 'Extreme Fear', timestamp: '1796342400' };
    await expect(at({ data: [], metadata: { error: 'Oops' } })).rejects.toMatchObject({ code: 'CONTEXT_HTTP' });
    await expect(at({ data: [{ ...row, value_classification: 'Panic' }] })).rejects.toMatchObject({ code: 'CONTEXT_INVALID' });
    await expect(at({ data: [{ ...row, value: '101' }] })).rejects.toMatchObject({ code: 'CONTEXT_INVALID' });
    await expect(at({ nope: true })).rejects.toMatchObject({ code: 'CONTEXT_INVALID' });
    expect(await at({ data: [], metadata: { error: null } })).toBeNull();
  });

  it('a 429 pauses the limiter for Retry-After', async () => {
    const clock = new ManualClock(RECORDED_AT);
    const limiter = new WindowLimiter({ clock, limit: 30, windowMs: 60_000 });
    const s = new FearGreedSource({ clock, logger: silent, limiter, fetch: serve('{}', 429, { 'retry-after': '120' }).fetch });
    await expect(s.fetch(MARKET_WIDE, RECORDED_AT)).rejects.toMatchObject({ code: 'CONTEXT_RATE_LIMITED' });
    expect(limiter.waitMs()).toBe(120_000);
  });
});

describe('WindowLimiter', () => {
  it('lets `limit` requests start per window, then waits for the oldest to leave it', async () => {
    const clock = new ManualClock(0);
    const slept: number[] = [];
    const l = new WindowLimiter({ clock, limit: 2, windowMs: 1_000, sleep: async (ms) => { slept.push(ms); clock.advance(ms); } });
    await l.acquire();
    clock.advance(100);
    await l.acquire();
    await l.acquire(); // third in the window: waits until the first leaves it (t = 1000)
    expect(slept).toEqual([900]);
    expect(clock.now()).toBe(1_000);
  });
});
