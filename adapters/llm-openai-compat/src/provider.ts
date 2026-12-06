import { randomUUID } from 'node:crypto';
import { AppError, type LlmProvider, type LlmRequest, type LlmResponse } from '@alpha/core';
import { fromChatResponse, toChatBody, type ChatBody } from './map.ts';
import type { ProviderProfile } from './profile.ts';

/** What the provider sends: the chat-completions body in, the raw response JSON out. fetch is one transport, a recording another. */
export type ChatTransport = (body: ChatBody, signal: AbortSignal) => Promise<unknown>;

/** HTTP transport: POST {baseUrl}/chat/completions with a bearer key. Plain fetch; the openai SDK adds nothing we use. */
export function httpTransport(p: ProviderProfile, apiKey: string, fetchImpl: typeof fetch = fetch): ChatTransport {
  const url = `${p.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  return async (body, signal) => {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal,
    });
    const text = await res.text();
    if (!res.ok) {
      // the error body names the problem (bad model, bad field); it never holds the key
      throw new AppError('LLM_PROVIDER', `${p.name} ${body.model}: HTTP ${res.status} ${text.slice(0, 200)}`, { status: res.status });
    }
    try {
      // DeepSeek may send blank keep-alive lines before the JSON
      return JSON.parse(text.trim());
    } catch {
      throw new AppError('LLM_PROVIDER', `${p.name} ${body.model}: response is not JSON`);
    }
  };
}

export function createOpenAiCompatProvider(p: ProviderProfile, apiKey: string, fetchImpl?: typeof fetch): LlmProvider {
  return openAiCompatProvider(p, httpTransport(p, apiKey, fetchImpl));
}

export function openAiCompatProvider(p: ProviderProfile, transport: ChatTransport, newCallId: () => string = () => `call_${randomUUID()}`): LlmProvider {
  return {
    id: p.name,
    supports: { tools: p.tools, jsonSchema: p.structuredOutput === 'json_schema' ? 'native' : 'prompt', images: p.images, explicitCache: false, reasoningControl: true },
    async call(req: LlmRequest, signal: AbortSignal): Promise<LlmResponse> {
      let body: ChatBody;
      try {
        body = toChatBody(req, p);
      } catch (e) {
        throw new AppError('LLM_PROVIDER', `${p.name} ${req.model}: ${(e as Error).message}`);
      }
      let raw: unknown;
      try {
        raw = await raceAbort(transport(body, signal), signal);
      } catch (e) {
        if (signal.aborted) throw new AppError('LLM_TIMEOUT', `${p.name} ${req.model}: aborted`);
        if (e instanceof AppError) throw e;
        throw new AppError('LLM_PROVIDER', `${p.name} ${req.model}: ${(e as Error).message}`);
      }
      return fromChatResponse(raw, newCallId, !!req.output);
    },
  };
}

/** Reject as soon as the signal aborts, even if the transport ignores it. */
function raceAbort<T>(pr: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    pr.then(
      (v) => { signal.removeEventListener('abort', onAbort); resolve(v); },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e); },
    );
  });
}
