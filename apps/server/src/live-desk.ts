import { join } from 'node:path';
import type { Clock, Config, Instrument, InstrumentId, Logger } from '@alpha/core';
import type { TradingRepo } from '@alpha/db';
import type { BrokerStore } from '@alpha/broker';
import { BinanceSpotExecution, BinanceUsdmExecution, endpoints, RateLimiter, SignedClient, VENUE_ID, type BannedEvent, type BinanceKind, type FetchFn, type SpotUserStreamOptions } from '@alpha/adapter-venue-binance';
import { agentWallet, HyperliquidExecution, type HyperliquidExecutionOptions } from '@alpha/adapter-venue-hyperliquid';
import { hyperliquidGuard, liveGuard, type ApiRestrictions, type LiveGuardResult } from './live-guard.ts';

const SAPI_BASE = 'https://api.binance.com';

/** The Binance markets among EXECUTION_VENUES (none: a Hyperliquid-only live desk, open item 30). */
export function binanceExecutionMarkets(cfg: Pick<Config, 'EXECUTION_VENUES'>): BinanceKind[] {
  return (Object.keys(VENUE_ID) as BinanceKind[]).filter((k) => cfg.EXECUTION_VENUES.includes(VENUE_ID[k]));
}

/**
 * The live guard against this process's config and DB (WP-33). Key restrictions are read from api.binance.com with
 * each key (production only); testnet skips that call with a warning.
 */
export async function runLiveGuard(cfg: Config, o: { trading: TradingRepo; clock: Clock; log: Logger; fetch?: FetchFn }): Promise<LiveGuardResult> {
  const meta = o.trading.riskConfigMeta();
  const markets = binanceExecutionMarkets(cfg);
  const restrictions = (key: string, secret: string) => () => {
    const limiter = new RateLimiter({ venue: 'binance-sapi', clock: o.clock, weightLimit: 6000, logger: o.log });
    const c = new SignedClient({ venue: 'binance-sapi', baseUrl: SAPI_BASE, apiKey: key, secret, limiter, logger: o.log, timePath: '/api/v3/time', ...(o.fetch ? { fetch: o.fetch } : {}) });
    return c.call<ApiRestrictions>('GET', '/sapi/v1/account/apiRestrictions', {}, { weight: 1 });
  };
  return liveGuard({
    liveConfirm: cfg.LIVE_CONFIRM, testnet: cfg.BINANCE_TESTNET, tradingDbPath: join(cfg.DATA_DIR, `${cfg.MODE}.db`),
    restBases: Object.fromEntries(markets.map((m) => [m, endpoints(m, cfg.BINANCE_TESTNET).rest])),
    riskConfig: { version: meta?.version ?? 0, changedBy: meta?.changedBy ?? 'seed', startingEquityUsd: o.trading.riskConfig().config.startingEquityUsd },
    keys: { trade: !!(cfg.BINANCE_TRADE_KEY && cfg.BINANCE_TRADE_SECRET), read: !!(cfg.BINANCE_READ_KEY && cfg.BINANCE_READ_SECRET) },
    ...(!markets.length || cfg.BINANCE_TESTNET || !cfg.BINANCE_TRADE_KEY || !cfg.BINANCE_TRADE_SECRET ? {} : {
      restrictions: {
        trade: restrictions(cfg.BINANCE_TRADE_KEY, cfg.BINANCE_TRADE_SECRET),
        read: restrictions(cfg.BINANCE_READ_KEY ?? '', cfg.BINANCE_READ_SECRET ?? ''),
      },
    }),
  });
}

/**
 * The Binance USDT-M execution for MODE=live (testnet when BINANCE_TESTNET): its own limiter (a 418 ban halts
 * trading through `onBanned`), the signed client with the trade key, and the user stream on the private route.
 */
export function liveExecution(cfg: Config, o: {
  venue: string; clock: Clock; log: Logger; store: BrokerStore;
  onBanned(e: BannedEvent): void;
  onStreamStatus(connected: boolean, reason: string): void;
  /** every server-time offset the signed client measures (the clock-skew guard) */
  onOffset?: (m: { offsetMs: number; rttMs: number }) => void;
  fetch?: FetchFn;
}): { execution: BinanceUsdmExecution; client: SignedClient } {
  const ep = endpoints('usdm', cfg.BINANCE_TESTNET);
  const limiter = new RateLimiter({ venue: o.venue, clock: o.clock, weightLimit: 2400, logger: o.log, onBanned: o.onBanned });
  const client = new SignedClient({
    venue: o.venue, baseUrl: ep.rest, apiKey: cfg.BINANCE_TRADE_KEY!, secret: cfg.BINANCE_TRADE_SECRET!, limiter, logger: o.log,
    ...(o.fetch ? { fetch: o.fetch } : {}),
    ...(o.onOffset ? { onOffset: o.onOffset } : {}),
  });
  const execution = new BinanceUsdmExecution({
    client, clock: o.clock, logger: o.log, venue: o.venue,
    // regular-order query and cancel need the symbol: the broker store has it for every order we sent
    orderInstrument: (cid) => storeInstrument(o.store, o.venue, cid),
    stream: { wsBase: ep.private },
    onStreamStatus: o.onStreamStatus,
  });
  return { execution, client };
}

