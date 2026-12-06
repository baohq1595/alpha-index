import { readFileSync } from 'node:fs';
import { ConfigError, parseModelMap, registerSecrets, splitModelRef, type Clock, type Config, type LlmModelMap, type LlmProvider, type Logger } from '@alpha/core';
import { LlmRepo, type TradingRepo } from '@alpha/db';
import { createLlm, type CapNotice, type Llm } from '@alpha/llm';
import { createGeminiProvider } from '@alpha/adapter-llm-gemini';
import { createOpenAiCompatProvider, parseProfiles, type ProviderProfile } from '@alpha/adapter-llm-openai-compat';

export type LlmConfig = Pick<Config, 'LLM_MODEL_MAP' | 'OPENAI_COMPAT_PROVIDERS' | 'LLM_GLOBAL_DAILY_CAP_USD' | 'LLM_TIMEOUT_MS' | 'GEMINI_BACKEND' | 'GEMINI_API_KEY' | 'GEMINI_VERTEX_KEY_FILE' | 'GEMINI_VERTEX_LOCATION'>;
type Env = Record<string, string | undefined>;

/** One provider the model map may name: how to build it (null when its key is not set) and what it may serve. */
export interface ProviderEntry {
  make: () => LlmProvider | null;
  /** features it may serve; undefined = all */
  features?: readonly string[];
  /** price rows it brings (profiles carry their own, read from the provider's page on the day) */
  prices: ReadonlyArray<{ model: string; effectiveFrom: number; input: number; cached: number; output: number }>;
}

/** The OpenAI-compatible profiles file. A missing or invalid file stops startup. */
export function loadProfiles(path: string): ProviderProfile[] {
  try {
    return parseProfiles(JSON.parse(readFileSync(path, 'utf8')));
  } catch (e) {
    throw new ConfigError([`OPENAI_COMPAT_PROVIDERS ${path}: ${(e as Error).message}`]);
  }
}

/**
 * Provider names in the model map → LlmProvider adapters, here in the composition root only (WP-21, WP-41): Gemini
 * natively, every other provider as a profile of the OpenAI-compatible adapter. Keys come from the environment
 * variable each profile names and are registered with the log scrubber.
 */
export function llmProviders(cfg: LlmConfig, env: Env = process.env): Record<string, ProviderEntry> {
  const out: Record<string, ProviderEntry> = {
    gemini: {
      make: () =>
        cfg.GEMINI_BACKEND === 'api-key' ? createGeminiProvider({ kind: 'api-key', apiKey: cfg.GEMINI_API_KEY! })
        : cfg.GEMINI_BACKEND === 'vertex' ? createGeminiProvider({ kind: 'vertex', keyFile: cfg.GEMINI_VERTEX_KEY_FILE!, location: cfg.GEMINI_VERTEX_LOCATION })
        : null,
      prices: [],
    },
  };
  for (const p of loadProfiles(cfg.OPENAI_COMPAT_PROVIDERS)) {
    if (out[p.name]) throw new ConfigError([`OPENAI_COMPAT_PROVIDERS: profile ${p.name} clashes with a built-in provider`]);
    out[p.name] = {
      make: () => {
        const key = env[p.keyEnv];
        if (!key) return null;
        registerSecrets([key]);
        return createOpenAiCompatProvider(p, key);
      },
      ...(p.features ? { features: p.features } : {}),
      prices: p.prices.map((r) => ({ model: r.model, effectiveFrom: Date.parse(`${r.effectiveFrom}T00:00:00Z`), input: r.input, cached: r.cached, output: r.output })),
    };
  }
  return out;
}

/**
 * Check a parsed model map against the providers: known names, the features each provider may serve, and a price for
 * every model it names. Profile price rows are added to llm_prices first. Returns the problems; none = ok.
 */
export function checkModelMap(map: LlmModelMap, trading: TradingRepo, t: number, providers: Record<string, ProviderEntry>): string[] {
  trading.addLlmPrices(Object.entries(providers).flatMap(([provider, e]) => e.prices.map((r) => ({ provider, ...r }))));
  const issues: string[] = [];
  for (const [f, e] of Object.entries(map.features)) {
    for (const ref of [e.primary, e.fallback].filter((r): r is string => !!r)) {
      const { provider, model } = splitModelRef(ref);
      const entry = providers[provider];
      if (!entry) issues.push(`LLM model map features.${f}: unknown provider ${provider}`);
      else if (entry.features && !entry.features.includes(f)) issues.push(`LLM model map features.${f}: ${provider} may serve only ${entry.features.join(', ')} (data policy not stated)`);
      else if (!trading.llmPrice(provider, model, t)) issues.push(`LLM model map features.${f}: no llm_prices row for ${ref}`);
    }
  }
  return issues;
}

/** Read and check the model map file. Any problem stops startup. */
export function loadModelMap(cfg: LlmConfig, trading: TradingRepo, t: number, providers = llmProviders(cfg)): LlmModelMap {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(cfg.LLM_MODEL_MAP, 'utf8'));
  } catch (e) {
    throw new ConfigError([`LLM_MODEL_MAP ${cfg.LLM_MODEL_MAP}: ${(e as Error).message}`]);
  }
  const map = parseModelMap(json, cfg.LLM_GLOBAL_DAILY_CAP_USD);
  const issues = checkModelMap(map, trading, t, providers);
  if (issues.length) throw new ConfigError(issues);
  return map;
}

/** The providers a model map names that have their keys set. */
export function namedProviders(map: LlmModelMap, providers: Record<string, ProviderEntry>): { ready: Map<string, LlmProvider>; off: string[] } {
  const ready = new Map<string, LlmProvider>();
  const named = new Set(Object.values(map.features).flatMap((e) => [e.primary, e.fallback].filter((r): r is string => !!r).map((r) => splitModelRef(r).provider)));
  for (const name of named) {
    const p = providers[name]?.make();
    if (p) ready.set(name, p);
  }
  return { ready, off: [...named].filter((n) => !ready.has(n)) };
}

export function buildLlm(cfg: LlmConfig, deps: { trading: TradingRepo; clock: Clock; log: Logger; onCap?: (n: CapNotice) => void; env?: Env }): Llm {
  const { trading, clock, log } = deps;
  const registry = llmProviders(cfg, deps.env);
  const map = loadModelMap(cfg, trading, clock.now(), registry);
  const { ready: providers, off } = namedProviders(map, registry);
  log.info({ providers: [...providers.keys()], off }, providers.size ? 'llm ready' : 'llm off: no provider configured, features use templates');
  return createLlm({
    map, providers, repo: new LlmRepo(trading.db), clock, log,
    price: (provider, model, t) => trading.llmPrice(provider, model, t),
    globalDailyCapUsd: cfg.LLM_GLOBAL_DAILY_CAP_USD,
    timeoutMs: cfg.LLM_TIMEOUT_MS,
    ...(deps.onCap ? { onCap: deps.onCap } : {}),
  });
}
