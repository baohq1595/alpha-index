// Records one profile's fixtures for the LlmProvider contract suite (spikes S7 and S14; tiny calls, well under a cent):
//   pnpm exec tsx adapters/llm-openai-compat/scripts/record.ts <profile> <model>
//   e.g. qwen qwen-flash · deepseek deepseek-flash · zai glm-4.7-flashx · fireworks <a Fireworks model id>
// Reads the profile's key variable from .env. Writes test/fixtures/<profile>/; the suite then uses those instead of
// the documented shape. A safety block cannot be triggered with a harmless prompt, so safety.json is copied from
// the documented shape. A fixture holds the port request and the raw response only: no key, no response id.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LlmRequest, LlmResponse } from '@alpha/core';
import { createOpenAiCompatProvider, parseProfiles } from '../src/index.ts';

const [name, model] = process.argv.slice(2);
if (!name || !model) throw new Error('usage: record.ts <profile> <model>');
if (existsSync('.env')) process.loadEnvFile('.env');
const profile = parseProfiles(JSON.parse(readFileSync(process.env.OPENAI_COMPAT_PROVIDERS || 'config/llm.providers.json', 'utf8'))).find((p) => p.name === name);
if (!profile) throw new Error(`no profile ${name}`);
const key = process.env[profile.keyEnv];
if (!key) throw new Error(`${profile.keyEnv} is not set`);
const p = createOpenAiCompatProvider(profile, key);
const fix = join(import.meta.dirname, '../test/fixtures');
const dir = join(fix, name);
mkdirSync(dir, { recursive: true });

async function record(file: string, req: LlmRequest): Promise<LlmResponse> {
  const t0 = Date.now();
  const res = await p.call(req, AbortSignal.timeout(60_000));
  const raw = { ...(res.raw as Record<string, unknown>) };
  delete raw.id;
  writeFileSync(join(dir, `${file}.json`), JSON.stringify({ recordedAt: new Date().toISOString(), request: req, raw }, null, 2) + '\n');
  console.log(file, `${Date.now() - t0}ms`, res.finish, JSON.stringify(res.usage), JSON.stringify(res.text.slice(0, 60)), res.toolCalls.map((c) => c.name).join(','));
  return res;
}

const base = { model, system: 'You are a terse test endpoint.', reasoning: 'minimal' as const, maxOutputTokens: 256 };
await record('text', { ...base, messages: [{ role: 'user', content: 'Reply with the single word: ok' }] });
await record('json', {
  ...base,
  messages: [{ role: 'user', content: 'Price 101.2 broke above level L1a2b3c at 100.0 on the 4h close. Verdict?' }],
  output: { jsonSchema: { type: 'object', properties: { verdict: { type: 'string', enum: ['HOLD', 'TIGHTEN', 'INVALIDATED'] }, cites: { type: 'array', items: { type: 'string' } }, reason: { type: 'string' } }, required: ['verdict', 'cites', 'reason'] } },
});
// repeated prefix: the second call shows whether the provider reports cached tokens (S7)
await record('json', { ...base, cacheKey: 'record:json', messages: [{ role: 'user', content: 'Price 101.2 broke above level L1a2b3c at 100.0 on the 4h close. Verdict?' }], output: JSON.parse(readFileSync(join(dir, 'json.json'), 'utf8')).request.output });
const tools = [{ name: 'get_snapshot', description: 'Rendered snapshot view of a symbol', parameters: { type: 'object', properties: { symbol: { type: 'string' }, view: { type: 'string', enum: ['triage', 'plan'] } }, required: ['symbol', 'view'] } }];
const ask = { role: 'user' as const, content: 'Use the tool to get the triage view of BTCUSDT, then tell me its trend in one line.' };
const t1 = await record('tool-call', { ...base, reasoning: 'low', tools, messages: [ask] });
const call = t1.toolCalls[0];
if (!call) throw new Error('the model made no tool call');
await record('tool-result', {
  ...base, reasoning: 'low', tools,
  messages: [ask, { role: 'assistant', content: t1.text, toolCalls: t1.toolCalls, providerState: t1.providerState }, { role: 'tool', toolCallId: call.id, content: 'BTCUSDT 4h trend=up (HH/HL since E1a2b3c), last 97,250.5' }],
});
await record('length', { ...base, maxOutputTokens: 8, messages: [{ role: 'user', content: 'List ten crypto exchanges, one per line, with a sentence on each.' }] });
copyFileSync(join(fix, 'synthetic', 'safety.json'), join(dir, 'safety.json'));
console.log(`fixtures in ${dir}; run pnpm exec vitest run adapters/llm-openai-compat`);
