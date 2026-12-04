import { D, ZERO, floorToStep, type Book, type Decimal, type DecimalInput, type OrderSide } from '@alpha/core';

/** Result of walking one side of an order book for a taker order. */
export interface BookWalk {
  /** Quantity the visible levels can fill (equals the request when `complete`). */
  filledQty: Decimal;
  /** Σ price × qty over the levels consumed: exact, no division. */
  notional: Decimal;
  /** notional / filledQty; undefined when nothing filled. */
  vwap?: Decimal;
  /** Price of the last (worst) level touched. */
  worstPrice?: Decimal;
  levels: number;
  complete: boolean;
}

export const bestBid = (b: Pick<Book, 'bids'>): Decimal | undefined => b.bids[0]?.[0];
export const bestAsk = (b: Pick<Book, 'asks'>): Decimal | undefined => b.asks[0]?.[0];

/** (best bid + best ask) / 2, or undefined when either side is empty. */
export function midPrice(b: Pick<Book, 'bids' | 'asks'>): Decimal | undefined {
  const bid = bestBid(b);
  const ask = bestAsk(b);
  return bid && ask ? bid.plus(ask).div(2) : undefined;
}

/**
 * Walk the side a taker order of `side` consumes (buy takes asks, sell takes bids), best level first.
 * Levels priced worse than `limit` are not touched; only the first `depth` levels are visible.
 * The caller decides what an incomplete walk means (paper rejects it; it never invents liquidity).
 */
export function walkBook(
  book: Pick<Book, 'bids' | 'asks'>,
  side: OrderSide,
  qty: Decimal,
  opts: { limit?: Decimal; depth?: number } = {},
): BookWalk {
  const levels = (side === 'buy' ? book.asks : book.bids).slice(0, opts.depth ?? Number.POSITIVE_INFINITY);
  let remaining = qty;
  let filled = ZERO;
  let notional = ZERO;
  let worst: Decimal | undefined;
  let n = 0;
  for (const [price, size] of levels) {
    if (remaining.lte(0)) break;
    if (size.lte(0)) continue;
    if (opts.limit && (side === 'buy' ? price.gt(opts.limit) : price.lt(opts.limit))) break;
    const take = remaining.lt(size) ? remaining : size;
    filled = filled.plus(take);
    notional = notional.plus(price.mul(take));
    remaining = remaining.minus(take);
    worst = price;
    n += 1;
  }
  const out: BookWalk = { filledQty: filled, notional, levels: n, complete: remaining.lte(0) && qty.gt(0) };
  if (filled.gt(0)) out.vwap = notional.div(filled);
  if (worst) out.worstPrice = worst;
  return out;
}

/** Round up to a multiple of step. */
export function ceilToStep(v: DecimalInput, step: DecimalInput): Decimal {
  const s = D(step);
  if (s.lte(0)) throw new Error('step must be > 0');
  return D(v).div(s).ceil().mul(s);
}

/**
 * Tick rounding that never makes an order worse for us: buy-side prices round down, sell-side prices round up.
 * For stops this moves the trigger toward the entry (a long's sell stop rounds up, a short's buy stop rounds down),
 * so rounding never increases the loss at the stop.
 */
export function roundPriceForSide(side: OrderSide, price: DecimalInput, tick: DecimalInput): Decimal {
  return side === 'buy' ? floorToStep(price, tick) : ceilToStep(price, tick);
}
