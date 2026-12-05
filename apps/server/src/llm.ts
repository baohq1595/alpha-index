import { readFileSync } from 'node:fs';
import { ConfigError, parseModelMap, splitModelRef, type Clock, type Config, type LlmModelMap, type LlmProvider, type Logger } from '@alpha/core';
import { LlmRepo, type TradingRepo } from '@alpha/db';
import { createLlm, type CapNotice, type Llm } from '@alpha/llm';
import { createGeminiProvider } from '@alpha/adapter-llm-gemini';

type LlmConfig = Pick<Config, 'LLM_MODEL_MAP' | 'LLM_GLOBAL_DAILY_CAP_USD' | 'LLM_TIMEOUT_MS' | 'GEMINI_BACKEND' | 'GEMINI_API_KEY' | 'GEMINI_VERTEX_KEY_FILE' | 'GEMINI_VERTEX_LOCATION'>;

/**
 * Provider names in the model map → LlmProvider adapters, here in the composition root only (WP-21). A factory
 * returns null when its keys are not set: that provider's features then fail over or use their templates.
 */
export const LLM_PROVIDERS: Readonly<Record<string, (cfg: LlmConfig) => LlmProvider | null>> = {
  gemini: (cfg) =>
    cfg.GEMINI_BACKEND === 'api-key' ? createGeminiProvider({ kind: 'api-key', apiKey: cfg.GEMINI_API_KEY! })
    : cfg.GEMINI_BACKEND === 'vertex' ? createGeminiProvider({ kind: 'vertex', keyFile: cfg.GEMINI_VERTEX_KEY_FILE!, location: cfg.GEMINI_VERTEX_LOCATION })
    : null,
};

/** Read and check the model map: its shape, known providers, and a price for every model it names. */
export function loadModelMap(cfg: LlmConfig, trading: TradingRepo, t: number): LlmModelMap {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(cfg.LLM_MODEL_MAP, 'utf8'));
  } catch (e) {
    throw new ConfigError([`LLM_MODEL_MAP ${cfg.LLM_MODEL_MAP}: ${(e as Error).message}`]);
  }
  const map = parseModelMap(json, cfg.LLM_GLOBAL_DAILY_CAP_USD);
  const issues: string[] = [];
  for (const [f, e] of Object.entries(map.features)) {
    for (const ref of [e.primary, e.fallback].filter((r): r is string => !!r)) {
      const { provider, model } = splitModelRef(ref);
      if (!LLM_PROVIDERS[provider]) issues.push(`LLM model map features.${f}: unknown provider ${provider}`);
      else if (!trading.llmPrice(provider, model, t)) issues.push(`LLM model map features.${f}: no llm_prices row for ${ref}`);
    }
  }
  if (issues.length) throw new ConfigError(issues);
  return map;
}

export function buildLlm(cfg: LlmConfig, deps: { trading: TradingRepo; clock: Clock; log: Logger; onCap?: (n: CapNotice) => void }): Llm {
  const { trading, clock, log } = deps;
  const map = loadModelMap(cfg, trading, clock.now());
  const providers = new Map<string, LlmProvider>();
  const named = new Set(Object.values(map.features).flatMap((e) => [e.primary, e.fallback].filter((r): r is string => !!r).map((r) => splitModelRef(r).provider)));
  for (const name of named) {
    const p = LLM_PROVIDERS[name]!(cfg);
    if (p) providers.set(name, p);
  }
  log.info({ providers: [...providers.keys()], off: [...named].filter((n) => !providers.has(n)) }, providers.size ? 'llm ready' : 'llm off: no provider configured, features use templates');
  return createLlm({
    map, providers, repo: new LlmRepo(trading.db), clock, log,
    price: (provider, model, t) => trading.llmPrice(provider, model, t),
    globalDailyCapUsd: cfg.LLM_GLOBAL_DAILY_CAP_USD,
    timeoutMs: cfg.LLM_TIMEOUT_MS,
    ...(deps.onCap ? { onCap: deps.onCap } : {}),
  });
}
