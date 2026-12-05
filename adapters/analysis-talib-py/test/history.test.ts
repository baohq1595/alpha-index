// The real-engine history fixtures (tools/ta-fixtures/fixtures/history, written by make_history.ts) that family tests
// read instead of starting the worker: a sample of their frames is recomputed here with the worker, so the files
// cannot drift from analysis@1.0.0.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D, type Bar, type InstrumentId, type Tf } from '@alpha/core';
import { TalibPyEngine } from '../src/index.ts';
import { FIXTURES } from './helpers.ts';

interface HistoryFile {
  version: string; window: number; versions: Record<string, string>; instrument: string; tf: Tf; barsFile: string; keys: string[];
  frames: Array<[number, string, 0 | 1, ...Array<number | null>]>;
  events: Array<[string, string, number, number, string, string | null, string | null]>;
}
interface WireBar { openTime: number; closeTime: number; open: string; high: string; low: string; close: string; volume: string; quoteVolume: string }

const FILES = ['ETHUSDT-1d', 'ETHUSDT-4h'];

describe('history fixtures match the worker', () => {
  let e: TalibPyEngine;
  beforeAll(() => {
    e = new TalibPyEngine();
  });
  afterAll(() => e.close());

  for (const name of FILES) {
    it(`${name}: sampled frames recompute exactly; events were first reported no later than their finalAt`, async () => {
      const h = JSON.parse(readFileSync(`${FIXTURES}history/${name}.json`, 'utf8')) as HistoryFile;
      const fx = JSON.parse(readFileSync(`${FIXTURES}${h.barsFile}`, 'utf8')) as { bars: WireBar[] };
      const bars: Bar[] = fx.bars.map((b) => ({
        instrument: h.instrument as InstrumentId, tf: h.tf, openTime: b.openTime, closeTime: b.closeTime,
        open: D(b.open), high: D(b.high), low: D(b.low), close: D(b.close), volume: D(b.volume), quoteVolume: D(b.quoteVolume),
      }));
      expect(h.versions).toEqual(await e.versions());
      expect(h.frames.length).toBe(bars.length);
      const finalAt = new Map(h.events.map((ev) => [ev[0], ev[3]]));
      const n = bars.length;
      for (const i of [30, Math.floor(n / 3), Math.floor((2 * n) / 3), n - 1]) {
        const r = await e.compute({ instrument: h.instrument as InstrumentId, tf: h.tf, version: h.version, bars: bars.slice(Math.max(0, i - h.window + 1), i + 1) });
        const [closeTime, structure, warm, ...vals] = h.frames[i]!;
        expect(r.frame.closeTime).toBe(closeTime);
        expect(r.frame.structure).toBe(structure);
        expect(r.frame.warm).toBe(warm === 1);
        expect(Object.keys(r.frame.values).sort()).toEqual(h.keys);
        expect(h.keys.map((k) => r.frame.values[k] ?? null)).toEqual(vals);
        for (const ev of r.events) {
          expect(finalAt.has(ev.id), ev.id).toBe(true);
          expect(finalAt.get(ev.id)!).toBeLessThanOrEqual(closeTime);
        }
      }
    }, 60_000);
  }
});
