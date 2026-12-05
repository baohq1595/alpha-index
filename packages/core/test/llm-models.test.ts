import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, LLM_FEATURES, parseModelMap, splitModelRef } from '../src/index.ts';

const file = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'config', 'llm.models.json'), 'utf8'));
const clone = () => structuredClone(file);

describe('LLM model map', () => {
  it('the committed config/llm.models.json parses, covers every feature and fits the $2.00 global cap', () => {
    const m = parseModelMap(file, 2);
    expect(Object.keys(m.features).sort()).toEqual([...LLM_FEATURES].sort());
    expect(Object.values(m.budgets).reduce((s, b) => s + b.dailyUsd, 0)).toBeCloseTo(2, 9);
  });
  it('refuses budgets that add up past the global cap', () => {
    expect(() => parseModelMap(file, 1.5)).toThrow(ConfigError);
  });
  it('refuses a missing feature, an unknown budget, a bad model ref and an unknown reasoning level', () => {
    const missing = clone();
    delete missing.features.news;
    expect(() => parseModelMap(missing, 2)).toThrow(/features\.news/);
    const budget = clone();
    budget.features.chat.budget = 'nope';
    expect(() => parseModelMap(budget, 2)).toThrow(/unknown budget nope/);
    const ref = clone();
    ref.features.chat.primary = 'gemini-3.5-flash-lite';
    expect(() => parseModelMap(ref, 2)).toThrow(/provider:model/);
    const level = clone();
    level.features.guardian.reasoning = 'tiny';
    expect(() => parseModelMap(level, 2)).toThrow(ConfigError);
  });
  it('refuses a judge on the same model as bull and bear', () => {
    const m = clone();
    m.features.audit_judge.primary = m.features.audit_argue.primary;
    expect(() => parseModelMap(m, 2)).toThrow(/different model/);
  });
  it('splits provider:model at the first colon', () => {
    expect(splitModelRef('gemini:gemini-3.1-flash-lite')).toEqual({ provider: 'gemini', model: 'gemini-3.1-flash-lite' });
    expect(splitModelRef('fireworks:accounts/fireworks/models/glm-5p3:flash')).toEqual({ provider: 'fireworks', model: 'accounts/fireworks/models/glm-5p3:flash' });
  });
});
