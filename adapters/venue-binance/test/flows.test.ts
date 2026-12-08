import { describe, expect, it } from 'vitest';
import { D, instrumentId } from '@alpha/core';
import { openDb, TradingRepo } from '@alpha/db';
import { BrokerStore, Reconciler, TradeBroker, type PlanCardInput } from '@alpha/broker';
import { BTC, until, usdm, VENUE } from './usdm-setup.ts';

/**
 * Every bracket flow of the venue-neutral broker on the Binance adapter and the fake exchange (WP-29 "done" here;
 * the same flows run against testnet in `pnpm testnet-suite`).
 */
function desk() {
  const v = usdm();
  const repo = new TradingRepo(openDb(':memory:', 'trading'));
  const store = new BrokerStore(repo.db);
  const v2 = usdm({ clock: v.clock, ex: v.ex, orderInstrument: (cid) => {
    const o = store.orderByClientId(cid);
    const t = o && store.trade(o.tradeId);
    return t ? instrumentId(VENUE, t.symbol) : undefined;
  } });
  const alerts: string[] = [];
  const broker = new TradeBroker({ mode: 'live', execution: v2.x, store, clock: v.clock, instruments: [BTC], sleep: async (ms) => v.clock.advance(ms), pollMs: 100, onAlert: (c) => alerts.push(c) });
  const halts: string[] = [];
  const rec = new Reconciler({ broker, execution: v2.x, store, clock: v.clock, instrumentOf: (s) => (s === 'BTCUSDT' ? BTC.id : undefined), onHalt: (r) => halts.push(r), onAlert: (c) => alerts.push(c) });
  return { ...v, x: v2.x, store, broker, rec, alerts, halts };
}

