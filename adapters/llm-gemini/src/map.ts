import type { LlmRequest, LlmResponse, Msg, ReasoningLevel, ToolCall } from '@alpha/core';

/**
 * Pure mapping between the LlmProvider port and the Gemini generateContent JSON (the same shape on the API-key and
 * the Vertex endpoints). No SDK and no network here, so the contract suite runs on recorded responses.
 */

type Part = Record<string, unknown>;
interface Content { role: 'user' | 'model'; parts: Part[] }
export interface GeminiRequest {
  model: string;
  contents: Content[];
  config: Record<string, unknown>;
}

/** Gemini 3 has no "off": its lowest level is MINIMAL, and the bigger models (3.8 Flash, Gemini 4) start at LOW. */
const LEVEL: Record<Exclude<ReasoningLevel, 'off'>, string> = { minimal: 'MINIMAL', low: 'LOW', medium: 'MEDIUM', high: 'HIGH' };
const ORDER: ReasoningLevel[] = ['off', 'minimal', 'low', 'medium', 'high'];
export function lowestLevel(model: string): Exclude<ReasoningLevel, 'off'> {
  return /^gemini-(3\.8|4)/.test(model) ? 'low' : 'minimal';
}
export function thinkingLevel(model: string, r: ReasoningLevel): string {
  const floor = lowestLevel(model);
  const lvl = ORDER.indexOf(r) < ORDER.indexOf(floor) ? floor : (r as Exclude<ReasoningLevel, 'off'>);
  return LEVEL[lvl];
}

const b64 = (u: Uint8Array): string => Buffer.from(u).toString('base64');

/** The tool name a tool result answers: Gemini's functionResponse needs it, the port only carries the call id. */
function toolName(messages: Msg[], upTo: number, id: string): string {
  for (let i = upTo - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role === 'assistant') for (const c of m.toolCalls ?? []) if (c.id === id) return c.name;
  }
  throw new Error(`tool result ${id} answers no earlier tool call`);
}

export function toGeminiRequest(req: LlmRequest): GeminiRequest {
  const contents: Content[] = [];
  const push = (role: Content['role'], parts: Part[]) => {
    const last = contents[contents.length - 1];
    // consecutive tool results go into one user turn, as Gemini expects
    if (last && last.role === role && role === 'user' && parts.every((p) => 'functionResponse' in p) && last.parts.every((p) => 'functionResponse' in p)) last.parts.push(...parts);
    else contents.push({ role, parts });
  };
  req.messages.forEach((m, i) => {
    if (m.role === 'user') {
      const parts: Part[] = [{ text: m.content }];
      if (m.image) parts.push({ inlineData: { mimeType: m.image.mime, data: b64(m.image.data) } });
      push('user', parts);
    } else if (m.role === 'assistant') {
      // the model's own parts carry the thought signatures Gemini wants back on the next turn
      if (Array.isArray(m.providerState)) push('model', m.providerState as Part[]);
      else {
        const parts: Part[] = m.content ? [{ text: m.content }] : [];
        for (const c of m.toolCalls ?? []) parts.push({ functionCall: { id: c.id, name: c.name, args: c.args } });
        push('model', parts);
      }
    } else {
      push('user', [{ functionResponse: { id: m.toolCallId, name: toolName(req.messages, i, m.toolCallId), response: { content: m.content } } }]);
    }
  });

  const config: Record<string, unknown> = {
    systemInstruction: req.system,
    maxOutputTokens: req.maxOutputTokens,
    thinkingConfig: { thinkingLevel: thinkingLevel(req.model, req.reasoning), includeThoughts: false },
  };
  if (req.temperature !== undefined) config.temperature = req.temperature;
  if (req.mediaResolution) config.mediaResolution = `MEDIA_RESOLUTION_${req.mediaResolution.toUpperCase()}`;
  if (req.output) {
    config.responseMimeType = 'application/json';
    config.responseJsonSchema = req.output.jsonSchema;
  }
  if (req.tools?.length) {
    const sorted = [...req.tools].sort((a, b) => a.name.localeCompare(b.name));
    config.tools = [{ functionDeclarations: sorted.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }];
  }
  return { model: req.model, contents, config };
}

const SAFETY = new Set(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT']);

interface RawResponse {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

export function fromGeminiResponse(raw: unknown, newCallId: () => string): LlmResponse {
  const r = raw as RawResponse;
  const u = r.usageMetadata ?? {};
  const usage = {
    input: u.promptTokenCount ?? 0,
    cachedInput: u.cachedContentTokenCount ?? 0,
    output: u.candidatesTokenCount ?? 0,
    reasoning: u.thoughtsTokenCount ?? 0,
  };
  const cand = r.candidates?.[0];
  if (!cand) {
    return { text: '', toolCalls: [], finish: r.promptFeedback?.blockReason ? 'safety' : 'error', usage, raw };
  }
  const parts = cand.content?.parts ?? [];
  const text = parts.filter((p) => typeof p.text === 'string' && p.thought !== true).map((p) => p.text as string).join('');
  const toolCalls: ToolCall[] = parts
    .filter((p) => p.functionCall)
    .map((p) => {
      const fc = p.functionCall as { id?: string; name: string; args?: unknown };
      return { id: fc.id ?? newCallId(), name: fc.name, args: fc.args ?? {} };
    });
  const fr = cand.finishReason ?? 'STOP';
  const finish: LlmResponse['finish'] =
    fr === 'MAX_TOKENS' ? 'length' : SAFETY.has(fr) ? 'safety' : fr === 'STOP' ? (toolCalls.length ? 'tool' : 'stop') : 'error';
  // echo the model's parts back with the ids we gave the calls, so thought signatures and call ids line up
  let k = 0;
  const providerState = parts.map((p) =>
    p.functionCall ? { ...p, functionCall: { ...(p.functionCall as object), id: toolCalls[k++]!.id } } : p,
  );
  return { text, toolCalls, finish, usage, providerState, raw };
}
