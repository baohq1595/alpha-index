import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ManualClock, createLogger, parseModelMap, type LlmProvider, type LlmRequest, type LlmResponse, type ToolCall } from '@alpha/core';
import { ChatRepo, LlmRepo, TradingRepo, openDb } from '@alpha/db';
import { CHAT_HISTORY_TURNS, CHAT_TOOL_NAMES, CHAT_TOOLS, ChatToolArgs, TOOL_CALLS_ROW, createLlm, runChatTurn, type ChatEvent, type ChatTools } from '../src/index.ts';

const NOW = Date.UTC(2026, 11, 5, 9);
const RAW = JSON.parse(readFileSync(join(import.meta.dirname, '../../../config/llm.models.json'), 'utf8'));
const usage = { input: 1200, cachedInput: 0, output: 60, reasoning: 0 };
const answer = (text: string, providerState?: unknown): LlmResponse => ({ text, toolCalls: [], finish: 'stop', usage, raw: {}, ...(providerState ? { providerState } : {}) });
const calls = (cs: Array<Omit<ToolCall, 'id'>>, providerState: unknown = { sig: 'thought-1' }): LlmResponse =>
  ({ text: '', toolCalls: cs.map((c, k) => ({ id: `call_${k}`, ...c })), finish: 'tool', usage, raw: {}, providerState });

const SNAPSHOT = '## SNAPSHOT v1:XYZUSDT perp | render_v=7\npx_ref=0.0012345\n4h,+5.2,66,up\nlevels: L2 sup -1.90% (1h) | L1 res +2.40% (4h)';
const CARD_HTML = '<b>LONG XYZUSDT</b> · chat · paper\nEntry <code>0.0012345</code> (market) · Stop <code>0.001211</code> · Targets <code>0.0012641</code>\nSize <code>81000</code> · risk 0.25% = <code>2.5</code>';

let trading: TradingRepo;
let llmRepo: LlmRepo;
let repo: ChatRepo;
let toolLog: Array<{ name: string; args: unknown }>;
beforeEach(() => {
  const db = openDb(':memory:', 'trading');
  trading = new TradingRepo(db);
  trading.seedDefaults(NOW);
  llmRepo = new LlmRepo(db);
  repo = new ChatRepo(db);
  toolLog = [];
});

const tools: ChatTools = {
  get_snapshot: async (a) => { toolLog.push({ name: 'get_snapshot', args: a }); return { content: SNAPSHOT }; },
  get_series: async (a) => { toolLog.push({ name: 'get_series', args: a }); return { content: 'open_time,close\n2026-12-05 08:00,-0.40\n2026-12-05 09:00,0.00' }; },
  get_positions_and_plans: async () => ({ content: 'Open trades: 0\n\nPending cards: 0' }),
  get_journal: async () => ({ content: 'no closed trades' }),
  get_news_digest: async () => ({ content: '{"symbol":"XYZ","hours":24,"counts":{"neg":0,"neutral":0,"pos":1},"items":[]}' }),
  draft_plan_card: async (a) => {
    toolLog.push({ name: 'draft_plan_card', args: a });
    return { content: 'card pln_1: accepted by the risk engine, sent to the owner for approval\nlong XYZUSDT entry 0.0012345 (market) stop 0.001211 targets 0.0012641\nsize 81000 risk 0.25% = 2.5', html: CARD_HTML };
  },
};

/** A provider that answers from a script and records every request. */
function setup(script: Array<(req: LlmRequest) => LlmResponse>) {
  const reqs: LlmRequest[] = [];
  const p: LlmProvider = {
    id: 'gemini', supports: { tools: true, jsonSchema: 'native', images: false, explicitCache: false, reasoningControl: true },
    async call(req) { reqs.push(structuredClone(req)); const f = script.shift(); if (!f) throw new Error('script ran out'); return f(req); },
  };
  const llm = createLlm({
    map: parseModelMap(RAW, 2), providers: new Map([['gemini', p]]), repo: llmRepo, price: (pr, m, t) => trading.llmPrice(pr, m, t),
    clock: new ManualClock(NOW), log: createLogger({ level: 'fatal' }), globalDailyCapUsd: 2, timeoutMs: 1000,
  });
  return { llm, reqs };
}
const turn = (llm: ReturnType<typeof setup>['llm'], text: string, events?: ChatEvent[], conv = 'c1') =>
  runChatTurn({ llm, repo, tools, conversationId: conv, symbol: 'v1:XYZUSDT', text, now: NOW, ...(events ? { onEvent: (e) => void events.push(e) } : {}) });

