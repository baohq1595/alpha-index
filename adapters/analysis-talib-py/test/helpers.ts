import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { D, type Bar, type InstrumentId, type Tf } from '@alpha/core';

export const FIXTURES = fileURLToPath(new URL('../../../tools/ta-fixtures/fixtures/', import.meta.url));

interface WireBar { openTime: number; closeTime: number; open: string; high: string; low: string; close: string; volume: string; quoteVolume: string }

export function loadBars(symbol: string): Bar[] {
  const fx = JSON.parse(readFileSync(`${FIXTURES}bars/${symbol}-1h.json`, 'utf8')) as { instrument: string; tf: string; bars: WireBar[] };
  return fx.bars.map((b) => ({
    instrument: fx.instrument as InstrumentId, tf: fx.tf as Tf, openTime: b.openTime, closeTime: b.closeTime,
    open: D(b.open), high: D(b.high), low: D(b.low), close: D(b.close), volume: D(b.volume), quoteVolume: D(b.quoteVolume),
  }));
}

export interface FixtureStep {
  kind: 'warmup' | 'full'; start: number; end: number; closeTime: number;
  frame: { values: Record<string, number | null>; structure: string; warm: boolean; closeTime: number };
  patterns: string[]; eventCount: number; newEvents: Array<{ id: string; kind: string; drawnAt: number; price: string }>;
}
export function loadAnalysisFixture(symbol: string): { versions: Record<string, string>; steps: FixtureStep[] } {
  return JSON.parse(readFileSync(`${FIXTURES}analysis/${symbol}-1h.json`, 'utf8'));
}
