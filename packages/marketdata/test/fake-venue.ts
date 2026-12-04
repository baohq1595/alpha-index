import {
  barOpen, D, TF_MS, type Book, type Candle, type Clock, type FundingRow, type Instrument, type InstrumentId,
  type MarketEvent, type MarketTopic, type OiRow, type Tf, type Unsubscribe, type VenueData, type VenueSchedule,
} from '@alpha/core';

export const VENUE = 'fake-venue';
export const id = (sym: string) => `${VENUE}:${sym}` as InstrumentId;

export function perp(sym: string, over: Partial<Instrument> = {}): Instrument {
  return {
    id: id(sym), venue: VENUE, venueSymbol: sym, market: 'perp', canonical: sym.replace(/USDT$/, ''), base: sym.replace(/USDT$/, ''),
    quote: 'USDT', settle: 'USDT', status: 'trading', tickSize: D('0.01'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 20,
    ...over,
  };
}

/** In-memory VenueData: deterministic bars from a price function, events pushed by the test. */
export class FakeVenue implements VenueData {
  readonly venue = VENUE;
  readonly schedule: VenueSchedule = { candleSyncDelayMs: 10_000, oiSyncMs: 300_000, fundingIntervalH: 8, exchangeInfoSyncMs: 900_000 };
  readonly calls: Array<{ instrument: InstrumentId; tf: Tf; from: number; to: number }> = [];
  readonly failing = new Set<InstrumentId>();
  /** Override a bar's close (venue-side correction). */
  readonly corrections = new Map<string, string>();
  private readonly handlers = new Set<(e: MarketEvent) => void>();
  topics: MarketTopic[] = [];

  constructor(private readonly clock: Clock, private readonly list: Instrument[] = [perp('BTCUSDT'), perp('ETHUSDT')]) {}

  async instruments(): Promise<Instrument[]> {
    return this.list;
  }

  async candles(instrument: InstrumentId, tf: Tf, from: number, to: number): Promise<Candle[]> {
    this.calls.push({ instrument, tf, from, to });
    if (this.failing.has(instrument)) throw new Error('VENUE_HTTP: boom');
    const out: Candle[] = [];
    const now = this.clock.now();
    for (let t = barOpen(tf, from) < from ? barOpen(tf, from) + TF_MS[tf] : from; t <= to; t += TF_MS[tf]) {
      if (t + TF_MS[tf] - 1 >= now) break; // closed bars only
      const close = this.corrections.get(`${instrument}|${tf}|${t}`) ?? String(100 + (t / TF_MS[tf]) % 7);
      out.push({
        instrument, tf, openTime: t, closeTime: t + TF_MS[tf] - 1,
        open: D(100), high: D(110), low: D(90), close: D(close), volume: D(1), quoteVolume: D(100),
      });
    }
    return out;
  }

  async funding(instrument: InstrumentId, from: number): Promise<FundingRow[]> {
    return [{ instrument, fundingTime: from, rate: D('0.0001'), intervalH: 8 }];
  }

  async openInterest(instrument: InstrumentId): Promise<OiRow> {
    return { instrument, ts: this.clock.now(), oiContracts: D(10), oiUsd: D(1000) };
  }

  async book(instrument: InstrumentId): Promise<Book> {
    return { instrument, ts: this.clock.now(), bids: [[D(99), D(1)]], asks: [[D(101), D(1)]] };
  }

  subscribe(topics: MarketTopic[], onEvent: (e: MarketEvent) => void): Unsubscribe {
    this.topics.push(...topics);
    this.handlers.add(onEvent);
    return () => this.handlers.delete(onEvent);
  }

  emit(e: MarketEvent): void {
    for (const h of this.handlers) h(e);
  }
}
