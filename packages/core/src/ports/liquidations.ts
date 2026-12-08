import type { Decimal } from '../decimal.ts';
import type { InstrumentId, VenueId } from './types.ts';

/**
 * One forced liquidation the venue reported (attention radar AR-5). `side` is the position that was liquidated: a
 * long is closed by a forced sell, a short by a forced buy. `notionalUsd` = filled quantity x average fill price.
 */
export interface LiquidationPrint {
  instrument: InstrumentId;
  side: 'long' | 'short';
  qty: Decimal;
  price: Decimal;
  notionalUsd: Decimal;
  /** the venue's trade time, UTC ms */
  ts: number;
}

export interface LiquidationHandlers {
  onPrint(p: LiquidationPrint): void;
  /** the live connection went up or down; a gap means liquidations in it are unknown, not zero */
  onStatus(connected: boolean, reason: string): void;
}

/**
 * A live, all-market liquidation stream. There is no history behind it: what is not recorded while it runs is lost.
 * `sampling` says how the venue thins the stream (stored with the data so nobody reads it as a full count).
 */
export interface LiquidationFeed {
  readonly venue: VenueId;
  /** stored as the rows' source */
  readonly source: string;
  /** e.g. `latest_per_symbol_per_1s`: at most one print per symbol per second, so counts and sums are lower bounds */
  readonly sampling: string;
  start(h: LiquidationHandlers): void;
  stop(): void;
}
