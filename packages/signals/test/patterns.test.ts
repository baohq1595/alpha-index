// WP-51: candle patterns reach a family only when its frozen version lists them.
import { describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import { ALL_FAMILIES, evaluateFamily, familyDefinition, validateFamily, type ClosedBars, type SignalFamily } from '../src/index.ts';
import { engineHistory, fullRepo, instOf } from './helpers.ts';

const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });

function probe(patterns?: string[]): { family: SignalFamily; seen: Array<ReturnType<ClosedBars['patterns']>> } {
  const seen: Array<ReturnType<ClosedBars['patterns']>> = [];
  const family: SignalFamily = {
    id: 'probe', version: 'probe@1.0.0', description: 'reads patterns', universe: 'perp_core', timeframes: ['1d'],
    analysisVersion: 'analysis@1.0.0', params: {}, exitTemplate: { stop: { atrMult: 2 }, targets: [] },
    ...(patterns ? { patterns } : {}),
    evaluate: (_s, closed) => {
      seen.push(closed.patterns('1d', 3));
      return null;
    },
  };
  return { family, seen };
}

describe('candle patterns for families (WP-51)', () => {
  const h = engineHistory('ETHUSDT', ['1d']);
  const repo = fullRepo(h);
  const frames = h.frames.slice(-3);
  // the worker's names for the last three bars, as AnalysisService stores them
  const names = [['CDLDOJI', 'CDLSPINNINGTOP'], [], ['CDLENGULFING', 'CDLHIGHWAVE']];
  frames.forEach((f, i) => repo.putFrame(f, f.closeTime, names[i]));
  const t = frames.at(-1)!.closeTime;
  const src = { market: repo, levels: buildLevels, risk };

  it('a family that lists no patterns gets empty lists, even on bars that have patterns', () => {
    const p = probe();
    evaluateFamily(p.family, src, instOf(h), '1d', t, t + 15_000);
    expect(p.seen).toEqual([[{ closeTime: t, patterns: [] }, { closeTime: frames[1]!.closeTime, patterns: [] }, { closeTime: frames[0]!.closeTime, patterns: [] }]]);
  });

  it('a family that lists CDLENGULFING sees only that name, newest bar first, and null where none were stored', () => {
    const p = probe(['CDLENGULFING', 'CDLDOJI']);
    evaluateFamily(p.family, src, instOf(h), '1d', t, t + 15_000);
    expect(p.seen[0]!.map((r) => r.patterns)).toEqual([['CDLENGULFING'], [], ['CDLDOJI']]);
    const earlier = h.frames.at(-4)!.closeTime;
    const q = probe(['CDLDOJI']);
    evaluateFamily(q.family, src, instOf(h), '1d', earlier, earlier + 15_000);
    expect(q.seen[0]![0]).toEqual({ closeTime: earlier, patterns: null });
  });

  it('the list is part of the frozen definition, and is validated', () => {
    expect(familyDefinition(probe(['CDLHAMMER']).family)).toContain('"patterns":["CDLHAMMER"]');
    expect(validateFamily(probe(['hammer']).family)).toEqual(["pattern 'hammer' is not a TA-Lib CDL* name"]);
    expect(validateFamily(probe([]).family)).toEqual(['patterns is empty (omit it to read no patterns)']);
  });

  it('no existing family lists patterns, so every stored definition is unchanged', () => {
    for (const f of ALL_FAMILIES) {
      expect(f.patterns).toBeUndefined();
      expect(familyDefinition(f)).not.toContain('patterns');
    }
  });
});
