import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import { evaluateFamily, trend, validateFamily, type HistoryStore } from '../src/index.ts';
import { analysedHistory, fullRepo, instOf, loadBars } from './helpers.ts';

const BARS = loadBars('ETHUSDT', '1d'); // Jan 2021 - Nov 2025
let h: HistoryStore;
beforeAll(async () => {
  h = await analysedHistory(BARS, ['1d']);
});

const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });

describe('trend@1.0.0', () => {
  it('is a valid frozen definition on daily perp_core bars', () => {
    expect(validateFamily(trend)).toEqual([]);
    expect(trend).toMatchObject({ universe: 'perp_core', timeframes: ['1d'], exitTemplate: { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [], trail: { atrMult: 3 } } });
  });

  it('signals exactly the closes beyond the previous 50-day high or low', () => {
    const repo = fullRepo(h);
    const got: string[] = [];
    for (const c of BARS) {
      const o = evaluateFamily(trend, { market: repo, levels: buildLevels, risk }, instOf(h), '1d', c.closeTime, c.closeTime + 15_000);
      if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
      if (o.kind === 'signal') got.push(`${c.closeTime} ${o.signal.side}`);
    }
    // the same rule written out over the raw bars: prior 50 bars' max high / min low (the bar itself excluded)
    const want: string[] = [];
    for (let i = 50; i < BARS.length; i++) {
      const prior = BARS.slice(i - 50, i);
      const close = BARS[i]!.close.toNumber();
      if (close > Math.max(...prior.map((b) => b.high.toNumber()))) want.push(`${BARS[i]!.closeTime} long`);
      else if (close < Math.min(...prior.map((b) => b.low.toNumber()))) want.push(`${BARS[i]!.closeTime} short`);
    }
    expect(got).toEqual(want);
    expect(got.length).toBeGreaterThan(100);
    expect(got[0]).toBe(`${Date.UTC(2021, 3, 2, 23, 59, 59, 999)} long`); // ETH through 2,048 on 2 Apr 2021
  });
});
