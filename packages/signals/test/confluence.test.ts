import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import { barOpen } from '@alpha/core';
import { confluence, dow, evaluateFamily, htfCandle, registerFamilies, validateFamily, type HistoryStore, type SignalDraft, type SignalFamily } from '../src/index.ts';
import { engineHistory, fullRepo, instOf, signalRepo } from './helpers.ts';

let h: HistoryStore; // ETH daily 2021-Nov 2025 and 4h Mar-Nov 2025, real engine frames and events
const signals = new Map<number, SignalDraft>();
const scores = new Map<number, Record<string, number | null>>(); // every day's components (threshold 0 copy, test only)
const htf = new Set<number>();
const dowSignals = new Map<number, SignalDraft>();
const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });
const close = (d: string) => Date.parse(`${d}T23:59:59.999Z`);
const everyDay = { ...confluence, params: { ...confluence.params, threshold: 0 } } as SignalFamily<unknown>;

beforeAll(() => {
  h = engineHistory('ETHUSDT', ['1d', '4h']);
  const repo = fullRepo(h);
  const src = { market: repo, levels: buildLevels, risk };
  const first4h = h.candles.find((c) => c.tf === '4h')!.closeTime;
  for (const c of h.candles.filter((x) => x.tf === '1d' && x.closeTime >= first4h - 8 * 86_400_000)) {
    const run = (f: SignalFamily<unknown>) => {
      const o = evaluateFamily(f, src, instOf(h), '1d', c.closeTime, c.closeTime + 15_000);
      if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
      return o.kind === 'signal' ? o.signal.draft : null;
    };
    const d = run(confluence as SignalFamily<unknown>);
    if (d) signals.set(c.closeTime, d);
    const all = run(everyDay);
    if (all) scores.set(c.closeTime, all.features!);
    if (run(htfCandle as SignalFamily<unknown>)) htf.add(c.closeTime);
    const ds = run(dow as SignalFamily<unknown>);
    if (ds) dowSignals.set(c.closeTime, ds);
  }
}, 600_000);

describe('confluence@1.0.0', () => {
  it('is a valid frozen definition in research; the weights are part of it and sum to 100', () => {
    expect(validateFamily(confluence)).toEqual([]);
    const w = confluence.params.weights;
    expect(w.dow1dIntact + w.htf1w + w.trend1d + w.structure4h + w.rejection4h + w.momentum1d).toBe(100);
    expect(confluence).toMatchObject({ universe: 'perp_core', timeframes: ['1d'], params: { threshold: 70 }, exitTemplate: { stop: { atrMult: 2 }, atrKey: 'atr20', targets: [], trail: { atrMult: 3 } } });
    const repo = signalRepo();
    expect(registerFamilies(repo, [confluence], 1)).toEqual([{ version: 'confluence@1.0.0', created: true, nTrials: 1 }]);
    expect(repo.version('confluence@1.0.0')?.status).toBe('research');
    expect(JSON.parse(repo.version('confluence@1.0.0')!.definitionJson).params.weights).toEqual(w);
  });

  it('scores only days with a 4h frame of the same close, and signals at 70 or more', () => {
    const first4h = h.candles.find((c) => c.tf === '4h')!.closeTime;
    for (const t of scores.keys()) expect(t).toBeGreaterThanOrEqual(first4h);
    expect(scores.size).toBe(275);
    expect(signals.size).toBe(31);
    for (const [t, d] of signals) {
      const f = d.features!;
      expect(f.score).toBe(f.dow1d! + f.htf1w! + f.trend1d! + f.structure4h! + f.rejection4h! + f.momentum1d!);
      expect(f.score).toBeGreaterThanOrEqual(70);
      expect(scores.get(t)).toEqual(f);
    }
    expect([...scores.values()].filter((f) => f.score! >= 70).length).toBe(31);
  });

  it('its components agree with the families they come from', () => {
    for (const [t, f] of scores) {
      // htf1w: htf_candle signalled on the last week close at or before t
      const weekEnd = new Date(t).getUTCDay() === 0 ? t : barOpen('1w', t) - 1;
      expect(f.htf1w, new Date(t).toISOString()).toBe(htf.has(weekEnd) ? 20 : 0);
    }
    // a dow long (move into intact) means the dow component is 30 that day; a dow short means 0
    for (const [t, d] of dowSignals) if (scores.has(t)) expect(scores.get(t)!.dow1d).toBe(d.side === 'long' ? 30 : 0);
  });

  it('hand-checked: 27 Jul 2025, score 90', () => {
    // Dow intact (30), the week 21-27 Jul closed above the previous week high (20), above a rising EMA 50 (15),
    // 4h structure up (15), the 20:00-24:00 bar rejected a level (10); RSI 81.7 is above the 50-70 band (0)
    const d = signals.get(close('2025-07-27'))!;
    expect(d).toMatchObject({ side: 'long', reason: 'confluence_a_plus', features: { score: 90, dow1d: 30, htf1w: 20, trend1d: 15, structure4h: 15, rejection4h: 10, momentum1d: 0 } });
    expect(d.levelIds).toHaveLength(1);
    expect(htf.has(close('2025-07-27'))).toBe(true);
  });

  it('hand-checked: 19 Aug 2025, score 75 without the 4h structure', () => {
    expect(signals.get(close('2025-08-19'))).toMatchObject({ features: { score: 75, dow1d: 30, htf1w: 20, trend1d: 15, structure4h: 0, rejection4h: 0, momentum1d: 10 } });
  });
});
