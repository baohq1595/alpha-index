import { ManualClock, type InstrumentId } from '@alpha/core';
import { venueDataContract } from '@alpha/contract-tests';
import { BinanceVenueData } from '../src/index.ts';
import { fixture, fixtureFetch, RECORDED_AT, silent } from './fake-fetch.ts';

// Recorded public responses only; no network in tests.
for (const kind of ['usdm', 'spot'] as const) {
  const klines = fixture<number[][]>(`${kind}-klines-BTCUSDT-1h.json`);
  venueDataContract(`binance-${kind} (recorded fixtures)`, {
    make: () => new BinanceVenueData({ kind, fetch: fixtureFetch(kind).fetch, clock: new ManualClock(RECORDED_AT), logger: silent }),
    instrument: `binance-${kind}:BTCUSDT` as InstrumentId,
    tf: '1h',
    from: klines[0]![0]!,
    to: klines.at(-1)![0]!, // the forming bar is in the window; the adapter must drop it
  });
}
