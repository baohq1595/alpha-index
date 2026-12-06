import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger, D, floorToStep, type Clock, type Decimal, type Instrument, type VenueEvent } from '@alpha/core';
import { openDb, TradingRepo } from '@alpha/db';
import { BrokerStore, Reconciler, TradeBroker } from '@alpha/broker';
import { venueExecutionContract } from '@alpha/contract-tests';
import { BinanceUsdmExecution, endpoints, mapExchangeInfo, RateLimiter, SignedClient, VENUE_ID } from '../src/index.ts';

/**
 * WP-32: the contract suite and the bracket flows against the Binance USDT-M testnet (demo trading). Always the
 * testnet hosts from `endpoints('usdm', true)`, never production, whatever the env says. Skips without a key.
 * Keys: BINANCE_TESTNET_KEY / BINANCE_TESTNET_SECRET (CI secrets), else BINANCE_TRADE_KEY / BINANCE_TRADE_SECRET
 * from .env when BINANCE_TESTNET=true. Nothing secret is printed.
 *
 * `RECORD_FIXTURES=1` writes the user-stream events of the run to data/testnet/ (S1/S2: real ALGO_UPDATE payloads).
 */
if (existsSync('.env') && !process.env.CI) process.loadEnvFile('.env');
const key = process.env.BINANCE_TESTNET_KEY ?? (process.env.BINANCE_TESTNET === 'true' ? process.env.BINANCE_TRADE_KEY : undefined);
const secret = process.env.BINANCE_TESTNET_SECRET ?? (process.env.BINANCE_TESTNET === 'true' ? process.env.BINANCE_TRADE_SECRET : undefined);
const run = !!(key && secret);
const SYMBOL = process.env.TESTNET_SYMBOL ?? 'BTCUSDT';
const ep = endpoints('usdm', true);
const venue = VENUE_ID.usdm;
const log = createLogger({ level: process.env.TESTNET_LOG ?? 'warn' });
const clock: Clock = { now: () => Date.now() };
const events: VenueEvent[] = [];

let inst: Instrument;
let mark: Decimal;
let client: SignedClient;

function execution(store?: BrokerStore) {
  return new BinanceUsdmExecution({
    client, clock, logger: log, venue,
    ...(store ? { orderInstrument: (cid: string) => { const o = store.orderByClientId(cid); const t = o && store.trade(o.tradeId); return t ? inst.id : undefined; } } : {}),
    stream: { wsBase: ep.private },
  });
}

/** smallest step-rounded quantity above the venue minimum notional at `price` (with 10% room) */
const minQty = (price: Decimal) => {
  const q = floorToStep(inst.minNotional.mul(1.1).div(price), inst.stepSize).plus(inst.stepSize);
  return q;
};

/** cancel every open order on the test symbol and close any position at market reduce-only (start and end of a run) */
async function flatten(): Promise<void> {
  const x = execution();
  for (const o of await x.openOrders()) if (o.instrument === inst.id) await x.cancel(o.clientId).catch(() => undefined);
  const p = (await x.positions()).find((q) => q.instrument === inst.id);
  if (!p || p.qty.isZero()) return;
  const ack = await x.place({
    clientId: `trd_TNCLEAN${Date.now().toString(36).toUpperCase()}-x-1`, instrument: inst.id, role: 'x', side: p.qty.gt(0) ? 'sell' : 'buy',
    type: 'market', qty: p.qty.abs(), reduceOnly: true, closePosition: false,
  });
  log.warn({ qty: p.qty.toFixed(), state: ack.state }, 'testnet cleanup: leftover position closed');
}

