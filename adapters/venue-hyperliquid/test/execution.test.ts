import { describe, expect, it } from 'vitest';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { D, ManualClock, type Instrument, type OrderIntent, type VenueEvent } from '@alpha/core';
import { venueExecutionContract } from '@alpha/contract-tests';
import { openDb, TradingRepo } from '@alpha/db';
import { BrokerStore, Reconciler, TradeBroker, type PlanCardInput } from '@alpha/broker';
import { agentWallet, cloidOf, HyperliquidExecution, hyperliquidCapabilities, mapAsset, MARKET_TRIGGER_SLIPPAGE_PCT, type HlAsset } from '../src/index.ts';
import { FakeHl } from './fake-hl.ts';
import { fixture, RECORDED_AT, silent } from './fake-transport.ts';

/**
 * WP-43 on a fake exchange behind the SDK's transport: the real client builds, signs and sends every action; the
 * fake checks each signature recovers to the approved agent. The same flows run on testnet in the testnet suite.
 */
const UNIVERSE = fixture<[{ universe: HlAsset[] }]>('metaAndAssetCtxs')[0].universe;
const BTC: Instrument = mapAsset(UNIVERSE.find((a) => a.name === 'BTC')!);
const ACCOUNT = privateKeyToAccount(generatePrivateKey()).address;

function venue(o: { clock?: ManualClock; fake?: FakeHl; clientIdOf?: (cloid: string) => string | undefined; wallet?: ReturnType<typeof privateKeyToAccount> } = {}) {
  const clock = o.clock ?? new ManualClock(RECORDED_AT);
  const agent = privateKeyToAccount(generatePrivateKey());
  const fake = o.fake ?? new FakeHl(clock, { account: ACCOUNT, agent: agent.address });
  if (!fake.marks.has('BTC')) fake.setMark('BTC', '100');
  const x = new HyperliquidExecution({
    clock, logger: silent, account: ACCOUNT, wallet: o.wallet ?? agent, testnet: true,
    request: fake.transport, stream: () => fake.stream, ...(o.clientIdOf ? { clientIdOf: o.clientIdOf } : {}),
  });
  return { clock, fake, x, agent };
}

const intent = (over: Partial<OrderIntent> = {}): OrderIntent => ({
  clientId: 'trd_01JF00000000000000000000-en-1', instrument: BTC.id, role: 'en', side: 'buy', type: 'limit',
  qty: D('0.5'), price: D('99'), tif: 'GTX', reduceOnly: false, closePosition: false, ...over,
});

venueExecutionContract('hyperliquid (fake exchange, real signing)', {
  make: () => venue().x,
  instrument: BTC,
  restingBuyPrice: '99',
  qty: '0.5',
});

