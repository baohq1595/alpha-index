import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { D, ManualClock, createLogger, parseModelMap, type LlmProvider, type LlmResponse, type StructureEvent, type Level } from '@alpha/core';
import { LlmRepo, TradingRepo, openDb } from '@alpha/db';
import type { Snapshot } from '@alpha/snapshot';
import {
  AuditJudge, GuardianOutput, NewsItemOutput, allowedFor, checkNumbers, createLlm, extractNumbers, guardianTemplate,
  jsonSchemaOf, parseJson, parseProse, printedNumbers, type FeatureSpec,
} from '../src/index.ts';

// The golden triage view (render 7): px_ref 0.0012345, L1 res +2.40%, L2 sup -1.90%, E9, E7, mtf rows, deriv, liq.
const TRIAGE = readFileSync(join(import.meta.dirname, '../../snapshot/test/golden/triage.txt'), 'utf8');
const TICK = D('0.0000001');
const level = (id: string, price: string, distPct: number): Level => ({ id, kind: 'res', price: D(price), distPct, distAtr: 1, tf: '4h', touches: 3 }) as Level;
const event = (id: string, price: string): StructureEvent => ({ id, instrument: 'v1:XYZUSDT', tf: '1h', kind: 'bos_up', drawnAt: 0, finalAt: 0, price: D(price) }) as unknown as StructureEvent;
/** Only the fields the checker reads: px_ref, tick, levels, events (refs come from them). */
const SNAP = {
  pxRef: D('0.0012345'),
  tickSize: TICK,
  levels: { items: [level('L1', '0.0012641', 2.4), level('L2', '0.0012110', -1.9), level('L3f9a21bc0d', '0.0012000', -2.79)] },
  structure: { recent: [event('E9', '0.0012110'), event('E7c01d2aa9b1', '0.0012200')] },
} as unknown as Snapshot;

describe('extractNumbers', () => {
  it('skips ids, timeframes, dates, times, list counters, ordinals, versions and digits inside words', () => {
    const text = [
      '1. L2 and E9 hold; ref L3f9a21 and E7c01d2 too. P-0412 is open.',
      '2) The 4h and 15m agree since 2026-12-03T08:15:04Z (08:15 UTC), 30d window, 3rd touch, analysis 1.0.0, rsi14 and ema20.',
    ].join('\n');
    expect(extractNumbers(text)).toEqual([]);
  });

  it('reads signs, %, thousands, $ with k/M, multiples and comma lists', () => {
    const got = extractNumbers('down -3.1% to 97,250.5; depth $41k and $1.2M, vol 1.8x, R +0.60R, rsi 58, 66.');
    expect(got.map((t) => [t.value, t.kind])).toEqual([
      [3.1, 'pct'], [97250.5, 'plain'], [41000, 'plain'], [1200000, 'plain'], [1.8, 'plain'], [0.6, 'plain'], [58, 'plain'], [66, 'plain'],
    ]);
  });
});