/**
 * The Binance spot execution for MODE=live (WP-34, open item 26; the demo when BINANCE_TESTNET): its own limiter (a 418
 * ban halts trading through `onBanned`), the signed client with the trade key, and the user stream as the WebSocket API
 * subscription. Instruments are read from the market DB at each call, so a coin listed after startup is known.
 */
export function spotLiveExecution(cfg: Config, o: {
  venue: string; clock: Clock; log: Logger; store: BrokerStore;
  instruments(): Instrument[];
  onBanned(e: BannedEvent): void;
  onStreamStatus(connected: boolean, reason: string): void;
  fetch?: FetchFn;
  /** tests: the WebSocket API transport */
  wsFactory?: SpotUserStreamOptions['wsFactory'];
}): { execution: BinanceSpotExecution; client: SignedClient } {
  const ep = endpoints('spot', cfg.BINANCE_TESTNET);
  const limiter = new RateLimiter({ venue: o.venue, clock: o.clock, weightLimit: 6000, logger: o.log, onBanned: o.onBanned });
  const client = new SignedClient({
    venue: o.venue, baseUrl: ep.rest, timePath: '/api/v3/time', apiKey: cfg.BINANCE_TRADE_KEY!, secret: cfg.BINANCE_TRADE_SECRET!, limiter, logger: o.log,
    ...(o.fetch ? { fetch: o.fetch } : {}),
  });
  const execution = new BinanceSpotExecution({
    client, clock: o.clock, logger: o.log, venue: o.venue, instruments: o.instruments,
    orderInstrument: (cid) => storeInstrument(o.store, o.venue, cid),
    stream: { wsApi: ep.wsApi!, ...(o.wsFactory ? { wsFactory: o.wsFactory } : {}) },
    onStreamStatus: o.onStreamStatus,
  });
  return { execution, client };
}

/** the instrument of an order we sent, from the broker store (queries and cancels after a restart need the symbol) */
function storeInstrument(store: BrokerStore, venue: string, clientId: string): InstrumentId | undefined {
  const row = store.orderByClientId(clientId);
  const t = row && store.trade(row.tradeId);
  return t ? (t.symbol.includes(':') ? t.symbol : `${venue}:${t.symbol}`) as InstrumentId : undefined;
}

/**
 * The Hyperliquid execution for MODE=live (WP-46): signed by the agent wallet of HYPERLIQUID_AGENT_KEY for the account
 * HYPERLIQUID_ACCOUNT_ADDRESS, on testnet unless HYPERLIQUID_TESTNET=false. After a restart, a cloid this process
 * did not send maps back to our client id through the broker store.
 */
export function hyperliquidLive(cfg: Config, o: {
  clock: Clock; log: Logger; store: BrokerStore;
  onStreamStatus(connected: boolean, reason: string): void;
  /** tests: the SDK transports */
  request?: HyperliquidExecutionOptions['request'];
  stream?: HyperliquidExecutionOptions['stream'];
}): { execution: HyperliquidExecution; agentAddress: `0x${string}` } {
  const wallet = agentWallet(cfg.HYPERLIQUID_AGENT_KEY as `0x${string}`);
  const byCloid = o.store.db.prepare('SELECT client_id FROM orders WHERE venue_client_id=?');
  const execution = new HyperliquidExecution({
    clock: o.clock, logger: o.log, account: cfg.HYPERLIQUID_ACCOUNT_ADDRESS as `0x${string}`, wallet, testnet: cfg.HYPERLIQUID_TESTNET,
    clientIdOf: (cloid) => (byCloid.get(cloid) as { client_id: string } | undefined)?.client_id,
    onStreamStatus: o.onStreamStatus,
    ...(o.request ? { request: o.request } : {}),
    ...(o.stream ? { stream: o.stream } : {}),
  });
  return { execution, agentAddress: wallet.address };
}

/** The Hyperliquid guard against the execution's network (WP-46): the agent key is an approved agent, not the master key. */
export function runHyperliquidGuard(cfg: Config, x: { execution: HyperliquidExecution; agentAddress: `0x${string}` }, now: number): Promise<LiveGuardResult> {
  return hyperliquidGuard({
    testnet: cfg.HYPERLIQUID_TESTNET, account: cfg.HYPERLIQUID_ACCOUNT_ADDRESS, agentAddress: x.agentAddress, now,
    role: (a) => x.execution.role(a), agents: () => x.execution.agents(),
  });
}
