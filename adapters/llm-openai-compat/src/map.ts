import type { LlmRequest, LlmResponse, Msg, ToolCall } from '@alpha/core';
import { resolveModel, type ProviderProfile } from './profile.ts';

/**
 * Pure mapping between the LlmProvider port and the OpenAI chat-completions JSON, shaped by a provider profile. No
 * network here, so the contract suite runs on recorded (or documented) responses.
 */

export type ChatBody = Record<string, unknown> & { model: string; messages: ChatMessage[] };
type ChatMessage = Record<string, unknown> & { role: 'system' | 'user' | 'assistant' | 'tool' };

/** What this adapter keeps in LlmResponse.providerState: the reasoning text, for providers that want it back. */
export interface CompatState { reasoning_content?: string }

/** The schema instruction for providers without native JSON-schema output. It names "JSON", which json_object needs. */
export function jsonInstruction(schema: unknown): string {
  return `Answer with one JSON object only, no prose and no code fence, that matches this JSON schema:\n${JSON.stringify(schema)}`;
}

const b64 = (u: Uint8Array): string => Buffer.from(u).toString('base64');

function message(m: Msg, echoReasoning: boolean): ChatMessage {
  if (m.role === 'user') {
    if (!m.image) return { role: 'user', content: m.content };
    return { role: 'user', content: [{ type: 'text', text: m.content }, { type: 'image_url', image_url: { url: `data:${m.image.mime};base64,${b64(m.image.data)}` } }] };
  }
  if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
  const out: ChatMessage = { role: 'assistant', content: m.content || null };
  if (m.toolCalls?.length) {
    out.tool_calls = m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) } }));
  }
  const rc = (m.providerState as CompatState | undefined)?.reasoning_content;
  if (echoReasoning && typeof rc === 'string') out.reasoning_content = rc;
  return out;
}

export function toChatBody(req: LlmRequest, p: ProviderProfile): ChatBody {
  if (req.tools?.length && !p.tools) throw new Error(`${p.name} profile has no tool support`);
  if (req.messages.some((m) => m.role === 'user' && m.image) && !p.images) throw new Error(`${p.name} profile has no image support`);
  const r = resolveModel(p, req.model);
  const ids = new Set(req.messages.flatMap((m) => (m.role === 'assistant' ? (m.toolCalls ?? []).map((c) => c.id) : [])));
  for (const m of req.messages) if (m.role === 'tool' && !ids.has(m.toolCallId)) throw new Error(`tool result ${m.toolCallId} answers no earlier tool call`);

  const wantsJson = !!req.output;
  const system = wantsJson && r.structuredOutput !== 'json_schema' ? `${req.system}\n\n${jsonInstruction(req.output!.jsonSchema)}` : req.system;
  const body: ChatBody = {
    ...r.extraBody,
    ...r.reasoning[req.reasoning],
    model: req.model,
    messages: [{ role: 'system', content: system }, ...req.messages.map((m) => message(m, p.echoReasoning))],
    max_tokens: req.maxOutputTokens,
  };
  if (req.temperature !== undefined) body.temperature = req.temperature;
  if (wantsJson && r.structuredOutput === 'json_schema') {
    body.response_format = { type: 'json_schema', json_schema: { name: 'output', schema: req.output!.jsonSchema, ...(p.jsonSchemaStrict ? { strict: true } : {}) } };
  } else if (wantsJson && r.structuredOutput === 'json_object') {
    body.response_format = { type: 'json_object' };
  }
  if (req.tools?.length) {
    const sorted = [...req.tools].sort((a, b) => a.name.localeCompare(b.name));
    body.tools = sorted.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
  }
  if (req.cacheKey && p.cacheKeyField) body[p.cacheKeyField] = req.cacheKey;
  return body;
}

interface RawChoice {
  message?: { content?: string | { type?: string; text?: string }[] | null; reasoning_content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] };
  finish_reason?: string | null;
}
interface RawResponse {
  choices?: RawChoice[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_cache_hit_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number } | null;
    completion_tokens_details?: { reasoning_tokens?: number } | null;
  };
}

/** Finish reasons that mean the provider filtered the answer (OpenAI and Fireworks: content_filter; Z.ai: sensitive). */
const SAFETY = new Set(['content_filter', 'sensitive']);

/**
 * `wantsJson`: the request asked for JSON. DeepSeek can answer blank content with finish_reason stop in JSON mode;
 * that is finish = error, so the pipeline retries or falls back instead of failing the parse.
 */
export function fromChatResponse(raw: unknown, newCallId: () => string, wantsJson = false): LlmResponse {
  const r = raw as RawResponse;
  const u = r.usage ?? {};
  const reasoning = u.completion_tokens_details?.reasoning_tokens ?? 0;
  // completion_tokens includes the reasoning tokens; the port keeps them apart (both bill at the output price)
  const usage = {
    input: u.prompt_tokens ?? 0,
    cachedInput: u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0,
    output: Math.max(0, (u.completion_tokens ?? 0) - reasoning),
    reasoning,
  };
  const choice = r.choices?.[0];
  if (!choice) return { text: '', toolCalls: [], finish: 'error', usage, raw };
  const msg = choice.message ?? {};
  const fr = choice.finish_reason ?? 'stop';
  if (SAFETY.has(fr)) return { text: '', toolCalls: [], finish: 'safety', usage, raw };

  const text = typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content) ? msg.content.map((c) => c.text ?? '').join('') : '';
  let badArgs = false;
  const toolCalls: ToolCall[] = (msg.tool_calls ?? []).map((c) => {
    let args: unknown = {};
    try {
      args = c.function?.arguments ? JSON.parse(c.function.arguments) : {};
    } catch {
      badArgs = true;
    }
    if (typeof args !== 'object' || args === null || Array.isArray(args)) badArgs = true;
    return { id: c.id || newCallId(), name: c.function?.name ?? '', args };
  });
  if (toolCalls.some((c) => !c.name)) badArgs = true;

  let finish: LlmResponse['finish'] =
    fr === 'length' ? 'length' : fr === 'tool_calls' || fr === 'function_call' ? 'tool' : fr === 'stop' ? (toolCalls.length ? 'tool' : 'stop') : 'error';
  if (badArgs) finish = 'error';
  if (finish === 'stop' && wantsJson && !text.trim()) finish = 'error';
  const providerState: CompatState | undefined = typeof msg.reasoning_content === 'string' && msg.reasoning_content ? { reasoning_content: msg.reasoning_content } : undefined;
  return { text, toolCalls, finish, usage, ...(providerState ? { providerState } : {}), raw };
}
