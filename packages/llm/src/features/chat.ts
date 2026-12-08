import { z } from 'zod';
import { newId, type Logger, type Msg, type ToolCall, type ToolSpec } from '@alpha/core';
import type { ChatMessageRow, ChatRepo, SymbolNotes } from '@alpha/db';
import type { FeatureSpec, Llm, Parsed } from '../llm.ts';
import { printedNumbers, type AllowedNumbers } from '../numbers.ts';
import { jsonSchemaOf } from '../schemas.ts';
import { chatTemplate } from '../templates.ts';
import { parseJson, parseProse } from '../validate.ts';

/**
 * The chat copilot (design, "Chat tools"; WP-25). One turn is a loop of model steps through `llm.run` (each step its
 * own call, budget check and log row): the model either calls some of the six read-only tools or answers. The tools
 * are declared here and implemented by the server, which injects them as functions, so this package has no import
 * path to the plan desk or the broker. No tool can place, change or cancel an order: `draft_plan_card` returns the
 * risk engine's card or its rejection codes, and the owner still approves through the card flow.
 *
 * Answers pass the number check against everything the model was shown this turn (tool results, history, notes,
 * rules, the question). A drafted card is shown to the user as code renders it, never as the model retells it.
 */
/** chat@2 (8 Dec 2026): draft_plan_card takes 1 or 2 targets, as the broker places (tp1, tp2) */
export const CHAT_PROMPT_VERSION = 'chat@2';
/** the broker places at most two targets (tp1, tp2); a chat card asks for no more */
export const CHAT_MAX_TARGETS = 2;
/** turns of history in the prompt; older turns are compacted into the symbol's notes */
export const CHAT_HISTORY_TURNS = 6;
/** model steps in one turn (tool rounds + the answer) */
export const CHAT_MAX_STEPS = 6;
/** a tool result longer than this is cut before it goes to the model */
export const CHAT_TOOL_RESULT_CHARS = 6000;
/** assistant rows that hold a step's tool calls (not an answer) carry this tool_name */
export const TOOL_CALLS_ROW = 'tool_calls';

const symbol = z.string().regex(/^[A-Za-z0-9]{2,30}(?::[A-Za-z0-9]{2,30})?$/, 'a symbol such as BTCUSDT');
const ref = z.string().regex(/^[LE][0-9a-f]{1,16}$/, 'a level or event ref as printed, e.g. L3f9a21');

/** The fixed tool list: exactly these six, all read-only (a test checks the list). */
export const ChatToolArgs = {
  get_snapshot: z.object({ symbol, view: z.enum(['plan', 'triage']) }).strict(),
  get_series: z.object({
    symbol, tf: z.enum(['15m', '1h', '4h', '1d']),
    fields: z.array(z.enum(['open', 'high', 'low', 'close', 'volume'])).min(1).max(5),
    bars: z.number().int().min(1).max(50),
  }).strict(),
  get_positions_and_plans: z.object({}).strict(),
  get_journal: z.object({ symbol: symbol.optional(), n: z.number().int().min(1).max(10) }).strict(),
  get_news_digest: z.object({ symbol: symbol.optional(), hours: z.number().int().min(1).max(168) }).strict(),
  draft_plan_card: z.object({
    symbol, side: z.enum(['long', 'short']),
    entry_ref: z.literal('mark'), stop_ref: ref, target_refs: z.array(ref).min(1).max(CHAT_MAX_TARGETS),
    thesis: z.string().min(1).max(300), invalidation: z.string().min(1).max(200),
  }).strict(),
} as const;
export type ChatToolName = keyof typeof ChatToolArgs;
export const CHAT_TOOL_NAMES = Object.keys(ChatToolArgs) as ChatToolName[];

const DESCRIPTIONS: Record<ChatToolName, string> = {
  get_snapshot: 'The rendered snapshot of one instrument: multi-timeframe table, levels and structure events with refs, derivatives, liquidity, risk state, and the open position if any. Prices are % from px_ref.',
  get_series: 'The last bars of one instrument as CSV, oldest to newest. Prices are % from the last close (the anchor); volume is raw.',
  get_positions_and_plans: 'Open trades (side, entry, stop, targets, result in R) and pending plan cards.',
  get_journal: 'Recent closed trades with net R and exit reasons, newest first.',
  get_news_digest: 'Structured news fields only (event type, sentiment, coins, source, time) for a symbol or the whole market.',
  draft_plan_card: 'Ask the risk engine for a plan card: a market entry, a stop at a level ref and 1 or 2 target level refs (the broker places at most two targets). Returns the card with its size and costs, or the rejection codes. It never executes: the owner approves or rejects the card.',
};

