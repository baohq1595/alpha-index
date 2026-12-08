import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import { DAY_MS } from '@alpha/core';
import { evaluateFamily, retailLs, storeHistory, validateFamily, type HistoryStore, type SignalFamily } from '../src/index.ts';
import { engineHistory, instOf, marketRepo, syntheticLongShort, VERSION } from './helpers.ts';

let h: HistoryStore;
/** the run over the whole history, shared by the tests that need it */
let all: Array<{ t: number; z: number }>;
beforeAll(async () => {
  const base = engineHistory('ETHUSDT', ['1d']);
  h = { ...base, longShort: syntheticLongShort(base.candles) };
  all = await run(h);
}, 120_000);

const yieldToLoop = () => new Promise<void>((r) => setImmediate(r));

const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });

function repoWith(hist: HistoryStore) {
  const repo = marketRepo(instOf(hist));
  storeHistory(repo, hist, VERSION);
  repo.setUniverse('perp_core@binance-usdm', [instOf(hist)], 0);
  return repo;
}

/** every daily close; waits one macrotask every 100 closes so the worker's RPC is never held for long */
async function run(hist: HistoryStore) {
  const repo = repoWith(hist);
  const out: Array<{ t: number; z: number }> = [];
  for (const [k, c] of hist.candles.entries()) {
    if (k % 100 === 99) await yieldToLoop();
    const o = evaluateFamily(retailLs as SignalFamily<unknown>, { market: repo, levels: buildLevels, risk }, instOf(hist), '1d', c.closeTime, c.closeTime + 15_000);
    if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
    if (o.kind === 'signal') {
      expect(o.signal.side).toBe('long');
      out.push({ t: c.closeTime, z: o.signal.draft.features!.globalLsZ90d as number });
    }
  }
  return out;
}

describe('retail_ls@1.0.0', () => {
  it('is a valid frozen definition: daily, long only, 3 ATR(20) stop, no trail, 7-bar hold', () => {
    expect(validateFamily(retailLs)).toEqual([]);
    expect(retailLs).toMatchObject({
      id: 'retail_ls', universe: 'perp_core', timeframes: ['1d'], params: { zMax: -1 },
      exitTemplate: { stop: { atrMult: 3 }, atrKey: 'atr20', targets: [], maxHoldBars: 7 },
    });
    expect(retailLs.exitTemplate.trail).toBeUndefined();
  });

  it('signals exactly the daily closes whose 90-day z-score of the daily mean ratio is <= -1', () => {
    // the rule written out over the raw samples: last sample per hour, mean per UTC day, z over the 90 days to date
    const hourly = new Map<number, number>();
    for (const r of h.longShort!) hourly.set(Math.floor(r.ts / 3_600_000), r.ratio); // samples are one per hour here
    const daily = new Map<number, number[]>();
    for (const [hr, v] of hourly) {
      const d = Math.floor(hr / 24);
      daily.set(d, [...(daily.get(d) ?? []), v]);
    }
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const want: number[] = [];
    for (const c of h.candles) {
      const d = Math.floor(c.closeTime / DAY_MS);
      const win: number[] = [];
      for (let k = d - 89; k <= d; k++) if (daily.has(k)) win.push(mean(daily.get(k)!));
      if (win.length < 90) continue;
      const m = mean(win);
      const sd = Math.sqrt(win.reduce((s, x) => s + (x - m) ** 2, 0) / 89);
      const frame = h.frames.find((f) => f.closeTime === c.closeTime);
      const atr = frame?.values.atr20;
      if (typeof atr === 'number' && atr > 0 && (win.at(-1)! - m) / sd <= -1) want.push(c.closeTime);
    }
    const got = all;
    expect(got.map((x) => x.t)).toEqual(want);
    expect(got.length).toBeGreaterThan(50);
    for (const x of got) expect(x.z).toBeLessThanOrEqual(-1);
  }, 120_000);

  it('needs 90 full days of samples and a sample on the day that closed', async () => {
    expect(await run({ ...h, longShort: [] })).toEqual([]);
    // drop one day in the middle: the 90 days that contain it give no z-score
    const gapDay = Math.floor(all[Math.floor(all.length / 2)]!.t / DAY_MS) - 30;
    const gapped = await run({ ...h, longShort: h.longShort!.filter((r) => Math.floor(r.ts / DAY_MS) !== gapDay) });
    const inGap = (t: number) => { const d = Math.floor(t / DAY_MS); return d >= gapDay && d <= gapDay + 89; };
    expect(gapped.some((x) => inGap(x.t))).toBe(false);
    expect(gapped.map((x) => x.t)).toEqual(all.filter((x) => !inGap(x.t)).map((x) => x.t));
  }, 180_000);
});
