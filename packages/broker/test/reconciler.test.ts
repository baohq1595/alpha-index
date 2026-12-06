import { describe, expect, it } from 'vitest';
import {
  D, ManualClock, type Decimal, type Instrument, type InstrumentId, type OrderAck, type OrderIntent, type OrderRole, type PositionState, type VenueEvent, type VenueExecution,
} from '@alpha/core';
import { BrokerStore, PaperExecution, Reconciler, TradeBroker, type PlanCardInput } from '../src/index.ts';
import { book, capabilities, FakeVenueData, instrument, T0, tradingRepo, VENUE } from './helpers.ts';

const inst = instrument();
const ENTRY_BOOK = book(inst.id, [['99.9', '1'], ['99.8', '1']], [['100.1', '0.3'], ['100.2', '1']]);

const card = (over: Partial<PlanCardInput> = {}): PlanCardInput => ({
  symbol: 'BTCUSDT', venue: VENUE, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
  qty: D('0.5'), riskAmount: D('2.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2, ...over,
});

/**
 * The venue side of a `kill -9`: an execution that stops answering at one order. `before`: the process dies after
 * writing the intent and before the venue gets it. `after`: the venue accepts it and the process dies before the ack.
 * The paper venue underneath keeps its state, like a real exchange.
 */
class Crashy implements VenueExecution {
  readonly venue: string;
  readonly capabilities;
  hung!: Promise<void>;
  private hit!: () => void;
  constructor(private readonly paper: PaperExecution, private readonly at?: { role: OrderRole; when: 'before' | 'after' }) {
    this.venue = paper.venue;
    this.capabilities = paper.capabilities;
    this.hung = new Promise((r) => { this.hit = r; });
  }
  prepare(i: Instrument, l: number, m: 'isolated' | 'cross') { return this.paper.prepare(i, l, m); }
  async place(o: OrderIntent): Promise<OrderAck> {
    if (this.at && o.role === this.at.role) {
      if (this.at.when === 'after') await this.paper.place(o);
      this.hit();
      return new Promise<OrderAck>(() => undefined); // the process is gone
    }
    return this.paper.place(o);
  }
  cancel(c: string) { return this.paper.cancel(c); }
  query(c: string) { return this.paper.query(c); }
  positions() { return this.paper.positions(); }
  openOrders() { return this.paper.openOrders(); }
  fills(since: number, i?: InstrumentId) { return this.paper.fills(since, i); }
  userStream(f: (e: VenueEvent) => void) { return this.paper.userStream(f); }
}

function venue() {
  const clock = new ManualClock(T0);
  const repo = tradingRepo();
  const data = new FakeVenueData([inst]);
  data.set(ENTRY_BOOK);
  const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: [inst], fees: repo, clock, books: data });
  return { clock, repo, data, paper };
}

type V = ReturnType<typeof venue>;
function process(v: V, x: VenueExecution) {
  const store = new BrokerStore(v.repo.db);
  const alerts: string[] = [];
  const halts: string[] = [];
  const broker = new TradeBroker({ mode: 'live', execution: x, store, clock: v.clock, instruments: [inst], sleep: async (ms) => v.clock.advance(ms), onAlert: (c) => alerts.push(c) });
  const rec = new Reconciler({
    broker, execution: x, store, clock: v.clock, instrumentOf: (s) => (s === inst.venueSymbol ? inst.id : undefined),
    onHalt: (r, d) => halts.push(`${r}:${String(d.key)}`), onAlert: (c) => alerts.push(c),
  });
  return { store, broker, rec, alerts, halts };
}

/** Every venue position has a working close-position stop on the venue. */
async function protectedOrFlat(paper: PaperExecution): Promise<{ positions: PositionState[]; ok: boolean }> {
  const positions = await paper.positions();
  const open = await paper.openOrders();
  const ok = positions.every((p) => open.some((o) => o.instrument === p.instrument && o.isTrigger && o.state === 'working'));
  return { positions, ok };
}

/** Run a trade until the process "dies" at `role`/`when`, then start a fresh process on the same DB and reconcile. */
async function crashAt(role: OrderRole, when: 'before' | 'after', c: Partial<PlanCardInput> = {}, beforeCrash?: (p1: ReturnType<typeof process>, v: V) => Promise<void>) {
  const v = venue();
  const x1 = new Crashy(v.paper, beforeCrash ? undefined : { role, when });
  const p1 = process(v, x1);
  if (beforeCrash) {
    await beforeCrash(p1, v);
  } else {
    void p1.broker.openTrade(card(c)).catch(() => undefined);
    await x1.hung;
  }
  p1.broker.close();
  const p2 = process(v, new Crashy(v.paper));
  const report = await p2.rec.run();
  return { v, p1, p2, report };
}

