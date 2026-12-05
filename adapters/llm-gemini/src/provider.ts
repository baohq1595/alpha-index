import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { GoogleGenAI, ApiError } from '@google/genai';
import { AppError, type LlmProvider, type LlmRequest, type LlmResponse } from '@alpha/core';
import { fromGeminiResponse, toGeminiRequest, type GeminiRequest } from './map.ts';

/**
 * Gemini over @google/genai. Two backends, one request shape:
 * - 'api-key': the Gemini Developer API with GEMINI_API_KEY (the design's default);
 * - 'vertex': Vertex AI with a service-account key file (GEMINI_VERTEX_KEY_FILE). The project id is read from the key
 *   file, so it never sits in config or the repo.
 */
export type GeminiBackend =
  | { kind: 'api-key'; apiKey: string }
  | { kind: 'vertex'; keyFile: string; location?: string };

export const GEMINI_SUPPORTS = { tools: true, jsonSchema: 'native', images: true, explicitCache: false, reasoningControl: true } as const;

/** What the provider sends: the mapped request in, the raw response JSON out. The SDK is one transport, a recording another. */
export type GeminiTransport = (req: GeminiRequest, signal: AbortSignal) => Promise<unknown>;

export function createGeminiProvider(backend: GeminiBackend): LlmProvider {
  const ai =
    backend.kind === 'api-key'
      ? new GoogleGenAI({ apiKey: backend.apiKey })
      : new GoogleGenAI({
          vertexai: true,
          project: (JSON.parse(readFileSync(backend.keyFile, 'utf8')) as { project_id: string }).project_id,
          location: backend.location ?? 'global',
          googleAuthOptions: { keyFile: backend.keyFile, scopes: ['https://www.googleapis.com/auth/cloud-platform'] },
        });
  return geminiProvider(async (g, signal) => {
    try {
      const res = await ai.models.generateContent({ model: g.model, contents: g.contents, config: { ...g.config, abortSignal: signal } });
      // the SDK returns a class; keep plain JSON as `raw` so it can be stored and replayed
      return JSON.parse(JSON.stringify({ candidates: res.candidates, promptFeedback: res.promptFeedback, usageMetadata: res.usageMetadata, modelVersion: res.modelVersion }));
    } catch (e) {
      if (e instanceof ApiError) throw new AppError('LLM_PROVIDER', `gemini ${g.model}: HTTP ${e.status}`, { status: e.status });
      throw e;
    }
  });
}

export function geminiProvider(transport: GeminiTransport, newCallId: () => string = () => `call_${randomUUID()}`): LlmProvider {
  return {
    id: 'gemini',
    supports: GEMINI_SUPPORTS,
    async call(req: LlmRequest, signal: AbortSignal): Promise<LlmResponse> {
      const g = toGeminiRequest(req);
      let raw: unknown;
      try {
        raw = await raceAbort(transport(g, signal), signal);
      } catch (e) {
        if (signal.aborted) throw new AppError('LLM_TIMEOUT', `gemini ${req.model}: aborted`);
        if (e instanceof AppError) throw e;
        throw new AppError('LLM_PROVIDER', `gemini ${req.model}: ${(e as Error).message}`);
      }
      return fromGeminiResponse(raw, newCallId);
    },
  };
}

/** Reject as soon as the signal aborts, even if the transport ignores it. */
function raceAbort<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(
      (v) => { signal.removeEventListener('abort', onAbort); resolve(v); },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e); },
    );
  });
}
