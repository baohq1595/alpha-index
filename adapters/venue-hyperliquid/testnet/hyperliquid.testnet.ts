import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpTransport, InfoClient } from '@nktkas/hyperliquid';
import { privateKeyToAccount } from 'viem/accounts';
import { createLogger, D, Decimal as Dec, type Clock, type Decimal, type Instrument } from '@alpha/core';
import { openDb, TradingRepo } from '@alpha/db';
import { BrokerStore, Reconciler, TradeBroker } from '@alpha/broker';
import { venueExecutionContract } from '@alpha/contract-tests';
import { HyperliquidExecution, mapAsset, type HlAsset } from '../src/index.ts';

/**
 * WP-43: the contract suite and the bracket flows on the Hyperliquid testnet, always testnet whatever the env says.
 * Skips without a key. Keys: HYPERLIQUID_TESTNET_ACCOUNT / HYPERLIQUID_TESTNET_AGENT_KEY (CI secrets), else
 * HYPERLIQUID_ACCOUNT_ADDRESS / HYPERLIQUID_AGENT_KEY from .env when HYPERLIQUID_TESTNET is not false. Nothing secret
 * is printed. The account needs testnet USDC (the faucet pays only an address that deposited on mainnet) and an
 * approved agent wallet.
 */
if (existsSync('.env') && !process.env.CI) process.loadEnvFile('.env');
const envTestnet = process.env.HYPERLIQUID_TESTNET !== 'false';
const account = (process.env.HYPERLIQUID_TESTNET_ACCOUNT ?? (envTestnet ? process.env.HYPERLIQUID_ACCOUNT_ADDRESS : undefined)) as `0x${string}` | undefined;
const agentKey = (process.env.HYPERLIQUID_TESTNET_AGENT_KEY ?? (envTestnet ? process.env.HYPERLIQUID_AGENT_KEY : undefined)) as `0x${string}` | undefined;
const run = !!(account && agentKey);
const COIN = process.env.TESTNET_COIN ?? 'BTC';
const log = createLogger({ level: process.env.TESTNET_LOG ?? 'warn' });
const clock: Clock = { now: () => Date.now() };
const info = new InfoClient({ transport: new HttpTransport({ isTestnet: true }) });

let inst: Instrument;

async function mark(): Promise<Decimal> {
  const [meta, ctxs] = await info.metaAndAssetCtxs();
  const i = meta.universe.findIndex((a) => a.name === COIN);
  return D(ctxs[i]!.markPx);
}

function execution(store?: BrokerStore) {
  return new HyperliquidExecution({
    clock, logger: log, account: account!, wallet: privateKeyToAccount(agentKey!), testnet: true,
    ...(store ? { clientIdOf: (cloid: string) => (store.db.prepare('SELECT client_id FROM orders WHERE venue_client_id=?').get(cloid) as { client_id: string } | undefined)?.client_id } : {}),
  });
}

/** the smallest size above the $10 minimum at `price`, with 20% room */
const minQty = (price: Decimal) => D(12).div(price).toDecimalPlaces(Math.max(0, -Math.log10(inst.stepSize.toNumber())), Dec.ROUND_UP);

/** Cancel our open orders on the coin and close any position with a reduce-only IOC 2% through the mark. */
async function flatten(): Promise<void> {
  const x = execution();
  for (const o of await x.openOrders()) if (o.instrument === inst.id && o.clientId) await x.cancel(o.clientId).catch(() => undefined);
  const p = (await x.positions()).find((q) => q.instrument === inst.id);
  if (!p || p.qty.isZero()) return;
  const m = await mark();
  const sell = p.qty.gt(0);
  const ack = await x.place({
    clientId: `trd_TNCLEAN${Date.now().toString(36).toUpperCase()}-x-1`, instrument: inst.id, role: 'x', side: sell ? 'sell' : 'buy',
    type: 'limit', tif: 'IOC', price: sell ? m.mul(0.98) : m.mul(1.02), qty: p.qty.abs(), reduceOnly: true, closePosition: false,
  });
  log.warn({ qty: p.qty.toFixed(), state: ack.state }, 'testnet cleanup: leftover position closed');
}

describe.skipIf(!run)('Hyperliquid testnet', () => {
  beforeAll(async () => {
    const agent = privateKeyToAccount(agentKey!).address;
    // WP-46's rule, checked here too: the agent key must not be the account's own key
    expect(agent.toLowerCase()).not.toBe(account!.toLowerCase());
    const meta = await info.meta();
    inst = mapAsset(meta.universe.find((a) => a.name === COIN) as HlAsset);
    await flatten();
  }, 60_000);

  afterAll(async () => {
    if (inst) await flatten();
  });

  describe('contract', () => {
    let m = D(0);
    beforeAll(async () => { m = await mark(); });
    venueExecutionContract('hyperliquid testnet', {
      make: () => execution(),
      get instrument() { return inst; },
      // a resting buy 20% under the mark, at 5 significant figures
      get restingBuyPrice() { return m.mul(0.8).toSignificantDigits(5, Dec.ROUND_DOWN).toFixed(); },
      get qty() { return minQty(m.mul(0.8)).toFixed(); },
    });
  });

  it('bracket: IOC entry → position stop confirmed → target → OPEN → stop modified → /panic flat in under 5 s', async () => {
    const repo = new TradingRepo(openDb(':memory:', 'trading'));
    const store = new BrokerStore(repo.db);
    const x = execution(store);
    const alerts: string[] = [];
    const broker = new TradeBroker({ mode: 'live', execution: x, store, clock, instruments: [inst], referencePrice: () => mark(), onAlert: (c) => alerts.push(c) });
    const off = x.userStream(() => undefined);
    try {
      const m = await mark();
      const qty = minQty(m);
      const id = await broker.openTrade({
        symbol: inst.venueSymbol, venue: inst.venue, side: 'long', entryPrice: m, stopPrice: m.mul(0.95).toSignificantDigits(5),
        targetPrices: [m.mul(1.08).toSignificantDigits(5)], qty, riskAmount: qty.mul(m.mul(0.05)), entryType: 'market', midAtDecision: m, leverage: 2,
      });
      expect(store.trade(id)!.state).toBe('open');
      expect((await x.positions()).find((p) => p.instrument === inst.id)?.qty.toFixed()).toBe(qty.toFixed());
      expect((await x.openOrders()).filter((o) => o.instrument === inst.id && o.isTrigger)).toHaveLength(1);
      const moved = m.mul(0.96).toSignificantDigits(5, Dec.ROUND_UP);
      await broker.moveStop(id, moved);
      expect((await x.openOrders()).filter((o) => o.instrument === inst.id && o.isTrigger).map((o) => o.triggerPrice?.toFixed())).toEqual([moved.toFixed()]);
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

describe.skipIf(run)('Hyperliquid testnet', () => {
  // On CI a missing key is a failure, not a skip: a skipped night must never count as a green one (R5 exit: 7 nights).
  if (process.env.CI) {
    it('has a testnet key (repository secrets HYPERLIQUID_TESTNET_ACCOUNT / HYPERLIQUID_TESTNET_AGENT_KEY)', () => {
      expect.fail('no testnet key: the HYPERLIQUID_TESTNET_ACCOUNT / HYPERLIQUID_TESTNET_AGENT_KEY secrets are empty or missing');
    });
  } else {
    it.skip('no testnet key: set HYPERLIQUID_ACCOUNT_ADDRESS / HYPERLIQUID_AGENT_KEY (testnet) in .env', () => undefined);
  }
});