describe('chat tools (WP-25 done-when)', () => {
  it('the tool list is the fixed six read-only tools, and none can place, change or cancel an order', () => {
    expect(CHAT_TOOL_NAMES).toEqual(['get_snapshot', 'get_series', 'get_positions_and_plans', 'get_journal', 'get_news_digest', 'draft_plan_card']);
    expect(CHAT_TOOLS.map((t) => t.name)).toEqual(CHAT_TOOL_NAMES);
    for (const t of CHAT_TOOLS) expect(t.name).not.toMatch(/order|cancel|execute|approve|close|place|halt|flatten/i);
    // a drafted card can only enter at market; the model cannot pick a price
    const draft = CHAT_TOOLS.find((t) => t.name === 'draft_plan_card')!.parameters as { properties: Record<string, { const?: string }>; additionalProperties: boolean };
    expect(draft.properties.entry_ref!.const).toBe('mark');
    expect(draft.additionalProperties).toBe(false);
    expect(Object.keys(draft.properties).sort()).toEqual(['entry_ref', 'invalidation', 'side', 'stop_ref', 'symbol', 'target_refs', 'thesis']);
  });

  it('a chat card takes 1 or 2 targets, as the broker places (tp1, tp2)', () => {
    const draft = CHAT_TOOLS.find((t) => t.name === 'draft_plan_card')!;
    expect((draft.parameters as { properties: Record<string, { maxItems?: number }> }).properties.target_refs!.maxItems).toBe(2);
    expect(draft.description).toMatch(/1 or 2 target/);
    const args = (n: number) => ({ symbol: 'XYZUSDT', side: 'long', entry_ref: 'mark', stop_ref: 'L2', target_refs: ['L1', 'L3', 'L4'].slice(0, n), thesis: 't', invalidation: 'i' });
    expect(ChatToolArgs.draft_plan_card.safeParse(args(2)).success).toBe(true);
    expect(ChatToolArgs.draft_plan_card.safeParse(args(3)).success).toBe(false);
  });
});

