import { describe, expect, it } from 'vitest';
import type { MarketRepo } from '@alpha/db';
import { checkReplayEqualsLive } from '../src/index.ts';
import { FakeEngine, LeakyEngine, loadBars, marketRepo } from './helpers.ts';

const bars = loadBars('ETHUSDT').slice(0, 260);
const inst = bars[0]!.instrument;

describe('no-future check (replay bar by bar = live)', () => {
  it('passes for a causal engine', async () => {
    const r = await checkReplayEqualsLive({ openRepo: () => marketRepo(inst), engine: new FakeEngine(), bars, from: 150, steps: 80, window: 100 });
    expect(r.diffs).toEqual([]);
    expect(r.equal).toBe(true);
    expect(r.liveEvents).toBeGreaterThan(10);
  });

  it('fails for a leaky engine that reads bars after t', async () => {
    let current: MarketRepo | null = null;
    const openRepo = () => (current = marketRepo(inst));
    const leaky = new LeakyEngine(new FakeEngine(), () => current!);
    const r = await checkReplayEqualsLive({ openRepo, engine: leaky, bars, from: 150, steps: 80, window: 100 });
    expect(r.equal).toBe(false);
    expect(r.diffs.some((d) => d.startsWith('event'))).toBe(true);
  });
});