const card = (over: Partial<PlanCardInput> = {}): PlanCardInput => ({
  symbol: 'BTCUSDT', venue: VENUE, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
  qty: D('0.5'), riskAmount: D('2.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2, ...over,
});

const roles = (d: ReturnType<typeof desk>, id: string) => d.store.orders(id).map((o) => `${o.role}:${o.state}`);

describe('TradeBroker on Binance USDT-M (fake exchange)', () => {
  it('market entry → algo stop confirmed → target → OPEN; the stop triggers → closed by stop, fills from the triggered order', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    expect(d.store.trade(id)!.state).toBe('open');
    expect(roles(d, id)).toEqual(['en:filled', 'sl:working', 'tp1:working']);
    expect(d.ex.openAlgoCount()).toBe(1);
    expect(d.ex.position('BTCUSDT').toFixed()).toBe('0.5');
    d.clock.advance(3_600_000);
    d.ex.setMark('BTCUSDT', '94.5');
    await d.broker.sync(id);
    const t = d.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'stop']);
    expect(d.store.fills(id).map((f) => `${f.role}:${f.qty.toFixed()}`)).toEqual(['en:0.5', 'sl:0.5']);
    expect(d.ex.position('BTCUSDT').isZero()).toBe(true);
    expect((await d.x.openOrders()).length).toBe(0); // the target was cancelled
  });

  it('the target fills → closed by target; the stop is cancelled on the venue', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    d.ex.setMark('BTCUSDT', '110');
    await d.broker.sync(id);
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'target']);
    expect(d.ex.openAlgoCount()).toBe(0);
    expect(d.store.fills(id).find((f) => f.role === 'tp1')?.isMaker).toBe(true);
  });

  it('moving the stop: a new algo order is placed and confirmed, then the old one is cancelled (no modify on algo orders)', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    await d.broker.moveStop(id, D('98'));
    expect(roles(d, id).filter((r) => r.startsWith('sl'))).toEqual(['sl:cancelled', 'sl:working']);
    expect(d.ex.openAlgoCount()).toBe(1);
    expect(d.store.orders(id).filter((o) => o.role === 'sl').at(-1)!.triggerPrice!.toFixed()).toBe('98');
    // both stops are quantity + reduceOnly: Binance refuses a second closePosition stop on a side (-4130)
    const posts = d.ex.calls.filter((c) => c.path === '/fapi/v1/algoOrder' && c.method === 'POST').map((c) => [c.q.get('quantity'), c.q.get('reduceOnly'), c.q.get('closePosition')]);
    expect(posts).toEqual([['0.5', 'true', null], ['0.5', 'true', null]]);
  });

  it('a target fills, then the stop triggers: the reduce-only stop closes only what is left; flat, no reverse position', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card({ targetPrices: [D('105'), D('110')] }));
    d.ex.setMark('BTCUSDT', '105');
    await d.broker.sync(id);
    expect(d.ex.position('BTCUSDT').toFixed()).toBe('0.25');
    d.ex.setMark('BTCUSDT', '94.5');
    await d.broker.sync(id);
    const t = d.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'stop']);
    expect(d.store.fills(id).map((f) => `${f.role}:${f.qty.toFixed()}`)).toEqual(['en:0.5', 'tp1:0.25', 'sl:0.25']);
    expect(d.ex.position('BTCUSDT').isZero()).toBe(true);
  });

  it('a post-only entry that would take is refused; the trade is cancelled and nothing is left on the venue', async () => {
    const d = desk();
    // limit entries go out post-only (GTX); 100.5 is above the mark, so it would take
    const out = await d.broker.openTrade(card({ entryType: 'limit', entryPrice: D('100.5') })).then((id) => ({ id }), (e: Error) => ({ error: e.message }));
    const all = d.store.db.prepare('SELECT state FROM trades').all() as Array<{ state: string }>;
    expect(all.map((r) => r.state)).toEqual(['cancelled']);
    expect(d.store.db.prepare("SELECT state, last_error FROM orders").all()).toEqual([{ state: 'rejected', last_error: 'POST_ONLY_WOULD_CROSS' }]);
    expect(d.ex.position('BTCUSDT').isZero()).toBe(true);
    expect(out).toBeDefined();
  });

  it('the entry ack is lost (network error after the venue ran it) → queried, not resent → OPEN and protected', async () => {
    const d = desk();
    d.ex.faults.push({ method: 'POST', path: '/fapi/v1/order', when: 'after' });
    const id = await d.broker.openTrade(card());
    expect(d.store.trade(id)!.state).toBe('open');
    expect(d.ex.calls.filter((c) => c.method === 'POST' && c.path === '/fapi/v1/order' && c.q.get('newClientOrderId')!.includes('-en-'))).toHaveLength(1);
    expect(d.ex.openAlgoCount()).toBe(1);
  });

  it('the stop ack is lost (503 after the venue ran it) → the algo order is queried by clientAlgoId and confirmed', async () => {
    const d = desk();
    d.ex.faults.push({ method: 'POST', path: '/fapi/v1/algoOrder', when: 'after', kind: '503' });
    const id = await d.broker.openTrade(card());
    expect(d.store.trade(id)!.state).toBe('open');
    expect(d.ex.openAlgoCount()).toBe(1);
    expect(d.alerts).not.toContain('STOP_NOT_CONFIRMED');
  });

  it('/panic: flattenAll closes at market reduce-only, cancels the stop and the target; the venue is flat', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    await d.broker.flattenAll('panic');
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'panic']);
    expect(d.ex.position('BTCUSDT').isZero()).toBe(true);
    expect(d.ex.openAlgoCount()).toBe(0);
    expect((await d.x.openOrders()).length).toBe(0);
  });

  it('a short works the same way (BUY stop above, SELL entry)', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card({ side: 'short', stopPrice: D('105'), targetPrices: [D('90')] }));
    expect(d.ex.position('BTCUSDT').toFixed()).toBe('-0.5');
    d.ex.setMark('BTCUSDT', '105.5');
    await d.broker.sync(id);
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'stop']);
  });

  it('user-stream events drive the sync: the stop triggers with no explicit sync call', async () => {
    const d = desk();
    await until(() => d.ex.sockets.length === 1);
    const id = await d.broker.openTrade(card());
    d.ex.setMark('BTCUSDT', '94');
    await until(() => d.store.trade(id)!.state === 'closed');
    await d.broker.idle();
    expect(d.store.trade(id)!.exitReason).toBe('stop');
    d.broker.close();
  });
});

describe('Reconciler on Binance USDT-M (fake exchange)', () => {
  it('an external position gets a reduce-only algo stop 5% away and is tracked as a trade', async () => {
    const d = desk();
    d.ex.externalPosition('BTCUSDT', '0.2', '100');
    const r = await d.rec.run();
    expect(r.actions.map((a) => a.kind)).toContain('adopted');
    const t = d.store.activeTrades()[0]!;
    expect(t.state).toBe('open');
    const sl = d.store.orders(t.id).find((o) => o.role === 'sl')!;
    expect(sl.triggerPrice!.toFixed()).toBe('95');
    expect(d.ex.openAlgoCount()).toBe(1);
    expect(d.alerts).toContain('EXTERNAL_POSITION');
  });

  it('a stop cancelled in the app is replaced on the next pass', async () => {
    const d = desk();
    const id = await d.broker.openTrade(card());
    const sl = d.store.orders(id).find((o) => o.role === 'sl')!;
    d.ex.cancelOutside(sl.clientId);
    await d.rec.run();
    expect(roles(d, id).filter((x) => x.startsWith('sl'))).toEqual(['sl:cancelled', 'sl:working']);
    expect(d.ex.openAlgoCount()).toBe(1);
    expect(d.alerts).toContain('STOP_CANCELLED_OUTSIDE');
  });

  it('a clean account gives a clean pass (no mismatches, no halt)', async () => {
    const d = desk();
    await d.broker.openTrade(card());
    const r = await d.rec.run();
    expect([r.mismatches, d.halts]).toEqual([[], []]);
  });
});

