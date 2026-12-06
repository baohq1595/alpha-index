import { D, instrumentId, ManualClock, type Instrument } from '@alpha/core';
import { openDb, TradingRepo } from '@alpha/db';
import { BrokerStore, Reconciler, TradeBroker, type PlanCardInput } from '@alpha/broker';
import { BinanceSpotExecution, RateLimiter, SignedClient } from '../src/index.ts';
import { silent } from './fake-fetch.ts';
import { FakeSpot } from './fake-spot.ts';
import { T0 } from './usdm-setup.ts';

export const SPOT = 'binance-spot';
export const BTC_SPOT: Instrument = {
  id: 'binance-spot:BTCUSDT', venue: SPOT, venueSymbol: 'BTCUSDT', market: 'spot', canonical: 'BTC', base: 'BTC', quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.01'), stepSize: D('0.00001'), minNotional: D('5'), maxLeverage: 1,
};

/** A fake spot exchange at 100 and an execution on it. `store` (when given) answers the order → instrument lookup. */
export function spot(o: { clock?: ManualClock; ex?: FakeSpot; store?: BrokerStore } = {}) {
  const clock = o.clock ?? new ManualClock(T0);
  const ex = o.ex ?? new FakeSpot(clock);
  if (!ex.prices.has('BTCUSDT')) ex.setPrice('BTCUSDT', '100');
  const limiter = new RateLimiter({ venue: SPOT, clock, weightLimit: 1_000_000, logger: silent, sleep: async () => undefined });
  const client = new SignedClient({ venue: SPOT, baseUrl: 'https://fake-spot', timePath: '/api/v3/time', apiKey: ex.apiKey, secret: ex.secret, limiter, logger: silent, fetch: ex.fetch, now: () => clock.now(), sleep: async () => undefined, retryDelayMs: 0 });
  const store = o.store;
  const x = new BinanceSpotExecution({
    client, clock, logger: silent, instruments: () => [BTC_SPOT],
    ...(store ? { orderInstrument: (cid: string) => { const r = store.orderByClientId(cid); const t = r && store.trade(r.tradeId); return t ? instrumentId(SPOT, t.symbol) : undefined; } } : {}),
    stream: { wsApi: 'wss://fake-ws-api/ws-api/v3', wsFactory: ex.wsFactory, backoffBaseMs: 1, backoffMaxMs: 5, random: () => 0 },
  });
  return { clock, ex, client, x };
}

/** The broker and the reconciler on a fake spot exchange. */
export function spotDesk() {
  const repo = new TradingRepo(openDb(':memory:', 'trading'));
  const store = new BrokerStore(repo.db);
  const v = spot({ store });
  const alerts: string[] = [];
  const broker = new TradeBroker({
    mode: 'live', execution: v.x, store, clock: v.clock, instruments: [BTC_SPOT], sleep: async (ms) => v.clock.advance(ms), pollMs: 100,
    referencePrice: async () => v.ex.prices.get('BTCUSDT')!, onAlert: (c) => alerts.push(c),
  });
  const halts: string[] = [];
  const rec = new Reconciler({
    broker, execution: v.x, store, clock: v.clock, holdings: 'balance', instrumentOf: (s) => (s === 'BTCUSDT' ? BTC_SPOT.id : undefined),
    onHalt: (r) => halts.push(r), onAlert: (c) => alerts.push(c),
  });
  return { ...v, store, broker, rec, alerts, halts };
}

export const spotCard = (over: Partial<PlanCardInput> = {}): PlanCardInput => ({
  symbol: 'BTCUSDT', venue: SPOT, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
  qty: D('0.5'), riskAmount: D('2.5'), entryType: 'market', midAtDecision: D('100'), leverage: 1, ...over,
});
