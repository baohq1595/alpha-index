import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LlmRequest, Msg } from '@alpha/core';
import { llmProviderContract, type LlmRecording } from '@alpha/contract-tests';
import { fromGeminiResponse, geminiProvider, thinkingLevel, toGeminiRequest } from '../src/index.ts';

interface Fixture { request: LlmRequest; raw: unknown }
const load = (name: string): Fixture => JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', `${name}.json`), 'utf8')) as Fixture;

llmProviderContract('gemini (recorded on Vertex, 5 Dec 2026)', {
  request: (name: LlmRecording) => load(name).request,
  make: (name: LlmRecording) => geminiProvider(async () => load(name).raw),
  makeFailing: () => geminiProvider(async () => { throw new Error('HTTP 503'); }),
  makeHanging: () => geminiProvider(() => new Promise(() => {})),
});

describe('gemini request mapping', () => {
  it('maps reasoning to the thinking level, raised to the lowest level a model takes', () => {
    expect(thinkingLevel('gemini-3.1-flash-lite', 'minimal')).toBe('MINIMAL');
    expect(thinkingLevel('gemini-3.1-flash-lite', 'off')).toBe('MINIMAL');
    expect(thinkingLevel('gemini-3.5-flash-lite', 'low')).toBe('LOW');
    expect(thinkingLevel('gemini-3.8-flash', 'minimal')).toBe('LOW');
    expect(thinkingLevel('gemini-4-hydrogen', 'off')).toBe('LOW');
    expect(thinkingLevel('gemini-3.8-flash', 'medium')).toBe('MEDIUM');
  });

  it('maps system, JSON schema, sorted tools and the output cap', () => {
    const json = toGeminiRequest(load('json').request);
    expect(json.config.systemInstruction).toBe('You are a terse test endpoint.');
    expect(json.config.responseMimeType).toBe('application/json');
    expect(json.config.responseJsonSchema).toEqual(load('json').request.output!.jsonSchema);
    expect(json.config.maxOutputTokens).toBe(256);
    const tools = toGeminiRequest({
      ...load('text').request,
      tools: [
        { name: 'b_tool', description: 'b', parameters: { type: 'object' } },
        { name: 'a_tool', description: 'a', parameters: { type: 'object' } },
      ],
    });
    const decl = (tools.config.tools as { functionDeclarations: { name: string }[] }[])[0]!.functionDeclarations;
    expect(decl.map((d) => d.name)).toEqual(['a_tool', 'b_tool']);
  });

  it('a tool round trip sends back the model parts with their thought signature, and the result under the tool name', () => {
    const g = toGeminiRequest(load('tool-result').request);
    expect(g.contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    const modelPart = g.contents[1]!.parts[0]!;
    expect(modelPart.thoughtSignature).toEqual(expect.any(String));
    const fr = g.contents[2]!.parts[0]!.functionResponse as { name: string; id: string };
    expect(fr.name).toBe('get_snapshot');
    expect(fr.id).toBe((modelPart.functionCall as { id: string }).id);
  });

  it('an image goes inline as base64', () => {
    const msgs: Msg[] = [{ role: 'user', content: 'chart', image: { mime: 'image/png', data: new Uint8Array([1, 2, 3]) } }];
    const g = toGeminiRequest({ ...load('text').request, messages: msgs });
    expect(g.contents[0]!.parts[1]).toEqual({ inlineData: { mimeType: 'image/png', data: 'AQID' } });
  });

  it('a tool result for an unknown call is refused', () => {
    const msgs: Msg[] = [{ role: 'user', content: 'x' }, { role: 'tool', toolCallId: 'nope', content: '1' }];
    expect(() => toGeminiRequest({ ...load('text').request, messages: msgs })).toThrow(/answers no earlier tool call/);
  });
});

describe('gemini response mapping', () => {
  it('reads usage, with thinking tokens apart from output', () => {
    const r = fromGeminiResponse({ candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5000, cachedContentTokenCount: 4096, candidatesTokenCount: 40, thoughtsTokenCount: 87 } }, () => 'c');
    expect(r.usage).toEqual({ input: 5000, cachedInput: 4096, output: 40, reasoning: 87 });
  });

  it('drops thought parts from the text and gives a call without an id one', () => {
    const r = fromGeminiResponse({ candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: 'answer' }, { functionCall: { name: 'f', args: { a: 1 } } }] }, finishReason: 'STOP' }] }, () => 'call_x');
    expect(r.text).toBe('answer');
    expect(r.toolCalls).toEqual([{ id: 'call_x', name: 'f', args: { a: 1 } }]);
    expect((r.providerState as { functionCall?: { id: string } }[])[2]!.functionCall!.id).toBe('call_x');
  });

  it('a blocked prompt (no candidate) is finish = safety', () => {
    const f = load('prompt-blocked');
    expect(fromGeminiResponse(f.raw, () => 'c').finish).toBe('safety');
  });
});
