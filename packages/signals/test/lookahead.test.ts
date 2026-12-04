// CI lookahead check (design: t+1 rule): every family's signals must not change when future bars are removed.
import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import type { MarketRepo } from '@alpha/db';
import { ALL_FAMILIES, checkNoLookahead, validateFamily, type HistoryStore } from '../src/index.ts';
import { analysedHistory, breakoutFamily, instOf, leakyFamily, loadBars, marketRepo, VERSION } from './helpers.ts';

// ~62 days of ETH 1h bars; families on 4h and 1d get resampled bars
const BARS = loadBars('ETHUSDT');
let h: HistoryStore;
beforeAll(async () => {
  h = await analysedHistory(BARS.slice(0, 400), ['1h', '4h']);
});

const range = (hist: HistoryStore, skip: number, tail: number) => {
  const base = hist.candles[0]!.tf;
  const closes = hist.candles.filter((c) => c.tf === base).map((c) => c.closeTime);
  return { from: closes[skip]!, to: closes.at(-1 - tail)! };
};

describe('lookahead check', () => {
  it('passes for a family that reads only the snapshot and closed bars', () => {
    const r = checkNoLookahead({ family: breakoutFamily(), openRepo: () => marketRepo(instOf(h)), history: h, ...range(h, 120, 20), levels: buildLevels });
    expect(r.diffs).toEqual([]);
    expect(r.equal).toBe(true);
    expect(r.signals).toBeGreaterThan(3);
  });

  it('fails for a deliberately leaky family that reads the next bar', () => {
    let current: MarketRepo | null = null;
    const openRepo = () => (current = marketRepo(instOf(h)));
    const r = checkNoLookahead({ family: leakyFamily(() => current!), openRepo, history: h, ...range(h, 120, 20) });
    expect(r.equal).toBe(false);
    expect(r.diffs[0]).toMatch(/live none \/ replay signal/);
  });

  it('refuses a history with no bars after the range (the check would prove nothing)', () => {
    const closes = h.candles.filter((c) => c.tf === '1h').map((c) => c.closeTime);
    const lastAll = Math.max(...h.candles.map((c) => c.closeTime));
    expect(() => checkNoLookahead({ family: breakoutFamily(), openRepo: () => marketRepo(instOf(h)), history: h, from: closes[300]!, to: lastAll }))
      .toThrow(/bars after/);
  });
});

describe('every family in ALL_FAMILIES', () => {
  it('has a valid definition pinned to an analysis version', () => {
    for (const f of ALL_FAMILIES) expect(validateFamily(f), f.version).toEqual([]);
  });

  for (const f of ALL_FAMILIES) {
    it(`${f.version} passes the lookahead check`, async () => {
      expect(f.analysisVersion).toBe(VERSION);
      // daily families get five years of daily bars; the rest the 1h recording
      const hist = await analysedHistory(f.timeframes.includes('1d') ? loadBars('ETHUSDT', '1d') : BARS, f.timeframes);
      const r = checkNoLookahead({ family: f, openRepo: () => marketRepo(instOf(hist)), history: hist, ...range(hist, 400, 48), levels: buildLevels });
      expect(r.diffs).toEqual([]);
      expect(r.signals).toBeGreaterThan(10); // the check must see real signals to prove anything
    }, 120_000);
  }
});
