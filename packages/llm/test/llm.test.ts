import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppError, ManualClock, createLogger, parseModelMap, type LlmProvider, type LlmRequest, type LlmResponse } from '@alpha/core';
import { LlmRepo, TradingRepo, openDb } from '@alpha/db';
import { callCost, createLlm, type CapNotice, type FeatureSpec, type Parsed } from '../src/index.ts';

const T0 = Date.UTC(2026, 11, 5, 10, 0, 0);
const log = createLogger({ level: 'fatal' });
const MAP = JSON.parse(readFileSync(join(import.meta.dirname, '../../../config/llm.models.json'), 'utf8')) as unknown;

// --- cost: hand calculations on recorded usage ---------------------------------------------------------------------

const recordedUsage = (name: string) => {
  const raw = (JSON.parse(readFileSync(join(import.meta.dirname, '../../../adapters/llm-gemini/test/fixtures', `${name}.json`), 'utf8')) as { raw: { usageMetadata: Record<string, number> } }).raw.usageMetadata;
  return { input: raw.promptTokenCount ?? 0, cachedInput: raw.cachedContentTokenCount ?? 0, output: raw.candidatesTokenCount ?? 0, reasoning: raw.thoughtsTokenCount ?? 0 };
};

describe('callCost', () => {
  const trading = new TradingRepo(openDb(':memory:', 'trading'));
  trading.seedDefaults(T0);
  const price = (m: string) => trading.llmPrice('gemini', m, T0)!;

  it('matches a hand calculation for 3 recorded calls (uncached)', () => {
    // json on 3.5-flash-lite: 171 in x $0.30 + 72 out x $2.50 = $231.30 per 1M
    expect(recordedUsage('json')).toEqual({ input: 171, cachedInput: 0, output: 72, reasoning: 0 });
    expect(callCost(recordedUsage('json'), price('gemini-3.5-flash-lite')).toNumber()).toBe(0.0002313);
    // tool-call on 3.5-flash-lite: 63 x 0.30 + 25 x 2.50 = 81.40
    expect(callCost(recordedUsage('tool-call'), price('gemini-3.5-flash-lite')).toNumber()).toBe(0.0000814);
    // judge-low on 3.8-flash (December price): 14 x 0.75 + 1 x 3.75 = 14.25
    expect(callCost(recordedUsage('judge-low'), price('gemini-3.8-flash')).toNumber()).toBe(0.00001425);
  });

  it('bills cached input at the cached price and thinking at the output price', () => {
    // 3.1-flash-lite: (5000-4096) x 0.25 + 4096 x 0.025 + (40+87) x 1.50 = 226 + 102.4 + 190.5 = 518.9
    expect(callCost({ input: 5000, cachedInput: 4096, output: 40, reasoning: 87 }, price('gemini-3.1-flash-lite')).toNumber()).toBe(0.0005189);
  });

  it('3.8-flash doubles on 1 Jan 2027', () => {
    const jan = trading.llmPrice('gemini', 'gemini-3.8-flash', Date.UTC(2027, 0, 1))!;
    expect(callCost(recordedUsage('judge-low'), jan).toNumber()).toBe(0.0000285);
  });
});

// --- the pipeline, on a scripted provider ---------------------------------------------------------------------------

type Step = Partial<LlmResponse> | 'timeout' | 'error';
function scripted(steps: Step[]) {
  const seen: LlmRequest[] = [];
  const p: LlmProvider = {
    id: 'gemini',
    supports: { tools: true, jsonSchema: 'native', images: true, explicitCache: false, reasoningControl: true },
    async call(req) {
      seen.push(req);
      const s = steps.shift();
      if (s === undefined) throw new Error('no scripted answer left');
      if (s === 'timeout') throw new AppError('LLM_TIMEOUT', 'aborted');
      if (s === 'error') throw new AppError('LLM_PROVIDER', 'HTTP 503');
      return { text: '{"verdict":"HOLD"}', toolCalls: [], finish: 'stop', usage: { input: 1000, cachedInput: 0, output: 100, reasoning: 0 }, raw: {}, ...s };
    },
  };
  return { p, seen, left: () => steps.length };
}

