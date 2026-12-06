import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AppError, type LlmRequest, type Msg } from '@alpha/core';
import { llmProviderContract, type LlmRecording } from '@alpha/contract-tests';
import { ProviderProfile, fromChatResponse, httpTransport, jsonInstruction, openAiCompatProvider, parseProfiles, resolveModel, toChatBody, type ChatBody } from '../src/index.ts';

const PROFILES = parseProfiles(JSON.parse(readFileSync(join(import.meta.dirname, '../../../config/llm.providers.json'), 'utf8')));
const profile = (name: string) => PROFILES.find((p) => p.name === name)!;
const FIX = join(import.meta.dirname, 'fixtures');
interface Fixture { request: LlmRequest; raw: unknown }

// A profile's own recordings once scripts/record.ts has run with its key; until then the documented shape.
for (const p of PROFILES) {
  const dir = existsSync(join(FIX, p.name)) ? join(FIX, p.name) : join(FIX, 'synthetic');
  const load = (name: string): Fixture => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as Fixture;
  llmProviderContract(`openai-compat ${p.name} (${dir.endsWith('synthetic') ? 'documented shape, not recorded' : 'recorded'})`, {
    request: (name: LlmRecording) => load(name).request,
    make: (name: LlmRecording) => openAiCompatProvider(p, async () => load(name).raw),
    makeFailing: () => openAiCompatProvider(p, async () => { throw new Error('HTTP 503'); }),
    makeHanging: () => openAiCompatProvider(p, () => new Promise(() => {})),
  });
}

const syn = (name: string): Fixture => JSON.parse(readFileSync(join(FIX, 'synthetic', `${name}.json`), 'utf8')) as Fixture;
const req = (over: Partial<LlmRequest> = {}): LlmRequest => ({ ...syn('text').request, ...over });
const jsonReq = (over: Partial<LlmRequest> = {}): LlmRequest => ({ ...syn('json').request, ...over });

describe('provider profiles', () => {
  it('the shipped profiles parse: fireworks, zai, deepseek, qwen; the unknown-policy ones are limited to public-data features', () => {
    expect(PROFILES.map((p) => p.name)).toEqual(['fireworks', 'zai', 'deepseek', 'qwen']);
    for (const p of PROFILES.filter((x) => x.dataPolicy === 'unknown')) expect(p.features).toEqual(['guardian', 'brief', 'news']);
    expect(profile('fireworks').features).toBeUndefined();
  });

  it('refuses an unknown data policy without features, a duplicate name and a plain-http remote URL', () => {
    const ok = { name: 'x', baseUrl: 'https://example.test/v1', keyEnv: 'X_KEY', dataPolicy: 'no-training', structuredOutput: 'prompt', reasoning: { off: {}, minimal: {}, low: {}, medium: {}, high: {} }, tools: false, images: false };
    expect(ProviderProfile.safeParse(ok).success).toBe(true);
    expect(ProviderProfile.safeParse({ ...ok, dataPolicy: 'unknown' }).success).toBe(false);
    expect(ProviderProfile.safeParse({ ...ok, baseUrl: 'http://example.test/v1' }).success).toBe(false);
    expect(ProviderProfile.safeParse({ ...ok, baseUrl: 'http://127.0.0.1:8000/v1' }).success).toBe(true);
    expect(() => parseProfiles({ version: 1, profiles: [ok, ok] })).toThrow(/duplicate name x/);
  });

  it('a model override applies on top of the profile (first match)', () => {
    const z = profile('zai');
    expect(resolveModel(z, 'glm-4.7-flashx').structuredOutput).toBe('prompt');
    expect(resolveModel(z, 'glm-5.3-flash').structuredOutput).toBe('json_object');
    expect(resolveModel(z, 'glm-5.3-flash').reasoning.minimal).toEqual({ thinking: { type: 'enabled' }, reasoning_effort: 'low' });
    expect(resolveModel(z, 'glm-4.7-flashx').reasoning.minimal).toEqual({ thinking: { type: 'disabled' } });
  });
});

