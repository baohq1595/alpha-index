import type { z } from 'zod';
import type { LlmResponse } from '@alpha/core';
import { resolveRef, type Snapshot } from '@alpha/snapshot';
import type { Parsed } from './llm.ts';
import { checkNumbers, numberError, printedNumbers, type AllowedNumbers, type NumberToken } from './numbers.ts';

/**
 * The numbers a model may use about one snapshot: everything printed in the views it was shown, plus px_ref and the
 * prices behind the ids it cites (design: "each number must match a snapshot value"). A cite that names nothing in
 * the snapshot is returned in `unknown`; the caller treats it as a schema failure. When a view prints RSI, its
 * standard reference lines (30, 50, 70) may be quoted too: "RSI above 50" names a threshold, not a snapshot value.
 */
export const RSI_THRESHOLDS: readonly number[] = [30, 50, 70];

export function allowedFor(s: Snapshot, rendered: readonly string[], cites: readonly string[]): AllowedNumbers & { unknown: string[] } {
  const tick = s.tickSize;
  const prices = [{ value: s.pxRef, tick }];
  const unknown: string[] = [];
  for (const c of cites) {
    const id = resolveRef(s, c);
    const level = id ? s.levels.items.find((l) => l.id === id) : undefined;
    const event = id ? s.structure.recent.find((e) => e.id === id) : undefined;
    if (level) {
      prices.push({ value: level.price, tick });
    } else if (event) {
      for (const v of [event.price, event.top, event.bottom]) if (v) prices.push({ value: v, tick });
    } else {
      unknown.push(c);
    }
  }
  const printed = rendered.flatMap(printedNumbers);
  if (rendered.some((r) => /\brsi/i.test(r))) printed.push(...RSI_THRESHOLDS);
  return { printed, prices, unknown };
}

export interface NumberedText { text: string; allowed: AllowedNumbers }

/**
 * Parse a JSON answer: JSON → schema → feature rules → number check on its free text. Each step's failure says what
 * was wrong, so the one retry can fix it.
 */
export function parseJson<O>(
  res: LlmResponse,
  schema: z.ZodType<O>,
  opts: { rules?: (v: O) => string | null; numbers?: (v: O) => NumberedText[] } = {},
): Parsed<O> {
  let json: unknown;
  try {
    json = JSON.parse(res.text);
  } catch {
    return { ok: false, outcome: 'schema_fail', error: 'the answer is not valid JSON' };
  }
  const r = schema.safeParse(json);
  if (!r.success) {
    const issues = r.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    return { ok: false, outcome: 'schema_fail', error: `the JSON does not match the schema (${issues.join('; ')})` };
  }
  const rule = opts.rules?.(r.data);
  if (rule) return { ok: false, outcome: 'schema_fail', error: rule };
  const bad = numberMismatches(opts.numbers?.(r.data) ?? []);
  return bad.length ? { ok: false, outcome: 'number_mismatch', error: numberError(bad) } : { ok: true, value: r.data };
}

/** Parse prose (briefs): any non-empty text whose numbers all check out. */
export function parseProse(res: LlmResponse, allowed: AllowedNumbers): Parsed<string> {
  const text = res.text.trim();
  if (!text) return { ok: false, outcome: 'schema_fail', error: 'the answer is empty' };
  const bad = numberMismatches([{ text, allowed }]);
  return bad.length ? { ok: false, outcome: 'number_mismatch', error: numberError(bad) } : { ok: true, value: text };
}

function numberMismatches(parts: NumberedText[]): NumberToken[] {
  return parts.flatMap((p) => checkNumbers(p.text, p.allowed).bad);
}
