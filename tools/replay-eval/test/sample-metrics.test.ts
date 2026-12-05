import { describe, expect, it } from 'vitest';
import { REF_LABELS, type RefLabel } from '../src/labels.ts';
import { callOutcomes, chatScores, gates, guardianScores, judgeScores, suiteScores, verdictValue, type Report } from '../src/metrics.ts';
import type { ReplayItem } from '../src/replay-set.ts';
import { batches, guardianSample } from '../src/sample.ts';

const item = (k: number, kind: string, label: RefLabel, tradeId = `trd_${k}`): ReplayItem => ({
  id: `run:${tradeId}:${k}`, run: 'run', tradeId, familyVersion: null, instrument: 'v1:BTCUSDT', side: 'long', t: k * 1000, mark: '100',
  entry: '100', initialStop: '90', stop: '90', events: [{ kind: kind as ReplayItem['events'][number]['kind'], key: `${k}`, text: '', detail: {} }],
  label, eventR: 0, exitR: 0, peakR: 0,
});

describe('guardianSample', () => {
  const set = [
    ...Array.from({ length: 200 }, (_, k) => item(k, 'funding_flip', k % 10 === 0 ? 'HOLD' : 'TIGHTEN')),
    ...Array.from({ length: 12 }, (_, k) => item(1000 + k, 'invalidation_hit', REF_LABELS[k % 4]!)),
  ];

  it('caps each class, balances labels, is seeded and sorted by time', () => {
    const a = guardianSample(set, { perClass: 20, seed: 1 });
    const flips = a.filter((x) => x.events[0]!.kind === 'funding_flip');
    expect(flips).toHaveLength(20);
    // 20 HOLD items exist: round-robin takes 10 HOLD and 10 TIGHTEN
    expect(flips.filter((x) => x.label === 'HOLD')).toHaveLength(10);
    expect(a.filter((x) => x.events[0]!.kind === 'invalidation_hit')).toHaveLength(12);
    expect(guardianSample(set, { perClass: 20, seed: 1 }).map((x) => x.id)).toEqual(a.map((x) => x.id));
    expect(guardianSample(set, { perClass: 20, seed: 2 }).map((x) => x.id)).not.toEqual(a.map((x) => x.id));
    expect(a.map((x) => x.t)).toEqual([...a.map((x) => x.t)].sort((x, y) => x - y));
  });

  it('batches hold one setup per trade, up to the size', () => {
    const xs = [item(1, 'stop_near', 'HOLD', 'A'), item(2, 'stop_near', 'HOLD', 'B'), item(3, 'stop_near', 'HOLD', 'A'), item(4, 'stop_near', 'HOLD', 'C'), item(5, 'stop_near', 'HOLD', 'D')];
    expect(batches(xs, 3).map((b) => b.map((x) => x.tradeId))).toEqual([['A', 'B'], ['A', 'C', 'D']]);
  });
});

