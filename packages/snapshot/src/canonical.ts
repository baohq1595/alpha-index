import { createHash } from 'node:crypto';
import { isDecimal, toCanonical } from '@alpha/core';

/** JSON with sorted keys and Decimals as canonical strings: the same value always gives the same text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalise(value));
}

function normalise(v: unknown): unknown {
  if (isDecimal(v)) return toCanonical(v);
  if (Array.isArray(v)) return v.map(normalise);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = normalise(x);
    }
    return out;
  }
  if (typeof v === 'number' && !Number.isFinite(v)) return null;
  return v;
}

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
