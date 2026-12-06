// WP-51: the candle patterns AnalysisService stores for a bar are the worker's, as recorded in the fixtures.
// packages/analysis and the db are imported by path: this adapter's package.json lists only core and contract-tests.
import { afterAll, describe, expect, it } from 'vitest';
import { ManualClock } from '@alpha/core';
import { AnalysisService } from '../../../packages/analysis/src/index.ts';
import { marketRepo } from '../../../packages/analysis/test/helpers.ts';
import { TalibPyEngine } from '../src/index.ts';
import { loadAnalysisFixture, loadBars } from './helpers.ts';

const engine = new TalibPyEngine();
afterAll(() => engine.close());

describe('stored candle patterns (WP-51)', () => {
  it('match the fixture steps for the last full windows, sorted, through AnalysisService', async () => {
    const bars = loadBars('BTCUSDT');
    const inst = bars[0]!.instrument;
    const repo = marketRepo(inst);
    repo.insertCandles(bars, 0);
    const svc = new AnalysisService({ repo, engine, clock: new ManualClock(bars.at(-1)!.closeTime + 1) });
    const steps = loadAnalysisFixture('BTCUSDT').steps.filter((s) => s.kind === 'full' && s.end - s.start === svc.window).slice(-8);
    expect(steps.length).toBeGreaterThan(0);
    let fired = 0;
    for (const s of steps) {
      const out = await svc.onBarClose(inst, '1h', s.closeTime);
      expect(out?.patterns).toEqual(s.patterns);
      const stored = repo.patternsAsOf(inst, '1h', svc.version, s.closeTime, 1)[0]!;
      expect(stored).toEqual({ closeTime: s.closeTime, patterns: [...s.patterns].sort() });
      fired += s.patterns.length;
    }
    expect(fired).toBeGreaterThan(0); // the sample has bars where patterns fire
  }, 120_000);
});
