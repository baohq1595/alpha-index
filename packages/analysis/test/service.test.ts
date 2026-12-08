import { describe, expect, it } from 'vitest';
import { ManualClock, type AnalysisEngine, type AnalysisRequest } from '@alpha/core';
import { AnalysisService, backfillAnalysis } from '../src/index.ts';
import { FakeEngine, loadBars, marketRepo } from './helpers.ts';

const bars = loadBars('BTCUSDT').slice(0, 300);
const inst = bars[0]!.instrument;
const at = (i: number) => bars[i]!.closeTime;

function setup(engine: AnalysisEngine = new FakeEngine(), window = 100) {
  const repo = marketRepo(inst);
  const clock = new ManualClock(at(bars.length - 1) + 10_000);
  repo.insertCandles(bars, clock.now());
  const warns: unknown[] = [];
  const svc = new AnalysisService({ repo, engine, clock, window, logger: { warn: (o) => warns.push(o) } });
  return { repo, clock, svc, warns };
}

describe('AnalysisService.onBarClose', () => {
  it('computes the last L bars up to t, stores the frame, the events and analysis_versions', async () => {
    const { repo, svc } = setup();
    const out = (await svc.onBarClose(inst, '1h', at(150)))!;
    expect(out.bars).toBe(100);
    expect(out.frame.closeTime).toBe(at(150));
    expect(out.frame.values.bars).toBe(100);
    expect(out.added).toBe(out.events.length);
    expect(repo.frameAt(inst, '1h', 'analysis@1.0.0', at(150))!.values).toEqual(out.frame.values);
    expect(repo.analysisVersion('analysis@1.0.0')).toEqual({ spec: { engine: 'fake', swing: 3 }, adapters: { adapter: 'fake', fake: '1' } });
    // t between closes: the last bar closed by t
    const mid = (await svc.onBarClose(inst, '1h', at(150) + 1_000))!;
    expect(mid.frame.closeTime).toBe(at(150));
  });

  it('is append-only: an event keeps the finalAt at which it was first reported', async () => {
    const { repo, svc } = setup();
    await svc.onBarClose(inst, '1h', at(150));
    const first = new Map(repo.eventsAsOf(inst, '1h', 'analysis@1.0.0', at(150), 1000).map((e) => [e.id, e.finalAt]));
    const out = (await svc.onBarClose(inst, '1h', at(151)))!;
    expect(out.added).toBeLessThan(out.events.length);
    for (const e of repo.eventsAsOf(inst, '1h', 'analysis@1.0.0', at(151), 1000)) {
      if (first.has(e.id)) expect(e.finalAt).toBe(first.get(e.id));
    }
    // consumers filter on finalAt: nothing reported at 151 is visible at 150
    expect(repo.eventsAsOf(inst, '1h', 'analysis@1.0.0', at(150), 1000).every((e) => e.finalAt <= at(150))).toBe(true);
  });

  it('returns null before the first bar', async () => {
    const { svc } = setup();
    expect(await svc.onBarClose(inst, '1h', bars[0]!.openTime - 1)).toBeNull();
  });

  it('flags a recomputed bar whose frame differs (determinism check)', async () => {
    let salt = 0;
    const flaky = new FakeEngine();
    const engine: AnalysisEngine = {
      id: 'flaky', versions: () => flaky.versions(), spec: () => flaky.spec(), close: async () => {},
      compute: async (r: AnalysisRequest) => {
        const res = await flaky.compute(r);
        return { ...res, frame: { ...res.frame, values: { ...res.frame.values, salt: salt++ } } };
      },
    };
    const { svc, warns } = setup(engine);
    expect((await svc.onBarClose(inst, '1h', at(150)))!.mismatch).toBe(false);
    expect((await svc.onBarClose(inst, '1h', at(150)))!.mismatch).toBe(true);
    expect(warns).toHaveLength(1);
  });

  it('rejects an engine result that is final after the last bar it was given', async () => {
    const fake = new FakeEngine();
    const engine: AnalysisEngine = {
      id: 'bad', versions: () => fake.versions(), spec: () => fake.spec(), close: async () => {},
      compute: async (r) => {
        const res = await fake.compute(r);
        return { ...res, events: res.events.map((e) => ({ ...e, finalAt: e.finalAt + 3_600_000 })) };
      },
    };
    const { svc } = setup(engine);
    await expect(svc.onBarClose(inst, '1h', at(150))).rejects.toThrow(/timing rule/);
  });

  it('only sees bars ingested by now (point in time)', async () => {
    const repo = marketRepo(inst);
    const clock = new ManualClock(at(120) + 10_000);
    repo.insertCandles(bars.slice(0, 121), clock.now());
    repo.insertCandles(bars.slice(121), at(299) + 10_000); // ingested later
    const svc = new AnalysisService({ repo, engine: new FakeEngine(), clock, window: 100 });
    expect((await svc.onBarClose(inst, '1h', at(200)))!.frame.closeTime).toBe(at(120));
  });
});

describe('backfillAnalysis', () => {
  it('replays history bar by bar through onBarClose', async () => {
    const engine = new FakeEngine();
    const { repo, svc } = setup(engine);
    const seen: number[] = [];
    const r = await backfillAnalysis(svc, repo, inst, '1h', at(100), at(149), (p) => seen.push(p.done));
    expect(r.frames).toBe(50);
    expect(engine.calls).toBe(50);
    expect(seen.at(-1)).toBe(50);
    expect(r.mismatches).toBe(0);
    for (const i of [100, 125, 149]) expect(repo.frameAt(inst, '1h', 'analysis@1.0.0', at(i))!.closeTime).toBe(at(i));
  });
});
