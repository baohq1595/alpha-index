import type { VenueCapabilities, VenueSchedule } from '@alpha/core';

export type BinanceKind = 'usdm' | 'spot';
/** Stream routes: USDT-M splits public streams into /market (kline, markPrice) and /public (depth). Spot has one. */
export type StreamRoute = 'market' | 'public';
/** user data (listenKey) streams: USDT-M moved them to /private (legacy /ws stopped delivering on 2026-04-23) */
export type PrivateRoute = 'private';

export const VENUE_ID: Record<BinanceKind, string> = { usdm: 'binance-usdm', spot: 'binance-spot' };

interface Endpoints {
  rest: string;
  ws: Record<StreamRoute, string>;
  /** private WS base for the user-data stream (`${base}/ws/<listenKey>`) */
  private: string;
  /** WebSocket API (spot): the user-data stream is a subscription on it since listenKeys ended (2026-02-20) */
  wsApi?: string;
}

const ENDPOINTS: Record<BinanceKind, { live: Endpoints; testnet: Endpoints }> = {
  usdm: {
    live: {
      rest: 'https://fapi.binance.com',
      ws: { market: 'wss://fstream.binance.com/market/stream', public: 'wss://fstream.binance.com/public/stream' },
      private: 'wss://fstream.binance.com/private',
    },
    // S1: the USDT-M general-info page names demo-fapi / demo-fstream as the testnet (keys from demo.binance.com);
    // the older testnet.binancefuture.com is still referenced elsewhere. The /private path on demo is inferred.
    testnet: {
      rest: 'https://demo-fapi.binance.com',
      ws: { market: 'wss://demo-fstream.binance.com/market/stream', public: 'wss://demo-fstream.binance.com/public/stream' },
      private: 'wss://demo-fstream.binance.com/private',
    },
  },
  spot: {
    live: {
      rest: 'https://api.binance.com',
      ws: { market: 'wss://stream.binance.com:9443/stream', public: 'wss://stream.binance.com:9443/stream' },
      private: 'wss://stream.binance.com:9443',
      wsApi: 'wss://ws-api.binance.com:443/ws-api/v3',
    },
    // Spot Demo Mode (demo.binance.com keys, prices close to live, same filters as live), not testnet.binance.vision:
    // the same demo key as USDT-M works here (checked 6 Dec 2026, docs/spikes/spot-samples).
    testnet: {
      rest: 'https://demo-api.binance.com',
      ws: { market: 'wss://demo-stream.binance.com/stream', public: 'wss://demo-stream.binance.com/stream' },
      private: 'wss://demo-stream.binance.com',
      wsApi: 'wss://demo-ws-api.binance.com/ws-api/v3',
    },
  },
};

export const endpoints = (kind: BinanceKind, testnet: boolean): Endpoints => ENDPOINTS[kind][testnet ? 'testnet' : 'live'];

/** REST paths per market. */
export const PATHS: Record<BinanceKind, { exchangeInfo: string; klines: string; depth: string }> = {
  usdm: { exchangeInfo: '/fapi/v1/exchangeInfo', klines: '/fapi/v1/klines', depth: '/fapi/v1/depth' },
  spot: { exchangeInfo: '/api/v3/exchangeInfo', klines: '/api/v3/klines', depth: '/api/v3/depth' },
};

/** Request weight per minute until exchangeInfo tells us the real limit. */
export const DEFAULT_WEIGHT_LIMIT: Record<BinanceKind, number> = { usdm: 2400, spot: 6000 };

/** Sync cadences the scheduler reads from the adapter (design: Processes, schedules and event flow). */
export const BINANCE_SCHEDULE: VenueSchedule = {
  candleSyncDelayMs: 10_000,
  oiSyncMs: 300_000,
  fundingIntervalH: 8,
  exchangeInfoSyncMs: 900_000,
};

export const binanceVenueCapabilities: Record<BinanceKind, VenueCapabilities> = {
  usdm: {
    stopTrigger: ['mark', 'last'],
    serverSideStops: true,
    atomicBracket: false,
    modifyTrigger: false,
    postOnly: true,
    reduceOnly: true,
    // Binance allows one closePosition stop per side and symbol (-4130, seen on the testnet 6 Dec 2026), and a stop move
    // places the new stop before it cancels the old one. So the desk sends quantity + reduceOnly stops (reduceOnly clips
    // them to the open position) and never closePosition.
    closePositionStop: false,
    marketOrders: true,
    maxOpenOrders: 200,
    clientId: { maxLen: 36, pattern: '^[.A-Za-z0-9_:/-]{1,36}$' },
    fundingIntervalH: 8,
    deadManSwitch: false,
    marginModes: ['isolated', 'cross'],
  },
  // Spot (R4): no funding, no margin modes, stops are STOP_LOSS_LIMIT on last price, and the stop and target are one
  // order list (OPOCO with the entry, OCO after), so they never both lock the same coins (WP-34).
  spot: {
    stopTrigger: ['last'],
    serverSideStops: true,
    atomicBracket: true,
    modifyTrigger: false,
    postOnly: true,
    reduceOnly: false,
    closePositionStop: false,
    marketOrders: true,
    maxOpenOrders: 200,
    clientId: { maxLen: 36, pattern: '^[.A-Za-z0-9_:/-]{1,36}$' },
    fundingIntervalH: 0,
    deadManSwitch: false,
    marginModes: [],
  },
};