describe('HyperliquidExecution (WP-43)', () => {
  it('cloid: 0x + the first 16 bytes of sha256(client id), stable', () => {
    const c = cloidOf('trd_01JF00000000000000000000-en-1');
    expect(c).toMatch(/^0x[0-9a-f]{32}$/);
    expect(cloidOf('trd_01JF00000000000000000000-en-1')).toBe(c);
    expect(cloidOf('trd_01JF00000000000000000000-en-2')).not.toBe(c);
  });

  it('every action is signed by the agent; a wallet that is not the approved agent is refused by the venue', async () => {
    const v = venue();
    await v.x.prepare(BTC, 3, 'isolated');
    await v.x.place(intent());
    expect(v.fake.actions.map((a) => a.type)).toEqual(['updateLeverage', 'order']);
    expect(v.fake.badSignatures).toBe(0);
    expect(v.fake.leverage.get(3)).toEqual({ isCross: false, leverage: 3 });
    // nonces increase per signer even within one millisecond of our clock
    const n = v.fake.actions.map((a) => a.nonce);
    expect(n[1]!).toBeGreaterThan(n[0]!);
    const other = venue({ fake: v.fake, clock: v.clock, wallet: privateKeyToAccount(generatePrivateKey()) });
    await expect(other.x.place(intent({ clientId: 'trd_x-en-1' }))).rejects.toThrow(/not the approved agent/);
    expect(v.fake.badSignatures).toBe(1);
  });

  it('wire: prices cut to 5 significant figures toward the safe side; Alo, Ioc, reduce-only', async () => {
    const v = venue();
    v.fake.setMark('BTC', '46864');
    const sent = () => v.fake.orders.at(-1)!;
    // a resting buy rounds down, an IOC buy rounds up (so it can still fill)
    await v.x.place(intent({ clientId: 'a-en-1', price: D('46800.7') }));
    expect([sent().limitPx, sent().tif]).toEqual(['46800', 'Alo']);
    const ioc = await v.x.place(intent({ clientId: 'b-en-1', price: D('47098.3'), tif: 'IOC' }));
    expect([v.fake.orders.find((o) => o.cloid === cloidOf('b-en-1'))!.limitPx, ioc.state, ioc.price!.toFixed()]).toEqual(['47099', 'filled', '47099']);
    expect(ioc.avgPrice!.toFixed()).toBe('46864.1'); // filled at the ask
    // a reduce-only IOC sell closes the position
    const close = await v.x.place(intent({ clientId: 'b-x-1', side: 'sell', price: D('46000'), tif: 'IOC', reduceOnly: true }));
    expect([close.state, v.fake.position('BTC').isZero()]).toEqual(['filled', true]);
  });

  it('stop: market trigger sl on the mark, positionTpsl size 0, limit 10% past the trigger, never looser than asked', async () => {
    const v = venue();
    v.fake.setMark('BTC', '46864');
    await v.x.place(intent({ clientId: 's-en-1', price: D('47000'), tif: 'IOC' }));
    const ack = await v.x.place(intent({ clientId: 's-sl-1', role: 'sl', side: 'sell', type: 'stop_market', price: undefined, qty: undefined, triggerPrice: D('44123.45'), reduceOnly: true, closePosition: true }));
    const o = v.fake.orders.at(-1)!;
    // a sell stop rounds up (44123.45 → 44124: 5 significant figures); the limit is 90% of that, rounded down
    expect([o.triggerPx, o.limitPx, o.sz, o.reduceOnly, o.isPositionTpsl]).toEqual(['44124', '39711', '0', true, true]);
    expect([ack.state, ack.isTrigger, ack.triggerPrice!.toFixed()]).toEqual(['working', true, '44124']);
    // a market order is refused before it leaves (the broker sends IOC limits)
    const bad = await v.x.place(intent({ clientId: 'm-en-1', type: 'market', price: undefined }));
    expect([bad.state, bad.reason]).toEqual(['rejected', 'BAD_INTENT']);
  });

  it('refusals map to the reasons paper uses; an IOC that cannot fill is expired', async () => {
    const v = venue();
    const alo = await v.x.place(intent({ clientId: 'r1', price: D('100.5') }));
    const ioc = await v.x.place(intent({ clientId: 'r2', price: D('99'), tif: 'IOC' }));
    const ro = await v.x.place(intent({ clientId: 'r3', side: 'sell', price: D('101'), reduceOnly: true }));
    const small = await v.x.place(intent({ clientId: 'r4', qty: D('0.05') }));
    expect([alo, ioc, ro, small].map((a) => [a.state, a.reason])).toEqual([
      ['rejected', 'POST_ONLY_WOULD_CROSS'], ['expired', 'IOC_NO_MATCH'], ['rejected', 'REDUCE_ONLY_NO_POSITION'], ['rejected', 'MIN_NOTIONAL'],
    ]);
    await expect(v.x.cancel('never-sent')).rejects.toThrow(/UNKNOWN_ORDER|no open order/);
  });

  it('a trigger answered with the bare "waitingForTrigger" is read back for its oid', async () => {
    const v = venue();
    await v.x.place(intent({ clientId: 'w-en-1', price: D('101'), tif: 'IOC' }));
    v.fake.triggerAnswer = 'waitingForTrigger';
    const ack = await v.x.place(intent({ clientId: 'w-sl-1', role: 'sl', side: 'sell', type: 'stop_market', price: undefined, qty: undefined, triggerPrice: D('95'), reduceOnly: true, closePosition: true }));
    expect([ack.state, ack.exchangeId]).toEqual(['working', String(v.fake.orders.at(-1)!.oid)]);
  });

  it('streams: our order updates and fills, funding from userEvents; another app\'s orders are left out', async () => {
    const v = venue();
    const ev: VenueEvent[] = [];
    const stop = v.x.userStream((e) => ev.push(e));
    await new Promise((r) => setTimeout(r, 0));
    expect(v.fake.stream.subs.map((s) => s.type)).toEqual(['orderUpdates', 'userFills', 'userEvents']);
    await v.x.place(intent({ clientId: 'st-en-1', price: D('101'), tif: 'IOC', midAtDecision: D('100') }));
    v.fake.stream.push('orderUpdates', [{ order: { coin: 'BTC', side: 'B', limitPx: '90', sz: '1', oid: 1, timestamp: 0, origSz: '1', cloid: '0x' + 'ab'.repeat(16) }, status: 'open', statusTimestamp: 0 }]);
    v.fake.payFunding('BTC', '0.0000125');
    await new Promise((r) => setTimeout(r, 0));
    const fill = ev.find((e) => e.kind === 'fill');
    expect(fill?.kind === 'fill' && [fill.fill.clientId, fill.fill.price.toFixed(), fill.fill.isMaker, fill.fill.fee.toFixed(), fill.fill.midAtDecision?.toFixed()])
      .toEqual(['st-en-1', '100.1', false, D('0.5').mul('100.1').mul('0.00045').toFixed(6).replace(/0+$/, ''), '100']);
    expect(ev.filter((e) => e.kind === 'order').every((e) => e.kind === 'order' && e.order.clientId === 'st-en-1')).toBe(true);
    const f = ev.find((e) => e.kind === 'funding');
    expect(f?.kind === 'funding' && [f.instrument, f.amount.toFixed(), f.rate?.toFixed()]).toEqual([BTC.id, '-0.000625', '0.0000125']);
    stop();
    expect(v.fake.stream.closed).toBe(true);
  });

  it('after a restart, orders and fills are matched by cloid through the broker store, and a stop can still be moved', async () => {
    const v = venue();
    await v.x.place(intent({ clientId: 'rs-en-1', price: D('101'), tif: 'IOC' }));
    await v.x.place(intent({ clientId: 'rs-sl-1', role: 'sl', side: 'sell', type: 'stop_market', price: undefined, qty: undefined, triggerPrice: D('95'), reduceOnly: true, closePosition: true }));
    // the broker store's venue_client_id → client_id lookup
    const known = new Map<string, string>(['rs-en-1', 'rs-sl-1'].map((c) => [cloidOf(c), c]));
    // a new process with the same agent key and nothing in memory
    const x2 = new HyperliquidExecution({ clock: v.clock, logger: silent, account: ACCOUNT, wallet: v.agent, testnet: true, request: v.fake.transport, clientIdOf: (c) => known.get(c) });
    expect((await x2.openOrders()).map((o) => [o.clientId, o.type, o.triggerPrice?.toFixed()])).toEqual([['rs-sl-1', 'stop_market', '95']]);
    expect((await x2.fills(0)).map((f) => f.clientId)).toEqual(['rs-en-1']);
    const moved = await x2.modify('rs-sl-1', { triggerPrice: D('98') });
    expect([moved.state, moved.triggerPrice!.toFixed()]).toEqual(['working', '98']);
    expect(v.fake.open('BTC')).toHaveLength(1);
    expect((await x2.positions()).map((p) => [p.instrument, p.qty.toFixed(), p.margin])).toEqual([[BTC.id, '0.5', 'cross']]);
  });
});

