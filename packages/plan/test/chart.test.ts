import { describe, expect, it } from 'vitest';
import { D, type Level } from '@alpha/core';
import type { CardRow } from '@alpha/db';
import { cardChartSpec, levelLabel } from '../src/index.ts';

const level = (kind: string, tf: string, price = '100'): Level => ({ id: `L${kind}${tf}`, kind: kind as Level['kind'], price: D(price), distPct: 0, distAtr: 0, tf, touches: 0 });

describe('card chart spec', () => {
  it('labels levels in plain words with their timeframe, never the code', () => {
    expect(levelLabel(level('res', '4h'))).toBe('Resistance 4h');
    expect(levelLabel(level('swing_l', '1d'))).toBe('Swing low daily');
    expect(levelLabel(level('fvg', '15m'))).toBe('Open gap 15m');
    expect(levelLabel(level('pdh', '1d'))).toBe("Yesterday's high");
    expect(levelLabel(level('pwl', '1w'))).toBe("Last week's low");
    expect(levelLabel(level('val', '1d'))).toBe('Value area bottom');
  });

  it('takes the plan layer from the card and leaves plan-kind levels to it', () => {
    const card = {
      id: 'pln_1', instrument: 'v:XUSDT', side: 'short', familyVersionId: null, entryPrice: '100.5', stopPrice: '103', targetPrices: ['95', '90.25'],
      detail: { tf: '4h' },
    } as unknown as CardRow;
    const spec = cardChartSpec(card, undefined, [], [level('res', '4h', '103.5'), level('stop', '4h', '103')], { width: 640, height: 360 });
    expect(spec.title).toBe('v:XUSDT 4h · SHORT · owner · paper');
    expect(spec.levels).toEqual([{ id: 'Lres4h', kind: 'res', price: D('103.5'), label: 'Resistance 4h' }]);
    expect(spec.plan!.entry!.toFixed()).toBe('100.5');
    expect(spec.plan!.stop!.toFixed()).toBe('103');
    expect(spec.plan!.targets!.map((t) => t.toFixed())).toEqual(['95', '90.25']);
  });
});
