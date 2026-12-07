import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import type { InstrumentId } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { evaluateFamily, storeHistory, trend, trendV11, validateFamily, type HistoryStore, type SignalFamily } from '../src/index.ts';
import { analysedHistory, fullRepo, instOf, loadBars, marketRepo, VERSION } from './helpers.ts';

const BARS = loadBars('ETHUSDT', '1d');
const UNIVERSE = 'perp_core@binance-usdm';
let h: HistoryStore;
beforeAll(async () => {
  h = await analysedHistory(BARS, ['1d']);
});

const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });

function run(f: SignalFamily<unknown>, repo: MarketRepo): Map<number, { side: string; features: Record<string, unknown> }> {
  const out = new Map<number, { side: string; features: Record<string, unknown> }>();
  for (const c of BARS) {
    const o = evaluateFamily(f, { market: repo, levels: buildLevels, risk }, instOf(h), '1d', c.closeTime, c.closeTime + 15_000);
    if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
    if (o.kind === 'signal') out.set(c.closeTime, { side: o.signal.side, features: (o.signal.draft.features ?? {}) as Record<string, unknown> });
  }
  return out;
}

/**
 * ETH's history plus `n` other perp_core members whose only data is a 1d frame at each of `times`, with
 * ema200DistAtr = +1 for the first `above` of them and -1 for the rest.
 */
function crowdRepo(times: number[], n: number, above: number): MarketRepo {
  const eth = instOf(h);
  const others = Array.from({ length: n }, (_, i) => `binance-usdm:X${i}USDT` as InstrumentId);
  const repo = marketRepo(eth, ...others);
  storeHistory(repo, h, VERSION);
  repo.setUniverse(UNIVERSE, [eth, ...others], 0);
  for (const t of times) {
    others.forEach((m, i) => repo.putFrame({ instrument: m, tf: '1d', closeTime: t, version: VERSION, values: { ema200DistAtr: i < above ? 1 : -1 }, structure: 'range', warm: true }, t + 10_000));
  }
  return repo;
}

describe('trend@1.1.0', () => {
  it('is a valid frozen definition with the same rule and exits as trend@1.0.0', () => {
    expect(validateFamily(trendV11)).toEqual([]);
    expect(trendV11).toMatchObject({ id: 'trend', universe: 'perp_core', timeframes: ['1d'], exitTemplate: trend.exitTemplate });
    expect(trendV11.params.crowded).toEqual({ universe: 'perp_core', tf: '1d', key: 'ema200DistAtr', maxLongShare: 0.6, minMembers: 10 });
  });

  it('signals exactly as trend@1.0.0 when breadth is unknown (fewer than 10 members with a value)', () => {
    const repo = fullRepo(h);
    const a = run(trend as SignalFamily<unknown>, repo);
    const b = run(trendV11 as SignalFamily<unknown>, repo);
    expect([...b].map(([t, s]) => `${t} ${s.side}`)).toEqual([...a].map(([t, s]) => `${t} ${s.side}`));
    expect(b.size).toBeGreaterThan(100);
    for (const s of b.values()) expect(s.features.breadth200).toBeNull();
  });

  it('drops longs and keeps shorts when more than 60% of members are above their EMA 200', () => {
    const base = run(trend as SignalFamily<unknown>, fullRepo(h));
    const times = [...base.keys()];
    const crowded = run(trendV11 as SignalFamily<unknown>, crowdRepo(times, 12, 12));
    const longs = [...base].filter(([, s]) => s.side === 'long').map(([t]) => t);
    const shorts = [...base].filter(([, s]) => s.side === 'short').map(([t]) => t);
    expect(longs.length).toBeGreaterThan(10);
    expect(shorts.length).toBeGreaterThan(10);
    expect([...crowded.keys()]).toEqual(shorts);
    // ETH's own frame has no ema200DistAtr: it counts as a member that is not above (12 of 13)
    for (const s of crowded.values()) expect(s.features.breadth200).toBeCloseTo(12 / 13, 10);
  });

  it('keeps longs at or below the 60% line and when too few members have a value', () => {
    const base = run(trend as SignalFamily<unknown>, fullRepo(h));
    const times = [...base.keys()];
    const keys = (m: Map<number, unknown>) => [...m.keys()];
    // 7 of 12 others above, ETH not: 7 / 13 = 0.54
    const mixed = run(trendV11 as SignalFamily<unknown>, crowdRepo(times, 12, 7));
    expect(keys(mixed)).toEqual(times);
    expect([...mixed.values()][0]!.features.breadth200).toBeCloseTo(7 / 13, 10);
    // 9 members with a value, all above: below minMembers, no gate
    const thin = run(trendV11 as SignalFamily<unknown>, crowdRepo(times, 9, 9));
    expect(keys(thin)).toEqual(times);
    for (const s of thin.values()) expect(s.features.breadth200).toBeNull();
  });
});
