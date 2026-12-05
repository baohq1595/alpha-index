import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import { dow, evaluateFamily, registerFamilies, validateFamily, type HistoryStore, type SignalDraft } from '../src/index.ts';
import { engineHistory, fullRepo, instOf, signalRepo } from './helpers.ts';

let h: HistoryStore; // ETH daily, Jan 2021 - Nov 2025, real engine frames and events
const signals = new Map<number, SignalDraft>();
const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });
const close = (d: string) => Date.parse(`${d}T23:59:59.999Z`);

beforeAll(() => {
  h = engineHistory('ETHUSDT', ['1d']);
  const repo = fullRepo(h);
  for (const c of h.candles) {
    const o = evaluateFamily(dow, { market: repo, levels: buildLevels, risk }, instOf(h), '1d', c.closeTime, c.closeTime + 15_000);
    if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
    if (o.kind === 'signal') signals.set(c.closeTime, o.signal.draft);
  }
}, 120_000);

describe('dow@1.0.0', () => {
  it('is a valid frozen definition in research, with its design trials counted', () => {
    expect(validateFamily(dow)).toEqual([]);
    expect(dow).toMatchObject({ universe: 'perp_core', timeframes: ['1d'], analysisVersion: 'analysis@1.0.0', exitTemplate: { stop: { atrMult: 2.5 }, atrKey: 'atr20', targets: [], trail: { atrMult: 3 } } });
    const repo = signalRepo();
    expect(registerFamilies(repo, [dow], 1)).toEqual([{ version: 'dow@1.0.0', created: true, nTrials: 2 }]);
    expect(repo.version('dow@1.0.0')?.status).toBe('research');
  });

  it('signals each change of the daily structure into intact (long) or bear (short) on the ETH fixture', () => {
    const all = [...signals.values()];
    expect(all.length).toBe(67);
    expect(all.filter((d) => d.side === 'long').length).toBe(46);
    expect(all.filter((d) => d.side === 'short').length).toBe(21);
    expect([...signals.keys()][0]).toBe(close('2021-03-01'));
    // every signal names the state it came from and cites the engine events it rests on
    for (const d of all) {
      expect(d.reason).toMatch(d.side === 'long' ? /^dow_intact_from_(watch|broken|bear)$/ : /^dow_bear_from_(intact|watch|broken)$/);
      expect(d.eventIds?.length).toBeGreaterThan(0);
    }
  });

  it('hand-checked: 17 May 2022, broken → bear (short)', () => {
    // 16 May: structure range after the bos_up through 2,773.17 (8 Apr), close 2,022.89 below the floor 2,875.87 (swing low of 18 Apr) → broken.
    // 17 May: the close breaks that floor as a bos_down, final that day; the frame turns `down` → bear.
    const d = signals.get(close('2022-05-17'))!;
    expect(d).toMatchObject({ side: 'short', reason: 'dow_bear_from_broken', features: { close: 2090, floor: 1775.43 } });
    expect(d.eventIds).toContain('Ec43b65001842'); // the bos_down through 2,875.87
    expect(signals.has(close('2022-05-16'))).toBe(false);
  });

  it('hand-checked: 21 Apr 2021, bear → intact (long)', () => {
    // 20 Apr: structure range after the bos_down through 1,712 (final 29 Mar) → still bear.
    // 21 Apr: choch_up through 1,873.84 final that day, close 2,358.90 above the floor 1,540.22 → intact.
    const d = signals.get(close('2021-04-21'))!;
    expect(d).toMatchObject({ side: 'long', reason: 'dow_intact_from_bear', features: { close: 2358.9, floor: 1540.22, ceiling: 2553 } });
    expect(d.eventIds).toContain('Efa2edf877e0c');
  });
});