// ---- the venue-neutral broker on this adapter ----

function desk() {
  const clock = new ManualClock(RECORDED_AT);
  const repo = new TradingRepo(openDb(':memory:', 'trading'));
  const store = new BrokerStore(repo.db);
  const clientIdOf = (cloid: string) => (store.db.prepare('SELECT client_id FROM orders WHERE venue_client_id=?').get(cloid) as { client_id: string } | undefined)?.client_id;
  const v = venue({ clock, clientIdOf });
  const alerts: string[] = [];
  const broker = new TradeBroker({
    mode: 'live', execution: v.x, store, clock, instruments: [BTC], sleep: async (ms) => clock.advance(ms), pollMs: 100,
    referencePrice: async () => v.fake.marks.get('BTC')!, onAlert: (c) => alerts.push(c),
  });
  const halts: string[] = [];
  const rec = new Reconciler({ broker, execution: v.x, store, clock, instrumentOf: (s) => (s === 'BTC' ? BTC.id : undefined), onHalt: (r) => halts.push(r), onAlert: (c) => alerts.push(c) });
  return { ...v, store, broker, rec, alerts, halts };
}

const card = (over: Partial<PlanCardInput> = {}): PlanCardInput => ({
  symbol: 'BTC', venue: 'hyperliquid', side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
  qty: D('0.5'), riskAmount: D('2.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2, ...over,
});
const roles = (d: ReturnType<typeof desk>, id: string) => d.store.orders(id).map((o) => `${o.role}:${o.state}`);

describe('TradeBroker on Hyperliquid (fake exchange)', () => {
  it('IOC entry → position stop confirmed → target → OPEN; the stop triggers on the mark → closed by stop', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    expect(d.store.trade(id)!.state).toBe('open');
    expect(roles(d, id)).toEqual(['en:filled', 'sl:working', 'tp1:working']);
    const en = d.fake.orders.find((o) => o.cloid === cloidOf(d.store.orders(id)[0]!.clientId))!;
    expect([en.tif, en.limitPx]).toEqual(['Ioc', '100.5']); // 0.5% protective price from the mark
    expect(d.fake.position('BTC').toFixed()).toBe('0.5');
    d.clock.advance(3_600_000);
    d.fake.setMark('BTC', '94.5');
    await d.broker.sync(id);
    const t = d.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'stop']);
    expect(d.store.fills(id).map((f) => `${f.role}:${f.qty.toFixed()}`)).toEqual(['en:0.5', 'sl:0.5']);
    expect(d.fake.position('BTC').isZero()).toBe(true);
    expect(d.fake.open()).toHaveLength(0); // the target was cancelled
    expect(d.fake.badSignatures).toBe(0);
  });

  it('the target fills as maker → closed by target; the stop is cancelled on the venue', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    d.fake.setMark('BTC', '110.2');
    await d.broker.sync(id);
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'target']);
    expect(d.fake.open()).toHaveLength(0);
    expect(d.store.fills(id).find((f) => f.role === 'tp1')?.isMaker).toBe(true);
  });

  it('moving the stop modifies it in place: one stop, same cloid, new trigger', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    await d.broker.moveStop(id, D('98'));
    const sls = d.store.orders(id).filter((o) => o.role === 'sl');
    expect([sls.length, sls[0]!.state, sls[0]!.triggerPrice!.toFixed()]).toEqual([1, 'working', '98']);
    expect(d.fake.open().filter((o) => o.isTrigger).map((o) => o.triggerPx)).toEqual(['98']);
    expect(d.fake.actions.map((a) => a.type)).toContain('modify');
  });

  it('a target fills, then the stop closes what is left (positionTpsl: the whole remaining position)', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card({ targetPrices: [D('105'), D('110')] }));
    d.fake.setMark('BTC', '105.2');
    await d.broker.sync(id);
    expect(d.fake.position('BTC').toFixed()).toBe('0.25');
    d.fake.setMark('BTC', '94.5');
    await d.broker.sync(id);
    const t = d.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'stop']);
    expect(d.store.fills(id).map((f) => `${f.role}:${f.qty.toFixed()}`)).toEqual(['en:0.5', 'tp1:0.25', 'sl:0.25']);
    expect(d.fake.position('BTC').isZero()).toBe(true);
  });

  it('a post-only entry that would take is refused; the trade is cancelled and nothing is left on the venue', async () => {
    const d = desk();
    await d.broker.openTrade(card({ entryType: 'limit', entryPrice: D('100.5') })).catch(() => undefined);
    expect((d.store.db.prepare('SELECT state FROM trades').all() as Array<{ state: string }>).map((r) => r.state)).toEqual(['cancelled']);
    expect(d.store.db.prepare('SELECT state, last_error FROM orders').all()).toEqual([{ state: 'rejected', last_error: 'POST_ONLY_WOULD_CROSS' }]);
    expect(d.fake.position('BTC').isZero()).toBe(true);
  });

  it('the entry ack is lost (the venue ran it) → queried by cloid, not resent → OPEN and protected', async () => {
    const d = desk();
    let first = true;
    const orig = d.fake.transport.request.bind(d.fake.transport);
    d.fake.transport.request = async (endpoint, payload) => {
      if (first && endpoint === 'exchange' && (payload as { action: { type: string } }).action.type === 'order') { first = false; d.fake.dropNextAck = true; }
      return orig(endpoint, payload);
    };
    const id = await d.broker.openTrade(card());
    expect(d.store.trade(id)!.state).toBe('open');
    expect(d.fake.orders.filter((o) => o.cloid === cloidOf(d.store.orders(id)[0]!.clientId))).toHaveLength(1);
    expect(d.fake.open().filter((o) => o.isTrigger)).toHaveLength(1);
  });

  it('/panic: closes with a reduce-only IOC, cancels the stop and the target; the venue is flat', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    await d.broker.flattenAll('panic');
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'panic']);
    expect(d.fake.position('BTC').isZero()).toBe(true);
    expect(d.fake.open()).toHaveLength(0);
    const x = d.fake.orders.find((o) => o.cloid === cloidOf(d.store.orders(id).find((r) => r.role === 'x')!.clientId))!;
    expect([x.tif, x.reduceOnly, x.limitPx]).toEqual(['Ioc', true, '98']); // 2% below the mark
  });

  it('a short works the same way (buy stop above, sell entry)', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card({ side: 'short', stopPrice: D('105'), targetPrices: [D('90')] }));
    expect(d.fake.position('BTC').toFixed()).toBe('-0.5');
    const sl = d.fake.open().find((o) => o.isTrigger)!;
    expect([sl.side, sl.triggerPx, sl.limitPx]).toEqual(['B', '105', '115.5']);
    d.fake.setMark('BTC', '105.5');
    await d.broker.sync(id);
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'stop']);
  });

  it('user-stream events drive the sync: the stop triggers with no explicit sync call', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    await new Promise((r) => setTimeout(r, 0));
    d.fake.setMark('BTC', '94');
    for (let i = 0; i < 200 && d.store.trade(id)!.state !== 'closed'; i++) await new Promise((r) => setTimeout(r, 5));
    await d.broker.idle();
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'stop']);
    d.broker.close();
  });
});

