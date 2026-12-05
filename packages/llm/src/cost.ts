import { D, type Decimal } from '@alpha/core';

export interface LlmPrice { input: number; cached: number; output: number }
export interface LlmUsage { input: number; cachedInput: number; output: number; reasoning: number }

/**
 * USD for one call (design, "LLM layer"; WP-21): uncached input at the input price, cached input at the cached price,
 * output and reasoning tokens both at the output price (Gemini bills thinking as output). Prices are per 1M tokens.
 */
export function callCost(u: LlmUsage, p: LlmPrice): Decimal {
  const uncached = Math.max(0, u.input - u.cachedInput);
  return D(uncached).mul(p.input).add(D(u.cachedInput).mul(p.cached)).add(D(u.output + u.reasoning).mul(p.output)).div(1_000_000);
}

/**
 * The most a call can cost before it is sent, for the budget check: the prompt's characters / 3 as uncached input
 * (an over-estimate for English and JSON) and the whole output cap.
 */
export function worstCaseCost(promptChars: number, maxOutputTokens: number, p: LlmPrice): Decimal {
  return callCost({ input: Math.ceil(promptChars / 3), cachedInput: 0, output: maxOutputTokens, reasoning: 0 }, p);
}
