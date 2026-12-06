import { D, ManualClock, type Instrument, type InstrumentId } from '@alpha/core';
import { BinanceUsdmExecution, RateLimiter, SignedClient } from '../src/index.ts';
import { silent } from './fake-fetch.ts';
import { FakeUsdm } from './fake-usdm.ts';

export const T0 = Date.UTC(2026, 11, 1);
export const VENUE = 'binance-usdm';
export const BTC: Instrument = {
  id: 'binance-usdm:BTCUSDT', venue: VENUE, venueSymbol: 'BTCUSDT', market: 'perp', canonical: 'BTC', base: 'BTC', quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 20,
};

export function client(ex: FakeUsdm, clock: ManualClock, secret = ex.secret) {
  const limiter = new RateLimiter({ venue: VENUE, clock, weightLimit: 1_000_000, logger: silent, sleep: async () => undefined });
  return new SignedClient({ venue: VENUE, baseUrl: 'https://fake-fapi', apiKey: ex.apiKey, secret, limiter, logger: silent, fetch: ex.fetch, now: () => clock.now(), sleep: async () => undefined, retryDelayMs: 0 });
}

/** A fake exchange at mark 100 and an execution on it. `orderInstrument` stands in for the broker store lookup. */
export function usdm(o: { clock?: ManualClock; ex?: FakeUsdm; orderInstrument?: (cid: string) => InstrumentId | undefined } = {}) {
  const clock = o.clock ?? new ManualClock(T0);
  const ex = o.ex ?? new FakeUsdm(clock);
  if (!ex.marks.has('BTCUSDT')) ex.setMark('BTCUSDT', '100');
  const c = client(ex, clock);
  const x = new BinanceUsdmExecution({
    client: c, clock, logger: silent,
    ...(o.orderInstrument ? { orderInstrument: o.orderInstrument } : {}),
    stream: { wsBase: 'wss://fake-fstream/private', wsFactory: ex.wsFactory, backoffBaseMs: 1, backoffMaxMs: 5, random: () => 0 },
  });
  return { clock, ex, client: c, x };
}

/** Waits (real time) until `f` is true; the fake's sockets open and close on setImmediate. */
export async function until(f: () => boolean, ms = 2_000): Promise<void> {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 5));
  }
}
