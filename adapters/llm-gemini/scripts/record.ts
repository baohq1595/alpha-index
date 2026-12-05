// Records the fixtures the LlmProvider contract suite replays (tiny calls, well under a cent in all):
//   GEMINI_BACKEND=vertex pnpm exec tsx adapters/llm-gemini/scripts/record.ts
// Reads GEMINI_BACKEND and its key from .env. A fixture holds the port request and the raw response only: no key,
// no project id, no response id.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LlmRequest, LlmResponse } from '@alpha/core';
import { createGeminiProvider, type GeminiBackend } from '../src/index.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env;
const backend: GeminiBackend =
  env.GEMINI_BACKEND === 'vertex'
    ? { kind: 'vertex', keyFile: env.GEMINI_VERTEX_KEY_FILE!, location: env.GEMINI_VERTEX_LOCATION || 'global' }
    : { kind: 'api-key', apiKey: env.GEMINI_API_KEY! };
const p = createGeminiProvider(backend);
const dir = join(import.meta.dirname, '../test/fixtures');

async function record(name: string, req: LlmRequest): Promise<LlmResponse> {
  const t0 = Date.now();
  const res = await p.call(req, AbortSignal.timeout(60_000));
  const stored = { ...req, messages: req.messages.map((m) => ('image' in m && m.image ? { ...m, image: { mime: m.image.mime, data: [...m.image.data] } } : m)) };
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ recordedAt: new Date().toISOString(), request: stored, raw: res.raw }, null, 2) + '\n');
  console.log(name, `${Date.now() - t0}ms`, res.finish, JSON.stringify(res.usage), JSON.stringify(res.text.slice(0, 60)), res.toolCalls.map((c) => c.name).join(','));
  return res;
}

const base = { system: 'You are a terse test endpoint.', reasoning: 'minimal' as const, maxOutputTokens: 256 };

await record('text', { ...base, model: 'gemini-3.1-flash-lite', messages: [{ role: 'user', content: 'Reply with the single word: ok' }] });

await record('json', {
  ...base,
  model: 'gemini-3.5-flash-lite',
  messages: [{ role: 'user', content: 'Price 101.2 broke above level L1a2b3c at 100.0 on the 4h close. Verdict?' }],
  output: {
    jsonSchema: {
      type: 'object',
      properties: { verdict: { type: 'string', enum: ['HOLD', 'TIGHTEN', 'INVALIDATED'] }, cites: { type: 'array', items: { type: 'string' } }, reason: { type: 'string' } },
      required: ['verdict', 'cites', 'reason'],
    },
  },
});

const tools = [
  { name: 'get_snapshot', description: 'Rendered snapshot view of a symbol', parameters: { type: 'object', properties: { symbol: { type: 'string' }, view: { type: 'string', enum: ['triage', 'plan'] } }, required: ['symbol', 'view'] } },
];
const ask = { role: 'user' as const, content: 'Use the tool to get the triage view of BTCUSDT, then tell me its trend in one line.' };
const t1 = await record('tool-call', { ...base, model: 'gemini-3.5-flash-lite', reasoning: 'low', tools, messages: [ask] });
const call = t1.toolCalls[0]!;
await record('tool-result', {
  ...base,
  model: 'gemini-3.5-flash-lite',
  reasoning: 'low',
  tools,
  messages: [
    ask,
    { role: 'assistant', content: t1.text, toolCalls: t1.toolCalls, providerState: t1.providerState },
    { role: 'tool', toolCallId: call.id, content: 'BTCUSDT 4h trend=up (HH/HL since E1a2b3c), last 97,250.5' },
  ],
});

await record('length', { ...base, model: 'gemini-3.1-flash-lite', maxOutputTokens: 16, messages: [{ role: 'user', content: 'Count from 1 to 100, comma separated.' }] });

await record('judge-low', { ...base, model: 'gemini-3.8-flash', reasoning: 'low', messages: [{ role: 'user', content: 'Reply with the single word: ok' }] });