export const CHAT_TOOLS: ToolSpec[] = CHAT_TOOL_NAMES.map((name) => ({ name, description: DESCRIPTIONS[name], parameters: jsonSchemaOf(ChatToolArgs[name]) }));

export interface ToolOutput {
  /** what the model reads */
  content: string;
  /** code-rendered HTML shown to the user as it is (a drafted card) */
  html?: string;
}
/** The server's implementations, injected (the decision in R2.md: llm declares, the server implements). */
export type ChatTools = { [K in ChatToolName]: (args: z.infer<(typeof ChatToolArgs)[K]>) => Promise<ToolOutput> };

const SYSTEM = `You are the copilot of one owner's crypto trading desk (paper trading). You answer questions about the desk's instruments, positions, plans and journal.

How to work:
- Look things up with the tools; never guess a value. Snapshot prices are % from px_ref; levels and events have refs (L..., E...) you cite as printed.
- Quote only numbers that a tool result, the notes or the conversation printed; do not compute new numbers (no sums, averages or conversions).
- You cannot place, change or cancel orders. draft_plan_card only asks the risk engine for a card; the owner approves it. Draft a card only when the owner asks for one, with 1 or 2 targets. After drafting, say in one line whether the engine accepted it or which codes rejected it: the card itself is shown to the owner by the desk.
- No position sizes of your own and no promises about returns.
- Answer in short plain text: at most 8 lines, no tables, no markdown headings.`;

export function chatSystem(rules: readonly string[], notes: SymbolNotes | undefined, symbol: string | null): string {
  const parts = [SYSTEM];
  if (rules.length) parts.push(`Owner's standing rules (always follow):\n${rules.map((r) => `- ${r}`).join('\n')}`);
  if (notes) parts.push(`Notes on ${symbol ?? 'the desk'} from earlier conversations:\nthesis: ${notes.thesis}\ninvalidation: ${notes.invalidation}\ndecisions:\n${notes.decisions.map((d) => `- ${d}`).join('\n') || '- none'}`);
  if (symbol) parts.push(`The owner is looking at ${symbol}.`);
  return parts.join('\n\n');
}

export type ChatStep =
  | { kind: 'tools'; calls: ToolCall[]; text: string; providerState?: unknown }
  | { kind: 'answer'; text: string; providerState?: unknown };

export interface ChatStepIn {
  turnId: string;
  step: number;
  symbol: string | null;
  system: string;
  messages: Msg[];
  allowed: AllowedNumbers;
}

function toolCallError(c: ToolCall): string | null {
  const schema = (ChatToolArgs as Record<string, z.ZodType>)[c.name];
  if (!schema) return `there is no tool "${c.name}"; the tools are ${CHAT_TOOL_NAMES.join(', ')}`;
  const r = schema.safeParse(c.args ?? {});
  return r.success ? null : `the arguments of ${c.name} do not match its schema (${r.error.issues.map((i) => `${i.path.join('.') || 'args'}: ${i.message}`).join('; ')})`;
}

export const chatStepSpec: FeatureSpec<ChatStepIn, ChatStep> = {
  feature: 'chat',
  promptVersion: CHAT_PROMPT_VERSION,
  key: (s) => ({ ...(s.symbol ? { symbol: s.symbol } : {}), eventId: `${s.turnId}:${s.step}` }),
  prompt: (s) => ({ system: s.system, messages: s.messages, tools: CHAT_TOOLS }),
  parse: (res, s): Parsed<ChatStep> => {
    const ps = res.providerState !== undefined ? { providerState: res.providerState } : {};
    if (res.toolCalls.length) {
      const errors = res.toolCalls.map(toolCallError).filter((e): e is string => !!e);
      if (errors.length) return { ok: false, outcome: 'schema_fail', error: errors.join('; ') };
      return { ok: true, value: { kind: 'tools', calls: res.toolCalls, text: res.text, ...ps } };
    }
    const p = parseProse(res, s.allowed);
    return p.ok ? { ok: true, value: { kind: 'answer', text: p.value, ...ps } } : p;
  },
  template: (_s, why) => ({ kind: 'answer', text: chatTemplate(why) }),
};

