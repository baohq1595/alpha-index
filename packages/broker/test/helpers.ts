import { D, ManualClock, type Book, type BookLevel, type Instrument, type InstrumentId, type VenueCapabilities, type VenueData } from '@alpha/core';
import { openDb, TradingRepo } from '@alpha/db';
import { PaperExecution, type PaperExecutionOptions } from '../src/index.ts';

export const VENUE = 'v1';
export const T0 = Date.UTC(2026, 11, 1);

export function instrument(over: Partial<Instrument> = {}): Instrument {
  return {
    id: 'v1:BTCUSDT', venue: VENUE, venueSymbol: 'BTCUSDT', market: 'perp', canonical: 'BTC', base: 'BTC', quote: 'USDT', settle: 'USDT',
    status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 20, ...over,
  };
}

export function capabilities(over: Partial<VenueCapabilities> = {}): VenueCapabilities {
  return {
    stopTrigger: ['mark', 'last'], serverSideStops: true, atomicBracket: false, modifyTrigger: false, postOnly: true, reduceOnly: true,
    closePositionStop: true, marketOrders: true, maxOpenOrders: 200, clientId: { maxLen: 36, pattern: '^[A-Za-z0-9_-]{1,36}$' },
    fundingIntervalH: 8, deadManSwitch: false, marginModes: ['isolated', 'cross'], ...over,
  };
}

export const lv = (levels: Array<[string, string]>): BookLevel[] => levels.map(([p, q]) => [D(p), D(q)] as const);
export const book = (instrumentId: InstrumentId, bids: Array<[string, string]>, asks: Array<[string, string]>, ts = T0): Book =>
  ({ instrument: instrumentId, ts, bids: lv(bids), asks: lv(asks) });

/** A VenueData whose book the test sets; everything else is unused by the broker. */
export class FakeVenueData implements VenueData {
  readonly venue = VENUE;
  readonly schedule = { candleSyncDelayMs: 0, oiSyncMs: 0, fundingIntervalH: 8, exchangeInfoSyncMs: 0 };
  books = new Map<InstrumentId, Book>();
  constructor(private readonly list: Instrument[]) {}
  set(b: Book): void {
    this.books.set(b.instrument, b);
  }
  async instruments() { return this.list; }
  async candles() { return []; }
  async funding() { return []; }
  async openInterest(i: InstrumentId) { return { instrument: i, ts: 0, oiContracts: D(0), oiUsd: D(0) }; }
  async book(i: InstrumentId, depth: number): Promise<Book> {
    const b = this.books.get(i);
    if (!b) throw new Error(`no book for ${i}`);
    return { ...b, bids: b.bids.slice(0, depth), asks: b.asks.slice(0, depth) };
  }
  subscribe() { return () => undefined; }
}

export function tradingRepo(fees: Array<{ liquidity: 'maker' | 'taker'; rate: string; effectiveFrom?: number }> = [
  { liquidity: 'maker', rate: '0.0002' }, { liquidity: 'taker', rate: '0.0005' },
]): TradingRepo {
  const repo = new TradingRepo(openDb(':memory:', 'trading'));
  for (const f of fees) repo.addFee(VENUE, f.liquidity, f.rate, 0.1, f.effectiveFrom ?? 0);
  return repo;
}

export function paperSetup(o: { inst?: Instrument; caps?: Partial<VenueCapabilities>; repo?: TradingRepo; withSource?: boolean; extra?: Partial<PaperExecutionOptions> } = {}) {
  const inst = o.inst ?? instrument();
  const clock = new ManualClock(T0);
  const repo = o.repo ?? tradingRepo();
  const data = new FakeVenueData([inst]);
  const paper = new PaperExecution({
    venue: VENUE, capabilities: capabilities(o.caps), instruments: [inst], fees: repo, clock,
    ...(o.withSource === false ? {} : { books: data }), ...o.extra,
  });
  return { inst, clock, repo, data, paper };
}

export const cid = (role: string, seq = 1, trade = 'trd_01JF00000000000000000000') => `${trade}-${role}-${seq}`;
