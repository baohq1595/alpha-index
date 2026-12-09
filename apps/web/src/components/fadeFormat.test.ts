import { describe, expect, it } from 'vitest';
import type { OpenTrade, TradeFade } from '../api/types';
import { fadeBadge, tradeTabLabel } from './fadeFormat';

const fade = (status: TradeFade['status'], reasons: string[] = []): TradeFade => ({ status, score: status === 'fading' ? 5 : status === 'weakening' ? 2 : 0, reasons, bestR: 1.2, version: 'fade@1.0.0' });
const trade = (f: TradeFade | null): OpenTrade => ({ id: 'x', instrument: 'binance-usdm:ETHUSDT', side: 'long', state: 'open', qty: 1, entry: 1, mark: 1, stop: 0.9, targets: [], riskAmount: 1, rNow: 0, pnlNow: 0, openedAt: 0, source: 'owner', fade: f });

describe('fade on the web', () => {
  it('no badge when ok or unknown; a red one when fading, with every reason in the tooltip', () => {
    expect(fadeBadge(null)).toBeNull();
    expect(fadeBadge(fade('ok'))).toBeNull();
    const b = fadeBadge(fade('fading', ['Gave back most of the gain: best +1.2R, now +0.1R', '4h trend turned against the trade']))!;
    expect(b.label).toBe('Fading: consider closing');
    expect(b.title).toBe('Fading (5 points, fade@1.0.0)\nGave back most of the gain: best +1.2R, now +0.1R\n4h trend turned against the trade');
    expect(fadeBadge(fade('weakening'))!.label).toBe('Weakening');
  });

  it('the Trade tab counts the fading trades', () => {
    expect(tradeTabLabel([])).toBe('Trade');
    expect(tradeTabLabel([trade(fade('ok')), trade(null)])).toBe('Trade (2 open)');
    expect(tradeTabLabel([trade(fade('fading')), trade(fade('weakening')), trade(fade('fading'))])).toBe('Trade (3 open · 2 fading)');
  });
});
