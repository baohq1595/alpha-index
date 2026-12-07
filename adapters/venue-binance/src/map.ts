import { D, TF_MS, type Book, type BookLevel, type Candle, type Decimal, type Instrument, type InstrumentId, type Tf } from '@alpha/core';
import type { BinanceKind } from './config.ts';

// ---- raw payloads (only the fields we read) ----
export interface RawFilter {
  filterType: string;
  tickSize?: string;
  stepSize?: string;
  notional?: string;
  minNotional?: string;
}
export interface RawSymbol {
  symbol: string;
  status: string;
  baseAsset: string;
  quoteAsset: string;
  marginAsset?: string;
  contractType?: string;
  deliveryDate?: number;
  onboardDate?: number;
  pricePrecision?: number;
  quantityPrecision?: number;
  filters: RawFilter[];
}
export interface RawExchangeInfo {
  rateLimits: Array<{ rateLimitType: string; interval: string; intervalNum: number; limit: number }>;
  symbols: RawSymbol[];
}
/** [openTime, open, high, low, close, volume, closeTime, quoteVolume, trades, takerBuyBase, takerBuyQuote, ignore] */
export type RawKline = [number, string, string, string, string, string, number, string, number, string, string, string];
export interface RawDepth {
  lastUpdateId: number;
  E?: number;
  T?: number;
  bids: Array<[string, string]>;
  asks: Array<[string, string]>;
}

/** Perps without a delist date carry deliveryDate 4133404800000 (2100-12-25). Anything earlier is a scheduled delist. */
const NO_DELIVERY = 4_000_000_000_000;
const PERP_TYPES = new Set(['PERPETUAL']);
const TRADFI_PERP = 'TRADIFI_PERPETUAL';

/** 'BTC' for BTC; strips multiplier prefixes: 1000PEPE -> PEPE, 1000000MOG -> MOG, 1MBABYDOGE -> BABYDOGE. */
export function canonicalAsset(base: string): string {
  return base.replace(/^(1000000|100000|10000|1000|1M)(?=[A-Z])/, '').toUpperCase();
}

export function usdmStatus(status: string, deliveryDate: number | undefined, now: number): Instrument['status'] {
  const scheduled = deliveryDate !== undefined && deliveryDate > 0 && deliveryDate < NO_DELIVERY;
  if (scheduled && deliveryDate <= now) return 'delisted';
  switch (status) {
    case 'TRADING':
      return scheduled ? 'delisting' : 'trading';
    case 'PRE_DELIVERING':
    case 'DELIVERING':
      return 'delisting';
    case 'DELIVERED':
    case 'CLOSE':
      return 'delisted';
    default: // PENDING_TRADING, PRE_SETTLE, SETTLING
      return scheduled ? 'delisting' : 'halted';
  }
}

/** Spot keeps delisted pairs in exchangeInfo with status BREAK. */
export function spotStatus(status: string): Instrument['status'] {
  if (status === 'TRADING') return 'trading';
  if (status === 'BREAK') return 'delisted';
  return 'halted'; // HALT, PRE_TRADING, POST_TRADING, END_OF_DAY, AUCTION_MATCH
}

const filter = (s: RawSymbol, type: string) => s.filters.find((f) => f.filterType === type);
const positive = (v: string | undefined, fallbackDecimals: number | undefined): Decimal => {
  const d = v !== undefined ? D(v) : D(0);
  return d.gt(0) ? d : D(10).pow(-(fallbackDecimals ?? 8));
};

export interface MapOptions {
  venue: string;
  kind: BinanceKind;
  now: number;
  includeTradFi?: boolean; // equity/commodity perps (TRADIFI_PERPETUAL), off by default
  defaultMaxLeverage?: number; // the real bracket needs a signed endpoint
}

/** One exchangeInfo symbol to the port's Instrument; null for contracts we do not trade (quarterlies, TradFi). */
export function mapSymbol(s: RawSymbol, o: MapOptions): Instrument | null {
  if (o.kind === 'usdm') {
    const ct = s.contractType ?? '';
    if (!PERP_TYPES.has(ct) && !(o.includeTradFi && ct === TRADFI_PERP)) return null;
  }
  const minNotional = o.kind === 'usdm'
    ? filter(s, 'MIN_NOTIONAL')?.notional
    : (filter(s, 'NOTIONAL')?.minNotional ?? filter(s, 'MIN_NOTIONAL')?.minNotional);
  return {
    id: `${o.venue}:${s.symbol}` as InstrumentId,
    venue: o.venue,
    venueSymbol: s.symbol,
    market: o.kind === 'usdm' ? 'perp' : 'spot',
    canonical: canonicalAsset(s.baseAsset),
    base: s.baseAsset,
    quote: s.quoteAsset,
    settle: o.kind === 'usdm' ? (s.marginAsset ?? s.quoteAsset) : s.quoteAsset,
    status: o.kind === 'usdm' ? usdmStatus(s.status, s.deliveryDate, o.now) : spotStatus(s.status),
    tickSize: positive(filter(s, 'PRICE_FILTER')?.tickSize, s.pricePrecision),
    stepSize: positive(filter(s, 'LOT_SIZE')?.stepSize, s.quantityPrecision),
    minNotional: D(minNotional ?? '0'),
    maxLeverage: o.kind === 'usdm' ? (o.defaultMaxLeverage ?? 20) : 1,
    ...(s.onboardDate ? { onboardAt: s.onboardDate } : {}),
    ...(o.kind === 'usdm' && s.deliveryDate && s.deliveryDate > 0 && s.deliveryDate < NO_DELIVERY ? { delistAt: s.deliveryDate } : {}),
  };
}

export function mapExchangeInfo(ei: RawExchangeInfo, o: MapOptions): Instrument[] {
  return ei.symbols.map((s) => mapSymbol(s, o)).filter((i): i is Instrument => i !== null);
}

export function mapKline(instrument: InstrumentId, tf: Tf, k: RawKline): Candle {
  return {
    instrument,
    tf,
    openTime: k[0],
    closeTime: k[0] + TF_MS[tf] - 1,
    open: D(k[1]),
    high: D(k[2]),
    low: D(k[3]),
    close: D(k[4]),
    volume: D(k[5]),
    quoteVolume: D(k[7]),
    takerBuyQuote: D(k[10]),
    trades: k[8],
  };
}

/** Keep only bars that are closed at `now` (closeTime is inclusive) with openTime in [from, to]. */
export function closedInWindow(cs: Candle[], from: number, to: number, now: number): Candle[] {
  return cs.filter((c) => c.openTime >= from && c.openTime <= to && c.closeTime < now);
}

const level = ([p, q]: [string, string]): BookLevel => [D(p), D(q)] as const;

export function mapDepth(instrument: InstrumentId, raw: { bids: Array<[string, string]>; asks: Array<[string, string]> }, ts: number, depth: number): Book {
  return { instrument, ts, bids: raw.bids.slice(0, depth).map(level), asks: raw.asks.slice(0, depth).map(level) };
}

/** Smallest valid limit for the depth endpoint that covers `depth`, and its request weight. */
export function depthLimit(kind: BinanceKind, depth: number): { limit: number; weight: number } {
  if (kind === 'usdm') {
    const limit = [5, 10, 20, 50, 100, 500, 1000].find((l) => l >= depth) ?? 1000;
    return { limit, weight: limit <= 50 ? 2 : limit === 100 ? 5 : limit === 500 ? 10 : 20 };
  }
  const limit = Math.min(Math.max(depth, 1), 5000);
  return { limit, weight: limit <= 100 ? 5 : limit <= 500 ? 25 : limit <= 1000 ? 50 : 250 };
}
