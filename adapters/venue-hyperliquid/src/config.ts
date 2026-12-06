import type { VenueCapabilities } from '@alpha/core';

/** Info and exchange hosts. Market data always reads mainnet; execution follows HYPERLIQUID_TESTNET. */
export const HL_HOSTS = { mainnet: 'https://api.hyperliquid.xyz', testnet: 'https://api.hyperliquid-testnet.xyz' } as const;

/**
 * What the broker may ask of Hyperliquid perps (design "Hyperliquid perp sequence", facts doc of 6 Dec 2026):
 * - stops are market TP/SL triggers on the mark price, sent with `positionTpsl` so one stop closes the whole position;
 *   a market trigger fills up to 10% from its trigger (the risk engine adds that gap, WP-46);
 * - no market orders: entries and closes go as IOC limits at a protective price;
 * - `modify` changes a resting trigger in place (by cloid);
 * - `scheduleCancel` exists but cancels stops too, so there is no dead-man switch here.
 */
export const hyperliquidCapabilities: VenueCapabilities = {
  stopTrigger: ['mark'],
  serverSideStops: true,
  atomicBracket: false,
  modifyTrigger: true,
  postOnly: true,
  reduceOnly: true,
  closePositionStop: true,
  marketOrders: false,
  maxOpenOrders: 1000,
  // our client ids as on Binance; the adapter sends cloid = '0x' + the first 16 bytes of sha256(ours)
  clientId: { maxLen: 36, pattern: '^[.A-Za-z0-9_:/-]{1,36}$' },
  fundingIntervalH: 1,
  deadManSwitch: false,
  marginModes: ['isolated', 'cross'],
  stopFillGapPct: 10, // MARKET_TRIGGER_SLIPPAGE_PCT
};

/** A market TP/SL fills at most this far from its trigger (venue rule, not configurable). */
export const MARKET_TRIGGER_SLIPPAGE_PCT = 10;