describe.skipIf(!run)(`Binance USDT-M testnet (${ep.rest})`, () => {
  beforeAll(async () => {
    const limiter = new RateLimiter({ venue, clock, weightLimit: 2400, logger: log });
    client = new SignedClient({ venue, baseUrl: ep.rest, apiKey: key!, secret: secret!, limiter, logger: log });
    const offset = await client.syncTime();
    log.warn({ offsetMs: offset }, 'testnet clock offset');
    const ei = (await (await fetch(`${ep.rest}/fapi/v1/exchangeInfo`)).json()) as Parameters<typeof mapExchangeInfo>[0];
    inst = mapExchangeInfo(ei, { venue, kind: 'usdm', now: Date.now() }).find((i) => i.venueSymbol === SYMBOL)!;
    const pi = (await (await fetch(`${ep.rest}/fapi/v1/premiumIndex?symbol=${SYMBOL}`)).json()) as { markPrice: string };
    mark = D(pi.markPrice);
    await flatten(); // start clean: no position and no open orders on the test symbol
  }, 60_000);

  afterAll(async () => {
    if (inst) await flatten(); // a failed test must not leave a position on the account
    if (process.env.RECORD_FIXTURES !== '1' || !events.length) return;
    mkdirSync(join('data', 'testnet'), { recursive: true });
    const f = join('data', 'testnet', `user-stream-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    writeFileSync(f, JSON.stringify(events, null, 1));
  });

  it('signed REST reaches the testnet; the account is in one-way mode', async () => {
    const r = await client.call<{ dualSidePosition: boolean }>('GET', '/fapi/v1/positionSide/dual', {}, { weight: 30 });
    expect(r.dualSidePosition).toBe(false);
  });

  describe('contract', () => {
    // a resting buy 20% under the mark
    venueExecutionContract('binance-usdm testnet', {
      make: () => execution(),
      get instrument() { return inst; },
      get restingBuyPrice() { return floorToStep(mark.mul(0.8), inst.tickSize).toFixed(); },
      get qty() { return minQty(mark.mul(0.8)).toFixed(); },
    });
  });

  it('bracket: market entry → algo stop confirmed → target → OPEN → stop moved → /panic flat in under 5 s', async () => {
    const repo = new TradingRepo(openDb(':memory:', 'trading'));
    const store = new BrokerStore(repo.db);
    const x = execution(store);
    const alerts: string[] = [];
    const broker = new TradeBroker({ mode: 'live', execution: x, store, clock, instruments: [inst], onAlert: (c) => alerts.push(c) });
    const off = x.userStream((e) => events.push(e));
    try {
      const qty = minQty(mark);
      const id = await broker.openTrade({
        symbol: inst.venueSymbol, venue, side: 'long', entryPrice: mark, stopPrice: floorToStep(mark.mul(0.95), inst.tickSize),
        targetPrices: [floorToStep(mark.mul(1.08), inst.tickSize)], qty, riskAmount: qty.mul(mark.mul(0.05)), entryType: 'market', midAtDecision: mark, leverage: 2,
      });
      expect(store.trade(id)!.state).toBe('open');
      expect((await x.positions()).find((p) => p.instrument === inst.id)?.qty.toFixed()).toBe(qty.toFixed());
      expect((await x.openOrders()).filter((o) => o.instrument === inst.id && o.isTrigger)).toHaveLength(1);
      await broker.moveStop(id, floorToStep(mark.mul(0.96), inst.tickSize));
      expect((await x.openOrders()).filter((o) => o.instrument === inst.id && o.isTrigger).map((o) => o.triggerPrice?.toFixed())).toEqual([floorToStep(mark.mul(0.96), inst.tickSize).toFixed()]);
      const rec = new Reconciler({ broker, execution: x, store, clock, instrumentOf: () => inst.id, onHalt: () => undefined });
      expect((await rec.run()).mismatches).toEqual([]);
      const t0 = Date.now();
      await broker.flattenAll('panic');
      const ms = Date.now() - t0;
      log.warn({ panicMs: ms }, 'testnet panic');
      expect(ms).toBeLessThan(5_000);
      expect(store.trade(id)!.state).toBe('closed');
      expect((await x.positions()).find((p) => p.instrument === inst.id)).toBeUndefined();
      expect((await x.openOrders()).filter((o) => o.instrument === inst.id)).toEqual([]);
      expect(alerts).toEqual([]);
    } finally {
      off();
      broker.close();
    }
  }, 120_000);
});

describe.skipIf(run)('Binance USDT-M testnet', () => {
  // On CI a missing key is a failure, not a skip: a skipped night must never count as a green one (R3 exit: 7 nights).
  if (process.env.CI) {
    it('has a testnet key (repository secrets BINANCE_TESTNET_KEY / BINANCE_TESTNET_SECRET)', () => {
      expect.fail('no testnet key: the BINANCE_TESTNET_KEY / BINANCE_TESTNET_SECRET secrets are empty or missing');
    });
  } else {
    it.skip('no testnet key: set BINANCE_TESTNET_KEY / BINANCE_TESTNET_SECRET (or BINANCE_TESTNET=true with the trade key)', () => undefined);
  }
});
