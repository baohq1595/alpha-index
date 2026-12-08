import { describe, expect, it } from 'vitest';
import { D, ManualClock } from '@alpha/core';
import { BrokerStore, CLOCK_SKEW_LIMIT_MS, ClockSkewGuard, PaperExecution, TradeBroker, type ClockSkewChange, type PlanCardInput } from '../src/index.ts';
import { book, capabilities, FakeVenueData, instrument, T0, tradingRepo, VENUE } from './helpers.ts';

const inst = instrument();

function guard() {
  const clock = new ManualClock(T0);
  const changes: ClockSkewChange[] = [];
  const g = new ClockSkewGuard({ clock, onChange: (c) => changes.push(c) });
  return { clock, g, changes };
}

describe('ClockSkewGuard (design: no orders with the clock > 500 ms off the venue)', () => {
  it('limit is 500 ms; a venue never watched is not gated', () => {
    const { g } = guard();
    expect(g.limitMs).toBe(CLOCK_SKEW_LIMIT_MS);
    expect(CLOCK_SKEW_LIMIT_MS).toBe(500);
    expect(g.entryBlock('other')).toBeNull();
  });

  it('fails closed at startup: a watched venue is refused until its first measurement, which is not news when good', () => {
    const { g, changes } = guard();
    g.watch(VENUE);
    expect(g.entryBlock(VENUE)).toMatch(/not measured yet/);
    g.record(VENUE, 120, 40);
    expect(g.entryBlock(VENUE)).toBeNull();
    expect(changes).toEqual([]);
    expect(g.state(VENUE)).toMatchObject({ offsetMs: 120, rttMs: 40, measuredAt: T0, blocked: false });
  });

  it('a first measurement over the limit refuses entries and tells the owner (startup refusal)', () => {
    const { g, changes } = guard();
    g.watch(VENUE);
    g.record(VENUE, -900);
    expect(g.entryBlock(VENUE)).toBe(`local clock is 900 ms ahead of ${VENUE} server time (limit 500 ms)`);
    expect(changes.map((c) => [c.blocked, c.offsetMs])).toEqual([[true, -900]]);
  });

  it('refuses above 500 ms, keeps refusing without a new alert, clears when back under (exactly 500 is allowed)', () => {
    const { clock, g, changes } = guard();
    g.record(VENUE, 500); // record watches too
    expect(g.entryBlock(VENUE)).toBeNull();
    clock.advance(600_000);
    g.record(VENUE, 812, 30);
    expect(g.entryBlock(VENUE)).toBe(`local clock is 812 ms behind ${VENUE} server time (limit 500 ms)`);
    clock.advance(60_000);
    g.record(VENUE, 640);
    expect(g.entryBlock(VENUE)).toMatch(/640 ms behind/);
    clock.advance(60_000);
    g.record(VENUE, 35);
    expect(g.entryBlock(VENUE)).toBeNull();
    expect(changes.map((c) => ({ blocked: c.blocked, offsetMs: c.offsetMs, at: c.measuredAt, limitMs: c.limitMs }))).toEqual([
      { blocked: true, offsetMs: 812, at: T0 + 600_000, limitMs: 500 },
      { blocked: false, offsetMs: 35, at: T0 + 720_000, limitMs: 500 },
    ]);
  });

  it('keeps one state per venue', () => {
    const { g } = guard();
    g.record('a', 900);
    g.record('b', 10);
    expect([g.entryBlock('a') !== null, g.entryBlock('b')]).toEqual([true, null]);
    expect(g.states().map((s) => s.venue)).toEqual(['a', 'b']);
  });
});

describe('TradeBroker entry guard: only new entries wait on the clock', () => {
  const card = (over: Partial<PlanCardInput> = {}): PlanCardInput => ({
    symbol: 'BTCUSDT', venue: VENUE, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
    qty: D('0.5'), riskAmount: D('2.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2, ...over,
  });

  function setup() {
    const { clock, g } = guard();
    const repo = tradingRepo();
    const data = new FakeVenueData([inst]);
    data.set(book(inst.id, [['99.9', '1'], ['99.8', '1']], [['100.1', '1'], ['100.2', '1']]));
    const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: [inst], fees: repo, clock, books: data });
    const store = new BrokerStore(repo.db);
    const broker = new TradeBroker({
      mode: 'paper', execution: paper, store, clock, instruments: [inst], sleep: async (ms) => clock.advance(ms),
      entryGuard: () => g.entryBlock(VENUE),
    });
    g.watch(VENUE);
    return { clock, g, store, broker, paper };
  }

  it('refuses an open before the first measurement and while skewed; nothing is written', async () => {
    const { g, store, broker } = setup();
    await expect(broker.openTrade(card())).rejects.toMatchObject({ code: 'ENTRY_REFUSED', message: expect.stringMatching(/not measured yet/) });
    g.record(VENUE, 1_200);
    await expect(broker.openTrade(card())).rejects.toMatchObject({ code: 'ENTRY_REFUSED', message: expect.stringMatching(/1200 ms behind/) });
    expect(store.activeTrades()).toHaveLength(0);
    g.record(VENUE, -80); // back in sync: entries flow again
    const id = await broker.openTrade(card());
    expect(store.trade(id)!.state).toBe('open');
  });

  it('a stop move, a close and /panic\'s flatten all work while entries are refused', async () => {
    const { g, store, broker } = setup();
    g.record(VENUE, 20);
    const a = await broker.openTrade(card());
    g.record(VENUE, 2_000);
    expect(g.entryBlock(VENUE)).not.toBeNull();

    await broker.moveStop(a, D('97'));
    await broker.idle();
    const sl = store.orders(a).filter((o) => o.role === 'sl' && o.state === 'working');
    expect(sl.map((o) => o.triggerPrice!.toString())).toEqual(['97']);

    await broker.closeTrade(a, 'owner');
    await broker.idle();
    expect(store.trade(a)!.state).toBe('closed');

    g.record(VENUE, 0);
    const b = await broker.openTrade(card({ stopPrice: D('94') }));
    g.record(VENUE, -2_000);
    await broker.flattenAll('panic');
    await broker.idle();
    expect(store.trade(b)).toMatchObject({ state: 'closed', exitReason: 'panic' });
    expect(store.activeTrades()).toHaveLength(0);
  });
});