describe('request mapping', () => {
  it('fireworks: native JSON schema, the cache key, reasoning off at minimal, the context-length guard', () => {
    const b = toChatBody(jsonReq({ cacheKey: 'guardian:v3' }), profile('fireworks'));
    expect(b.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'output', schema: syn('json').request.output!.jsonSchema } });
    expect(b.messages[0]).toEqual({ role: 'system', content: 'You are a terse test endpoint.' });
    expect(b.prompt_cache_key).toBe('guardian:v3');
    expect(b.reasoning_effort).toBe('none');
    expect(b.context_length_exceeded_behavior).toBe('error');
    expect(b.max_tokens).toBe(256);
  });

  it('deepseek: json_object with the schema in the system prompt, thinking off at minimal, on at low', () => {
    const b = toChatBody(jsonReq(), profile('deepseek'));
    expect(b.response_format).toEqual({ type: 'json_object' });
    expect(b.messages[0]!.content).toContain(jsonInstruction(syn('json').request.output!.jsonSchema));
    expect(String(b.messages[0]!.content)).toMatch(/JSON/);
    expect(b.thinking).toEqual({ type: 'disabled' });
    expect(toChatBody(req({ reasoning: 'low' }), profile('deepseek'))).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'low' });
    expect(b.prompt_cache_key).toBeUndefined();
  });

  it('deepseek sends each assistant turn\'s reasoning back; qwen does not', () => {
    const r = syn('tool-result').request;
    const ds = toChatBody(r, profile('deepseek')).messages[2]!;
    expect(ds.reasoning_content).toBe('The user wants the triage view; call the tool.');
    expect(ds.tool_calls).toEqual([{ id: 'call_7f3a', type: 'function', function: { name: 'get_snapshot', arguments: '{"symbol":"BTCUSDT","view":"triage"}' } }]);
    expect(toChatBody(r, profile('qwen')).messages[2]!.reasoning_content).toBeUndefined();
    expect(toChatBody(r, profile('qwen')).messages[3]).toEqual({ role: 'tool', tool_call_id: 'call_7f3a', content: 'BTCUSDT 4h trend=up (HH/HL since E1a2b3c), last 97,250.5' });
  });

  it('qwen: enable_thinking off at minimal, a thinking budget at medium', () => {
    expect(toChatBody(req(), profile('qwen')).enable_thinking).toBe(false);
    expect(toChatBody(req({ reasoning: 'medium' }), profile('qwen'))).toMatchObject({ enable_thinking: true, thinking_budget: 4096 });
  });

  it('zai: glm-4.7-flashx gets the schema in the prompt and no response_format', () => {
    const b = toChatBody(jsonReq({ model: 'glm-4.7-flashx' }), profile('zai'));
    expect(b.response_format).toBeUndefined();
    expect(String(b.messages[0]!.content)).toContain('matches this JSON schema');
    expect(toChatBody(jsonReq({ model: 'glm-5.3-flash' }), profile('zai')).response_format).toEqual({ type: 'json_object' });
  });

  it('tools are sorted by name; an image goes as a data URL; temperature only when set', () => {
    const tools = [{ name: 'b_tool', description: 'b', parameters: { type: 'object' } }, { name: 'a_tool', description: 'a', parameters: { type: 'object' } }];
    const b = toChatBody(req({ tools }), profile('qwen'));
    expect((b.tools as { function: { name: string } }[]).map((t) => t.function.name)).toEqual(['a_tool', 'b_tool']);
    expect(b.temperature).toBeUndefined();
    const msgs: Msg[] = [{ role: 'user', content: 'chart', image: { mime: 'image/png', data: new Uint8Array([1, 2, 3]) } }];
    expect(toChatBody(req({ messages: msgs, temperature: 0 }), profile('qwen'))).toMatchObject({
      temperature: 0,
      messages: [{ role: 'system' }, { role: 'user', content: [{ type: 'text', text: 'chart' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AQID' } }] }],
    });
  });

  it('an image to a profile without images, or a tool result for an unknown call, is AppError LLM_PROVIDER before any request', async () => {
    let sent = 0;
    const p = openAiCompatProvider(profile('deepseek'), async () => { sent++; return syn('text').raw; });
    const img: Msg[] = [{ role: 'user', content: 'chart', image: { mime: 'image/png', data: new Uint8Array([1]) } }];
    const e1 = await p.call(req({ messages: img }), new AbortController().signal).catch((x: unknown) => x);
    expect(e1).toBeInstanceOf(AppError);
    expect(String(e1)).toMatch(/no image support/);
    const orphan: Msg[] = [{ role: 'user', content: 'x' }, { role: 'tool', toolCallId: 'nope', content: '1' }];
    const e2 = await p.call(req({ messages: orphan }), new AbortController().signal).catch((x: unknown) => x);
    expect((e2 as AppError).code).toBe('LLM_PROVIDER');
    expect(String(e2)).toMatch(/answers no earlier tool call/);
    expect(sent).toBe(0);
  });
});

describe('response mapping', () => {
  const choice = (message: object, finish_reason: string, usage: object = {}) => ({ choices: [{ message, finish_reason }], usage });

  it('usage: reasoning tokens come out of completion_tokens; cached from either field', () => {
    const r = fromChatResponse(choice({ content: 'ok' }, 'stop', { prompt_tokens: 5000, completion_tokens: 140, prompt_tokens_details: { cached_tokens: 4096 }, completion_tokens_details: { reasoning_tokens: 100 } }), () => 'c');
    expect(r.usage).toEqual({ input: 5000, cachedInput: 4096, output: 40, reasoning: 100 });
    const ds = fromChatResponse(choice({ content: 'ok' }, 'stop', { prompt_tokens: 300, completion_tokens: 5, prompt_cache_hit_tokens: 256 }), () => 'c');
    expect(ds.usage.cachedInput).toBe(256);
  });

  it('blank JSON content with finish stop is finish = error (the DeepSeek trap); blank text without JSON is not', () => {
    expect(fromChatResponse(choice({ content: '   ' }, 'stop'), () => 'c', true).finish).toBe('error');
    expect(fromChatResponse(choice({ content: '   ' }, 'stop'), () => 'c', false).finish).toBe('stop');
  });

  it('Z.ai "sensitive" is a safety block; an unknown finish reason is an error', () => {
    expect(fromChatResponse(choice({ content: 'x' }, 'sensitive'), () => 'c')).toMatchObject({ finish: 'safety', text: '' });
    expect(fromChatResponse(choice({ content: 'x' }, 'network_error'), () => 'c').finish).toBe('error');
    expect(fromChatResponse({ choices: [] }, () => 'c').finish).toBe('error');
  });

  it('tool arguments that are not a JSON object are finish = error; a call without an id gets one', () => {
    const bad = fromChatResponse(choice({ tool_calls: [{ id: 'c1', function: { name: 'f', arguments: '{oops' } }] }, 'tool_calls'), () => 'c');
    expect(bad.finish).toBe('error');
    const arr = fromChatResponse(choice({ tool_calls: [{ id: 'c1', function: { name: 'f', arguments: '[1]' } }] }, 'tool_calls'), () => 'c');
    expect(arr.finish).toBe('error');
    const ok = fromChatResponse(choice({ tool_calls: [{ function: { name: 'f', arguments: '{"a":1}' } }] }, 'tool_calls'), () => 'call_x');
    expect(ok).toMatchObject({ finish: 'tool', toolCalls: [{ id: 'call_x', name: 'f', args: { a: 1 } }] });
  });

  it('the reasoning text is kept as providerState for the next turn', () => {
    const r = fromChatResponse(syn('tool-call').raw, () => 'c');
    expect(r.providerState).toEqual({ reasoning_content: 'The user wants the triage view; call the tool.' });
    expect(fromChatResponse(syn('text').raw, () => 'c').providerState).toBeUndefined();
  });
});

describe('http transport', () => {
  const fake = (status: number, body: string, seen: { url?: string; init?: RequestInit }) =>
    (async (url: string, init: RequestInit) => { seen.url = url; seen.init = init; return new Response(body, { status }); }) as unknown as typeof fetch;

  it('posts to {baseUrl}/chat/completions with a bearer key and parses JSON after blank keep-alive lines', async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const t = httpTransport(profile('deepseek'), 'sk-test-0123456789', fake(200, '\n\n' + JSON.stringify(syn('text').raw), seen));
    const body = toChatBody(req(), profile('deepseek'));
    const raw = await t(body, new AbortController().signal);
    expect(seen.url).toBe('https://api.deepseek.com/chat/completions');
    expect((seen.init!.headers as Record<string, string>).authorization).toBe('Bearer sk-test-0123456789');
    expect(JSON.parse(String(seen.init!.body)) as ChatBody).toEqual(body);
    expect(raw).toEqual(syn('text').raw);
  });

  it('an HTTP error is AppError LLM_PROVIDER with the status, and never carries the key', async () => {
    const e = await httpTransport(profile('qwen'), 'sk-test-0123456789', fake(401, '{"error":{"code":"invalid_api_key"}}', {}))(toChatBody(req(), profile('qwen')), new AbortController().signal).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe('LLM_PROVIDER');
    expect((e as AppError).details).toEqual({ status: 401 });
    expect(String(e)).toMatch(/HTTP 401 .*invalid_api_key/);
    expect(String(e)).not.toContain('sk-test-0123456789');
  });
});
