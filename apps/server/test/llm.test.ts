import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, ManualClock, createLogger, loadConfig } from '@alpha/core';
import { TradingRepo, openDb } from '@alpha/db';
import { buildLlm, llmProviders, loadModelMap } from '../src/llm.ts';

const T0 = Date.UTC(2026, 11, 5);
const log = createLogger({ level: 'fatal' });
const base = loadConfig({ ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '' });
const trading = () => { const t = new TradingRepo(openDb(':memory:', 'trading')); t.seedDefaults(T0); return t; };
const mapWith = (edit: (m: any) => void) => {
  const m = JSON.parse(readFileSync('config/llm.models.json', 'utf8'));
  edit(m);
  const p = join(mkdtempSync(join(tmpdir(), 'llm-map-')), 'map.json');
  writeFileSync(p, JSON.stringify(m));
  return p;
};

describe('LLM composition root', () => {
  it('the shipped model map loads: known providers, every model priced', () => {
    const map = loadModelMap(base, trading(), T0);
    expect(Object.keys(map.features)).toHaveLength(7);
  });

  it('an unknown provider stops startup', () => {
    const p = mapWith((m) => { m.features.news.fallback = 'nobody:model-x'; });
    expect(() => loadModelMap({ ...base, LLM_MODEL_MAP: p }, trading(), T0)).toThrow(ConfigError);
    expect(() => loadModelMap({ ...base, LLM_MODEL_MAP: p }, trading(), T0)).toThrow(/unknown provider nobody/);
  });

  it('a model with no price stops startup', () => {
    const p = mapWith((m) => { m.features.chat.primary = 'gemini:gemini-9-unpriced'; });
    expect(() => loadModelMap({ ...base, LLM_MODEL_MAP: p }, trading(), T0)).toThrow(/no llm_prices row for gemini:gemini-9-unpriced/);
  });

  it('a missing or broken map file stops startup', () => {
    expect(() => loadModelMap({ ...base, LLM_MODEL_MAP: '/nonexistent/map.json' }, trading(), T0)).toThrow(ConfigError);
  });

  it('with no Gemini backend set, the layer is off and every feature uses its template', () => {
    const llm = buildLlm(base, { trading: trading(), clock: new ManualClock(T0), log });
    expect(llm.enabled('guardian')).toBe(false);
  });

  it('GEMINI_BACKEND needs its key', () => {
    expect(() => loadConfig({ ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '', GEMINI_BACKEND: 'vertex' })).toThrow(/GEMINI_VERTEX_KEY_FILE: required/);
    expect(() => loadConfig({ ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '', GEMINI_BACKEND: 'api-key' })).toThrow(/GEMINI_API_KEY: required/);
  });
});

describe('OpenAI-compatible profiles in the composition root (WP-41)', () => {
  const profilesWith = (edit: (j: any) => void) => {
    const j = JSON.parse(readFileSync('config/llm.providers.json', 'utf8'));
    edit(j);
    const p = join(mkdtempSync(join(tmpdir(), 'llm-prov-')), 'providers.json');
    writeFileSync(p, JSON.stringify(j));
    return p;
  };

  it('the shipped profiles register next to gemini; a profile is off until its key is set', () => {
    const reg = llmProviders(base, {});
    expect(Object.keys(reg)).toEqual(['gemini', 'fireworks', 'zai', 'deepseek', 'qwen']);
    expect(reg.qwen!.make()).toBeNull();
    expect(llmProviders(base, { DASHSCOPE_API_KEY: 'sk-test-0123456789' }).qwen!.make()!.id).toBe('qwen');
  });

  it('moving a feature to a profile model is a model-map change only: its price row comes from the profile', () => {
    const p = mapWith((m) => { m.features.guardian.primary = 'qwen:qwen-flash'; m.features.news.fallback = 'zai:glm-4.7-flashx'; });
    const tr = trading();
    expect(() => loadModelMap({ ...base, LLM_MODEL_MAP: p }, tr, T0)).not.toThrow();
    expect(tr.llmPrice('qwen', 'qwen-flash', T0)).toEqual({ input: 0.05, cached: 0.01, output: 0.4 });
    const llm = buildLlm({ ...base, LLM_MODEL_MAP: p }, { trading: trading(), clock: new ManualClock(T0), log, env: { DASHSCOPE_API_KEY: 'sk-test-0123456789' } });
    expect(llm.enabled('guardian')).toBe(true);
    expect(llm.enabled('chat')).toBe(false);
  });

  it('a provider with no stated data policy cannot serve chat or audits', () => {
    const p = mapWith((m) => { m.features.chat.primary = 'qwen:qwen-flash'; });
    expect(() => loadModelMap({ ...base, LLM_MODEL_MAP: p }, trading(), T0)).toThrow(/features.chat: qwen may serve only guardian, brief, news/);
  });

  it('a profile model with no price row stops startup (deepseek waits for S14)', () => {
    const p = mapWith((m) => { m.features.news.primary = 'deepseek:deepseek-flash'; });
    expect(() => loadModelMap({ ...base, LLM_MODEL_MAP: p }, trading(), T0)).toThrow(/no llm_prices row for deepseek:deepseek-flash/);
  });

  it('a new provider is a profile entry only: no code', () => {
    const prov = profilesWith((j) => j.profiles.push({ name: 'local-vllm', baseUrl: 'http://127.0.0.1:8000/v1', keyEnv: 'VLLM_KEY', dataPolicy: 'no-training', structuredOutput: 'json_schema',
      reasoning: { off: {}, minimal: {}, low: {}, medium: {}, high: {} }, tools: true, images: false,
      prices: [{ model: 'qwen3-8b', effectiveFrom: '2026-12-01', input: 0, cached: 0, output: 0, source: 'https://example.test/free' }] }));
    const p = mapWith((m) => { m.features.chat.fallback = 'local-vllm:qwen3-8b'; });
    expect(() => loadModelMap({ ...base, LLM_MODEL_MAP: p, OPENAI_COMPAT_PROVIDERS: prov }, trading(), T0)).not.toThrow();
  });

  it('a broken profiles file, or a profile named like a built-in provider, stops startup', () => {
    expect(() => llmProviders({ ...base, OPENAI_COMPAT_PROVIDERS: '/nonexistent/providers.json' }, {})).toThrow(ConfigError);
    const clash = profilesWith((j) => { j.profiles[0].name = 'gemini'; });
    expect(() => llmProviders({ ...base, OPENAI_COMPAT_PROVIDERS: clash }, {})).toThrow(/clashes with a built-in provider/);
  });
});
