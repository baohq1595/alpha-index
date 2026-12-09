import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ManualClock, createLogger, parseModelMap, type LlmProvider, type LlmResponse, type OutboundMessage } from '@alpha/core';
import { BriefRepo, LlmRepo, TradingRepo, openDb } from '@alpha/db';
import type { Rendered } from '@alpha/snapshot';
import { briefHtml, briefSpec, createLlm, dueSlot, produceBrief } from '../src/index.ts';

const DAY0 = Date.UTC(2026, 11, 5);
const MIN = 60_000;
const BRIEF = readFileSync(join(import.meta.dirname, '../../snapshot/test/golden/brief.txt'), 'utf8');
const rendered: Rendered = { text: BRIEF, hash: 'h', renderVersion: 7, view: 'brief' };
const MAP = parseModelMap(JSON.parse(readFileSync(join(import.meta.dirname, '../../../config/llm.models.json'), 'utf8')), 2);
const res = (text: string, over: Partial<LlmResponse> = {}): LlmResponse => ({ text, toolCalls: [], finish: 'stop', usage: { input: 900, cachedInput: 0, output: 120, reasoning: 0 }, raw: {}, ...over });

let briefs: BriefRepo;
let trading: TradingRepo;
let llmRepo: LlmRepo;
beforeEach(() => {
  const db = openDb(':memory:', 'trading');
  trading = new TradingRepo(db);
  trading.seedDefaults(DAY0);
  briefs = new BriefRepo(db);
  llmRepo = new LlmRepo(db);
});
const llmWith = (answers: LlmResponse[], now = DAY0 + 5 * MIN) => {
  const p: LlmProvider = { id: 'gemini', supports: { tools: false, jsonSchema: 'native', images: false, explicitCache: false, reasoningControl: true }, async call() { return answers.shift()!; } };
  return createLlm({ map: MAP, providers: new Map([['gemini', p]]), repo: llmRepo, price: (pr, m, t) => trading.llmPrice(pr, m, t), clock: new ManualClock(now), log: createLogger({ level: 'fatal' }), globalDailyCapUsd: 2, timeoutMs: 1000 });
};
const GOOD = 'Desk ACTIVE with 1 open trade; fear_greed is 6 (extreme_fear).\nXYZUSDT fell 3.1% on the day but is up 5.2% on the 4h; 1d down, 4h up.\nWatch whether the 4h up structure holds.';

describe('brief schedule', () => {
  it('am after 00:05 UTC, pm after 12:05 UTC, once each; a missed am is skipped once pm is due', () => {
    expect(dueSlot(briefs, DAY0 + 4 * MIN)).toBeUndefined();
    expect(dueSlot(briefs, DAY0 + 6 * MIN)).toBe('am');
    briefs.insert({ id: 'b1', slot: 'am', t: DAY0 + 6 * MIN, renderVersion: 7, text: 'x', source: 'llm', llmCallId: null, createdAt: DAY0 });
    expect(dueSlot(briefs, DAY0 + 7 * MIN)).toBeUndefined();
    expect(dueSlot(briefs, DAY0 + 12 * 60 * MIN + 10 * MIN)).toBe('pm');
    // the next day, a server started at 13:00 makes the pm brief only
    expect(dueSlot(briefs, DAY0 + 86_400_000 + 13 * 60 * MIN)).toBe('pm');
  });
});

describe('brief parse', () => {
  const parse = (text: string) => briefSpec.parse(res(text), { id: 'b', slot: 'am', rendered });
  it('plain lines with printed numbers pass', () => {
    expect(parse(GOOD)).toEqual({ ok: true, value: GOOD });
  });
  it('a computed number, markdown or an over-long brief fails with a reason', () => {
    expect(parse('XYZUSDT moved 8.3% across 1d and 4h combined.')).toMatchObject({ ok: false, outcome: 'number_mismatch' });
    expect(parse('**XYZUSDT** is up 5.2% on the 4h.')).toMatchObject({ ok: false, outcome: 'schema_fail', error: expect.stringMatching(/markdown/) });
    expect(parse('Desk ACTIVE. '.repeat(200))).toMatchObject({ ok: false, error: expect.stringMatching(/under 1500/) });
  });
});

describe('produceBrief', () => {
  it('stores the model brief and sends it to the owner and the groups', async () => {
    const sent: OutboundMessage[] = [];
    const row = await produceBrief({ llm: llmWith([res(GOOD)]), repo: briefs, slot: 'am', rendered, t: DAY0 + 5 * MIN, now: DAY0 + 5 * MIN, title: '5 Dec, 07:05 (am)', notify: async (m) => void sent.push(m) });
    expect(row).toMatchObject({ id: 'brief_am_2026-12-05', source: 'llm', text: GOOD });
    expect(row.llmCallId).toMatch(/^llm_/);
    expect(briefs.latest()).toEqual(row);
    expect(sent[0]).toMatchObject({ audience: 'owner_and_groups', severity: 'info', key: 'brief:brief_am_2026-12-05' });
    expect(sent[0]!.html).toContain('<b>Brief · 5 Dec, 07:05 (am)</b>\nDesk ACTIVE');
  });

  it('a wrong number twice sends the rendered brief as the template', async () => {
    const sent: OutboundMessage[] = [];
    const bad = res('XYZUSDT is up 9.9% today.');
    const row = await produceBrief({ llm: llmWith([bad, bad]), repo: briefs, slot: 'pm', rendered, t: DAY0, now: DAY0, title: 't', notify: async (m) => void sent.push(m) });
    expect(row).toMatchObject({ source: 'template', text: BRIEF, llmCallId: null });
    expect(sent[0]!.html).toContain('<i>(template)</i>\n<pre>## BRIEF | render_v=11');
  });

  it('a length finish is the template', async () => {
    const row = await produceBrief({ llm: llmWith([res('Desk ACT', { finish: 'length' })]), repo: briefs, slot: 'am', rendered, t: DAY0, now: DAY0, title: 't' });
    expect(row.source).toBe('template');
  });

  it('the brief html escapes the model text', () => {
    expect(briefHtml({ slot: 'am', text: 'A < B & C', source: 'llm' }, 'x')).toBe('<b>Brief · x</b>\nA &lt; B &amp; C');
  });

  it("with the owner's brief: the template is that brief as is, and a model brief follows it", async () => {
    const owner = '<b>Brief · t</b> (paper)\nEquity $1.00';
    const row = await produceBrief({ llm: llmWith([res('Desk ACT', { finish: 'length' })]), repo: briefs, slot: 'pm', rendered, owner, t: DAY0, now: DAY0, title: 't' });
    expect(row.source).toBe('template');
    expect(row.text).toBe(owner);
    expect(briefHtml(row, 't')).toBe(owner);
    expect(briefHtml({ slot: 'am', text: 'A < B', source: 'llm' }, 't', owner)).toBe(`${owner}\n\n<b>Model read</b>\nA &lt; B`);
  });
});
