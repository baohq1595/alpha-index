import { describe, expect, it } from 'vitest';
import { D } from '@alpha/core';
import type { TradeRow } from '@alpha/broker';
import { journalFields, pnlWindow } from '../src/journal.ts';

const trade = (o: Partial<TradeRow>): TradeRow => ({
  id: 't', cardId: 'c', familyVersionId: 'trend@1.0.0', symbol: 'BTCUSDT', venue: 'binance-usdm', side: 'long', state: 'closed',
  qty: D(1), avgEntry: D(100), avgExit: D(110), riskAmount: D(10), openedAt: 0, closedAt: 1, exitReason: 'target',
  grossPnl: null, feeEntry: null, feeExit: null, slipEntry: null, slipExit: null, fundingTotal: null, netPnl: null, grossR: null, netR: null,
  delayCostR: null, maeR: null, mfeR: null, followedPlan: null, initialStop: D(90), stopPrice: D(90), targetPrices: [D(110)], ...o,
});
const bar = (high: number, low: number) => ({ high: D(high), low: D(low) });

describe('journalFields (WP-20)', () => {
  it('long: MAE/MFE from bars inside the trade and the fills, in R of risk amount / qty', () => {
    // 1 R = 10 per unit; low 94 → −0.6 R, high 115 → +1.5 R
    const j = journalFields({ trade: trade({}), entries: [{ price: 100, qty: 1, midAtDecision: 100 }], exits: [{ price: 110 }], bars: [bar(104, 94), bar(115, 101)] });
    expect(j).toEqual({ delayCostR: 0, maeR: -0.6, mfeR: 1.5, followedPlan: true });
  });

  it('short: mirrored; a trade that only went its way has MAE 0', () => {
    const j = journalFields({ trade: trade({ side: 'short', exitReason: 'stop' }), entries: [{ price: 100, qty: 2, midAtDecision: 100 }], exits: [{ price: 90 }], bars: [bar(100, 88)] });
    // risk 10 over qty 2 → 1 R = 5 per unit; best 88 → +2.4 R
    expect(j).toEqual({ delayCostR: 0, maeR: 0, mfeR: 2.4, followedPlan: true });
  });

  it('delay cost only for a tapped approval: adverse move from the card price to the mid at the tap', () => {
    const base = { entries: [{ price: 101.2, qty: 1, midAtDecision: 101 }], exits: [{ price: 101 }], bars: [], card: { entryPrice: '100', createdAt: 0 } };
    expect(journalFields({ ...base, trade: trade({}), approval: { decision: 'approve', latencyMs: 30_000 } }).delayCostR).toBe(0.1);
    // the same rise helps a short: a negative cost
    expect(journalFields({ ...base, trade: trade({ side: 'short' }), approval: { decision: 'approve', latencyMs: 30_000 } }).delayCostR).toBe(-0.1);
    expect(journalFields({ ...base, trade: trade({}), approval: { decision: 'auto_paper', latencyMs: 0 } }).delayCostR).toBe(0);
    expect(journalFields({ ...base, trade: trade({}) }).delayCostR).toBe(0);
  });

  it('plan adherence by exit reason', () => {
    const f = (exitReason: TradeRow['exitReason']) => journalFields({ trade: trade({ exitReason }), entries: [{ price: 100, qty: 1, midAtDecision: null }], exits: [], bars: [] }).followedPlan;
    expect(['stop', 'target', 'trail', 'time', 'rule', 'delisting', 'emergency'].map((r) => f(r as TradeRow['exitReason']))).toEqual(Array(7).fill(true));
    expect(['owner', 'panic', 'liquidation', 'adl', 'external'].map((r) => f(r as TradeRow['exitReason']))).toEqual(Array(5).fill(false));
    expect(f(null)).toBeNull();
  });

  it('/pnl window argument', () => {
    expect([pnlWindow(''), pnlWindow('30d'), pnlWindow('30'), pnlWindow('all'), pnlWindow('999d'), pnlWindow('junk')]).toEqual([7, 30, 30, null, 365, 7]);
  });
});
