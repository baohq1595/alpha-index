// The clock-skew guard reads every server-time offset the signed client measures (design: refuse orders > 500 ms off).
import { describe, expect, it } from 'vitest';
import { ManualClock } from '@alpha/core';
import { RateLimiter, SignedClient } from '../src/index.ts';
import { silent } from './fake-fetch.ts';
import { FakeUsdm } from './fake-usdm.ts';
import { T0, VENUE } from './usdm-setup.ts';

describe('SignedClient offset reports', () => {
  it('reports the offset at each sync and after a -1021 resync', async () => {
    const clock = new ManualClock(T0);
    const ex = new FakeUsdm(clock);
    const seen: Array<{ offsetMs: number; rttMs: number }> = [];
    const limiter = new RateLimiter({ venue: VENUE, clock, weightLimit: 1_000_000, logger: silent, sleep: async () => undefined });
    const c = new SignedClient({
      venue: VENUE, baseUrl: 'https://fake-fapi', apiKey: ex.apiKey, secret: ex.secret, limiter, logger: silent, fetch: ex.fetch,
      now: () => clock.now(), sleep: async () => undefined, retryDelayMs: 0, onOffset: (m) => seen.push(m),
    });
    await c.syncTime();
    expect(seen).toEqual([{ offsetMs: 0, rttMs: 0 }]);
    ex.skewMs = 30_000; // the venue's clock jumps past the recvWindow: a signed call gets -1021, the client resyncs once
    await c.call('GET', '/fapi/v1/positionSide/dual', {}, { weight: 30 });
    expect(seen.at(-1)).toEqual({ offsetMs: 30_000, rttMs: 0 });
    ex.skewMs = -650;
    expect(await c.syncTime()).toBe(-650);
    expect(seen.at(-1)).toEqual({ offsetMs: -650, rttMs: 0 });
    expect(seen).toHaveLength(3);
  });
});
