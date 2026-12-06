import { createHash } from 'node:crypto';
import {
  AppError, DAY_MS, newId, splitModelRef, utcDay,
  type Clock, type JsonSchema, type LlmFeature, type LlmModelMap, type LlmProvider, type LlmRequest, type LlmResponse,
  type Logger, type Msg, type ToolSpec,
} from '@alpha/core';
import type { LlmOutcome, LlmRepo } from '@alpha/db';
import { callCost, worstCaseCost, type LlmPrice } from './cost.ts';

/** What a feature sends: the static blocks first, so prefix caches hit (design, "Prompt layout"). */
export interface Prompt {
  system: string;
  messages: Msg[];
  tools?: ToolSpec[];
  output?: { jsonSchema: JsonSchema };
  temperature?: number;
  cacheKey?: string;
  /** how finely the provider samples an attached image (chart vision asks for high) */
  mediaResolution?: 'low' | 'medium' | 'high';
}

/** What identifies a run: symbol + eventId make the idempotency key; memoInput (the bucketed rendered input) turns the memo on. */
export interface RunKey {
  symbol?: string;
  eventId?: string;
  renderVersion?: number;
  snapshotHash?: string;
  memoInput?: string;
}

export type Parsed<O> = { ok: true; value: O } | { ok: false; outcome: 'schema_fail' | 'number_mismatch'; error: string };
export type TemplateReason = 'disabled' | 'cap' | 'failed';

/** One LLM feature: how to key, prompt, parse (WP-22 adds the schemas and the number checker) and fall back. */
export interface FeatureSpec<I, O> {
  feature: LlmFeature;
  promptVersion: string;
  key(input: I): RunKey;
  prompt(input: I): Prompt;
  parse(res: LlmResponse, input: I): Parsed<O>;
  template(input: I, why: TemplateReason): O;
}

export interface LlmResult<O> {
  value: O;
  /** llm: a fresh answer; memo: a stored answer to the same input; replay: the same idempotency key ran before */
  source: 'llm' | 'memo' | 'replay' | 'template';
  /** why the template was used */
  reason?: TemplateReason;
  callIds: string[];
  costUsd: number;
}

export interface CapNotice { feature: LlmFeature; budget: string; day: number; reason: 'feature_usd' | 'feature_calls' | 'global_usd' }

export interface LlmDeps {
  map: LlmModelMap;
  /** provider id → adapter; a provider the map names but that is not here (no key) makes its calls fail over */
  providers: ReadonlyMap<string, LlmProvider>;
  repo: LlmRepo;
  price: (provider: string, model: string, t: number) => LlmPrice | undefined;
  clock: Clock;
  log: Logger;
  globalDailyCapUsd: number;
  timeoutMs: number;
  /** told once per UTC day per budget (or once for the global cap) when a call is blocked */
  onCap?: (n: CapNotice) => void;
}