/** Notes written when old turns are compacted (thesis, invalidation, decisions). */
export const ChatNotes = z.object({
  thesis: z.string().max(400),
  invalidation: z.string().max(300),
  decisions: z.array(z.string().min(1).max(200)).max(10),
}).strict();

interface NotesIn { id: string; symbol: string | null; prior?: SymbolNotes; transcript: string }

const NOTES_SYSTEM = `You keep the running notes of a trading desk's chat about one instrument. Merge the PRIOR NOTES with the TRANSCRIPT of older turns into:
- thesis: the owner's current view in one or two sentences ("" when none);
- invalidation: what would prove it wrong ("" when none);
- decisions: what the owner decided or asked to remember, newest last, at most 10 short lines.
Quote only numbers printed in the input. Answer with JSON only: {"thesis","invalidation","decisions"}.`;

export const chatNotesSpec: FeatureSpec<NotesIn, SymbolNotes | null> = {
  feature: 'chat',
  promptVersion: CHAT_PROMPT_VERSION,
  key: (n) => ({ ...(n.symbol ? { symbol: n.symbol } : {}), eventId: `${n.id}:notes` }),
  prompt: (n) => ({
    system: NOTES_SYSTEM,
    messages: [{ role: 'user', content: `PRIOR NOTES: ${n.prior ? JSON.stringify(n.prior) : 'none'}\n\nTRANSCRIPT:\n${n.transcript}` }],
    output: { jsonSchema: jsonSchemaOf(ChatNotes) },
  }),
  parse: (res, n) => {
    const allowed = { printed: printedNumbers(`${n.transcript}\n${JSON.stringify(n.prior ?? {})}`), prices: [] };
    return parseJson(res, ChatNotes, { numbers: (v) => [{ text: [v.thesis, v.invalidation, ...v.decisions].join('\n'), allowed }] });
  },
  template: () => null,
};

export type ChatEvent =
  | { type: 'tool'; name: string; args: unknown }
  | { type: 'card'; html: string }
  | { type: 'answer'; text: string; source: 'llm' | 'template' | 'replay' };

export interface ChatTurnResult {
  turnId: string;
  text: string;
  source: 'llm' | 'template' | 'replay';
  /** code-rendered cards drafted this turn */
  cards: string[];
  callIds: string[];
  costUsd: number;
}

/** Group a conversation's rows into turns (each starts at a user message). */
function turnsOf(rows: readonly ChatMessageRow[]): ChatMessageRow[][] {
  const out: ChatMessageRow[][] = [];
  for (const r of rows) {
    if (r.role === 'user' || !out.length) out.push([]);
    out.at(-1)!.push(r);
  }
  return out;
}
/** The text a later turn keeps of an earlier one: the question and the final answer (tool rounds are dropped). */
const historyOf = (turn: readonly ChatMessageRow[]): Msg[] =>
  turn.filter((r) => r.role === 'user' || (r.role === 'assistant' && r.toolName !== TOOL_CALLS_ROW))
    .map((r) => (r.role === 'user' ? { role: 'user' as const, content: r.content } : { role: 'assistant' as const, content: r.content }));

const clip = (s: string) => (s.length > CHAT_TOOL_RESULT_CHARS ? `${s.slice(0, CHAT_TOOL_RESULT_CHARS)}\n[cut at ${CHAT_TOOL_RESULT_CHARS} characters]` : s);