interface In { symbol: string; eventId?: string; text: string }
interface Out { verdict: string }
const guardian: FeatureSpec<In, Out> = {
  feature: 'guardian',
  promptVersion: 'g1',
  key: (i) => ({ symbol: i.symbol, ...(i.eventId ? { eventId: i.eventId } : {}), renderVersion: 7, memoInput: i.text }),
  prompt: (i) => ({ system: 'desk rules', messages: [{ role: 'user', content: i.text }] }),
  parse: (r): Parsed<Out> => {
    try {
      const v = JSON.parse(r.text) as Out;
      return ['HOLD', 'TIGHTEN'].includes(v.verdict) ? { ok: true, value: v } : { ok: false, outcome: 'schema_fail', error: `verdict ${v.verdict} is not allowed` };
    } catch {
      return { ok: false, outcome: 'schema_fail', error: 'not JSON' };
    }
  },
  template: (_i, why) => ({ verdict: `TEMPLATE:${why}` }),
};
const audit = (feature: 'audit_argue' | 'audit_judge'): FeatureSpec<In, Out> => ({ ...guardian, feature, key: (i) => ({ symbol: i.symbol, ...(i.eventId ? { eventId: i.eventId } : {}) }) });

let clock: ManualClock;
let repo: LlmRepo;
let trading: TradingRepo;
let caps: CapNotice[];
beforeEach(() => {
  clock = new ManualClock(T0);
  const db = openDb(':memory:', 'trading');
  trading = new TradingRepo(db);
  trading.seedDefaults(T0);
  repo = new LlmRepo(db);
  caps = [];
});
const make = (p: LlmProvider | null, over: { globalDailyCapUsd?: number } = {}) =>
  createLlm({
    map: parseModelMap(MAP, 2),
    providers: new Map(p ? [['gemini', p]] : []),
    repo,
    price: (pr, m, t) => trading.llmPrice(pr, m, t),
    clock,
    log,
    globalDailyCapUsd: over.globalDailyCapUsd ?? 2,
    timeoutMs: 1000,
    onCap: (n) => caps.push(n),
  });
const rows = () => repo.db.prepare('SELECT idempotency_key AS k, model, outcome, memo_hit AS memo, cost_usd AS usd FROM llm_calls ORDER BY rowid').all() as { k: string; model: string; outcome: string; memo: number; usd: number }[];

