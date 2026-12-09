import { describe, expect, it } from 'vitest';
import type { OpenTrade, TradeThesis } from '../api/types';
import { thesisChip, thesisLines, tradeTabLabel } from './thesisFormat';

const th = (x: Partial<TradeThesis> = {}): TradeThesis => ({
  version: 'thesis@1.0.0', template: 'setup:event', setup: 'event', tf: '1h', because: 'News run on ACT', origin: 0.05,
  working: { minMfeR: 1, byBars: 24, byTime: Date.UTC(2026, 11, 10, 8), reachedAt: null }, status: 'open', action: 'hold', tightenTo: null, reasons: [],
  checks: [
    { id: 'origin_lost', severity: 'hard', mode: 'alert', rule: '1h close below 0.05 (the low of the 6 1h bars before entry)', fired: false, firstAt: null, text: null },
    { id: 'gave_back', severity: 'hard', mode: 'alert', rule: 'gives back 60% of a +1R gain', fired: true, firstAt: Date.UTC(2026, 11, 9, 6), text: 'best +1.4R, closed at +0.3R' },
    { id: 'swing_broken', severity: 'soft', mode: 'shadow', rule: '1h close below the last swing low', fired: true, firstAt: 1, text: '1h closed at 0.051, below the swing low 0.052' },
  ],
  bestR: 1.4, nowR: 0.3, barsHeld: 9, ...x,
});
const trade = (t: TradeThesis | null): OpenTrade => ({ id: 'x', instrument: 'binance-usdm:ACTUSDT', side: 'long', state: 'open', qty: 1, entry: 1, mark: 1, stop: 0.9, targets: [], riskAmount: 1, rNow: 0, pnlNow: 0, openedAt: 0, source: 'owner', thesis: t });

describe('the trade hypothesis on the web', () => {
  it('one chip per status; tighten names the price', () => {
    expect(thesisChip(null)).toBeNull();
    expect(thesisChip(th())!.label).toBe('On plan');
    expect(thesisChip(th({ status: 'working' }))!.label).toBe('Working');
    expect(thesisChip(th({ status: 'at_risk', tightenTo: 0.0523 }))!.label).toBe('At risk: tighten to 0.0523');
    expect(thesisChip(th({ status: 'invalidated' }))!.label).toBe('Hypothesis broken: close');
  });

  it('lines: the rules still standing, what fired, and shadow checks apart', () => {
    const l = thesisLines(th());
    expect(l.setup).toBe('event run · 1h');
    expect(l.working).toMatch(/^Working if \+1\.0R by .+ \(best so far \+1\.4R\)$/);
    expect(l.wrong).toEqual(['1h close below 0.05 (the low of the 6 1h bars before entry)']);
    expect(l.fired[0]).toMatch(/^best \+1\.4R, closed at \+0\.3R \(/);
    expect(l.recorded).toEqual(['1h closed at 0.051, below the swing low 0.052']);
  });

  it('the Trade tab counts the trades to close', () => {
    expect(tradeTabLabel([])).toBe('Trade');
    expect(tradeTabLabel([trade(th()), trade(null)])).toBe('Trade (2 open)');
    expect(tradeTabLabel([trade(th({ status: 'invalidated' })), trade(th({ status: 'at_risk' }))])).toBe('Trade (2 open · 1 to close)');
  });
});
