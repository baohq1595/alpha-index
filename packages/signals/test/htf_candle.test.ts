import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import { evaluateFamily, htfCandle, registerFamilies, validateFamily, type HistoryStore, type SignalDraft } from '../src/index.ts';
import { engineHistory, fullRepo, instOf, signalRepo } from './helpers.ts';

let h: HistoryStore; // ETH daily, Jan 2021 - Nov 2025, real engine frames and events
const signals = new Map<number, SignalDraft>();
const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });
const close = (d: string) => Date.parse(`${d}T23:59:59.999Z`);

beforeAll(() => {
  h = engineHistory('ETHUSDT', ['1d']);
  const repo = fullRepo(h);
  for (const c of h.candles) {
    const o = evaluateFamily(htfCandle, { market: repo, levels: buildLevels, risk }, instOf(h), '1d', c.closeTime, c.closeTime + 15_000);
    if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
    if (o.kind === 'signal') signals.set(c.closeTime, o.signal.draft);
  }
}, 300_000);

describe('htf_candle@1.0.0', () => {
  it('is a valid frozen definition in research', () => {
    expect(validateFamily(htfCandle)).toEqual([]);
    expect(htfCandle).toMatchObject({ universe: 'perp_core', timeframes: ['1d'], analysisVersion: 'analysis@1.0.0', exitTemplate: { stop: { atrMult: 2 }, atrKey: 'atr20', targets: [], trail: { atrMult: 4 } } });
    const repo = signalRepo();
    expect(registerFamilies(repo, [htfCandle], 1)).toEqual([{ version: 'htf_candle@1.0.0', created: true, nTrials: 1 }]);
    expect(repo.version('htf_candle@1.0.0')?.status).toBe('research');
  });

  it('signals exactly the weekly shapes written out over the raw daily bars', () => {
    // the same rule over the raw bars: weeks Mon-Sun from seven daily bars; the previous week's high/low aggregated too
    const bars = h.candles;
    const want: string[] = [];
    const WEEK = 7 * 86_400_000;
    const MONDAY = 4 * 86_400_000;
    for (let i = 13; i < bars.length; i++) {
      if ((bars[i]!.closeTime + 1 - MONDAY) % WEEK !== 0) continue;
      const wk = bars.slice(i - 6, i + 1);
      const prev = bars.slice(i - 13, i - 6);
      const o = wk[0]!.open.toNumber();
      const c = wk[6]!.close.toNumber();
      const lo = Math.min(...wk.map((b) => b.low.toNumber()));
      const pwh = Math.max(...prev.map((b) => b.high.toNumber()));
      const pwl = Math.min(...prev.map((b) => b.low.toNumber()));
      if (!(c > o)) continue;
      if (c > pwh) want.push(`${bars[i]!.closeTime} htf_1w_power_green`);
      else if (lo < pwl && c > pwl) want.push(`${bars[i]!.closeTime} htf_1w_wick_reversal`);
    }
    const got = [...signals].map(([t, d]) => `${t} ${d.reason}`);
    expect(got).toEqual(want);
    expect(got.length).toBe(89);
    expect(got.filter((x) => x.endsWith('power_green')).length).toBe(73);
    for (const d of signals.values()) expect(d.side).toBe('long');
    // signals only on the daily close that ends a UTC week (Sunday)
    for (const t of signals.keys()) expect(new Date(t).getUTCDay()).toBe(0);
  });

  it('hand-checked: week of 18-24 Jan 2021, power_green', () => {
    // open 1,233.61, close 1,394.24 (green) above the previous week's high 1,296.79 (engine pwh)
    expect(signals.get(close('2021-01-24'))).toMatchObject({ reason: 'htf_1w_power_green', features: { weekOpen: 1233.61, weekHigh: 1444.05, weekLow: 1041.13, weekClose: 1394.24, pwh: 1296.79, pwl: 915.2 } });
  });

  it('hand-checked: week of 18-24 Aug 2025, wick_reversal', () => {
    // traded to 4,060 below the previous week's low 4,164.23 and closed green at 4,778.32, below the previous high 4,794
    expect(signals.get(close('2025-08-24'))).toMatchObject({ reason: 'htf_1w_wick_reversal', features: { weekOpen: 4470.66, weekLow: 4060, weekClose: 4778.32, pwh: 4794, pwl: 4164.23 } });
  });
});