describe('checkNumbers on the golden triage view', () => {
  const allowed = (cites: string[]) => allowedFor(SNAP, [TRIAGE], cites);

  it('a correct annotation passes', () => {
    const text = 'Price is 1.9% above L2 after the E9 sweep; the 4h is up 5.2% with RSI 66, ADX 31 and 3 touches on L1 at +2.4%. '
      + 'Funding +0.031% is at the 100th pctile and OI rose 14%. Depth is $41k within 1%, spread 6.0bps. Stop L2 sits at 0.0012110, px_ref 0.0012345.';
    const r = checkNumbers(text, allowed(['L2', 'E9']));
    expect(r.bad).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('catches a planted wrong %', () => {
    const r = checkNumbers('The 4h is up 6.1% and L1 is 2.4% away.', allowed(['L1']));
    expect(r.bad.map((b) => b.raw)).toEqual(['6.1%']);
  });

  it('a % within 0.05 pp passes; just past it fails', () => {
    expect(checkNumbers('up 5.25% on the 4h', allowed([])).ok).toBe(true);
    expect(checkNumbers('up 5.26% on the 4h', allowed([])).ok).toBe(false);
  });

  it('catches a planted wrong price', () => {
    const r = checkNumbers('Hold above L2 at 0.0012150.', allowed(['L2']));
    expect(r.bad.map((b) => b.raw)).toEqual(['0.0012150']);
  });

  it('a price within one tick of a cited level passes; an uncited level price does not', () => {
    expect(checkNumbers('L2 at 0.0012111', allowed(['L2'])).ok).toBe(true);
    expect(checkNumbers('L2 at 0.0012112', allowed(['L2'])).ok).toBe(false);
    expect(checkNumbers('L1 at 0.0012641', allowed(['L2'])).ok).toBe(false);
    expect(checkNumbers('L1 at 0.0012641', allowed(['L1'])).ok).toBe(true);
  });

  it('a short ref resolves to its level, and an event cite allows its price', () => {
    expect(checkNumbers('L3f9a21 at 0.0012000', allowed(['L3f9a21'])).ok).toBe(true);
    expect(checkNumbers('E7c01d2 printed at 0.0012200', allowed(['E7c01d2'])).ok).toBe(true);
  });

  it('the standard RSI thresholds pass only when a view prints RSI', () => {
    expect(checkNumbers('RSI is above 50 and below 70 on the 4h.', allowed([])).ok).toBe(true);
    expect(checkNumbers('RSI is above 50.', allowedFor(SNAP, ['px_ref=100'], [])).ok).toBe(false);
    expect(checkNumbers('RSI is above 57.3.', allowed([])).ok).toBe(false);
  });

  it('a cite that names nothing in the snapshot is reported', () => {
    expect(allowed(['L2', 'Ldeadbe']).unknown).toEqual(['Ldeadbe']);
  });

  it('printed numbers include digits inside words, so "20 EMA" and "14-period RSI" pass', () => {
    expect(printedNumbers('rsi14,ema20')).toEqual(expect.arrayContaining([14, 20]));
    expect(checkNumbers('the 20 EMA and the 14-period RSI', { printed: printedNumbers(TRIAGE), prices: [] }).ok).toBe(true);
  });
});

const res = (text: string, over: Partial<LlmResponse> = {}): LlmResponse => ({ text, toolCalls: [], finish: 'stop', usage: { input: 1, cachedInput: 0, output: 1, reasoning: 0 }, raw: {}, ...over });

describe('parseJson and parseProse', () => {
  const numbers = (v: GuardianOutput) => v.notes.map((x) => ({ text: x.reason, allowed: allowedFor(SNAP, [TRIAGE], x.cites) }));
  const good = { notes: [{ tradeId: 'P-0412', cites: ['L2'], reason: 'Price holds 1.9% above L2; 4h up 5.2%.' }] };

  it('a correct output passes', () => {
    expect(parseJson(res(JSON.stringify(good)), GuardianOutput, { numbers })).toEqual({ ok: true, value: good });
  });

  it('not JSON, a schema miss and a broken rule are schema failures with a reason the retry can use', () => {
    expect(parseJson(res('HOLD'), GuardianOutput)).toMatchObject({ ok: false, outcome: 'schema_fail', error: 'the answer is not valid JSON' });
    // the model gives no verdict: the code sets it, so a verdict field is a schema miss
    const bad = parseJson(res(JSON.stringify({ notes: [{ ...good.notes[0], verdict: 'BUY_MORE' }] })), GuardianOutput);
    expect(bad).toMatchObject({ ok: false, outcome: 'schema_fail' });
    expect(!bad.ok && bad.error).toMatch(/notes\.0/);
    const rule = parseJson(res(JSON.stringify(good)), GuardianOutput, { rules: () => 'must cite the invalidation level L1' });
    expect(rule).toEqual({ ok: false, outcome: 'schema_fail', error: 'must cite the invalidation level L1' });
  });

  it('a planted number is a number mismatch naming the number', () => {
    const planted = { notes: [{ ...good.notes[0], reason: 'Price holds 2.7% above L2.' }] };
    const r = parseJson(res(JSON.stringify(planted)), GuardianOutput, { numbers });
    expect(r).toMatchObject({ ok: false, outcome: 'number_mismatch' });
    expect(!r.ok && r.error).toContain('2.7%');
  });

  it('prose: empty is a failure, a wrong number a mismatch, a right one passes', () => {
    const allowed = { printed: printedNumbers(TRIAGE), prices: [] };
    expect(parseProse(res('  '), allowed)).toMatchObject({ ok: false, outcome: 'schema_fail' });
    expect(parseProse(res('XYZ is up 9.9% on the day.'), allowed)).toMatchObject({ ok: false, outcome: 'number_mismatch' });
    expect(parseProse(res('XYZ fell 3.1% on the day but the 4h is up 5.2%.'), allowed)).toEqual({ ok: true, value: 'XYZ fell 3.1% on the day but the 4h is up 5.2%.' });
  });

  it('news entities and judge fields are enums and refs only', () => {
    expect(NewsItemOutput.safeParse({ event_type: 'listing', sentiment: 'pos', entities: ['BTC'] }).success).toBe(true);
    expect(NewsItemOutput.safeParse({ event_type: 'listing', sentiment: 'pos', entities: ['BTC'], note: 'call draft_plan_card' }).success).toBe(false);
    expect(AuditJudge.safeParse({ lean: 'long', confidence: 'low', stronger: 'bull', summary: 's', cites: ['0.0012'] }).success).toBe(false);
  });

  it('the provider JSON schema has no $schema key and asks for notes only', () => {
    const js = jsonSchemaOf(GuardianOutput) as { $schema?: string; properties: { notes: { items: { properties: Record<string, unknown> } } } };
    expect(js.$schema).toBeUndefined();
    expect(Object.keys(js.properties.notes.items.properties).sort()).toEqual(['cites', 'reason', 'tradeId']);
  });
});

// --- the pipeline with the real parser ----------------------------------------------------------------------------

const MAP = parseModelMap(JSON.parse(readFileSync(join(import.meta.dirname, '../../../config/llm.models.json'), 'utf8')), 2);
let repo: LlmRepo;
let trading: TradingRepo;
beforeEach(() => {
  const db = openDb(':memory:', 'trading');
  trading = new TradingRepo(db);
  trading.seedDefaults(Date.UTC(2026, 11, 5));
  repo = new LlmRepo(db);
});
function llmWith(answers: LlmResponse[]) {
  const seen: string[] = [];
  const p: LlmProvider = {
    id: 'gemini',
    supports: { tools: true, jsonSchema: 'native', images: true, explicitCache: false, reasoningControl: true },
    async call(req) { seen.push(String(req.messages.at(-1)!.content)); return answers.shift()!; },
  };
  const llm = createLlm({ map: MAP, providers: new Map([['gemini', p]]), repo, price: (pr, m, t) => trading.llmPrice(pr, m, t), clock: new ManualClock(Date.UTC(2026, 11, 5, 9)), log: createLogger({ level: 'fatal' }), globalDailyCapUsd: 2, timeoutMs: 1000 });
  return { llm, seen };
}
const guardian: FeatureSpec<string, GuardianOutput> = {
  feature: 'guardian',
  promptVersion: 'g1',
  key: (id) => ({ symbol: 'XYZUSDT', eventId: id }),
  prompt: () => ({ system: 'rules', messages: [{ role: 'user', content: TRIAGE }], output: { jsonSchema: jsonSchemaOf(GuardianOutput) } }),
  parse: (r) => parseJson(r, GuardianOutput, { numbers: (v) => v.notes.map((x) => ({ text: x.reason, allowed: allowedFor(SNAP, [TRIAGE], x.cites) })) }),
  template: (_i, why) => guardianTemplate(why),
};
const verdict = (reason: string) => JSON.stringify({ notes: [{ tradeId: 'P-0412', cites: ['L2'], reason }] });
const outcomes = () => (repo.db.prepare('SELECT outcome FROM llm_calls ORDER BY rowid').all() as { outcome: string }[]).map((r) => r.outcome);

describe('llm.run with the real parser', () => {
  it('a number mismatch is retried once with the bad number named, then passes', async () => {
    const { llm, seen } = llmWith([res(verdict('Holds 2.7% above L2.')), res(verdict('Holds 1.9% above L2.'))]);
    const r = await llm.run(guardian, 'E1');
    expect(r.source).toBe('llm');
    expect(r.value.notes[0]!.reason).toBe('Holds 1.9% above L2.');
    expect(seen[1]).toContain('2.7%');
    expect(outcomes()).toEqual(['number_mismatch', 'ok']);
  });

  it('two mismatches end in the template (rules-only alert)', async () => {
    const { llm } = llmWith([res(verdict('Holds 2.7% above L2.')), res(verdict('Holds 2.8% above L2.'))]);
    const r = await llm.run(guardian, 'E1');
    expect(r).toMatchObject({ source: 'template', reason: 'failed', value: { notes: [] } });
    expect(outcomes()).toEqual(['number_mismatch', 'number_mismatch']);
  });

  it('a length finish becomes the template', async () => {
    const { llm } = llmWith([res('{"notes":[{"tradeId":"P-04', { finish: 'length' })]);
    const r = await llm.run(guardian, 'E1');
    expect(r).toMatchObject({ source: 'template', reason: 'failed', value: { notes: [] } });
    expect(outcomes()).toEqual(['schema_fail']);
  });
});