/** One chat turn: store the question, run the steps, store every step, answer; then compact turns past the history. */
export async function runChatTurn(o: {
  llm: Llm; repo: ChatRepo; tools: ChatTools; conversationId: string; symbol: string | null; text: string; now: number;
  onEvent?: (e: ChatEvent) => void; log?: Logger;
}): Promise<ChatTurnResult> {
  const { llm, repo, conversationId: conv, symbol } = o;
  const turnId = newId('msg', o.now);
  const earlier = turnsOf(repo.open(conv)).slice(-CHAT_HISTORY_TURNS);
  repo.insert({ id: turnId, conversationId: conv, symbol, role: 'user', content: o.text, toolName: null, toolCallId: null, llmCallId: null, providerState: undefined, ts: o.now });
  const store = (m: Pick<ChatMessageRow, 'role' | 'content'> & Partial<ChatMessageRow>) =>
    repo.insert({ id: newId('msg', o.now), conversationId: conv, symbol, toolName: null, toolCallId: null, llmCallId: null, providerState: undefined, ts: o.now, ...m });

  const rules = repo.rules().map((r) => r.rule);
  const notes = repo.notes(symbol);
  const system = chatSystem(rules, notes, symbol);
  const messages: Msg[] = [...earlier.flatMap(historyOf), { role: 'user', content: o.text }];
  const shown: string[] = [o.text, ...rules, JSON.stringify(notes ?? {}), ...messages.map((m) => m.content)];
  const cards: string[] = [];
  const callIds: string[] = [];
  let cost = 0;

  const finish = (text: string, source: ChatTurnResult['source'], llmCallId: string | null) => {
    store({ role: 'assistant', content: text, llmCallId });
    o.onEvent?.({ type: 'answer', text, source });
    return { turnId, text, source, cards, callIds, costUsd: cost };
  };

  let result: ChatTurnResult | undefined;
  for (let step = 0; step < CHAT_MAX_STEPS && !result; step++) {
    const r = await llm.run(chatStepSpec, { turnId, step, symbol, system, messages, allowed: { printed: shown.flatMap(printedNumbers), prices: [] } });
    callIds.push(...r.callIds);
    cost += r.costUsd;
    const callId = r.callIds.at(-1) ?? null;
    const v = r.value;
    if (v.kind === 'answer') {
      result = finish(v.text, r.source === 'memo' ? 'llm' : r.source, r.source === 'template' ? null : callId);
      break;
    }
    // a tool round: the assistant step (with its provider state), then each result, all kept for this turn only
    messages.push({ role: 'assistant', content: v.text, toolCalls: v.calls, ...(v.providerState !== undefined ? { providerState: v.providerState } : {}) });
    store({ role: 'assistant', content: JSON.stringify(v.calls.map((c) => ({ name: c.name, args: c.args }))), toolName: TOOL_CALLS_ROW, llmCallId: callId, providerState: v.providerState });
    for (const c of v.calls) {
      o.onEvent?.({ type: 'tool', name: c.name, args: c.args });
      let out: ToolOutput;
      try {
        const name = c.name as ChatToolName;
        const args = ChatToolArgs[name].parse(c.args ?? {});
        out = await (o.tools[name] as (a: unknown) => Promise<ToolOutput>)(args);
      } catch (err) {
        out = { content: `error: ${(err as Error).message}` };
      }
      const content = clip(out.content);
      if (out.html) {
        cards.push(out.html);
        o.onEvent?.({ type: 'card', html: out.html });
      }
      messages.push({ role: 'tool', toolCallId: c.id, content });
      shown.push(content);
      store({ role: 'tool', content, toolName: c.name, toolCallId: c.id });
    }
  }
  result ??= finish(`I stopped after ${CHAT_MAX_STEPS} steps without an answer. Ask a narrower question.`, 'template', null);

  await compact(o, conv, symbol).catch((err: unknown) => o.log?.warn({ conversation: conv, err: (err as Error).message }, 'chat: compaction failed'));
  return result;
}

/** Turns before the last CHAT_HISTORY_TURNS are merged into the symbol's notes and marked compacted. */
async function compact(o: { llm: Llm; repo: ChatRepo; now: number; log?: Logger }, conv: string, symbol: string | null): Promise<void> {
  const turns = turnsOf(o.repo.open(conv));
  if (turns.length <= CHAT_HISTORY_TURNS) return;
  const old = turns.slice(0, turns.length - CHAT_HISTORY_TURNS);
  const transcript = old.flatMap(historyOf).map((m) => `${m.role === 'user' ? 'OWNER' : 'COPILOT'}: ${m.content}`).join('\n');
  const prior = o.repo.notes(symbol);
  const r = await o.llm.run(chatNotesSpec, { id: old.at(-1)!.at(-1)!.id, symbol, ...(prior ? { prior } : {}), transcript });
  if (!r.value) return; // kept open; the next turn tries again
  o.repo.putNotes(symbol, r.value, o.now);
  o.repo.markCompacted(old.flat().map((m) => m.id));
  o.log?.info({ conversation: conv, turns: old.length }, 'chat: compacted into notes');
}
