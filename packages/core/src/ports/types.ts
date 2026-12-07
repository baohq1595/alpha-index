import type { Decimal } from '../decimal.ts';
import type { Tf } from '../time.ts';

export type { Tf };
/** Venue id, e.g. the id a venue adapter declares. Kept as a branded string so core code never names a venue. */
export type VenueId = string & { readonly __venue?: never };
/** '<venue>:<venue symbol>', e.g. what a venue adapter mints for a perp. */
export type InstrumentId = `${string}:${string}`;
export type Market = 'perp' | 'spot' | 'alpha';
export type Side = 'long' | 'short';
export type OrderSide = 'buy' | 'sell';
export type Unsubscribe = () => void;

export const instrumentId = (venue: VenueId, symbol: string): InstrumentId => `${venue}:${symbol}`;
export function splitInstrumentId(id: InstrumentId): { venue: VenueId; symbol: string } {
  const i = id.indexOf(':');
  return { venue: id.slice(0, i), symbol: id.slice(i + 1) };
}

export interface Candle {
  instrument: InstrumentId;
  tf: Tf;
  openTime: number;
  closeTime: number; // inclusive, open + len - 1
  open: Decimal;
  high: Decimal;
  low: Decimal;
  close: Decimal;
  volume: Decimal;
  quoteVolume: Decimal;
  takerBuyQuote?: Decimal;
  /** number of trades in the bar (Binance klines; absent from venues and archives that do not give it) */
  trades?: number;
}
/** A closed bar as the analysis engine sees it. */
export type Bar = Candle;

export interface FundingRow {
  instrument: InstrumentId;
  fundingTime: number;
  rate: Decimal;
  markPrice?: Decimal;
  intervalH: number;
}
export interface OiRow {
  instrument: InstrumentId;
  ts: number;
  oiContracts: Decimal;
  oiUsd: Decimal;
}
/** One sample of the venue's global long/short account ratio (long accounts / short accounts) of a perp. */
export interface LsRow {
  instrument: InstrumentId;
  ts: number;
  ratio: number;
}
export type BookLevel = readonly [price: Decimal, qty: Decimal];
export interface Book {
  instrument: InstrumentId;
  ts: number;
  bids: BookLevel[]; // best first
  asks: BookLevel[]; // best first
}
