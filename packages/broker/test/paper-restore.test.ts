import { describe, expect, it } from 'vitest';
import { D, ManualClock, toCanonical } from '@alpha/core';
import { BrokerStore, PaperExecution, restorePaper, TradeBroker, type PlanCardInput } from '../src/index.ts';
import { book, capabilities, FakeVenueData, instrument, T0, tradingRepo, VENUE } from './helpers.ts';

const inst = instrument();
const c = toCanonical;
const ENTRY_BOOK = book(inst.id, [['99.9', '1'], ['99.8', '1']], [['100.1', '0.3'], ['100.2', '1']]);
const card = (over: Partial<PlanCardInput> = {}): PlanCardInput => ({
  symbol: 'BTCUSDT', venue: VENUE, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
  qty: D('0.5'), riskAmount: D('2.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2, ...over,
});

/** One desk process: a paper venue and a broker over a trade store that outlives it (the restart keeps the DB). */
function desk(repo = tradingRepo(), clock = new ManualClock(T0)) {
  const data = new FakeVenueData([inst]);
  data.set(ENTRY_BOOK);
  const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: [inst], fees: repo, clock, books: data });
  const store = new BrokerStore(repo.db);
  const broker = new TradeBroker({ mode: 'paper', execution: paper, store, clock, instruments: [inst], sleep: async (ms) => clock.advance(ms) });
  return { repo, clock, data, paper, store, broker };
}

describe('paper restart', () => {
  it('without the restore, a close after a restart is rejected: the new paper venue has no position (the 8 Dec bug)', async () => {
    const a = desk();
    const id = await a.broker.openTrade(card());
    const b = desk(a.repo, a.clock); // restart: same store, empty paper venue
    await expect(b.broker.closeTrade(id, 'owner')).rejects.toThrow(/REDUCE_ONLY_NO_POSITION/);
  });

  it('restores the position and the working stop and target, so the owner can close it', async () => {
    const a = desk();
    const id = await a.broker.openTrade(card());
    const b = desk(a.repo, a.clock);
    const r = await restorePaper({ paper: b.paper, broker: b.broker, store: b.store, venue: VENUE });
    expect(r).toEqual({ trades: 1, positions: 1, orders: 2 });
    const [p] = await b.paper.positions();
    expect([c(p!.qty), c(p!.entryPrice)]).toEqual(['0.5', '100.14']);
    expect((await b.paper.openOrders()).map((o) => o.clientId.split('-').slice(1).join('-')).sort()).toEqual(['sl-1', 'tp1-1']);
    await b.broker.closeTrade(id, 'owner');
    const t = b.store.trade(id)!;
    expect([t.state, t.exitReason, c(t.avgExit!)]).toEqual(['closed', 'owner', '99.9']);
    expect(await b.paper.positions()).toHaveLength(0);
  });

  it('the restored stop still triggers on the mark', async () => {
    const a = desk();
    const id = await a.broker.openTrade(card());
    const b = desk(a.repo, a.clock);
    await restorePaper({ paper: b.paper, broker: b.broker, store: b.store, venue: VENUE });
    b.data.set(book(inst.id, [['94.9', '1']], [['95.1', '1']]));
    await b.paper.onMarkPrice(inst.id, D('94.95'));
    await b.broker.idle();
    expect([b.store.trade(id)!.state, b.store.trade(id)!.exitReason]).toEqual(['closed', 'stop']);
  });

  it('a trade stuck closing (exiting, its close rejected after a restart) is closed by the restore', async () => {
    const a = desk();
    const id = await a.broker.openTrade(card());
    const b = desk(a.repo, a.clock);
    await expect(b.broker.closeTrade(id, 'owner')).rejects.toThrow(/REDUCE_ONLY_NO_POSITION/);
    expect(b.store.trade(id)!.state).toBe('exiting');
    const d = desk(a.repo, a.clock); // the next restart, with the restore
    await restorePaper({ paper: d.paper, broker: d.broker, store: d.store, venue: VENUE });
    expect(d.store.trade(id)!.state).toBe('closed');
  });

  it('a short is restored as a negative position; nothing to restore is a no-op', async () => {
    const a = desk();
    await a.broker.openTrade(card({ side: 'short', stopPrice: D('105'), targetPrices: [D('90')] }));
    const b = desk(a.repo, a.clock);
    await restorePaper({ paper: b.paper, broker: b.broker, store: b.store, venue: VENUE });
    expect(c((await b.paper.positions())[0]!.qty)).toBe('-0.5');
    const e = desk();
    expect(await restorePaper({ paper: e.paper, broker: e.broker, store: e.store, venue: VENUE })).toEqual({ trades: 0, positions: 0, orders: 0 });
  });
});