describe('runChatTurn', () => {
  it('a tool round then an answer: the provider state comes back on the next step, every step is stored, the answer is checked', async () => {
    const { llm, reqs } = setup([
      () => calls([{ name: 'get_snapshot', args: { symbol: 'XYZUSDT', view: 'plan' } }]),
      () => answer('XYZ is up 5.2% on the 4h with support L2 at -1.90%.', { sig: 'thought-2' }),
    ]);
    const events: ChatEvent[] = [];
    const r = await turn(llm, 'How does XYZ look?', events);
    expect(r).toMatchObject({ text: 'XYZ is up 5.2% on the 4h with support L2 at -1.90%.', source: 'llm', cards: [] });
    expect(events.map((e) => e.type)).toEqual(['tool', 'answer']);
    expect(reqs).toHaveLength(2);
    expect(reqs[0]!.tools!.map((t) => t.name)).toEqual(CHAT_TOOL_NAMES);
    // step 2 carries the assistant's tool call with its provider state (thought signature), then the tool result
    const m = reqs[1]!.messages;
    expect(m.at(-2)).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'call_0', name: 'get_snapshot' }], providerState: { sig: 'thought-1' } });
    expect(m.at(-1)).toEqual({ role: 'tool', toolCallId: 'call_0', content: SNAPSHOT });
    expect(repo.open('c1').map((x) => [x.role, x.toolName])).toEqual([['user', null], ['assistant', TOOL_CALLS_ROW], ['tool', 'get_snapshot'], ['assistant', null]]);
    expect(repo.open('c1')[1]!.providerState).toEqual({ sig: 'thought-1' });
  });

  it('a number nobody printed is retried with the error, then the template answers', async () => {
    const { llm, reqs } = setup([() => answer('XYZ will rally 12.5% this week.'), () => answer('Still 12.5% up.')]);
    const r = await turn(llm, 'Where is XYZ going?');
    expect(r.source).toBe('template');
    expect(r.text).toMatch(/model failed twice/);
    expect(JSON.stringify(reqs[1]!.messages.at(-1))).toContain('12.5%');
  });

  it('an unknown tool or bad arguments are refused before anything runs, and the retry gets the reason', async () => {
    const { llm, reqs } = setup([
      () => calls([{ name: 'place_order', args: { symbol: 'XYZUSDT' } }]),
      () => calls([{ name: 'get_series', args: { symbol: 'XYZUSDT', tf: '1h', fields: ['close'], bars: 500 } }]),
    ]);
    const r = await turn(llm, 'Buy XYZ now.');
    expect(r.source).toBe('template');
    expect(toolLog).toEqual([]);
    expect(JSON.stringify(reqs[1]!.messages.at(-1))).toContain('there is no tool \\"place_order\\"');
  });

  it('a drafted card reaches the user as code rendered it; the answer may quote the engine numbers', async () => {
    const { llm } = setup([
      () => calls([{ name: 'draft_plan_card', args: { symbol: 'XYZUSDT', side: 'long', entry_ref: 'mark', stop_ref: 'L2', target_refs: ['L1'], thesis: 'Range reclaim.', invalidation: '1h close below L2.' } }]),
      () => answer('The risk engine accepted the card: risk 0.25% = 2.5 USDT, stop 0.001211. Approve or reject it in Telegram.'),
    ]);
    const events: ChatEvent[] = [];
    const r = await turn(llm, 'Draft a long on XYZ with the stop at L2 and target L1.', events);
    expect(r.source).toBe('llm');
    expect(r.cards).toEqual([CARD_HTML]);
    expect(events).toContainEqual({ type: 'card', html: CARD_HTML });
    expect(toolLog[0]).toMatchObject({ name: 'draft_plan_card', args: { stop_ref: 'L2', target_refs: ['L1'] } });
  });

  it('standing rules and the symbol notes go into the system prompt', async () => {
    repo.addRule('never suggest longs on coins listed under 30 days', NOW);
    repo.putNotes('v1:XYZUSDT', { thesis: 'Range between L2 and L1.', invalidation: '1h close below L2.', decisions: ['wait for a retest'] }, NOW);
    const { llm, reqs } = setup([() => answer('Waiting for the retest, as decided.')]);
    await turn(llm, 'Any change?');
    expect(reqs[0]!.system).toContain('- never suggest longs on coins listed under 30 days');
    expect(reqs[0]!.system).toContain('thesis: Range between L2 and L1.');
    expect(reqs[0]!.system).toContain('The owner is looking at v1:XYZUSDT.');
  });

  it('history keeps the last 6 turns as question and answer only; older turns are compacted into the notes', async () => {
    for (let k = 1; k <= CHAT_HISTORY_TURNS; k++) {
      const { llm } = setup([() => calls([{ name: 'get_snapshot', args: { symbol: 'XYZUSDT', view: 'triage' } }]), () => answer(`Answer ${k}.`)]);
      await turn(llm, `Question ${k}?`);
    }
    const notes = JSON.stringify({ thesis: 'Owner watches the range.', invalidation: '', decisions: ['asked about XYZ 1 time'] });
    const { llm, reqs } = setup([() => answer('Answer 7.'), () => answer(notes)]);
    await turn(llm, 'Question 7?');
    // turn 7's prompt: 6 earlier turns as plain question/answer pairs, no tool rounds, then the new question
    const m = reqs[0]!.messages;
    expect(m).toHaveLength(2 * CHAT_HISTORY_TURNS + 1);
    expect(m.every((x) => x.role !== 'tool' && !(x.role === 'assistant' && x.toolCalls))).toBe(true);
    expect(m[0]).toEqual({ role: 'user', content: 'Question 1?' });
    // 7 turns > 6: turn 1 went into the notes and is no longer open
    expect(String(reqs[1]!.messages[0]!.content)).toContain('OWNER: Question 1?\nCOPILOT: Answer 1.');
    expect(repo.notes('v1:XYZUSDT')).toEqual(JSON.parse(notes));
    expect(repo.open('c1').filter((x) => x.role === 'user').map((x) => x.content)).toEqual(['Question 2?', 'Question 3?', 'Question 4?', 'Question 5?', 'Question 6?', 'Question 7?']);
  });

  it('six tool rounds without an answer stop the turn', async () => {
    const { llm } = setup(Array.from({ length: 6 }, () => () => calls([{ name: 'get_positions_and_plans', args: {} }])));
    const r = await turn(llm, 'Loop forever.');
    expect(r).toMatchObject({ source: 'template', text: expect.stringMatching(/stopped after 6 steps/) });
  });
});