describe('Reconciler: kill -9 recovery in every trade state (WP-30)', () => {
  it('entering, the entry never reached the venue → the trade is cancelled, nothing on the venue', async () => {
    const { v, p2 } = await crashAt('en', 'before');
    const [t] = p2.store.closedTrades(0, Number.MAX_SAFE_INTEGER).length ? p2.store.closedTrades(0, Number.MAX_SAFE_INTEGER) : [];
    const all = p2.store.db.prepare('SELECT state FROM trades').all() as Array<{ state: string }>;
    expect(all.map((r) => r.state)).toEqual(['cancelled']);
    expect(t).toBeUndefined();
    expect((await protectedOrFlat(v.paper)).positions).toHaveLength(0);
  });

  it('entering, the entry filled on the venue but the ack was lost → stop placed, targets placed, OPEN', async () => {
    const { v, p2, report } = await crashAt('en', 'after');
    const t = p2.store.activeTrades()[0]!;
    expect(t.state).toBe('open');
    expect((await protectedOrFlat(v.paper)).ok).toBe(true);
    expect(p2.store.orders(t.id).map((o) => `${o.role}:${o.state}`).sort()).toEqual(['en:filled', 'sl:working', 'tp1:working']);
    expect(report.mismatches).toEqual([]);
  });

  it('protecting, the stop never reached the venue → a new stop first (seq 2), then targets, OPEN', async () => {
    const { v, p2, report } = await crashAt('sl', 'before');
    const t = p2.store.activeTrades()[0]!;
    expect(t.state).toBe('open');
    expect((await protectedOrFlat(v.paper)).ok).toBe(true);
    const sl = p2.store.orders(t.id).filter((o) => o.role === 'sl').map((o) => `${o.clientId.slice(-4)}:${o.state}:${o.lastError ?? ''}`);
    expect(sl).toEqual(['sl-1:rejected:NOT_ON_VENUE', 'sl-2:working:']);
    expect(report.actions.map((a) => a.kind)).toEqual(['stop_placed']);
  });

  it('protecting, the stop reached the venue but the ack was lost → the stop is confirmed, targets placed, OPEN', async () => {
    const { v, p2, report } = await crashAt('sl', 'after');
    const t = p2.store.activeTrades()[0]!;
    expect(t.state).toBe('open');
    expect(p2.store.orders(t.id).filter((o) => o.role === 'sl').map((o) => o.state)).toEqual(['working']);
    expect((await protectedOrFlat(v.paper)).ok).toBe(true);
    expect(report.actions).toEqual([]);
  });

  it('protecting, the target was lost → the stop is kept and the target is sent again under its client id', async () => {
    const { v, p2 } = await crashAt('tp1', 'before');
    const t = p2.store.activeTrades()[0]!;
    expect(t.state).toBe('open');
    expect(p2.store.orders(t.id).map((o) => `${o.role}:${o.state}`).sort()).toEqual(['en:filled', 'sl:working', 'tp1:working']);
    expect((await v.paper.openOrders()).filter((o) => o.clientId.endsWith('tp1-1'))).toHaveLength(1);
  });

  it('open → nothing to do; a stop cancelled outside the desk is put back at the same price', async () => {
    const { v, p2, report } = await crashAt('x', 'before', {}, async (p1) => { await p1.broker.openTrade(card()); });
    expect(report.actions).toEqual([]);
    const t = p2.store.activeTrades()[0]!;
    const sl = p2.store.orders(t.id).find((o) => o.role === 'sl')!;
    await v.paper.cancel(sl.clientId); // someone cancels the stop in the exchange app
    await p2.broker.idle(); // the cancel event syncs the trade, which puts a stop back at once
    await p2.rec.run();
    expect(p2.alerts).toContain('STOP_CANCELLED_OUTSIDE');
    expect(p2.store.orders(t.id).filter((o) => o.role === 'sl').map((o) => o.state)).toEqual(['cancelled', 'working']);
    expect(p2.store.trade(t.id)!.state).toBe('open');
    expect((await protectedOrFlat(v.paper)).ok).toBe(true);
  });

  it('exiting, the close filled on the venue but the ack was lost → closed from the real fills', async () => {
    const { v, p2 } = await crashAt('x', 'after', {}, async (p1, vv) => {
      const id = await p1.broker.openTrade(card());
      const x = new Crashy(vv.paper, { role: 'x', when: 'after' });
      const p = process(vv, x);
      p1.broker.close();
      void p.broker.closeTrade(id, 'owner').catch(() => undefined);
      await x.hung;
      p.broker.close();
    });
    const all = p2.store.db.prepare('SELECT state, exit_reason FROM trades').all();
    expect(all).toEqual([{ state: 'closed', exit_reason: 'owner' }]);
    expect((await protectedOrFlat(v.paper)).positions).toHaveLength(0);
  });

  it('exiting, the close never reached the venue → the close is sent again, then closed', async () => {
    const { v, p2 } = await crashAt('x', 'before', {}, async (p1, vv) => {
      const id = await p1.broker.openTrade(card());
      const x = new Crashy(vv.paper, { role: 'x', when: 'before' });
      const p = process(vv, x);
      p1.broker.close();
      void p.broker.closeTrade(id, 'owner').catch(() => undefined);
      await x.hung;
      p.broker.close();
    });
    expect(p2.store.db.prepare('SELECT state, exit_reason FROM trades').all()).toEqual([{ state: 'closed', exit_reason: 'owner' }]);
    expect((await v.paper.positions())).toHaveLength(0);
  });

  it('a position nobody here opened → external trade with a 5% stop from the mark; then a stopped exit closes it', async () => {
    const v = venue();
    // the owner buys in the exchange app: a position with no local trade
    await v.paper.prepare(inst, 2, 'isolated');
    await v.paper.place({ clientId: 'web_manual_1', instrument: inst.id, role: 'en', side: 'buy', type: 'market', qty: D('0.2'), reduceOnly: false, closePosition: false });
    await v.paper.onMarkPrice(inst.id, D('100'));
    const p = process(v, new Crashy(v.paper));
    const r = await p.rec.run();
    expect(r.actions.map((a) => a.kind)).toEqual(['adopted']);
    const t = p.store.activeTrades()[0]!;
    expect(t.state).toBe('open');
    const sl = p.store.orders(t.id).find((o) => o.role === 'sl')!;
    expect(sl.triggerPrice!.toFixed()).toBe('95');
    expect(p.alerts).toContain('EXTERNAL_POSITION');
    expect((await protectedOrFlat(v.paper)).ok).toBe(true);
    expect(r.mismatches).toEqual([]);
    // the stop fires: the external trade closes with exit reason stop
    v.data.set(book(inst.id, [['94.9', '1']], [['95.1', '1']]));
    await v.paper.onMarkPrice(inst.id, D('94.9'));
    await p.broker.idle();
    expect(p.store.trade(t.id)!.state).toBe('closed');
  });

  it('a size that differs from the venue stays a mismatch; after 5 minutes the desk halts once', async () => {
    const v = venue();
    const p = process(v, new Crashy(v.paper));
    const id = await p.broker.openTrade(card());
    // someone adds to the position in the exchange app
    await v.paper.place({ clientId: 'web_manual_2', instrument: inst.id, role: 'en', side: 'buy', type: 'market', qty: D('0.1'), reduceOnly: false, closePosition: false });
    const r1 = await p.rec.run();
    expect(r1.mismatches.map((m) => m.key)).toEqual([`size:${inst.id}`]);
    expect(p.halts).toEqual([]);
    v.clock.advance(299_000);
    await p.rec.run();
    expect(p.halts).toEqual([]);
    v.clock.advance(2_000);
    const r3 = await p.rec.run();
    expect(r3.halted).toBe(true);
    await p.rec.run();
    expect(p.halts).toEqual([`reconcile_mismatch:size:${inst.id}`]);
    expect(p.store.trade(id)!.state).toBe('open');
  });

  it('our order left on the venue after its trade closed is cancelled', async () => {
    const v = venue();
    const p = process(v, new Crashy(v.paper));
    const id = await p.broker.openTrade(card({ targetPrices: [] }));
    await p.broker.closeTrade(id, 'owner');
    expect(p.store.trade(id)!.state).toBe('closed');
    // a stray order of that trade still rests on the venue (e.g. a cancel that never arrived)
    await v.paper.place({ clientId: `${id}-tp1-9`, instrument: inst.id, role: 'tp1', side: 'sell', type: 'limit', qty: D('0.1'), price: D('150'), tif: 'GTC', reduceOnly: false, closePosition: false });
    const r = await p.rec.run();
    expect(r.actions.map((a) => `${a.kind}:${a.detail}`)).toEqual([`orphan_cancelled:${id}-tp1-9`]);
    expect((await v.paper.openOrders()).filter((o) => o.clientId.startsWith(id))).toHaveLength(0);
  });
});

export type { Decimal };
