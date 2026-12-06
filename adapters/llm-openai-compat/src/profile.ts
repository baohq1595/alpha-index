import { z } from 'zod';
import { REASONING_LEVELS, type ReasoningLevel } from '@alpha/core';

/**
 * A provider profile (WP-41): everything that differs between OpenAI-compatible providers, as data. Fireworks, Z.ai,
 * DeepSeek and Qwen are profiles in config/llm.providers.json; adding one (OpenRouter, Together, a local vLLM) is a
 * config change with no code.
 */

/** Top-level fields merged into the chat-completions body, e.g. {"thinking": {"type": "disabled"}}. */
const BodyPatch = z.record(z.string(), z.unknown());

/** How the port's JSON schema reaches the model. */
export const STRUCTURED_OUTPUT = ['json_schema', 'json_object', 'prompt'] as const;
export type StructuredOutput = (typeof STRUCTURED_OUTPUT)[number];

const ReasoningMap = z.object(Object.fromEntries(REASONING_LEVELS.map((l) => [l, BodyPatch])) as Record<ReasoningLevel, typeof BodyPatch>);

/** Per-model differences inside one provider, matched on the model name (first match wins). */
const ModelOverride = z.object({
  match: z.string().refine((s) => { try { new RegExp(s); return true; } catch { return false; } }, 'must be a regular expression'),
  structuredOutput: z.enum(STRUCTURED_OUTPUT).optional(),
  reasoning: ReasoningMap.partial().optional(),
  extraBody: BodyPatch.optional(),
});

const Price = z.object({
  model: z.string().min(1),
  /** the day the price was read, YYYY-MM-DD (UTC); llm_prices gets one dated row per entry */
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  input: z.number().nonnegative(),
  cached: z.number().nonnegative(),
  output: z.number().nonnegative(),
  source: z.string().url(),
});

export const ProviderProfile = z
  .object({
    /** the provider part of 'provider:model' in the model map */
    name: z.string().regex(/^[a-z][a-z0-9-]*$/),
    /** up to and without /chat/completions */
    baseUrl: z.string().url().refine((u) => u.startsWith('https://') || /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u), 'must be https (or http on localhost)'),
    /** the environment variable holding the key; the key itself is never in config */
    keyEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
    /** 'unknown' when the provider does not state that it never trains on API data */
    dataPolicy: z.enum(['no-training', 'unknown']),
    /** features this provider may serve; required when dataPolicy is 'unknown' (public market data only) */
    features: z.array(z.string()).optional(),
    structuredOutput: z.enum(STRUCTURED_OUTPUT),
    /** json_schema only: send strict: true */
    jsonSchemaStrict: z.boolean().default(false),
    /** the body fields for each port reasoning level */
    reasoning: ReasoningMap,
    /** body field that carries LlmRequest.cacheKey (Fireworks: prompt_cache_key); null = none */
    cacheKeyField: z.string().nullable().default(null),
    /** send each assistant turn's reasoning_content back (DeepSeek needs it with tools) */
    echoReasoning: z.boolean().default(false),
    tools: z.boolean(),
    images: z.boolean(),
    extraBody: BodyPatch.default({}),
    models: z.array(ModelOverride).default([]),
    prices: z.array(Price).default([]),
    notes: z.string().optional(),
  })
  .refine((p) => p.dataPolicy !== 'unknown' || (p.features?.length ?? 0) > 0, {
    message: 'a provider with dataPolicy "unknown" must list the features it may serve',
    path: ['features'],
  });
export type ProviderProfile = z.infer<typeof ProviderProfile>;

/** What a profile becomes for one model: the overrides applied. */
export interface ResolvedModel {
  structuredOutput: StructuredOutput;
  reasoning: Record<ReasoningLevel, Record<string, unknown>>;
  extraBody: Record<string, unknown>;
}

export function resolveModel(p: ProviderProfile, model: string): ResolvedModel {
  const o = p.models.find((m) => new RegExp(m.match).test(model));
  return {
    structuredOutput: o?.structuredOutput ?? p.structuredOutput,
    reasoning: { ...p.reasoning, ...(o?.reasoning ?? {}) },
    extraBody: { ...p.extraBody, ...(o?.extraBody ?? {}) },
  };
}

/** Parse the profiles file: {"version": 1, "profiles": [...]}. Names must be unique. */
export function parseProfiles(json: unknown): ProviderProfile[] {
  const r = z.object({ version: z.literal(1), profiles: z.array(ProviderProfile) }).safeParse(json);
  if (!r.success) throw new Error(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  const seen = new Set<string>();
  for (const p of r.data.profiles) {
    if (seen.has(p.name)) throw new Error(`profiles: duplicate name ${p.name}`);
    seen.add(p.name);
  }
  return r.data.profiles;
}
