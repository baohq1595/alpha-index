import { describe, expect, it } from 'vitest';
import type { JournalTrade } from '../api/types';
import { review, stats } from './journalReview';

const t = (id: string, p: Partial<JournalTrade>): JournalTrade => ({
  id, instrument: 'v:BTCUSDT', side: 'long', source: 'ticket', openedAt: 0, closedAt: 1, qty: 1, entry: 100, exit: 101, riskAmount: 50,
  exitReason: 'stop', netR: 0, grossR: 0, netUsd: 0, feesUsd: 0, slippageUsd: 0, fundingUsd: 0, maeR: 0, mfeR: 0, delayCostR: 0, followedPlan: true, ...p,
});

describe('journal review', () => {
  it('stats: win rate, average win and loss, expectancy', () => {
    const s = stats([t('a', { netR: 2 }), t('b', { netR: -1 }), t('c', { netR: -1 }), t('d', { netR: null })]);
    expect(s).toEqual({ trades: 4, wins: 1, winRate: 1 / 3, avgWinR: 2, avgLossR: -1, expectancyR: 0 });
  });

  it('flags winners given back, near stop-outs, money left, own closes and waiting', () => {
    const ts = [
      t('gave', { netR: -1, grossR: -0.9, mfeR: 1.4, maeR: -1 }),
      t('near', { netR: 1.5, grossR: 1.6, maeR: -0.9, mfeR: 1.6 }),
      t('left', { netR: 0.5, grossR: 0.6, maeR: -0.1, mfeR: 2.1 }),
      t('own', { netR: -0.4, grossR: -0.3, followedPlan: false, exitReason: 'owner', delayCostR: 0.2 }),
    ];
    const f = review(ts);
    expect(f.map((x) => x.title)).toEqual(['Winners given back', 'Winners that nearly stopped out', 'Profit left on the table', 'What costs take', 'Closed by hand', 'Waiting before approving']);
    expect(f[0]!.ids).toEqual(['gave']);
    expect(f[1]!.detail).toMatch(/^1 of 2 winners/);
    expect(f[2]!.ids).toEqual(['left']);
    expect(f[3]!.detail).toMatch(/took −0\.40R \(−0\.10R per trade\), 40% of the result before costs/);
    expect(f[4]!.detail).toMatch(/−0\.40R on average against \+0\.33R/);
    expect(f[4]!.tone).toBe('bad');
  });

  it('costs that flip the sign, and one trade carrying the window', () => {
    const ts = [t('a', { netR: 3, grossR: 3.1 }), t('b', { netR: -0.5, grossR: -0.4 }), t('c', { netR: -0.5, grossR: -0.4 }), t('d', { netR: -0.5, grossR: -0.4 }), t('e', { netR: -0.5, grossR: -0.4 })];
    expect(review(ts).map((x) => x.title)).toEqual(['What costs take', 'One trade carries the result']);
    const flip = [t('a', { netR: -0.1, grossR: 0.2 }), t('b', { netR: -0.1, grossR: 0.2 }), t('c', { netR: -0.1, grossR: 0.2 })];
    expect(review(flip)[0]).toMatchObject({ title: 'Costs turn a profit into a loss', tone: 'bad' });
    expect(review([])).toEqual([]);
  });
});
