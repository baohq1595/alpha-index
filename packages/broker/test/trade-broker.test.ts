import { describe, expect, it } from 'vitest';
import { D, ManualClock, toCanonical, type OrderAck, type OrderIntent, type VenueCapabilities } from '@alpha/core';
import { BrokerStore, PaperExecution, TradeBroker, type PaperExecutionOptions, type PlanCardInput } from '../src/index.ts';
import { book, capabilities, FakeVenueData, instrument, T0, tradingRepo, VENUE } from './helpers.ts';

const inst = instrument();
const c = toCanonical;
const ENTRY_BOOK = book(inst.id, [['99.9', '1'], ['99.8', '1']], [['100.1', '0.3'], ['100.2', '1']]);

function card(over: Partial<PlanCardInput> = {}): PlanCardInput {
  return {
    symbol: 'BTCUSDT', venue: VENUE, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
    qty: D('0.5'), riskAmount: D('2.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2, ...over,
  };
}

function setup(o: { caps?: Partial<VenueCapabilities>; Paper?: new (o: PaperExecutionOptions) => PaperExecution } = {}) {
  const clock = new ManualClock(T0);
  const repo = tradingRepo();
  const data = new FakeVenueData([inst]);
  data.set(ENTRY_BOOK);
  const Ctor = o.Paper ?? PaperExecution;
  const paper = new Ctor({ venue: VENUE, capabilities: capabilities(o.caps), instruments: [inst], fees: repo, clock, books: data });
  const store = new BrokerStore(repo.db);
  const alerts: string[] = [];
  const broker = new TradeBroker({
    mode: 'paper', execution: paper, store, clock, instruments: [inst],
    sleep: async (ms) => clock.advance(ms), // no real timers: waiting moves the manual clock
    onAlert: (code) => alerts.push(code),
  });
  return { clock, repo, data, paper, store, broker, alerts };
}

const roles = (store: BrokerStore, id: string) => Object.fromEntries(store.orders(id).map((o) => [o.clientId.slice(o.clientId.indexOf('-') + 1), o.state]));

describe('TradeBroker on paper', () => {
  it('the funding backfill is a no-op on a venue without fundingPayments (paper funding comes from the deriv sync)', async () => {
    const { store, broker } = setup();
    const id = await broker.openTrade(card());
    expect(await broker.backfillFunding()).toBe(0);
    expect(store.funding(id)).toHaveLength(0);
  });

  it('end to end: open → stop working → mark hits stop → closed with exit_reason stop, net PnL and cost terms', async () => {
    const { clock, data, paper, store, broker } = setup();
    const id = await broker.openTrade(card());

    let t = store.trade(id)!;
    expect(t.state).toBe('open');
    expect(roles(store, id)).toEqual({ 'en-1': 'filled', 'sl-1': 'working', 'tp1-1': 'working' });
    const sl = store.orders(id).find((o) => o.role === 'sl')!;
    expect(sl).toMatchObject({ closePosition: true, workingType: 'mark', isTrigger: true });
    expect(c(sl.triggerPrice!)).toBe('95');
    // entry: 0.3 @ 100.1 + 0.2 @ 100.2 = 50.07 → VWAP 100.14
    expect(c(store.fills(id)[0]!.price)).toBe('100.14');

    clock.advance(8 * 3_600_000);
    paper.applyFunding(inst.id, D('0.0001'), D('100')); // long pays 0.5 × 100 × 0.0001 = 0.005
    await broker.idle();
    expect(store.funding(id).map((f) => [f.rate, c(f.amount)])).toEqual([['0.0001', '-0.005']]);

    clock.advance(60_000);
    data.set(book(inst.id, [['94.9', '0.2'], ['94.8', '1']], [['95.1', '1']]));
    await paper.onMarkPrice(inst.id, D('96')); // above the stop: nothing
    await broker.idle();
    expect(store.trade(id)!.state).toBe('open');
    await paper.onMarkPrice(inst.id, D('94.95'));
    await broker.idle();

    t = store.trade(id)!;
    expect(t.state).toBe('closed');
    expect(t.exitReason).toBe('stop');
    expect(t.closedAt).toBe(clock.now());
    // exit: 0.2 @ 94.9 + 0.3 @ 94.8 = 47.42 → VWAP 94.84; mid at trigger (94.9 + 95.1) / 2 = 95
    expect([t.qty, t.avgEntry, t.avgExit].map((v) => c(v!))).toEqual(['0.5', '100.14', '94.84']);
    expect(c(t.feeEntry!)).toBe('0.025035'); // 50.07 × 0.0005
    expect(c(t.feeExit!)).toBe('0.02371'); // 47.42 × 0.0005
    expect(c(t.slipEntry!)).toBe('0.07'); // 50.07 − 100 × 0.5
    expect(c(t.slipExit!)).toBe('0.08'); // 95 × 0.5 − 47.42
    expect(c(t.fundingTotal!)).toBe('0.005');
    expect(c(t.netPnl!)).toBe('-2.703745'); // (47.42 − 50.07) − 0.025035 − 0.02371 − 0.005
    expect(c(t.grossPnl!)).toBe('-2.5'); // (95 − 100) × 0.5
    expect(t.grossR).toBe(-1);
    expect(t.netR).toBeCloseTo(-1.081498, 12);
    expect(roles(store, id)).toEqual({ 'en-1': 'filled', 'sl-1': 'filled', 'tp1-1': 'expired' });
    expect(store.fills(id).find((f) => f.role === 'en')!.midAtDecision?.toString()).toBe('100');
    expect(await paper.positions()).toHaveLength(0);
  });

  it('writes every intent before it is sent', async () => {
    const seen: Array<[string, string | undefined]> = [];
    const ref: { store?: BrokerStore } = {};
    class Spy extends PaperExecution {
      override async place(i: OrderIntent): Promise<OrderAck> {
        seen.push([i.clientId, ref.store?.orderByClientId(i.clientId)?.state]);
        return super.place(i);
      }
    }
    const s = setup({ Paper: Spy });
    ref.store = s.store;
    await s.broker.openTrade(card());
    expect(seen.length).toBe(3);
    for (const [, state] of seen) expect(state).toBe('submitting');
  });

  it('limit entry rests as post-only, protects on the first fill when the book crosses', async () => {
    const { data, paper, store, broker } = setup();
    const id = await broker.openTrade(card({ entryType: 'limit', entryPrice: D('99.5'), midAtDecision: D('100') }));
    expect(store.trade(id)!.state).toBe('entering');
    expect(store.orders(id)[0]).toMatchObject({ type: 'limit', tif: 'GTX', state: 'working' });
    const crossed = book(inst.id, [['99.3', '5']], [['99.4', '5']]);
    data.set(crossed);
    paper.onBook(crossed);
    await broker.idle();
    expect(store.trade(id)!.state).toBe('open');
    const f = store.fills(id)[0]!;
    expect(f.isMaker).toBe(true);
    expect(c(f.price)).toBe('99.5');
    expect(c(f.fee)).toBe('0.00995'); // 49.75 × 0.0002 maker
  });

  it('stop not confirmed within 3 s → emergency reduce-only close', async () => {
    class SilentStops extends PaperExecution {
      override async place(i: OrderIntent): Promise<OrderAck> {
        if (i.role !== 'sl') return super.place(i);
        return { clientId: i.clientId, venueClientId: i.clientId, instrument: i.instrument, state: 'submitting', side: i.side, type: i.type, filledQty: D(0), isTrigger: true, updatedAt: 0 };
      }
    }
    const { clock, store, broker, alerts, paper } = setup({ Paper: SilentStops });
    const id = await broker.openTrade(card());
    const t = store.trade(id)!;
    expect(clock.now() - T0).toBeGreaterThanOrEqual(3000);
    expect(alerts).toContain('STOP_NOT_CONFIRMED');
    expect(t.state).toBe('closed');
    expect(t.exitReason).toBe('emergency');
    const x = store.orders(id).find((o) => o.role === 'x')!;
    expect(x).toMatchObject({ reduceOnly: true, type: 'market', state: 'filled' });
    expect(store.orders(id).some((o) => o.role.startsWith('tp'))).toBe(false); // no targets before a confirmed stop
    expect(await paper.positions()).toHaveLength(0);
  });

  it('entry rejected for insufficient depth → trade cancelled, nothing filled', async () => {
    const { store, broker } = setup();
    const id = await broker.openTrade(card({ qty: D('5') }));
    expect(store.trade(id)!.state).toBe('cancelled');
    expect(store.orders(id)[0]).toMatchObject({ state: 'rejected', lastError: 'INSUFFICIENT_DEPTH' });
  });

  it('moveStop: place-new-then-cancel-old when the venue cannot modify', async () => {
    const { store, broker } = setup();
    const id = await broker.openTrade(card());
    await broker.moveStop(id, D('97'));
    const sls = store.orders(id).filter((o) => o.role === 'sl');
    expect(sls.map((o) => [o.clientId.slice(-4), o.state, c(o.triggerPrice!)])).toEqual([['sl-1', 'cancelled', '95'], ['sl-2', 'working', '97']]);
  });

  it('trade levels live on the trade row: card stop and targets at open, the stop of record after confirmed moves', async () => {
    const { store, broker } = setup();
    const id = await broker.openTrade(card({ targetPrices: [D('110'), D('120')] }));
    const lv = (t = store.trade(id)!) => [c(t.initialStop!), c(t.stopPrice!), t.targetPrices!.map(c)];
    expect(lv()).toEqual(['95', '95', ['110', '120']]);
    await broker.moveStop(id, D('97'));
    expect(lv()).toEqual(['95', '97', ['110', '120']]);
    const m = setup({ caps: { modifyTrigger: true } });
    const id2 = await m.broker.openTrade(card());
    await m.broker.moveStop(id2, D('98'));
    expect(c(m.store.trade(id2)!.stopPrice!)).toBe('98');
  });

  it('a trade row from before trading 0008 (levels NULL) protects from the trade.open audit row', async () => {
    const { data, paper, store, broker } = setup();
    const id = await broker.openTrade(card({ entryType: 'limit', entryPrice: D('99.5'), stopPrice: D('94'), targetPrices: [D('111')], midAtDecision: D('100') }));
    expect(store.trade(id)!.state).toBe('entering');
    store.db.prepare('UPDATE trades SET initial_stop=NULL, stop_price=NULL, target_prices_json=NULL WHERE id=?').run(id);
    expect(store.trade(id)).toMatchObject({ initialStop: null, stopPrice: null, targetPrices: null });
    const crossed = book(inst.id, [['99.3', '5']], [['99.4', '5']]);
    data.set(crossed);
    paper.onBook(crossed);
    await broker.idle();
    expect(store.trade(id)!.state).toBe('open');
    const prices = Object.fromEntries(store.orders(id).map((o) => [o.role, c((o.triggerPrice ?? o.price)!)]));
    expect(prices).toMatchObject({ sl: '94', tp1: '111' });
  });

  it('moveStop: 150 moves keep client ids unique and within 36 characters (a long daily trail)', async () => {
    const { store, broker } = setup();
    const id = await broker.openTrade(card());
    for (let k = 1; k <= 150; k++) await broker.moveStop(id, D(95).plus(D(k).div(100)));
    const sls = store.orders(id).filter((o) => o.role === 'sl');
    expect(sls).toHaveLength(151);
    expect(new Set(sls.map((o) => o.clientId)).size).toBe(151);
    expect(Math.max(...sls.map((o) => o.clientId.length))).toBeLessThanOrEqual(36);
    expect(sls.filter((o) => o.state === 'working').map((o) => c(o.triggerPrice!))).toEqual(['96.5']);
    expect(sls.some((o) => o.clientId.endsWith('-sl-47'))).toBe(true); // seq 151 in base 36
  });

  it('moveStop: modifies in place when capabilities.modifyTrigger', async () => {
    const { store, broker } = setup({ caps: { modifyTrigger: true } });
    const id = await broker.openTrade(card());
    await broker.moveStop(id, D('97'));
    const sls = store.orders(id).filter((o) => o.role === 'sl');
    expect(sls.map((o) => [o.state, c(o.triggerPrice!)])).toEqual([['working', '97']]);
  });

  it('closeTrade: reduce-only market close, leftovers cancelled, exit_reason kept', async () => {
    const { store, broker } = setup();
    const id = await broker.openTrade(card());
    await broker.closeTrade(id, 'owner');
    const t = store.trade(id)!;
    expect(t.state).toBe('closed');
    expect(t.exitReason).toBe('owner');
    expect(roles(store, id)).toEqual({ 'en-1': 'filled', 'sl-1': 'expired', 'tp1-1': 'expired', 'x-1': 'filled' });
    // exit sold 0.5 into bids 99.9 (1): realized (99.9 − 100.14) × 0.5 = −0.12
    expect(c(t.avgExit!)).toBe('99.9');
  });

  it('closeTrade on an unfilled limit entry cancels the trade', async () => {
    const { store, broker } = setup();
    const id = await broker.openTrade(card({ entryType: 'limit', entryPrice: D('99') }));
    await broker.closeTrade(id, 'owner');
    expect(store.trade(id)!.state).toBe('cancelled');
    expect(store.orders(id)[0]!.state).toBe('cancelled');
  });

  it('flattenAll(panic) closes every active trade', async () => {
    const { store, broker } = setup();
    const id = await broker.openTrade(card());
    await broker.flattenAll('panic');
    expect(store.trade(id)).toMatchObject({ state: 'closed', exitReason: 'panic' });
    expect(store.activeTrades(VENUE)).toHaveLength(0);
  });

  it('short trade: stop is a buy, targets reduce-only, target fill closes with exit_reason target', async () => {
    const { data, paper, store, broker } = setup();
    const id = await broker.openTrade(card({ side: 'short', stopPrice: D('105'), targetPrices: [D('95'), D('90')], qty: D('0.4'), riskAmount: D('2'), midAtDecision: D('100') }));
    const ords = store.orders(id);
    expect(ords.find((o) => o.role === 'sl')!.side).toBe('buy');
    expect(ords.filter((o) => o.role.startsWith('tp')).map((o) => [o.role, c(o.qty!), o.reduceOnly])).toEqual([['tp1', '0.2', true], ['tp2', '0.2', true]]);
    const b = book(inst.id, [['89.8', '5']], [['89.9', '5']]);
    data.set(b);
    paper.onBook(b);
    await broker.idle();
    expect(store.trade(id)).toMatchObject({ state: 'closed', exitReason: 'target' });
  });

  it('refuses a card on another venue, a wrong-side stop and a second trade on the same instrument', async () => {
    const { broker } = setup();
    await expect(broker.openTrade(card({ venue: 'v9' }))).rejects.toThrow(/VENUE_MISMATCH/);
    await expect(broker.openTrade(card({ stopPrice: D('101') }))).rejects.toThrow(/STOP_WRONG_SIDE/);
    await broker.openTrade(card());
    await expect(broker.openTrade(card())).rejects.toThrow(/TRADE_ALREADY_OPEN/);
  });

  it('a working stop that dies while the trade is open (expired at trigger) → reduce-only close at once, STOP_DEAD alert', async () => {
    let killed = false;
    class DyingStop extends PaperExecution {
      override async query(clientId: string) {
        const q = await super.query(clientId);
        return q && killed && clientId.includes('-sl-') ? { ...q, state: 'expired' as const, reason: 'ALGO_EXPIRED' } : q;
      }
    }
    const { store, broker, alerts } = setup({ Paper: DyingStop });
    const id = await broker.openTrade(card());
    expect(store.trade(id)!.state).toBe('open');
    killed = true;
    await broker.sync(id);
    await broker.sync(id);
    const t = store.trade(id)!;
    expect(alerts).toContain('STOP_DEAD');
    expect(t.state).toBe('closed');
    expect(t.exitReason).toBe('emergency');
    expect(store.orders(id).some((o) => o.role === 'x' && o.reduceOnly)).toBe(true);
  });
});
