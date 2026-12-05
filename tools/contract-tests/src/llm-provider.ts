import { describe, expect, it } from 'vitest';
import { AppError, type LlmProvider, type LlmRequest } from '@alpha/core';

/** The recordings every LLM adapter ships: one port request and the provider's answer to it. */
export const LLM_RECORDINGS = ['text', 'json', 'tool-call', 'tool-result', 'length', 'safety'] as const;
export type LlmRecording = (typeof LLM_RECORDINGS)[number];

export interface LlmProviderSuiteOptions {
  /** the port request of a recording */
  request: (name: LlmRecording) => LlmRequest;
  /** the adapter replaying that recording (no network) */
  make: (name: LlmRecording) => LlmProvider;
  /** the adapter over a transport that fails (HTTP 5xx or a network error) */
  makeFailing: () => LlmProvider;
  /** the adapter over a transport that never answers */
  makeHanging: () => LlmProvider;
}

const call = (o: LlmProviderSuiteOptions, name: LlmRecording) => o.make(name).call(o.request(name), new AbortController().signal);

/**
 * Shared LlmProvider suite (WP-21): text, a JSON-schema answer, a tool call and its round trip, `finish = length`,
 * a safety block, usage mapping, and errors as AppError codes (LLM_PROVIDER, LLM_TIMEOUT) the pipeline can act on.
 */
export function llmProviderContract(name: string, o: LlmProviderSuiteOptions): void {
  describe(`LlmProvider contract: ${name}`, () => {
    it('declares an id and its capabilities', () => {
      const p = o.make('text');
      expect(p.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(['native', 'prompt']).toContain(p.supports.jsonSchema);
      for (const k of ['tools', 'images', 'explicitCache', 'reasoningControl'] as const) expect(typeof p.supports[k]).toBe('boolean');
    });

    it('a plain answer is text with finish = stop and usage in whole tokens', async () => {
      const r = await call(o, 'text');
      expect(r.finish).toBe('stop');
      expect(r.text.trim().length).toBeGreaterThan(0);
      expect(r.toolCalls).toEqual([]);
      for (const v of Object.values(r.usage)) expect(Number.isInteger(v) && v >= 0).toBe(true);
      expect(r.usage.input).toBeGreaterThan(0);
      expect(r.usage.output).toBeGreaterThan(0);
      expect(r.usage.cachedInput).toBeLessThanOrEqual(r.usage.input);
    });

    it('a JSON-schema request answers JSON with the required keys', async () => {
      const req = o.request('json');
      const r = await call(o, 'json');
      expect(r.finish).toBe('stop');
      const v = JSON.parse(r.text) as Record<string, unknown>;
      for (const k of (req.output!.jsonSchema.required as string[]) ?? []) expect(v).toHaveProperty(k);
    });

    it('a tool call has an id, a declared tool name and object args, with finish = tool', async () => {
      const req = o.request('tool-call');
      const r = await call(o, 'tool-call');
      expect(r.finish).toBe('tool');
      expect(r.toolCalls.length).toBeGreaterThan(0);
      for (const c of r.toolCalls) {
        expect(c.id.length).toBeGreaterThan(0);
        expect(req.tools!.map((t) => t.name)).toContain(c.name);
        expect(typeof c.args).toBe('object');
      }
    });

    it('a tool result goes back and the model answers in text', async () => {
      const req = o.request('tool-result');
      const r = await call(o, 'tool-result');
      expect(req.messages.some((m) => m.role === 'tool')).toBe(true);
      expect(r.finish).toBe('stop');
      expect(r.text.trim().length).toBeGreaterThan(0);
    });

    it('hitting maxOutputTokens is finish = length (the pipeline treats it as a failure)', async () => {
      const r = await call(o, 'length');
      expect(r.finish).toBe('length');
    });

    it('a safety block is finish = safety with no text', async () => {
      const r = await call(o, 'safety');
      expect(r.finish).toBe('safety');
      expect(r.text).toBe('');
      expect(r.toolCalls).toEqual([]);
    });

    it('a failing provider throws AppError LLM_PROVIDER', async () => {
      const e = await o.makeFailing().call(o.request('text'), new AbortController().signal).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('LLM_PROVIDER');
    });

    it('an abort ends a hanging call with AppError LLM_TIMEOUT', async () => {
      const ac = new AbortController();
      const pending = o.makeHanging().call(o.request('text'), ac.signal).catch((x: unknown) => x);
      ac.abort();
      const e = await pending;
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('LLM_TIMEOUT');
    });
  });
}