describe('llm.run', () => {
  it('a good answer is logged once with its cost and returned', async () => {
    const s = scripted([{}]);
    const r = await make(s.p).run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' });
    expect(r).toMatchObject({ value: { verdict: 'HOLD' }, source: 'llm' });
    // 1000 x 0.25 + 100 x 1.50 = 400 per 1M on 3.1-flash-lite
    expect(r.costUsd).toBeCloseTo(0.0004, 12);
    expect(rows()).toEqual([{ k: 'guardian:BTC:E1', model: 'gemini-3.1-flash-lite', outcome: 'ok', memo: 0, usd: 0.0004 }]);
    const req = s.seen[0]!;
    expect(req).toMatchObject({ model: 'gemini-3.1-flash-lite', reasoning: 'minimal', maxOutputTokens: 1024, system: 'desk rules' });
  });

  it('the same (feature, symbol, eventId) replays the stored answer without a call', async () => {
    const s = scripted([{}]);
    const llm = make(s.p);
    await llm.run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' });
    const again = await llm.run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'changed' });
    expect(again).toMatchObject({ value: { verdict: 'HOLD' }, source: 'replay', costUsd: 0 });
    expect(s.seen).toHaveLength(1);
    expect(rows()).toHaveLength(1);
  });

  it('a memo hit reuses the answer to the same rendered input at zero cost', async () => {
    const s = scripted([{}]);
    const llm = make(s.p);
    await llm.run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'same view' });
    const hit = await llm.run(guardian, { symbol: 'BTC', eventId: 'E2', text: 'same view' });
    expect(hit).toMatchObject({ value: { verdict: 'HOLD' }, source: 'memo', costUsd: 0 });
    expect(s.seen).toHaveLength(1);
    expect(rows()[1]).toMatchObject({ k: 'guardian:BTC:E2', outcome: 'ok', memo: 1, usd: 0 });
    // a memo hit is not a call and costs nothing against the budget
    expect(repo.spend(T0 - 1, T0 + 1, ['guardian'])).toEqual({ usd: 0.0004, calls: 1 });
  });

  it('a timeout tries the fallback model once', async () => {
    const s = scripted(['timeout', {}]);
    const r = await make(s.p).run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' });
    expect(r.source).toBe('llm');
    expect(s.seen.map((q) => q.model)).toEqual(['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite']);
    expect(rows().map((x) => [x.k, x.outcome])).toEqual([['guardian:BTC:E1', 'timeout'], ['guardian:BTC:E1#1', 'fallback']]);
  });

  it('both models failing ends in the template', async () => {
    const s = scripted(['error', 'timeout']);
    const r = await make(s.p).run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' });
    expect(r).toMatchObject({ value: { verdict: 'TEMPLATE:failed' }, source: 'template', reason: 'failed' });
    expect(rows().map((x) => x.outcome)).toEqual(['error', 'timeout']);
    // and a replay of that key gives the template again, with no call
    const again = await make(scripted([]).p).run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' });
    expect(again.reason).toBe('failed');
  });

  it('a parse failure is retried once with the error, on the same model', async () => {
    const s = scripted([{ text: '{"verdict":"MOON"}' }, {}]);
    const r = await make(s.p).run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' });
    expect(r.value).toEqual({ verdict: 'HOLD' });
    expect(s.seen[1]!.model).toBe('gemini-3.1-flash-lite');
    expect(s.seen[1]!.messages.at(-1)!.content).toContain('verdict MOON is not allowed');
    expect(rows().map((x) => x.outcome)).toEqual(['schema_fail', 'ok']);
  });

  it('two parse failures end in the template', async () => {
    const s = scripted([{ text: 'nope' }, { text: 'still nope' }]);
    const r = await make(s.p).run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' });
    expect(r.reason).toBe('failed');
    expect(rows().map((x) => x.outcome)).toEqual(['schema_fail', 'schema_fail']);
  });

  it('finish = length is a failure with no retry', async () => {
    const s = scripted([{ finish: 'length', text: '{"verd' }]);
    const r = await make(s.p).run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' });
    expect(r.reason).toBe('failed');
    expect(s.seen).toHaveLength(1);
    expect(rows().map((x) => x.outcome)).toEqual(['schema_fail']);
  });

  it('no provider configured: the template, no row', async () => {
    const llm = make(null);
    expect(llm.enabled('guardian')).toBe(false);
    const r = await llm.run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' });
    expect(r).toMatchObject({ source: 'template', reason: 'disabled' });
    expect(rows()).toEqual([]);
  });
});

