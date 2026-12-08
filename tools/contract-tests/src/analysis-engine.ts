import { describe, expect, it } from 'vitest';
import { STRUCTURE_KINDS, type AnalysisEngine, type Bar } from '@alpha/core';

export interface AnalysisSuiteOptions {
  make: () => AnalysisEngine | Promise<AnalysisEngine>;
  bars: Bar[]; // recorded closed bars, oldest first
  version: string;
  window: number;
}

/** Shared AnalysisEngine suite: shape, determinism, and that nothing is final after the last bar it was given. */
export function analysisEngineContract(name: string, o: AnalysisSuiteOptions): void {
  describe(`AnalysisEngine contract: ${name}`, () => {
    it('frame describes the last bar; events are known by then', async () => {
      const e = await o.make();
      try {
        const bars = o.bars.slice(-o.window);
        const last = bars.at(-1)!;
        const r = await e.compute({ instrument: last.instrument, tf: last.tf, version: o.version, bars });
        expect(r.frame.closeTime).toBe(last.closeTime);
        expect(r.frame.version).toBe(o.version);
        expect(['up', 'down', 'range', 'unknown']).toContain(r.frame.structure);
        for (const v of Object.values(r.frame.values)) expect(v === null || Number.isFinite(v)).toBe(true);
        for (const ev of r.events) {
          expect(STRUCTURE_KINDS).toContain(ev.kind);
          expect(ev.drawnAt).toBeLessThanOrEqual(ev.finalAt);
          expect(ev.finalAt).toBeLessThanOrEqual(last.closeTime);
          expect(ev.id).toMatch(/^E[0-9a-f]+$/);
        }
      } finally {
        await e.close();
      }
    });

    it('versions and spec are stable JSON (stored once per analysis version)', async () => {
      const e = await o.make();
      try {
        const spec = await e.spec();
        expect(spec).toBeTruthy();
        expect(JSON.parse(JSON.stringify(spec))).toEqual(spec);
        expect(JSON.stringify(await e.spec())).toBe(JSON.stringify(spec));
        for (const v of Object.values(await e.versions())) expect(typeof v).toBe('string');
      } finally {
        await e.close();
      }
    });

    it('the same window gives the same result', async () => {
      const e = await o.make();
      try {
        const bars = o.bars.slice(-o.window);
        const req = { instrument: bars[0]!.instrument, tf: bars[0]!.tf, version: o.version, bars };
        expect(JSON.stringify(await e.compute(req))).toBe(JSON.stringify(await e.compute(req)));
      } finally {
        await e.close();
      }
    });

    it('handles an empty and a short window', async () => {
      const e = await o.make();
      try {
        const b = o.bars.slice(0, 5);
        const r = await e.compute({ instrument: b[0]!.instrument, tf: b[0]!.tf, version: o.version, bars: b });
        expect(r.frame.warm).toBe(false);
        await expect(e.compute({ instrument: b[0]!.instrument, tf: b[0]!.tf, version: o.version, bars: [] })).rejects.toThrow();
      } finally {
        await e.close();
      }
    });

    it('reports library versions', async () => {
      const e = await o.make();
      try {
        expect(Object.keys(await e.versions()).length).toBeGreaterThan(0);
      } finally {
        await e.close();
      }
    });
  });
}
