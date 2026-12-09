import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import { DAY_MS } from '@alpha/core';
import { evaluateFamily, retailLs, retailLsV11, storeHistory, validateFamily, type HistoryStore, type SignalFamily } from '../src/index.ts';
import { engineHistory, instOf, marketRepo, syntheticLongShort, VERSION } from './helpers.ts';

let h: HistoryStore;
/** the run over the whole history, shared by the tests that need it */
let all: Array<{ t: number; side: string; z: number }>;
beforeAll(async () => {
  const base = engineHistory('ETHUSDT', ['1d']);
  h = { ...base, longShort: syntheticLongShort(base.candles) };
  all = await run(h);
}, 120_000);

const yieldToLoop = () => new Promise<void>((r) => setImmediate(r));
const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });

/** every daily close; waits one macrotask every 100 closes so the worker's RPC is never held for long */
async function run(hist: HistoryStore) {
  const repo = marketRepo(instOf(hist));
  storeHistory(repo, hist, VERSION);
  repo.setUniverse('perp_core@binance-usdm', [instOf(hist)], 0);
  const out: Array<{ t: number; side: string; z: number }> = [];
  for (const [k, c] of hist.candles.entries()) {
    if (k % 100 === 99) await yieldToLoop();
    const o = evaluateFamily(retailLsV11 as SignalFamily<unknown>, { market: repo, levels: buildLevels, risk }, instOf(hist), '1d', c.closeTime, c.closeTime + 15_000);
    if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
    if (o.kind === 'signal') out.push({ t: c.closeTime, side: o.signal.side, z: o.signal.draft.features!.globalLsZ90dPrev as number });
  }
  return out;
}

describe('retail_ls@1.1.0', () => {
  it('is a valid frozen definition: 1.0.0\'s exit, both sides, the 3-day proof, 23 design trials', () => {
    expect(validateFamily(retailLsV11)).toEqual([]);
    expect(retailLsV11).toMatchObject({
      id: 'retail_ls', universe: 'perp_core', timeframes: ['1d'], params: { zLongMax: -1, zShortMin: 1, lookback: 3 },
      exitTemplate: retailLs.exitTemplate, analysisVersion: retailLs.analysisVersion, designTrials: 23,
    });
  });

  it('signals exactly the closes beyond the prior 3 days\' extreme after a z-score beyond 1 sd the day before', () => {
    // the rule written out over the raw samples and bars: last sample per hour, mean per UTC day, z over 90 days
    const hourly = new Map<number, number>();
    for (const r of h.longShort!) hourly.set(Math.floor(r.ts / 3_600_000), r.ratio);
    const daily = new Map<number, number[]>();
    for (const [hr, v] of hourly) {
      const d = Math.floor(hr / 24);
      daily.set(d, [...(daily.get(d) ?? []), v]);
    }
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const zOf = (d: number): number | null => {
      const win: number[] = [];
      for (let k = d - 89; k <= d; k++) if (daily.has(k)) win.push(mean(daily.get(k)!));
      if (win.length < 90) return null;
      const m = mean(win);
      const sd = Math.sqrt(win.reduce((s, x) => s + (x - m) ** 2, 0) / 89);
      return (win.at(-1)! - m) / sd;
    };
    const want: string[] = [];
    const bars = h.candles;
    for (let i = 3; i < bars.length; i++) {
      const c = bars[i]!;
      const d = Math.floor(c.closeTime / DAY_MS);
      const z = zOf(d - 1);
      const atr = h.frames.find((f) => f.closeTime === c.closeTime)?.values.atr20;
      if (z === null || !daily.has(d) || typeof atr !== 'number' || atr <= 0) continue;
      const prior = bars.slice(i - 3, i);
      const hi = Math.max(...prior.map((b) => b.high.toNumber()));
      const lo = Math.min(...prior.map((b) => b.low.toNumber()));
      const close = c.close.toNumber();
      if (z <= -1 && close > hi) want.push(`${c.closeTime} long`);
      else if (z >= 1 && close < lo) want.push(`${c.closeTime} short`);
    }
    expect(all.map((x) => `${x.t} ${x.side}`)).toEqual(want);
    expect(all.filter((x) => x.side === 'long').length).toBeGreaterThan(10);
    expect(all.filter((x) => x.side === 'short').length).toBeGreaterThan(10);
    for (const x of all) expect(x.side === 'long' ? x.z <= -1 : x.z >= 1).toBe(true);
  }, 120_000);

  it('needs the day before to have a full 90-day z-score', async () => {
    expect(await run({ ...h, longShort: [] })).toEqual([]);
    const gapDay = Math.floor(all[Math.floor(all.length / 2)]!.t / DAY_MS) - 30;
    const gapped = await run({ ...h, longShort: h.longShort!.filter((r) => Math.floor(r.ts / DAY_MS) !== gapDay) });
    // the z-score of days gapDay .. gapDay+89 is null; the decision day reads the day before, and itself needs a sample
    const blocked = (t: number) => { const d = Math.floor(t / DAY_MS); return d === gapDay || (d - 1 >= gapDay && d - 1 <= gapDay + 89); };
    expect(gapped.some((x) => blocked(x.t))).toBe(false);
    expect(gapped.map((x) => x.t)).toEqual(all.filter((x) => !blocked(x.t)).map((x) => x.t));
  }, 180_000);
});