describe('scores and gates', () => {
  it('guardian notes: notes, cites and verdicts over every (item, repeat)', () => {
    const s = guardianScores([
      { itemId: 'a', rep: 0, verdict: 'HOLD', note: { cites: 2 } },
      { itemId: 'a', rep: 1, verdict: 'HOLD', note: { cites: 0 } },
      { itemId: 'b', rep: 0, verdict: 'INVALIDATED', note: null },
    ]);
    expect(s).toEqual({ obs: 3, notes: 2, citeShare: 0.5, verdicts: { HOLD: 2, INVALIDATED: 1 } });
  });

  it('verdict value: following closes at the first INVALIDATED item of a trade, else keeps the exit', () => {
    const at = (tradeId: string, t: number, kind: string, eventR: number, exitR: number) =>
      ({ ...item(t, kind, 'HOLD', tradeId), eventR, exitR });
    const v = verdictValue([
      // A: an invalidation hit at -0.4 R, then a later one at -0.9 R; the trade exited at -1 R
      at('A', 2, 'invalidation_hit', -0.9, -1), at('A', 1, 'invalidation_hit', -0.4, -1), at('A', 0, 'stop_near', -0.2, -1),
      // B: no hit; following equals holding
      at('B', 3, 'stop_near', 0.5, 2),
    ], (it) => (it.events.some((e) => e.kind === 'invalidation_hit') ? 'INVALIDATED' : 'HOLD'));
    expect(v).toMatchObject({ trades: 2, closes: 1 });
    expect(v.followR).toBeCloseTo((-0.4 + 2) / 2);
    expect(v.holdR).toBeCloseTo((-1 + 2) / 2);
    expect(v.deltaR).toBeCloseTo(0.3);
    expect(v.deltaSe).toBeCloseTo(0.3);
  });

  it('judge: a flip is a different most-common answer between the two orders', () => {
    const j = judgeScores([
      { auditId: 'x', order: 'bull_first', rep: 0, stronger: 'bull', lean: 'long' },
      { auditId: 'x', order: 'bull_first', rep: 1, stronger: 'bull', lean: 'long' },
      { auditId: 'x', order: 'bear_first', rep: 0, stronger: 'bear', lean: 'short' },
      { auditId: 'y', order: 'bull_first', rep: 0, stronger: 'neither', lean: 'stand_aside' },
      { auditId: 'y', order: 'bull_first', rep: 1, stronger: 'bull', lean: 'long' },
      { auditId: 'y', order: 'bear_first', rep: 0, stronger: 'neither', lean: 'stand_aside' },
    ]);
    expect(j).toMatchObject({ audits: 2, compared: 2, flips: 1, flipRate: 0.5, seedAgreement: 0.5 });
  });

  it('suites: pass after retry, rule following among checked attempts, numbers not found', () => {
    const s = suiteScores(
      [
        { suite: 'guardian', outcome: 'rule', emitted: 2, bad: 0 },
        { suite: 'guardian', outcome: 'numbers', emitted: 4, bad: 1 },
        { suite: 'guardian', outcome: 'ok', emitted: 4, bad: 0 },
        { suite: 'guardian', outcome: 'schema', emitted: 0, bad: 0 },
      ],
      [{ suite: 'guardian', source: 'llm' }, { suite: 'guardian', source: 'template', reason: 'failed' }],
    );
    expect(s.guardian).toMatchObject({ attempts: 4, ruleFail: 1, numberFail: 1, schemaFail: 1, emitted: 10, bad: 1, runs: 2, passed: 1, passRate: 0.5 });
    expect(s.guardian!.ruleFollow).toBeCloseTo(2 / 3);
    expect(chatScores([{ rep: 0, question: 0, toolCalls: 2, source: 'llm' }, { rep: 0, question: 1, toolCalls: 1, source: 'template' }]).toolCallsPerAnswer).toBe(2);
  });

  const report = (deltaR = 0.01, deltaSe = 0.01): Report => ({
    runId: 'r', setVersion: 'v', models: {}, repeats: 3, spentUsd: 0, stopped: null,
    calls: {},
    suites: { guardian: { attempts: 10, schemaFail: 0, ruleFail: 0, numberFail: 0, emitted: 200, bad: 1, runs: 1000, passed: 996, passRate: 0.996, ruleFollow: 1, badNumberRate: 0.005 } },
    verdictValue: { trades: 100, closes: 10, followR: 0.1, holdR: 0.1 - deltaR, deltaR, deltaSe },
  });

  it('gates: the verdict must not lose R against holding beyond 2 se; absolute gates always apply; relative gates need a baseline', () => {
    const first = gates(report());
    const verdict = (r: Report) => gates(r).find((g) => g.name === 'guardian verdict: R per trade vs holding')!.status;
    expect(verdict(report())).toBe('pass');
    expect(verdict(report(-0.015, 0.01))).toBe('pass');
    expect(verdict(report(-0.03, 0.01))).toBe('fail');
    expect(first.find((g) => g.name === 'numbers not found in the snapshot')!.status).toBe('pass');
    expect(first.find((g) => g.name === 'schema pass after one retry: guardian')!.status).toBe('pass');
    expect(first.find((g) => g.name === 'rule following: guardian')!.status).toBe('baseline');
    expect(gates(report(), report()).find((g) => g.name === 'rule following: guardian')!.status).toBe('pass');
  });

  it('a score with nothing behind it is skipped, not shown as 0%', () => {
    const r = { ...report(), judge: judgeScores([{ auditId: 'x', order: 'bull_first', rep: 0, stronger: 'bull', lean: 'long' }]) };
    expect(gates(r).find((g) => g.name === 'seed agreement: judge')!.status).toBe('skip');
    expect(gates(r).find((g) => g.name === 'judge flips when bull and bear swap')!.status).toBe('skip');
  });

  it('calls by outcome count the answers cut off at the output cap', () => {
    const rows = [
      { feature: 'audit_judge', outcome: 'ok', output_tokens: 160, reasoning_tokens: 900 },
      { feature: 'audit_judge', outcome: 'schema_fail', output_tokens: 107, reasoning_tokens: 2879 },
      { feature: 'audit_judge', outcome: 'schema_fail', output_tokens: 300, reasoning_tokens: 0 },
    ];
    expect(callOutcomes(rows, () => 3000)).toEqual({ audit_judge: { ok: 1, schema_fail: 2, cutOff: 1 } });
  });
});
