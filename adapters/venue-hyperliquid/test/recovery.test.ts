import { describe, expect, it } from 'vitest';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { D, ManualClock, type Instrument } from '@alpha/core';
import { openDb, TradingRepo } from '@alpha/db';
import { BrokerStore, Reconciler, TradeBroker, type PlanCardInput } from '@alpha/broker';
import { AddressBudgetWatch, HL_RECONCILE_MS, HyperliquidExecution, mapAsset, type AddressBudget, type HlAsset } from '../src/index.ts';
import { FakeHl } from './fake-hl.ts';
import { fixture, RECORDED_AT, silent } from './fake-transport.ts';

/**
 * WP-44 on the fake exchange: a process killed mid-trade comes back from the broker store and one REST pass (the
 * `kill -9` run on testnet waits for a key), and the address budget alerts the owner once below 20%.
 */
const BTC: Instrument = mapAsset(fixture<[{ universe: HlAsset[] }]>('metaAndAssetCtxs')[0].universe.find((a) => a.name === 'BTC')!);
const ACCOUNT = privateKeyToAccount(generatePrivateKey()).address;
const AGENT = privateKeyToAccount(generatePrivateKey());

/** One "process": a fresh execution (empty memory) and broker over the same DB and the same venue. */
function boot(clock: ManualClock, fake: FakeHl, store: BrokerStore) {
  const x = new HyperliquidExecution({
    clock, logger: silent, account: ACCOUNT, wallet: AGENT, testnet: true, request: fake.transport, stream: () => fake.stream,
    clientIdOf: (c) => (store.db.prepare('SELECT client_id FROM orders WHERE venue_client_id=?').get(c) as { client_id: string } | undefined)?.client_id,
  });
  const alerts: string[] = [];
  const broker = new TradeBroker({
    mode: 'live', execution: x, store, clock, instruments: [BTC], sleep: async (ms) => clock.advance(ms), pollMs: 100,
    referencePrice: async () => fake.marks.get('BTC')!, onAlert: (c) => alerts.push(c),
  });
  const rec = new Reconciler({ broker, execution: x, store, clock, instrumentOf: (s) => (s === 'BTC' ? BTC.id : undefined), onHalt: () => undefined, onAlert: (c) => alerts.push(c) });
  return { x, broker, rec, alerts };
}

/** kill -9: the process does nothing more (its queued stream syncs would otherwise still run in this test process) */
async function kill(p: ReturnType<typeof boot>): Promise<void> {
  await p.broker.idle();
  p.broker.close();
}

function world() {
  const clock = new ManualClock(RECORDED_AT);
  const fake = new FakeHl(clock, { account: ACCOUNT, agent: AGENT.address });
  fake.setMark('BTC', '100');
  const store = new BrokerStore(new TradingRepo(openDb(':memory:', 'trading')).db);
  return { clock, fake, store };
}

const card = (over: Partial<PlanCardInput> = {}): PlanCardInput => ({
  symbol: 'BTC', venue: 'hyperliquid', side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
  qty: D('0.5'), riskAmount: D('2.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2, ...over,
});

describe('restart recovery on Hyperliquid (fake exchange)', () => {
  it('the stop fires while the process is down: the first pass after the restart closes the trade by stop with the venue fills', async () => {
    const w = world();
    const p1 = boot(w.clock, w.fake, w.store);
    const id = await p1.broker.openTrade(card());
    await kill(p1);
    w.clock.advance(5 * 60_000);
    w.fake.setMark('BTC', '94.5');
    const p2 = boot(w.clock, w.fake, w.store);
    const r = await p2.rec.run();
    const t = w.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'stop']);
    expect(w.store.fills(id).map((f) => `${f.role}:${f.qty.toFixed()}`)).toEqual(['en:0.5', 'sl:0.5']);
    expect([w.fake.open(), r.mismatches]).toEqual([[], []]); // the target was cancelled
  });

  it('the stop was cancelled in the app while the process was down: the first pass puts one new stop on', async () => {
    const w = world();
    const p1 = boot(w.clock, w.fake, w.store);
    const id = await p1.broker.openTrade(card());
    await kill(p1);
    w.fake.open().find((o) => o.isTrigger)!.status = 'canceled';
    const p2 = boot(w.clock, w.fake, w.store);
    await p2.rec.run();
    // the broker finds the stop dead on its first look and puts a new one on (the same path as Binance)
    expect(p2.alerts).toContain('STOP_CANCELLED_OUTSIDE');
    expect(w.fake.open().filter((o) => o.isTrigger)).toHaveLength(1);
    expect(w.store.trade(id)!.state).toBe('open');
    // the new process can still move the stop it did not send
    await p2.broker.moveStop(id, D('97'));
    expect(w.fake.open().filter((o) => o.isTrigger).map((o) => o.triggerPx)).toEqual(['97']);
  });

  it('the target filled while down; the open quantity and the stop follow on the first pass', async () => {
    const w = world();
    const p1 = boot(w.clock, w.fake, w.store);
    const id = await p1.broker.openTrade(card({ targetPrices: [D('105'), D('110')] }));
    await kill(p1);
    w.fake.setMark('BTC', '105.2');
    const p2 = boot(w.clock, w.fake, w.store);
    const r = await p2.rec.run();
    expect(r.mismatches).toEqual([]);
    expect(p2.broker.openQty(id).toFixed()).toBe('0.25');
    expect(w.fake.position('BTC').toFixed()).toBe('0.25');
  });

  it('a REST pass every 60 s on this venue', () => {
    expect(HL_RECONCILE_MS).toBe(60_000);
  });
});

describe('address budget (WP-44)', () => {
  const run = async (used: number[], cap = 10_000) => {
    const clock = new ManualClock(RECORDED_AT);
    const low: AddressBudget[] = [];
    const back: AddressBudget[] = [];
    let i = 0;
    const w = new AddressBudgetWatch({
      clock, read: async () => ({ cumVlm: '0', nRequestsUsed: used[i++]!, nRequestsCap: cap, nRequestsSurplus: 0 }),
      onLow: (b) => low.push(b), onRecovered: (b) => back.push(b),
    });
    const seen: number[] = [];
    for (let k = 0; k < used.length; k++) seen.push((await w.poll()).left);
    return { low, back, seen, w };
  };

  it('alerts once below 20% left, again only after it has been above 30%', async () => {
    const r = await run([7_900, 8_100, 8_500, 6_000, 8_200]);
    expect(r.seen).toEqual([2_100, 1_900, 1_500, 4_000, 1_800]);
    expect(r.low.map((b) => b.used)).toEqual([8_100, 8_200]);
    expect(r.back.map((b) => b.used)).toEqual([6_000]);
    expect(r.w.last()!.leftShare).toBeCloseTo(0.18);
  });

  it('reads userRateLimit for the account through the execution; past the cap nothing is left', async () => {
    const w = world();
    const p = boot(w.clock, w.fake, w.store);
    await p.broker.openTrade(card());
    const raw = await p.x.rateLimit();
    expect(raw.nRequestsUsed).toBe(w.fake.actions.length);
    const over = await run([12_000]);
    expect([over.seen, over.low.length]).toEqual([[0], 1]);
  });
});