export interface Llm {
  run<I, O>(spec: FeatureSpec<I, O>, input: I): Promise<LlmResult<O>>;
  /** whether a feature has any provider it can call */
  enabled(feature: LlmFeature): boolean;
  /** what is left today of a feature's budget: calls, and USD (the smaller of its budget and the global cap) */
  headroom(feature: LlmFeature): { calls: number; usd: number };
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const FAILED_CALL: ReadonlySet<LlmOutcome> = new Set(['timeout', 'error']);

/**
 * The LLM layer's one entry point (design, "LLM layer"; WP-21). A run: idempotency key → memo → budget → prompt →
 * provider call with a timeout → parse → log a row per call. A timeout or provider error tries the fallback model
 * once; a parse failure is retried once on the same model with the error; anything else ends in the feature's
 * template. The memo is looked up before the budget, because a hit costs nothing.
 */
export function createLlm(d: LlmDeps): Llm {
  const entry = (f: LlmFeature) => d.map.features[f]!;
  const models = (f: LlmFeature) => [entry(f).primary, entry(f).fallback].filter((m): m is string => !!m);
  const budgetFeatures = (budget: string) => (Object.keys(d.map.features) as LlmFeature[]).filter((f) => entry(f).budget === budget);
  const enabled = (f: LlmFeature) => models(f).some((m) => d.providers.has(splitModelRef(m).provider));

  function priceOf(ref: string, t: number): LlmPrice {
    const { provider, model } = splitModelRef(ref);
    const p = d.price(provider, model, t);
    if (!p) throw new AppError('LLM_NO_PRICE', `no llm_prices row for ${ref} at ${new Date(t).toISOString()}`);
    return p;
  }

  async function run<I, O>(spec: FeatureSpec<I, O>, input: I): Promise<LlmResult<O>> {
    const f = spec.feature;
    const e = entry(f);
    const k = spec.key(input);
    const template = (why: TemplateReason, callIds: string[] = [], costUsd = 0): LlmResult<O> => ({ value: spec.template(input, why), source: 'template', reason: why, callIds, costUsd });
    if (!enabled(f)) return template('disabled');

    const now = d.clock.now();
    const key = `${f}:${k.symbol ?? '-'}:${k.eventId ?? newId('llm', now)}`;
    const base = { feature: f, symbol: k.symbol, eventId: k.eventId, promptVersion: spec.promptVersion, renderVersion: k.renderVersion, snapshotHash: k.snapshotHash };

    // 1. idempotency: the same (feature, symbol, eventId) ran before → give back what it gave, call nothing
    if (k.eventId) {
      const prior = d.repo.callsForKey(key);
      if (prior.length) {
        const good = [...prior].reverse().find((r) => r.outcome === 'ok' || r.outcome === 'fallback');
        const stored = good ? d.repo.memoForCall(good.id) : undefined;
        const ids = prior.map((r) => r.id);
        return stored !== undefined ? { value: stored as O, source: 'replay', callIds: ids, costUsd: 0 } : template('failed', ids);
      }
    }

    const { provider: pp, model: pm } = splitModelRef(e.primary);
    let n = 0;
    const rowKey = () => (n++ === 0 ? key : `${key}#${n - 1}`);

    // 2. memo
    const memoKey = k.memoInput === undefined ? undefined : sha256(JSON.stringify([f, e.primary, spec.promptVersion, k.renderVersion ?? null, k.memoInput]));
    if (memoKey) {
      const hit = d.repo.memoGet(memoKey);
      if (hit) {
        const id = d.repo.insertCall({ ...base, idempotencyKey: rowKey(), provider: pp, model: pm, memoHit: true, costUsd: 0, outcome: 'ok', ts: now });
        if (k.eventId) d.repo.memoPut(`idem:${key}`, f, id, hit.output, now);
        return { value: hit.output as O, source: 'memo', callIds: [id], costUsd: 0 };
      }
    }

    // 3. budget: the feature's budget (shared by the features that name it) and the global cap, for the UTC day
    const prompt = spec.prompt(input);
    const promptChars = prompt.system.length + JSON.stringify(prompt.messages).length + JSON.stringify(prompt.tools ?? []).length + JSON.stringify(prompt.output ?? {}).length;
    const day = utcDay(now);
    const budget = d.map.budgets[e.budget]!;
    const fs = budgetFeatures(e.budget);
    const spent = d.repo.spend(day, day + DAY_MS, fs);
    const all = d.repo.spend(day, day + DAY_MS);
    const worst = worstCaseCost(promptChars, e.maxOutputTokens, priceOf(e.primary, now)).toNumber();
    const reason: CapNotice['reason'] | undefined =
      spent.calls + 1 > budget.dailyCalls ? 'feature_calls'
      : spent.usd + worst > budget.dailyUsd ? 'feature_usd'
      : all.usd + worst > d.globalDailyCapUsd ? 'global_usd'
      : undefined;
    if (reason) {
      const toldToday = reason === 'global_usd' ? d.repo.capBlocked(day, day + DAY_MS) : d.repo.capBlocked(day, day + DAY_MS, fs);
      const id = d.repo.insertCall({ ...base, idempotencyKey: rowKey(), provider: pp, model: pm, costUsd: 0, outcome: 'cap_blocked', ts: now });
      d.log.warn({ feature: f, budget: e.budget, reason, spentUsd: spent.usd, calls: spent.calls, globalUsd: all.usd }, 'llm cap: template used');
      if (!toldToday) d.onCap?.({ feature: f, budget: e.budget, day, reason });
      return template('cap', [id]);
    }

    // 4–7. call, parse, log; fallback once after a timeout or provider error, one retry after a parse failure
    const callIds: string[] = [];
    let cost = 0;
    const attempt = async (ref: string, messages: Msg[], fallback: boolean): Promise<{ outcome: LlmOutcome; res?: LlmResponse; parsed?: Parsed<O>; id: string }> => {
      const { provider, model } = splitModelRef(ref);
      const p = d.providers.get(provider);
      const req: LlmRequest = {
        model, system: prompt.system, messages, reasoning: e.reasoning, maxOutputTokens: e.maxOutputTokens,
        ...(prompt.tools ? { tools: prompt.tools } : {}), ...(prompt.output ? { output: prompt.output } : {}),
        ...(prompt.temperature !== undefined ? { temperature: prompt.temperature } : {}), ...(prompt.cacheKey ? { cacheKey: prompt.cacheKey } : {}),
        ...(prompt.mediaResolution ? { mediaResolution: prompt.mediaResolution } : {}),
      };
      const t0 = performance.now();
      const ts = d.clock.now();
      let res: LlmResponse | undefined;
      let outcome: LlmOutcome;
      let parsed: Parsed<O> | undefined;
      if (!p) outcome = 'error';
      else {
        try {
          res = await p.call(req, AbortSignal.timeout(d.timeoutMs));
          if (res.finish === 'length') parsed = { ok: false, outcome: 'schema_fail', error: 'the answer was cut off at the output cap' };
          else if (res.finish === 'safety' || res.finish === 'error') parsed = undefined;
          else parsed = spec.parse(res, input);
          outcome = !parsed ? 'error' : parsed.ok ? (fallback ? 'fallback' : 'ok') : parsed.outcome;
        } catch (err) {
          outcome = err instanceof AppError && err.code === 'LLM_TIMEOUT' ? 'timeout' : 'error';
          d.log.warn({ feature: f, model: ref, err: (err as Error).message }, 'llm call failed');
        }
      }
      const usd = res ? callCost(res.usage, priceOf(ref, ts)).toNumber() : 0;
      cost += usd;
      const id = d.repo.insertCall({ ...base, idempotencyKey: rowKey(), provider, model, usage: res?.usage, costUsd: usd, latencyMs: Math.round(performance.now() - t0), outcome, ts });
      callIds.push(id);
      return { outcome, id, ...(res ? { res } : {}), ...(parsed ? { parsed } : {}) };
    };

    let a = await attempt(e.primary, prompt.messages, false);
    let used = e.primary;
    if (FAILED_CALL.has(a.outcome) && e.fallback) {
      used = e.fallback;
      a = await attempt(e.fallback, prompt.messages, true);
    }
    if (a.parsed && !a.parsed.ok && a.res && a.res.finish !== 'length') {
      const retry: Msg[] = [
        ...prompt.messages,
        { role: 'assistant', content: a.res.text, ...(a.res.providerState !== undefined ? { providerState: a.res.providerState } : {}) },
        { role: 'user', content: `Your answer was rejected: ${a.parsed.error}. Answer again, following the instructions exactly.` },
      ];
      a = await attempt(used, retry, used !== e.primary);
    }
    if (a.parsed?.ok) {
      const t = d.clock.now();
      if (memoKey && used === e.primary) d.repo.memoPut(memoKey, f, a.id, a.parsed.value, t);
      // what an idempotent replay returns (memoForCall finds it by call id)
      if (k.eventId) d.repo.memoPut(`idem:${key}`, f, a.id, a.parsed.value, t);
      return { value: a.parsed.value, source: 'llm', callIds, costUsd: cost };
    }
    return template('failed', callIds, cost);
  }

  function headroom(f: LlmFeature): { calls: number; usd: number } {
    const day = utcDay(d.clock.now());
    const e = entry(f);
    const b = d.map.budgets[e.budget]!;
    const spent = d.repo.spend(day, day + DAY_MS, budgetFeatures(e.budget));
    const all = d.repo.spend(day, day + DAY_MS);
    return { calls: Math.max(0, b.dailyCalls - spent.calls), usd: Math.max(0, Math.min(b.dailyUsd - spent.usd, d.globalDailyCapUsd - all.usd)) };
  }

  return { run, enabled, headroom };
}
