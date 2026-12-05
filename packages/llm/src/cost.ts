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
 * The most a call can cost before it is sent, for the budget check: the prompt's characters / 1.5 as uncached input
 * and the whole output cap. Number-dense views tokenise at about 1.9 characters a token (a real brief: 3,587
 * characters = 1,892 tokens on 5 Dec 2026), so 1.5 stays above the real count.
 */
export const CHARS_PER_TOKEN_FLOOR = 1.5;
export function worstCaseCost(promptChars: number, maxOutputTokens: number, p: LlmPrice): Decimal {
  return callCost({ input: Math.ceil(promptChars / CHARS_PER_TOKEN_FLOOR), cachedInput: 0, output: maxOutputTokens, reasoning: 0 }, p);
}
