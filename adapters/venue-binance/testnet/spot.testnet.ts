import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger, D, floorToStep, type Clock, type Decimal, type Instrument, type VenueEvent } from '@alpha/core';
import { openDb, TradingRepo } from '@alpha/db';
import { BrokerStore, Reconciler, TradeBroker } from '@alpha/broker';
import { venueExecutionContract } from '@alpha/contract-tests';
import { BinanceSpotExecution, endpoints, mapExchangeInfo, RateLimiter, SignedClient, VENUE_ID } from '../src/index.ts';

/**
 * WP-34: the contract suite and the OPOCO bracket against the Binance spot demo (demo-api.binance.com). Always the
 * demo hosts from `endpoints('spot', true)`, never production. Same keys as the USDT-M suite (the demo key works on
 * both). Long only. Only orders this run sent are cancelled; the account's own coins are never sold.
 */
if (existsSync('.env') && !process.env.CI) process.loadEnvFile('.env');
const key = process.env.BINANCE_TESTNET_KEY ?? (process.env.BINANCE_TESTNET === 'true' ? process.env.BINANCE_TRADE_KEY : undefined);
const secret = process.env.BINANCE_TESTNET_SECRET ?? (process.env.BINANCE_TESTNET === 'true' ? process.env.BINANCE_TRADE_SECRET : undefined);
const run = !!(key && secret);
const SYMBOL = process.env.TESTNET_SPOT_SYMBOL ?? 'BTCUSDT';
const ep = endpoints('spot', true);
const venue = VENUE_ID.spot;
const log = createLogger({ level: process.env.TESTNET_LOG ?? 'warn' });
const clock: Clock = { now: () => Date.now() };

let inst: Instrument;
let client: SignedClient;
const price = async (): Promise<Decimal> => D(((await (await fetch(`${ep.rest}/api/v3/ticker/price?symbol=${SYMBOL}`)).json()) as { price: string }).price);

function execution(store?: BrokerStore) {
  return new BinanceSpotExecution({
    client, clock, logger: log, venue, instruments: () => [inst],
    ...(store ? { orderInstrument: (cid: string) => (store.orderByClientId(cid) ? inst.id : undefined) } : {}),
    stream: { wsApi: ep.wsApi! },
  });
}

/** the smallest step-rounded quantity above the minimum notional at `px`, with room for the 0.1% fee and a 4% stop */
const minQty = (px: Decimal) => floorToStep(inst.minNotional.mul(1.3).div(px), inst.stepSize).plus(inst.stepSize);

/** cancel this desk's open orders on the test symbol (client ids starting trd_); never touch the owner's coins */
async function cancelOurs(): Promise<void> {
  const x = execution();
  for (const o of await x.openOrders()) if (o.instrument === inst.id && o.clientId.startsWith('trd_')) {
    await client.call('DELETE', '/api/v3/order', { symbol: SYMBOL, origClientOrderId: o.clientId }, { weight: 1, priority: 'order' }).catch(() => undefined);
  }
}

describe.skipIf(!run)(`Binance spot demo (${ep.rest})`, () => {
  beforeAll(async () => {
    const limiter = new RateLimiter({ venue, clock, weightLimit: 6000, logger: log });
    client = new SignedClient({ venue, baseUrl: ep.rest, timePath: '/api/v3/time', apiKey: key!, secret: secret!, limiter, logger: log });
    await client.syncTime();
    const ei = (await (await fetch(`${ep.rest}/api/v3/exchangeInfo?symbol=${SYMBOL}`)).json()) as Parameters<typeof mapExchangeInfo>[0];
    inst = mapExchangeInfo(ei, { venue, kind: 'spot', now: Date.now() }).find((i) => i.venueSymbol === SYMBOL)!;
    await cancelOurs();
  }, 60_000);

  afterAll(async () => {
    if (inst) await cancelOurs();
  });

  it('signed REST reaches the demo; the account can trade', async () => {
    const r = await client.call<{ canTrade: boolean }>('GET', '/api/v3/account', { omitZeroBalances: 'true' }, { weight: 20 });
    expect(r.canTrade).toBe(true);
  });

  describe('contract', () => {
    let px: Decimal;
    beforeAll(async () => { px = await price(); });
    venueExecutionContract('binance-spot demo', {
      make: () => execution(),
      get instrument() { return inst; },
      get restingBuyPrice() { return floorToStep(px.mul(0.8), inst.tickSize).toFixed(); },
      get qty() { return minQty(px.mul(0.8)).toFixed(); },
    });
  });

  it('OPOCO bracket: entry → stop and target on the received quantity → OPEN → stop moved (new OCO) → /panic sells it; dust recorded', async () => {
    const repo = new TradingRepo(openDb(':memory:', 'trading'));
    const store = new BrokerStore(repo.db);
    const x = execution(store);
    const alerts: string[] = [];
    const broker = new TradeBroker({ mode: 'live', execution: x, store, clock, instruments: [inst], referencePrice: () => price(), onAlert: (c) => alerts.push(c) });
    const events: VenueEvent[] = [];
    const off = x.userStream((e) => events.push(e));
    try {
      const px = await price();
      const qty = minQty(px);
      const id = await broker.openTrade({
        symbol: SYMBOL, venue, side: 'long', entryPrice: px, stopPrice: floorToStep(px.mul(0.95), inst.tickSize),
        targetPrices: [floorToStep(px.mul(1.08), inst.tickSize)], qty, riskAmount: qty.mul(px.mul(0.05)), entryType: 'market', midAtDecision: px, leverage: 1,
      });
      expect(store.trade(id)!.state).toBe('open');
      // the venue sized the stop and target from what was received: bought minus the fee in BTC, floored to the step
      const held = broker.openQty(id);
      const legs = (await x.openOrders()).filter((o) => o.clientId.startsWith(id));
      expect(legs.map((o) => o.qty!.toFixed()).sort()).toEqual([floorToStep(held, inst.stepSize).toFixed(), floorToStep(held, inst.stepSize).toFixed()]);
      log.warn({ bought: qty.toFixed(), held: held.toFixed(), legQty: legs[0]?.qty?.toFixed() }, 'spot demo fee remainder');

      const newStop = floorToStep(px.mul(0.96), inst.tickSize);
      await broker.moveStop(id, newStop);
      const after = (await x.openOrders()).filter((o) => o.clientId.startsWith(id));
      expect(after.filter((o) => o.isTrigger).map((o) => o.triggerPrice?.toFixed())).toEqual([newStop.toFixed()]);
      const rec = new Reconciler({ broker, execution: x, store, clock, holdings: 'balance', instrumentOf: () => inst.id, onHalt: () => undefined });
      expect((await rec.run()).mismatches).toEqual([]);

      const t0 = Date.now();
      await broker.flattenAll('panic');
      log.warn({ spotPanicMs: Date.now() - t0 }, 'spot demo panic'); // not "panicMs": the nightly reads that key as the USDT-M panic
      expect(store.trade(id)!.state).toBe('closed');
      expect((await x.openOrders()).filter((o) => o.clientId.startsWith(id))).toEqual([]);
      const dust = store.db.prepare("SELECT detail_json FROM audit_log WHERE action = 'trade.dust'").all() as Array<{ detail_json: string }>;
      log.warn({ dust: dust.map((d) => JSON.parse(d.detail_json)) }, 'spot demo dust');
      expect(alerts).toEqual([]);
      expect(events.some((e) => e.kind === 'status' && e.connected)).toBe(true);
      expect(events.some((e) => e.kind === 'fill')).toBe(true);
    } finally {
      off();
      broker.close();
    }
  }, 120_000);
});
