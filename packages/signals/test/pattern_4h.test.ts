import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import { D, type Candle, type InstrumentId, type Level } from '@alpha/core';
import { evaluateFamily, levelRejection, pattern4h, registerFamilies, validateFamily, type HistoryStore, type SignalDraft } from '../src/index.ts';
import { engineHistory, fullRepo, instOf, signalRepo } from './helpers.ts';

let h: HistoryStore; // ETH 4h Mar-Nov 2025 with the daily history, real engine frames and events
const signals = new Map<number, SignalDraft>();
const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });
const at = (iso: string) => Date.parse(iso) - 1; // close time of the 4h bar ending at iso

beforeAll(() => {
  h = engineHistory('ETHUSDT', ['1d', '4h']);
  const repo = fullRepo(h);
  for (const c of h.candles.filter((x) => x.tf === '4h')) {
    const o = evaluateFamily(pattern4h, { market: repo, levels: buildLevels, risk }, instOf(h), '4h', c.closeTime, c.closeTime + 15_000);
    if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
    if (o.kind === 'signal') signals.set(c.closeTime, o.signal.draft);
  }
}, 600_000);

const bar = (o: string, hi: string, lo: string, c: string): Candle => ({
  instrument: 'x:AUSDT' as InstrumentId, tf: '4h', openTime: 0, closeTime: 14_399_999, open: D(o), high: D(hi), low: D(lo), close: D(c), volume: D(1), quoteVolume: D(1),
});
const level = (id: string, kind: Level['kind'], price: string, tf: string, touches = 0): Level => ({ id, kind, price: D(price), tf, touches, distPct: 0, distAtr: 0 });

describe('levelRejection (comparisons only)', () => {
  const kinds: Level['kind'][] = ['sup', 'res', 'pdl'];
  it('long: green, opens above the level, trades below, closes above; the most touched level wins', () => {
    const lv = [level('La', 'pdl', '99', '1d'), level('Lb', 'sup', '98', '4h', 3)];
    expect(levelRejection(bar('100', '103', '97', '102'), lv, kinds, ['4h', '1d'])).toMatchObject({ side: 'long', level: { id: 'Lb' } });
  });
  it('short: red, opens below, trades above, closes below', () => {
    expect(levelRejection(bar('100', '104', '95', '96'), [level('Lr', 'res', '103', '1d', 2)], kinds, ['1d'])).toMatchObject({ side: 'short', level: { id: 'Lr' } });
  });
  it('no signal for a bar that opens beyond the level (a break), a doji, or a level of another timeframe or kind', () => {
    expect(levelRejection(bar('97', '103', '96', '102'), [level('L', 'sup', '99', '4h', 2)], kinds, ['4h'])).toBeNull(); // opened below: a break up
    expect(levelRejection(bar('100', '103', '97', '100'), [level('L', 'sup', '99', '4h', 2)], kinds, ['4h'])).toBeNull();
    expect(levelRejection(bar('100', '103', '97', '102'), [level('L', 'sup', '99', '15m', 2)], kinds, ['4h'])).toBeNull();
    expect(levelRejection(bar('100', '103', '97', '102'), [level('L', 'poc', '99', '4h', 2)], kinds, ['4h'])).toBeNull();
  });
});

describe('pattern_4h@1.0.0', () => {
  it('is a valid frozen definition in research', () => {
    expect(validateFamily(pattern4h)).toEqual([]);
    expect(pattern4h).toMatchObject({ universe: 'perp_core', timeframes: ['4h'], analysisVersion: 'analysis@1.0.0', exitTemplate: { stop: { atrMult: 1.5 }, atrKey: 'atr14', targets: [], trail: { atrMult: 2 } } });
    const repo = signalRepo();
    expect(registerFamilies(repo, [pattern4h], 1)).toEqual([{ version: 'pattern_4h@1.0.0', created: true, nTrials: 1 }]);
    expect(repo.version('pattern_4h@1.0.0')?.status).toBe('research');
  });

  it('emits level rejections on the ETH 4h fixture, each citing its level', () => {
    const all = [...signals.values()];
    expect(all.length).toBe(283);
    expect(all.filter((d) => d.side === 'long').length).toBe(98);
    expect([...signals.keys()][0]).toBe(at('2025-03-03T16:00:00Z'));
    for (const d of all) {
      expect(d.levelIds).toHaveLength(1);
      expect(d.reason).toMatch(/^level_rejection_(sup|res|swing_h|swing_l|pdh|pdl|pwh|pwl)_(4h|1d|1w)$/);
      const f = d.features!;
      const lv = f.level!;
      // the bar's body is on the signal's side of the level and its wick crosses it
      if (d.side === 'long') expect(f.open! > lv && f.low! < lv && f.close! > lv && f.close! > f.open!).toBe(true);
      else expect(f.open! < lv && f.high! > lv && f.close! < lv && f.close! < f.open!).toBe(true);
    }
  });

  it('hand-checked: 20 Aug 2025 12:00-16:00, long off the previous week low', () => {
    // previous week's low 4,164.23 (the same pwl htf_candle uses for that week); the bar opened 4,193.48 above it,
    // traded to 4,104.33 and closed green at 4,253.47; the daily Dow state on 19 Aug was not bear
    expect(signals.get(at('2025-08-20T16:00:00Z'))).toMatchObject({
      side: 'long', reason: 'level_rejection_pwl_1w', features: { open: 4193.48, high: 4306.55, low: 4104.33, close: 4253.47, level: 4164.23, touches: 0 },
    });
  });

  it('hand-checked: 3 Nov 2025 00:00-04:00, short off a three-touch 4h resistance', () => {
    expect(signals.get(at('2025-11-03T04:00:00Z'))).toMatchObject({
      side: 'short', reason: 'level_rejection_res_4h', features: { open: 3904.79, high: 3913.34, low: 3726, close: 3734.73, level: 3912.1, touches: 3 },
    });
  });
});
