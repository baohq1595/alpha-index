import { D, toCanonical, ZERO, type Book, type Decimal, type InstrumentId } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';

export interface DepthStats {
  mid: string;
  spreadBps: number;
  depth1PctUsd: string;
  depth2PctUsd: string;
  /** the book did not reach that band on the side the value comes from: the value is a lower bound (open item 13) */
  depth1PctCapped: boolean;
  depth2PctCapped: boolean;
}

/**
 * Liquidity numbers the snapshot reads: spread in bps of mid, and the quote value resting within 1% and 2%
 * of mid (the smaller of the bid and ask side, so a one-sided book does not look deep).
 *
 * A band is **capped** when the side its value comes from ends inside the band (its last level is nearer to mid than
 * the band edge): the book was cut by the request's level limit, so the true depth is at least the value. A side
 * that reaches past the edge is exact. A thin book that really ends inside the band is flagged too: "at least" is
 * still true there, and a book does not say whether it was cut or ended.
 */
export function depthStats(book: Book): DepthStats | null {
  const bid = book.bids[0];
  const ask = book.asks[0];
  if (!bid || !ask) return null;
  const mid = bid[0].plus(ask[0]).div(2);
  const spreadBps = Math.round(ask[0].minus(bid[0]).div(mid).mul(10_000).toNumber() * 100) / 100;
  const lastBid = book.bids.at(-1)![0];
  const lastAsk = book.asks.at(-1)![0];
  const within = (pct: number): { value: Decimal; capped: boolean } => {
    const lo = mid.mul(1 - pct / 100);
    const hi = mid.mul(1 + pct / 100);
    const b = book.bids.filter(([p]) => p.gte(lo)).reduce((s, [p, q]) => s.plus(p.mul(q)), ZERO);
    const a = book.asks.filter(([p]) => p.lte(hi)).reduce((s, [p, q]) => s.plus(p.mul(q)), ZERO);
    // a side reaches the band when a level sits at or past its edge
    const bidCut = lastBid.gt(lo);
    const askCut = lastAsk.lt(hi);
    // the value is min(b, a): exact when the smaller side is complete (a cut side only grows), else a lower bound
    const fromBids = b.lt(a);
    return { value: D(fromBids ? b : a).toDecimalPlaces(2), capped: fromBids ? bidCut : askCut };
  };
  const d1 = within(1);
  const d2 = within(2);
  return {
    mid: toCanonical(mid), spreadBps, depth1PctUsd: toCanonical(d1.value), depth2PctUsd: toCanonical(d2.value),
    depth1PctCapped: d1.capped, depth2PctCapped: d2.capped,
  };
}

/** Store a book's depth sample (with the capped flags); nothing when the book has no two sides. */
export function storeDepthSample(market: MarketRepo, instrument: InstrumentId, book: Book): DepthStats | null {
  const s = depthStats(book);
  if (s) market.insertDepthSample(instrument, book.ts, s.mid, s.spreadBps, s.depth1PctUsd, s.depth2PctUsd, { d1: s.depth1PctCapped, d2: s.depth2PctCapped });
  return s;
}
