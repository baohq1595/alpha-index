import { D, toCanonical, ZERO, type Book, type Decimal } from '@alpha/core';

export interface DepthStats { mid: string; spreadBps: number; depth1PctUsd: string; depth2PctUsd: string }

/**
 * Liquidity numbers the snapshot reads: spread in bps of mid, and the quote value resting within 1% and 2%
 * of mid (the smaller of the bid and ask side, so a one-sided book does not look deep).
 */
export function depthStats(book: Book): DepthStats | null {
  const bid = book.bids[0];
  const ask = book.asks[0];
  if (!bid || !ask) return null;
  const mid = bid[0].plus(ask[0]).div(2);
  const spreadBps = Math.round(ask[0].minus(bid[0]).div(mid).mul(10_000).toNumber() * 100) / 100;
  const within = (pct: number): Decimal => {
    const lo = mid.mul(1 - pct / 100);
    const hi = mid.mul(1 + pct / 100);
    const b = book.bids.filter(([p]) => p.gte(lo)).reduce((s, [p, q]) => s.plus(p.mul(q)), ZERO);
    const a = book.asks.filter(([p]) => p.lte(hi)).reduce((s, [p, q]) => s.plus(p.mul(q)), ZERO);
    return D(b.lt(a) ? b : a).toDecimalPlaces(2);
  };
  return { mid: toCanonical(mid), spreadBps, depth1PctUsd: toCanonical(within(1)), depth2PctUsd: toCanonical(within(2)) };
}
