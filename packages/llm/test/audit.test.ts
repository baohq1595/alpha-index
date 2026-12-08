import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { D, DAY_MS, ManualClock, createLogger, parseModelMap, type Level, type LlmProvider, type LlmRequest, type LlmResponse, type OutboundMessage, type StructureEvent } from '@alpha/core';
import { AuditRepo, LlmRepo, TradingRepo, openDb } from '@alpha/db';
import type { Snapshot } from '@alpha/snapshot';
import { argueSpec, createLlm, runAudit, type AuditIn } from '../src/index.ts';

const DAY0 = Date.UTC(2026, 11, 5);
const RAW = JSON.parse(readFileSync(join(import.meta.dirname, '../../../config/llm.models.json'), 'utf8'));
const res = (v: unknown, over: Partial<LlmResponse> = {}): LlmResponse => ({ text: typeof v === 'string' ? v : JSON.stringify(v), toolCalls: [], finish: 'stop', usage: { input: 900, cachedInput: 0, output: 150, reasoning: 0 }, raw: {}, ...over });

// hash ids print as short refs: L2a1b2c3d4e → L2a1b2c, E9c8b7a6d5c4b → E9c8b7a
const lvl = (id: string, kind: string, price: string) => ({ id, kind, price: D(price), distPct: 0, distAtr: 0, tf: '1h', touches: 2 }) as unknown as Level;
const ev = (id: string, kind: string, price: string) => ({ id, instrument: 'v1:XYZUSDT', tf: '15m', kind, drawnAt: 0, finalAt: 0, price: D(price) }) as unknown as StructureEvent;
const snap = {
  instrument: 'v1:XYZUSDT', pxRef: D('100'), tickSize: D('0.1'),
  levels: { items: [lvl('L2a1b2c3d4e', 'sup', '98.1'), lvl('L1f0e0d0c0b', 'res', '102.4')] },
  structure: { recent: [ev('E9c8b7a6d5c4b', 'sweep_low', '98.1')] },
} as unknown as Snapshot;
const VIEW = [
  '## SNAPSHOT v1:XYZUSDT perp | render_v=7',
  'px_ref=100 ; all prices below are % from px_ref',
  '4h,+5.2,66,up | 1d,-3.1,49,down',
  'levels: L2a1b2c sup -1.90% (1h) | L1f0e0d res +2.40% (4h,3 touches)',
  'structure: E9c8b7a sweep_low 15m -1.90% (1 bar ago)',
].join('\n');
const input: AuditIn = { id: 'aud_1', symbol: 'v1:XYZUSDT', snapshot: snap, view: VIEW };

const BULL = { stance: 'bull', points: [{ claim: 'The 4h is up 5.2% with structure up.', cites: [] }, { claim: 'A low was swept at -1.90% and reclaimed.', cites: ['E9c8b7a', 'L2a1b2c'] }], invalidation: { ref: 'L2a1b2c', condition: '1h close below support' } };
const BEAR = { stance: 'bear', points: [{ claim: 'The 1d is down 3.1% and resistance sits at +2.40%.', cites: ['L1f0e0d'] }], invalidation: { ref: 'L1f0e0d', condition: '4h close above resistance' } };
const JUDGE = { lean: 'long', confidence: 'medium', stronger: 'bull', summary: 'The reclaimed sweep at E9c8b7a holds above support; the 1d trend is the risk.', cites: ['E9c8b7a', 'L2a1b2c'] };

let trading: TradingRepo;
let llmRepo: LlmRepo;
let audits: AuditRepo;
beforeEach(() => {
  const db = openDb(':memory:', 'trading');
  trading = new TradingRepo(db);
  trading.seedDefaults(DAY0);
  llmRepo = new LlmRepo(db);
  audits = new AuditRepo(db);
});

/** A provider that answers by role (BULL, BEAR, else the judge) and records each request. */
function setup(answers: { bull: LlmResponse[]; bear: LlmResponse[]; judge: LlmResponse[] }, o: { dailyCalls?: number; providers?: boolean } = {}) {
  const calls: LlmRequest[] = [];
  const p: LlmProvider = {
    id: 'gemini', supports: { tools: false, jsonSchema: 'native', images: false, explicitCache: false, reasoningControl: true },
    async call(req) {
      calls.push(req);
      const last = String(req.messages.at(-1)!.content);
      return (last.includes('ROLE: BULL') ? answers.bull : last.includes('ROLE: BEAR') ? answers.bear : answers.judge).shift()!;
    },
  };
  const raw = structuredClone(RAW);
  if (o.dailyCalls !== undefined) raw.budgets.audits.dailyCalls = o.dailyCalls;
  const llm = createLlm({
    map: parseModelMap(raw, 2), providers: o.providers === false ? new Map() : new Map([['gemini', p]]), repo: llmRepo,
    price: (pr, m, t) => trading.llmPrice(pr, m, t), clock: new ManualClock(DAY0 + 60_000), log: createLogger({ level: 'fatal' }), globalDailyCapUsd: 2, timeoutMs: 1000,
  });
  return { llm, calls };
}

