// No-future test with the real worker: bar-by-bar replay must equal the live path; a leaky wrapper must fail.
// packages/analysis and the db are imported by path: this adapter's package.json lists only core and contract-tests.
import { afterAll, describe, expect, it } from 'vitest';
import type { MarketRepo } from '../../../packages/db/src/index.ts';
import { checkReplayEqualsLive } from '../../../packages/analysis/src/index.ts';
import { LeakyEngine, marketRepo } from '../../../packages/analysis/test/helpers.ts';
import { TalibPyEngine } from '../src/index.ts';
import { loadBars } from './helpers.ts';

const bars = loadBars('BTCUSDT').slice(0, 1100);
const inst = bars[0]!.instrument;
const engine = new TalibPyEngine();
afterAll(() => engine.close());

describe('no-future (analysis-talib-py)', () => {
  it('replaying bar by bar gives the same frames, events and finalAt as the live path', async () => {
    const r = await checkReplayEqualsLive({ openRepo: () => marketRepo(inst), engine, bars, from: 1000, steps: 40 });
    expect(r.diffs).toEqual([]);
    expect(r.liveEvents).toBeGreaterThan(100);
  }, 120_000);

  it('a leaky adapter given bars after t fails the check', async () => {
    let current: MarketRepo | null = null;
    const leaky = new LeakyEngine(engine, () => current!);
    const r = await checkReplayEqualsLive({ openRepo: () => (current = marketRepo(inst)), engine: leaky, bars, from: 1000, steps: 40 });
    expect(r.equal).toBe(false);
    expect(r.diffs.some((d) => d.startsWith('event'))).toBe(true);
  }, 120_000);
});
