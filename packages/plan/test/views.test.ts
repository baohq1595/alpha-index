import { describe, expect, it } from 'vitest';
import { D, ManualClock, type InstrumentId } from '@alpha/core';
import type { CardRow } from '@alpha/db';
import { BrokerStore, PaperExecution, TradeBroker } from '@alpha/broker';
import { book, capabilities, FakeVenueData, instrument, T0, tradingRepo, VENUE } from '../../broker/test/helpers.ts';
import { tradeViews } from '../src/index.ts';

async function openLong() {
  const clock = new ManualClock(T0);
  const trading = tradingRepo();
  const inst = instrument();
  const data = new FakeVenueData([inst]);
  data.set(book(inst.id as InstrumentId, [['99.9', '5']], [['100.1', '5']]));
  const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: [inst], fees: trading, clock, books: data });
  const store = new BrokerStore(trading.db);
  const broker = new TradeBroker({ mode: 'paper', execution: paper, store, clock, instruments: [inst], sleep: async (ms) => clock.advance(ms) });
  const id = await broker.openTrade({ symbol: 'BTCUSDT', venue: VENUE, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')], qty: D('0.1'), riskAmount: D('0.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2 });
  return { store, tr: store.trade(id)! };
}

describe('tradeViews (the position and plan lines of a trade)', () => {
  it('a level stop gives the invalidation level, targets on levels, R open from the card stop', async () => {
    const { store, tr } = await openLong();
    const card = { stopRef: 'level:L2abcdef01', stopPrice: '95', targetRefs: ['level:L9abcdef01', 'r:2'], riskPct: 0.5, liqDistPct: -20 } as unknown as CardRow;
    const v = tradeViews(store, tr, card, D('102.55'))!;
    expect(v.stopLevelId).toBe('L2abcdef01');
    expect(v.plan).toEqual({ invalidation: 'close below the stop level', levelId: 'L2abcdef01' });
    expect(v.position).toMatchObject({ id: tr.id, side: 'long', stopLevelId: 'L2abcdef01', targetLevelIds: ['L9abcdef01'], riskPct: 0.5, liqDistPct: -20 });
    expect(v.position.entry.toFixed()).toBe('100.1');
    expect(v.position.rOpen).toBeCloseTo((102.55 - 100.1) / 5.1, 9);
    expect(v.stopPrice!.toFixed()).toBe('95');
  });

  it('no card (an ATR or owner stop): no invalidation level, the stop prints as atr', async () => {
    const { store, tr } = await openLong();
    const v = tradeViews(store, tr, undefined, D('101'))!;
    expect(v.plan).toBeUndefined();
    expect(v.stopLevelId).toBeUndefined();
    expect(v.position.stopLevelId).toBe('atr');
    expect(v.position.rOpen).toBe(0);
  });
});
