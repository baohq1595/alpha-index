import { D, Decimal as Dec, TF_MS, type Book, type Candle, type Decimal, type FundingRow, type Instrument, type InstrumentId, type OiRow, type Tf } from '@alpha/core';

/**
 * Pure mapping from Hyperliquid info responses to port shapes (WP-42). Field names follow the docs and the testnet
 * responses recorded on 6 Dec 2026 (docs/spikes/hl-samples).
 */
export const VENUE_ID = 'hyperliquid';
/** perps: prices have at most 5 significant figures and 6 − szDecimals decimals; integers are always allowed */
export const MAX_SIG_FIGS = 5;
export const PERP_MAX_DECIMALS = 6;
/** "Order must have minimum value of $10." */
export const MIN_NOTIONAL_USD = '10';

export interface HlAsset { name: string; szDecimals: number; maxLeverage: number; onlyIsolated?: boolean; isDelisted?: boolean; marginMode?: string }
export interface HlAssetCtx { markPx: string; midPx?: string | null; oraclePx: string; funding: string; openInterest: string; dayNtlVlm?: string; premium?: string | null }
export interface HlCandle { t: number; T: number; s: string; i: string; o: string; h: string; l: string; c: string; v: string; n: number }
export interface HlFunding { coin: string; fundingRate: string; premium: string; time: number }
export interface HlBbo { coin: string; time: number; bbo: [{ px: string; sz: string; n: number } | null, { px: string; sz: string; n: number } | null] }
export interface HlBook { coin: string; time: number; levels: [Array<{ px: string; sz: string; n: number }>, Array<{ px: string; sz: string; n: number }>] }

export const instrumentId = (coin: string): InstrumentId => `${VENUE_ID}:${coin}`;

/** 'kPEPE' is 1,000 PEPE: the canonical asset is PEPE, as for 1000PEPEUSDT on Binance. */
export function canonicalOf(coin: string): string {
  return coin.replace(/^k(?=[A-Z])/, '').toUpperCase();
}

/** One perp of `meta.universe`; its asset index is its position there (orders address it by index). */
export function mapAsset(a: HlAsset): Instrument {
  const maxDecimals = Math.max(0, PERP_MAX_DECIMALS - a.szDecimals);
  return {
    id: instrumentId(a.name), venue: VENUE_ID, venueSymbol: a.name, market: 'perp', canonical: canonicalOf(a.name),
    base: a.name, quote: 'USDC', settle: 'USDC',
    status: a.isDelisted ? 'delisted' : 'trading',
    tickSize: D(1).div(D(10).pow(maxDecimals)),
    stepSize: D(1).div(D(10).pow(a.szDecimals)),
    minNotional: D(MIN_NOTIONAL_USD),
    maxLeverage: a.maxLeverage,
    priceRule: { maxSigFigs: MAX_SIG_FIGS, maxDecimals },
  };
}

/** The venue's interval name for each of our timeframes (all of ours exist there). */
export const HL_INTERVAL: Readonly<Record<Tf, '15m' | '1h' | '4h' | '1d' | '1w'>> = { '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '1w' };

/**
 * A candle row. The venue gives base volume only; quote volume is estimated as base volume × the typical price
 * (high + low + close) / 3, used only to rank instruments by liquidity.
 */
export function mapCandle(i: InstrumentId, tf: Tf, r: HlCandle): Candle {
  const [o, h, l, c, v] = [D(r.o), D(r.h), D(r.l), D(r.c), D(r.v)];
  return {
    instrument: i, tf, openTime: r.t, closeTime: r.t + TF_MS[tf] - 1,
    open: o, high: h, low: l, close: c, volume: v, quoteVolume: v.mul(h.plus(l).plus(c)).div(3),
  };
}

export const mapFunding = (i: InstrumentId, r: HlFunding): FundingRow => ({ instrument: i, fundingTime: r.time, rate: D(r.fundingRate), intervalH: 1 });

export const mapOi = (i: InstrumentId, ctx: HlAssetCtx, ts: number): OiRow => {
  const contracts = D(ctx.openInterest);
  return { instrument: i, ts, oiContracts: contracts, oiUsd: contracts.mul(D(ctx.markPx)) };
};

export function mapBook(i: InstrumentId, b: HlBook, depth: number): Book {
  const side = (xs: HlBook['levels'][0]) => xs.slice(0, depth).map((x) => [D(x.px), D(x.sz)] as const);
  return { instrument: i, ts: b.time, bids: side(b.levels[0]), asks: side(b.levels[1]) };
}

/**
 * Cut a price to the venue's rule: at most `maxDecimals` decimals and 5 significant figures (an integer is always
 * allowed). `dir` 'down' or 'up' picks the side the cut goes to; the caller chooses the side that protects the order.
 */
export function venuePrice(p: Decimal, rule: { maxSigFigs: number; maxDecimals: number }, dir: 'down' | 'up'): Decimal {
  const rm = dir === 'down' ? Dec.ROUND_FLOOR : Dec.ROUND_CEIL;
  const x = p.toDecimalPlaces(rule.maxDecimals, rm);
  if (x.isInteger()) return x;
  const intDigits = x.abs().gte(1) ? x.abs().floor().toString().length : 0;
  if (intDigits >= rule.maxSigFigs) return x.toDecimalPlaces(0, rm);
  return x.toSignificantDigits(rule.maxSigFigs, rm);
}

/** Top of book from the `bbo` stream: one level a side (a side with no orders is empty). */
export function mapBbo(i: InstrumentId, b: HlBbo): Book {
  const lvl = (x: HlBbo['bbo'][0]) => (x ? [[D(x.px), D(x.sz)] as const] : []);
  return { instrument: i, ts: b.time, bids: lvl(b.bbo[0]), asks: lvl(b.bbo[1]) };
}
