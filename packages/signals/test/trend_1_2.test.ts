import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import type { InstrumentId } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { evaluateFamily, storeHistory, trendV11, trendV12, validateFamily, type HistoryStore, type SignalFamily } from '../src/index.ts';
import { analysedHistory, fullRepo, instOf, loadBars, marketRepo, VERSION } from './helpers.ts';

const BARS = loadBars('ETHUSDT', '1d');
const UNIVERSE = 'perp_core@binance-usdm';
let h: HistoryStore;
/** trend@1.1.0 over the whole history: the reference */
let base: Map<number, { side: string; features: Record<string, unknown> }>;
beforeAll(async () => {
  h = await analysedHistory(BARS, ['1d']);
  base = await run(trendV11 as SignalFamily<unknown>, fullRepo(h));
}, 120_000);

const yieldToLoop = () => new Promise<void>((r) => setImmediate(r));
const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });

async function run(f: SignalFamily<unknown>, repo: MarketRepo): Promise<Map<number, { side: string; features: Record<string, unknown> }>> {
  const out = new Map<number, { side: string; features: Record<string, unknown> }>();
  for (const [k, c] of BARS.entries()) {
    if (k % 100 === 99) await yieldToLoop();
    const o = evaluateFamily(f, { market: repo, levels: buildLevels, risk }, instOf(h), '1d', c.closeTime, c.closeTime + 15_000);
    if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
    if (o.kind === 'signal') out.set(c.closeTime, { side: o.signal.side, features: (o.signal.draft.features ?? {}) as Record<string, unknown> });
  }
  return out;
}

/** ETH's history plus `n` other members with a 1d frame at each of `times`, ema200DistAtr +1 for the first `above` */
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

const sides = (m: Map<number, { side: string }>, side: string) => [...m].filter(([, s]) => s.side === side).map(([t]) => t);

describe('trend@1.2.0', () => {
  it('is a valid frozen definition with trend@1.1.0\'s rule, exits and long gate', () => {
    expect(validateFamily(trendV12)).toEqual([]);
    expect(trendV12).toMatchObject({ id: 'trend', universe: 'perp_core', timeframes: ['1d'], exitTemplate: trendV11.exitTemplate, designTrials: 19 });
    expect(trendV12.params).toMatchObject({ maxLongShare: trendV11.params.crowded.maxLongShare, minShortShare: 0.05 });
    expect(trendV12.params.breadth).toEqual({ universe: 'perp_core', tf: '1d', key: 'ema200DistAtr', minMembers: 10 });
  });

  it('signals exactly as trend@1.1.0 when breadth is unknown', async () => {
    const b = await run(trendV12 as SignalFamily<unknown>, fullRepo(h));
    expect([...b].map(([t, s]) => `${t} ${s.side}`)).toEqual([...base].map(([t, s]) => `${t} ${s.side}`));
    expect(b.size).toBeGreaterThan(100);
  });

  it('drops shorts and keeps longs when fewer than 5% of members are above their EMA 200', async () => {
    const times = [...base.keys()];
    // 0 of 12 others above, ETH (no value) not: 0 / 13
    const washed = await run(trendV12 as SignalFamily<unknown>, crowdRepo(times, 12, 0));
    expect(sides(base, 'short').length).toBeGreaterThan(10);
    expect([...washed.keys()]).toEqual(sides(base, 'long'));
    for (const s of washed.values()) expect(s.features.breadth200).toBe(0);
  });

  it('keeps shorts at or above the 5% line, still gates crowded longs, and has no gate with too few members', async () => {
    const times = [...base.keys()];
    // 1 of 13 above = 0.077
    const thinly = await run(trendV12 as SignalFamily<unknown>, crowdRepo(times, 12, 1));
    expect([...thinly.keys()]).toEqual(times);
    // 12 of 13 above: crowded, longs dropped as in 1.1.0
    const crowded = await run(trendV12 as SignalFamily<unknown>, crowdRepo(times, 12, 12));
    expect([...crowded.keys()]).toEqual(sides(base, 'short'));
    // 9 members with a value, none above: below minMembers, no gate
    const thin = await run(trendV12 as SignalFamily<unknown>, crowdRepo(times, 9, 0));
    expect([...thin.keys()]).toEqual(times);
  });
});