describe('Reconciler on Hyperliquid (fake exchange)', () => {
  it('a stop cancelled in the app is replaced on the next pass', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    const sl = d.fake.open().find((o) => o.isTrigger)!;
    sl.status = 'canceled';
    await d.rec.run();
    expect(roles(d, id).filter((x) => x.startsWith('sl'))).toEqual(['sl:cancelled', 'sl:working']);
    expect(d.fake.open().filter((o) => o.isTrigger)).toHaveLength(1);
    expect(d.alerts).toContain('STOP_CANCELLED_OUTSIDE');
  });

  it('a clean account gives a clean pass (no mismatches, no halt)', async () => {
    const d = desk();
    await d.broker.openTrade(card());
    const r = await d.rec.run();
    expect([r.mismatches, d.halts]).toEqual([[], []]);
  });
});

describe('live guard reads (WP-46)', () => {
  it('role() answers userRole on the execution network; agents() lists the account\'s named agents', async () => {
    const { x, fake, agent } = venue();
    expect(await x.role(agent.address)).toEqual({ role: 'agent', data: { user: ACCOUNT.toLowerCase() } });
    expect(await x.role(ACCOUNT)).toEqual({ role: 'user' });
    expect(await x.role(`0x${'9'.repeat(40)}`)).toEqual({ role: 'missing' });
    fake.extraAgents = [{ address: agent.address, name: 'desk', validUntil: RECORDED_AT + 86_400_000 }];
    expect(await x.agents()).toEqual(fake.extraAgents);
    expect(agentWallet(generatePrivateKey()).address).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });

  it('markPrice() reads the mark on the execution network (a testnet desk prices its IOC orders from it)', async () => {
    const { x, fake } = venue();
    fake.setMark('BTC', '101.5');
    expect((await x.markPrice(BTC.id)).toFixed()).toBe('101.5');
    await expect(x.markPrice('hyperliquid:NOPE' as never)).rejects.toThrow(/no mark/);
  });

  it('the capability carries the 10% market-trigger gap the risk engine sizes for', () => {
    expect(hyperliquidCapabilities.stopFillGapPct).toBe(MARKET_TRIGGER_SLIPPAGE_PCT);
  });
});
