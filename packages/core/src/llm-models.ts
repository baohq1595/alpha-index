import { z } from 'zod';
import { ConfigError } from './errors.ts';
import { REASONING_LEVELS } from './ports/llm.ts';

/**
 * The model map (design, "LLM layer"): which provider:model each LLM feature calls, its thinking level and output
 * cap, and the daily budgets. Config, not code: it lives in `LLM_MODEL_MAP` (default `config/llm.models.json`) and is
 * changed only after the replay eval passes. Provider names are checked against the adapters by the composition root;
 * this schema checks the shape.
 */
export const LLM_FEATURES = ['guardian', 'brief', 'chat', 'audit_argue', 'audit_judge', 'news', 'vision'] as const;
export type LlmFeature = (typeof LLM_FEATURES)[number];

/** 'provider:model', e.g. 'gemini:gemini-3.1-flash-lite' */
const ModelRef = z.string().regex(/^[a-z][a-z0-9-]*:[A-Za-z0-9._\-/]+$/, 'must be provider:model');

const FeatureEntry = z.object({
  primary: ModelRef,
  fallback: ModelRef.optional(),
  reasoning: z.enum(REASONING_LEVELS),
  maxOutputTokens: z.number().int().positive().max(65_536),
  /** the budget this feature spends from (several features may share one, e.g. the three audit calls) */
  budget: z.string().min(1),
}).strict();

const Budget = z.object({
  dailyUsd: z.number().positive(),
  dailyCalls: z.number().int().positive(),
  /** what the feature returns at the cap (design, "Budgets") */
  onCap: z.string().min(1),
}).strict();

export const LlmModelMapSchema = z.object({
  version: z.literal(1),
  features: z.record(z.enum(LLM_FEATURES), FeatureEntry),
  budgets: z.record(z.string(), Budget),
}).strict().superRefine((m, ctx) => {
  for (const f of LLM_FEATURES) if (!m.features[f]) ctx.addIssue({ code: 'custom', path: ['features', f], message: `missing feature ${f}` });
  for (const [f, e] of Object.entries(m.features)) {
    if (!m.budgets[e.budget]) ctx.addIssue({ code: 'custom', path: ['features', f, 'budget'], message: `unknown budget ${e.budget}` });
    if (e.fallback === e.primary) ctx.addIssue({ code: 'custom', path: ['features', f, 'fallback'], message: 'fallback equals primary' });
  }
  // the design runs the judge on a different model from bull and bear on purpose
  if (m.features.audit_judge && m.features.audit_argue && m.features.audit_judge.primary === m.features.audit_argue.primary) {
    ctx.addIssue({ code: 'custom', path: ['features', 'audit_judge', 'primary'], message: 'the judge must run on a different model from bull and bear' });
  }
});
export type LlmModelMap = z.infer<typeof LlmModelMapSchema>;

/**
 * Parse a model map. `globalDailyCapUsd` (LLM_GLOBAL_DAILY_CAP_USD) bounds the sum of the feature budgets, so no single
 * day's caps can add up past the global one.
 */
export function parseModelMap(json: unknown, globalDailyCapUsd: number): LlmModelMap {
  const r = LlmModelMapSchema.safeParse(json);
  if (!r.success) {
    throw new ConfigError(r.error.issues.map((i) => `LLM model map ${i.path.join('.')}: ${i.message}`));
  }
  const total = Object.values(r.data.budgets).reduce((s, b) => s + b.dailyUsd, 0);
  if (total > globalDailyCapUsd + 1e-9) {
    throw new ConfigError([`LLM model map: feature budgets add up to $${total.toFixed(2)} a day, over the global cap $${globalDailyCapUsd.toFixed(2)}`]);
  }
  return r.data;
}

/** Split 'provider:model'. */
export function splitModelRef(ref: string): { provider: string; model: string } {
  const i = ref.indexOf(':');
  return { provider: ref.slice(0, i), model: ref.slice(i + 1) };
}
