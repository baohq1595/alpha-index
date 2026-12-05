import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, ManualClock, createLogger, loadConfig } from '@alpha/core';
import { TradingRepo, openDb } from '@alpha/db';
import { buildLlm, loadModelMap } from '../src/llm.ts';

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