describe('funding backfill after a user-stream gap (open item 24)', () => {
  const H8 = 8 * 3_600_000;
  const incomeCalls = (d: ReturnType<typeof desk>) => d.ex.calls.filter((c) => c.path === '/fapi/v1/income');

  it('a payment booked while the stream was down is read from /fapi/v1/income on reconnect; one already stored is not doubled', async () => {
    const d = desk();
    await until(() => d.ex.sockets.length === 1);
    await d.broker.idle(); // the startup backfill (no trades yet) has run
    const id = await d.broker.openTrade(card());
    // a settlement while connected: stored from ACCOUNT_UPDATE
    d.clock.advance(H8);
    const first = d.ex.funding('BTCUSDT', '0.0001');
    await until(() => d.store.funding(id).length === 1);
    // network loss: the next settlement happens with no socket open, so its event is lost
    d.clock.advance(H8);
    d.ex.dropSockets();
    const second = d.ex.funding('BTCUSDT', '0.0002');
    expect(d.store.funding(id)).toHaveLength(1);
    const before = incomeCalls(d).length;
    await until(() => d.ex.sockets.length === 1 && d.store.funding(id).length === 2);
    await d.broker.idle();
    expect(d.store.funding(id).map((p) => p.amount.toFixed())).toEqual([first.toFixed(), second.toFixed()]);
    // the reconnect read covers the gap only (from 5 minutes before the drop), funding fees of the trade's symbol
    const reads = incomeCalls(d).slice(before);
    expect(reads).toHaveLength(1);
    expect([reads[0]!.q.get('symbol'), reads[0]!.q.get('incomeType'), Number(reads[0]!.q.get('startTime'))]).toEqual(['BTCUSDT', 'FUNDING_FEE', d.clock.now() - 5 * 60_000]);
    // a rerun over the whole trade stores nothing new
    expect(await d.broker.backfillFunding()).toBe(0);
    expect(d.store.funding(id)).toHaveLength(2);
    const audit = d.store.db.prepare("SELECT detail_json FROM audit_log WHERE action = 'funding.backfill'").all() as Array<{ detail_json: string }>;
    expect(audit.map((a) => JSON.parse(a.detail_json).payments.length)).toEqual([1]);
    // the closed trade's funding total counts both payments
    d.ex.setMark('BTCUSDT', '110');
    await d.broker.sync(id);
    expect(d.store.trade(id)!.fundingTotal!.toFixed()).toBe(first.plus(second).neg().toFixed());
    d.broker.close();
  });

  it('at startup, payments booked while the process was down are stored from the trade\'s open', async () => {
    const d = desk();
    await until(() => d.ex.sockets.length === 1);
    const id = await d.broker.openTrade(card());
    d.broker.close();
    await until(() => d.ex.sockets.length === 0);
    d.clock.advance(H8);
    const a = d.ex.funding('BTCUSDT', '0.0001');
    d.clock.advance(H8);
    const b = d.ex.funding('BTCUSDT', '-0.0003');
    // the restarted process: a new broker on the same store connects for the first time
    const broker = new TradeBroker({ mode: 'live', execution: d.x, store: d.store, clock: d.clock, instruments: [BTC], sleep: async (ms) => d.clock.advance(ms), pollMs: 100 });
    await until(() => d.store.funding(id).length === 2);
    await broker.idle();
    expect(d.store.funding(id).map((p) => p.amount.toFixed())).toEqual([a.toFixed(), b.toFixed()]);
    expect(Number(incomeCalls(d).at(-1)!.q.get('startTime'))).toBe(d.store.trade(id)!.openedAt);
    broker.close();
  });

  it('a payment just outside the trade, another symbol\'s or a zero one is not stored', async () => {
    const d = desk();
    await until(() => d.ex.sockets.length === 1);
    await d.broker.idle();
    const opened = d.clock.now();
    d.ex.income.push({ symbol: 'BTCUSDT', incomeType: 'FUNDING_FEE', income: '-0.5', asset: 'USDT', info: '', time: opened - 1, tranId: 1, tradeId: '' });
    const id = await d.broker.openTrade(card());
    d.clock.advance(H8);
    d.ex.income.push({ symbol: 'ETHUSDT', incomeType: 'FUNDING_FEE', income: '-0.5', asset: 'USDT', info: '', time: d.clock.now(), tranId: 2, tradeId: '' });
    d.ex.income.push({ symbol: 'BTCUSDT', incomeType: 'FUNDING_FEE', income: '0', asset: 'USDT', info: '', time: d.clock.now(), tranId: 3, tradeId: '' });
    expect(await d.broker.backfillFunding()).toBe(0);
    expect(d.store.funding(id)).toHaveLength(0);
    d.broker.close();
  });
});
