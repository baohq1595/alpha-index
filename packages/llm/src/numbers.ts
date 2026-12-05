import { D, type Decimal } from '@alpha/core';

/**
 * The number checker (design, "Output validation"; WP-22). Every number in a model's free text must be one the model
 * was shown: a value printed in the rendered input, or the price behind a level or event id it cites. No LLM checks
 * another LLM's numbers.
 *
 * Tolerances: a % may differ by 0.05 pp from a printed value; a price by one tick from an allowed price; any other
 * number must equal a printed one. Signs are ignored ("down 3.1%" for -3.1).
 *
 * Not numbers (stripped before the check): level and event ids (`L2`, `E7c01d2`), other ids (`P-0412`), timeframes and
 * windows (`4h`, `15m`, `30d`), dates and times, list counters ("1." at a line start), and digits inside words
 * (`rsi14`, `ema20`).
 */

export interface AllowedNumbers {
  /** every number printed in the rendered input (signs dropped) */
  printed: number[];
  /** prices the text may quote, each within its tick */
  prices: { value: Decimal; tick: Decimal }[];
}

export interface NumberToken {
  /** as written in the text */
  raw: string;
  value: number;
  kind: 'pct' | 'plain';
}

const PCT_TOL = 0.05;
const MULT: Record<string, number> = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, mn: 1e6, b: 1e9, B: 1e9, bn: 1e9 };

/** Spans that look like numbers but are not: blanked out (same length, so positions stay) before extraction. */
const NOT_NUMBERS: RegExp[] = [
  /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)?/g, // dates, ISO times
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g, // clock times
  /\b\d+(?:m|h|d|w|mo)\b/g, // timeframes and windows: 15m, 4h, 30d, 1w
  /\b[LE][0-9a-f]{1,16}\b/g, // level and event ids / refs
  /\b[A-Za-z]+-\d+\b/g, // other ids: P-0412, WP-21
  /^[ \t]*(?:[-*][ \t]+)?\d{1,2}[.)](?=[ \t])/gm, // list counters
];

const blank = (text: string): string => NOT_NUMBERS.reduce((t, re) => t.replace(re, (m) => ' '.repeat(m.length)), text);

/** A whole number-like token: optional $ and sign, digits with commas and dots, then any letters or % glued on. */
const TOKEN = /(?<![\w.,])(\$)?([+\-\u2212]?)(\d[\d,]*(?:\.\d+)*)([A-Za-z%]*)/g;
const UNITS = new Set(['%', 'pp', 'bps', 'x', 'X', 'R', 'k', 'K', 'm', 'M', 'mn', 'b', 'B', 'bn', '']);

/** The numbers a model wrote, after the non-numbers are stripped. A token with an unknown suffix still counts. */
export function extractNumbers(text: string): NumberToken[] {
  const out: NumberToken[] = [];
  for (const m of blank(text).matchAll(TOKEN)) {
    const [raw, , , body, unit] = m as unknown as [string, string, string, string, string];
    if (/^(st|nd|rd|th)$/.test(unit)) continue; // ordinals: "3rd touch"
    if ((body.match(/\./g) ?? []).length > 1) continue; // versions: 1.0.0
    const clean = body.replace(/,+$/, '');
    const [int = '', frac] = clean.split('.');
    // a thousands group is one number; any other comma separates fields
    const ints = /^\d{1,3}(,\d{3})+$/.test(int) ? [int.replace(/,/g, '')] : int.split(',').filter(Boolean);
    ints.forEach((n, k) => {
      let value = Number(k === ints.length - 1 && frac !== undefined ? `${n}.${frac}` : n);
      const u = UNITS.has(unit) ? unit : '';
      if (MULT[u]) value *= MULT[u]!;
      out.push({ raw: raw.trim(), value, kind: u === '%' || u === 'pp' ? 'pct' : 'plain' });
    });
  }
  return out;
}

/**
 * Every number printed in a rendered input, loosely: digits inside words count too (`ema20` allows "20 EMA"), and a
 * comma group is read both as a thousands group and as separate CSV fields.
 */
export function printedNumbers(rendered: string): number[] {
  const out = new Set<number>();
  // ids carry digits that are not values: refs (L3f9a21) and prefixed ULIDs (trd_01J…)
  const text = rendered.replace(/\b[LE][0-9a-f]{1,16}\b/g, ' ').replace(/\b(?:pln|trd|ord|sig|evt|llm)_[0-9A-HJKMNP-TV-Z]{26}\b/g, ' ');
  for (const m of text.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(k|K|M|B)?(?![\d])/g)) {
    const [, int, frac, unit] = m;
    const parts = int!.includes(',') ? [int!.replace(/,/g, ''), ...int!.split(',')] : [int!];
    parts.forEach((p, i) => {
      // the fraction belongs to the whole group and to its last field only
      const f = i === 0 || i === parts.length - 1 ? (frac ?? '') : '';
      const v = Number(`${p}${f}`);
      out.add(v);
      if (unit && MULT[unit]) out.add(v * MULT[unit]!);
    });
  }
  return [...out];
}

export interface NumberCheck {
  ok: boolean;
  /** the tokens that match nothing the model was shown */
  bad: NumberToken[];
}

export function checkNumbers(text: string, allowed: AllowedNumbers): NumberCheck {
  const printed = allowed.printed.map(Math.abs);
  const bad = extractNumbers(text).filter((t) => {
    const v = Math.abs(t.value);
    if (t.kind === 'pct') return !printed.some((p) => Math.abs(p - v) <= PCT_TOL + 1e-9);
    if (printed.some((p) => Math.abs(p - v) <= 1e-9 * Math.max(1, p))) return false;
    return !allowed.prices.some((p) => D(v).sub(p.value).abs().lte(p.tick));
  });
  return { ok: bad.length === 0, bad };
}

/** The message a retry gets after a mismatch. */
export function numberError(bad: NumberToken[]): string {
  return `these numbers are not in the snapshot: ${bad.map((b) => b.raw).join(', ')}. Use only numbers printed in the snapshot, or cite the level or event id instead of a price`;
}