describe('audit parse', () => {
  const parse = (v: unknown) => argueSpec('bull').parse(res(v), input);
  it('a grounded argument passes', () => {
    expect(parse(BULL)).toMatchObject({ ok: true });
  });
  it('the wrong stance, an unknown ref or a computed number fails with a reason the retry can use', () => {
    expect(parse({ ...BULL, stance: 'bear' })).toMatchObject({ ok: false, outcome: 'schema_fail', error: 'stance must be "bull"' });
    expect(parse({ ...BULL, invalidation: { ref: 'L9999', condition: 'x' } })).toMatchObject({ ok: false, outcome: 'schema_fail', error: expect.stringMatching(/L9999 is not a ref/) });
    expect(parse({ ...BULL, points: [{ claim: 'Up 8.3% across 1d and 4h.', cites: [] }] })).toMatchObject({ ok: false, outcome: 'number_mismatch' });
  });
  it('a cited level allows its price', () => {
    expect(parse({ ...BULL, points: [{ claim: 'Support holds at 98.1.', cites: ['L2a1b2c'] }] })).toMatchObject({ ok: true });
    expect(parse({ ...BULL, points: [{ claim: 'Support holds at 98.1.', cites: [] }] })).toMatchObject({ ok: false, outcome: 'number_mismatch' });
  });
});

describe('runAudit', () => {
  it('bull and bear, then a judge on another model; stored with full ids, prices rendered by code', async () => {
    const { llm, calls } = setup({ bull: [res(BULL)], bear: [res(BEAR)], judge: [res(JUDGE)] });
    const sent: OutboundMessage[] = [];
    const r = await runAudit({ llm, repo: audits, input, hash: 'h1', now: DAY0 + 60_000, notify: async (m) => void sent.push(m) });
    expect(r.row.status).toBe('ok');
    const models = calls.map((c) => c.model);
    expect(models.slice(0, 2)).toEqual([RAW.features.audit_argue.primary.split(':')[1], RAW.features.audit_argue.primary.split(':')[1]]);
    expect(models[2]).toBe(RAW.features.audit_judge.primary.split(':')[1]);
    expect(models[2]).not.toBe(models[0]);
    // the judge reads the same view and both arguments
    expect(String(calls[2]!.messages[0]!.content)).toContain(`${VIEW}\n\nBULL: {"stance":"bull"`);
    const stored = audits.get('aud_1')!;
    expect(stored).toMatchObject({ symbol: 'v1:XYZUSDT', status: 'ok', snapshotHash: 'h1', renderVersion: 11 });
    expect((stored.bull as typeof BULL).points[1]!.cites).toEqual(['E9c8b7a6d5c4b', 'L2a1b2c3d4e']);
    expect((stored.judge as typeof JUDGE).cites).toEqual(['E9c8b7a6d5c4b', 'L2a1b2c3d4e']);
    expect([stored.bullCallId, stored.bearCallId, stored.judgeCallId].every((id) => /^llm_/.test(id ?? ''))).toBe(true);
    expect(sent[0]).toMatchObject({ audience: 'owner', key: 'audit:aud_1' });
    expect(sent[0]!.html).toContain('<b>Audit · v1:XYZUSDT</b>: long (medium), stronger: bull');
    expect(sent[0]!.html).toContain('<code>E9c8b7a 98.1 · L2a1b2c 98.1</code>');
    expect(sent[0]!.html).toContain('wrong if: 4h close above resistance <code>L1f0e0d 102.4</code>');
  });

  it('no room for all three calls queues the audit with no LLM call; it is due the next UTC day', async () => {
    const { llm, calls } = setup({ bull: [], bear: [], judge: [] }, { dailyCalls: 2 });
    const sent: OutboundMessage[] = [];
    const r = await runAudit({ llm, repo: audits, input, hash: 'h1', now: DAY0 + 60_000, notify: async (m) => void sent.push(m) });
    expect(r.row.status).toBe('queued');
    expect(calls).toHaveLength(0);
    expect(sent[0]!.html).toContain('Audit queued for tomorrow');
    expect(audits.queuedBefore(DAY0)).toHaveLength(0);
    expect(audits.queuedBefore(DAY0 + DAY_MS).map((a) => a.id)).toEqual(['aud_1']);
  });

  it('an unknown ref twice fails the audit after one retry with the error; the judge is never called', async () => {
    const bad = res({ ...BULL, invalidation: { ref: 'L9999', condition: 'x' } });
    const { llm, calls } = setup({ bull: [bad, bad], bear: [res(BEAR)], judge: [res(JUDGE)] });
    const r = await runAudit({ llm, repo: audits, input, hash: 'h1', now: DAY0 + 60_000 });
    expect(r.row.status).toBe('failed');
    expect(calls).toHaveLength(3);
    const retry = calls.filter((c) => String(c.messages[0]!.content).includes('ROLE: BULL'))[1]!;
    expect(JSON.stringify(retry.messages)).toContain('L9999 is not a ref');
    expect(audits.get('aud_1')).toMatchObject({ status: 'failed', judge: null });
  });

  it('a failed judge keeps the arguments; no provider fails at once', async () => {
    const { llm } = setup({ bull: [res(BULL)], bear: [res(BEAR)], judge: [res('not json'), res('still not')] });
    expect((await runAudit({ llm, repo: audits, input, hash: 'h1', now: DAY0 })).row).toMatchObject({ status: 'failed', judge: null, bull: { stance: 'bull' } });
    const off = setup({ bull: [], bear: [], judge: [] }, { providers: false });
    expect((await runAudit({ llm: off.llm, repo: audits, input: { ...input, id: 'aud_2' }, hash: 'h1', now: DAY0 })).row.status).toBe('failed');
  });
});