describe('budgets', () => {
  it('the call cap blocks the call, returns the template and tells the owner once a day', async () => {
    const s = scripted(Array.from({ length: 3 }, () => ({})));
    const llm = make(s.p);
    const briefSpec: FeatureSpec<In, Out> = { ...guardian, feature: 'brief', key: (i) => ({ symbol: i.symbol, eventId: i.eventId! }) };
    for (const e of ['E1', 'E2', 'E3']) expect((await llm.run(briefSpec, { symbol: '-', eventId: e, text: e })).source).toBe('llm');
    // briefs: 3 calls a day
    const r4 = await llm.run(briefSpec, { symbol: '-', eventId: 'E4', text: 'x' });
    expect(r4).toMatchObject({ value: { verdict: 'TEMPLATE:cap' }, source: 'template', reason: 'cap' });
    await llm.run(briefSpec, { symbol: '-', eventId: 'E5', text: 'y' });
    expect(caps).toEqual([{ feature: 'brief', budget: 'briefs', day: Date.UTC(2026, 11, 5), reason: 'feature_calls' }]);
    expect(rows().slice(3).map((x) => x.outcome)).toEqual(['cap_blocked', 'cap_blocked']);
    expect(s.seen).toHaveLength(3);
    // the next UTC day starts afresh
    clock.set(Date.UTC(2026, 11, 6, 0, 0, 1));
    const s2 = scripted([{}]);
    expect((await make(s2.p).run(briefSpec, { symbol: '-', eventId: 'E6', text: 'z' })).source).toBe('llm');
  });

  it('the USD cap counts the worst case of the next call, so it never overshoots', async () => {
    // a 600k-character prompt: worst case 200k in x $0.30 + 2,048 out x $2.50 = $0.0651; the provider then bills
    // 150k in + 2,000 out = $0.05 a call. Chat has $0.50 a day: 9 calls ($0.45), the 10th would risk $0.515.
    const big = { usage: { input: 150_000, cachedInput: 0, output: 2000, reasoning: 0 } };
    const s = scripted(Array.from({ length: 10 }, () => big));
    const llm = make(s.p);
    const chat: FeatureSpec<In, Out> = { ...guardian, feature: 'chat', key: () => ({}) };
    let made = 0;
    for (let i = 0; i < 10; i++) if ((await llm.run(chat, { symbol: 'BTC', text: 'x'.repeat(600_000) })).source === 'llm') made++;
    expect(made).toBe(9);
    expect(repo.spend(T0 - 1, T0 + 1, ['chat']).usd).toBeCloseTo(0.45, 9);
    expect(caps.map((c) => c.reason)).toEqual(['feature_usd']);
  });

  it('the three audit calls share one budget', async () => {
    const s = scripted(Array.from({ length: 50 }, () => ({})));
    const llm = make(s.p);
    let n = 0;
    for (let i = 0; i < 15; i++) {
      for (const sp of [audit('audit_argue'), audit('audit_argue'), audit('audit_judge')]) {
        if ((await llm.run(sp, { symbol: 'BTC', eventId: `A${n++}`, text: 't' })).source === 'llm') continue;
      }
    }
    expect(repo.spend(T0 - 1, T0 + 1, ['audit_argue', 'audit_judge']).calls).toBe(45);
    const blocked = await llm.run(audit('audit_judge'), { symbol: 'BTC', eventId: 'A-last', text: 't' });
    expect(blocked.reason).toBe('cap');
    expect(caps).toEqual([expect.objectContaining({ budget: 'audits', reason: 'feature_calls' })]);
  });

  it('the global cap blocks every feature once reached', async () => {
    const s = scripted([{}]);
    // guardian worst case ~ 1,024 out x $1.50 = $0.00154; the first call bills $0.0004, so a second would risk $0.00194
    const llm = make(s.p, { globalDailyCapUsd: 0.0018 });
    expect((await llm.run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' })).source).toBe('llm');
    const r = await llm.run(guardian, { symbol: 'BTC', eventId: 'E2', text: 'b' });
    expect(r.reason).toBe('cap');
    expect(caps.map((c) => c.reason)).toEqual(['global_usd']);
  });

  it('a model with no price is refused, never called unpriced', async () => {
    const s = scripted([{}]);
    trading.db.exec('DELETE FROM llm_prices');
    await expect(make(s.p).run(guardian, { symbol: 'BTC', eventId: 'E1', text: 'a' })).rejects.toThrow(/LLM_NO_PRICE/);
    expect(s.seen).toHaveLength(0);
  });
});
