import { pctFrom, toCanonical, type Decimal } from '@alpha/core';

/** A number to n significant figures, fixed notation, at most 4 decimals. */
export function sig(x: number, n = 3): string {
  if (x === 0) return '0';
  const mag = Math.floor(Math.log10(Math.abs(x)));
  const dp = Math.min(4, Math.max(0, n - 1 - mag));
  return x.toFixed(dp);
}

const signed = (s: string): string => (s.startsWith('-') ? s : `+${s}`);

/** Signed percent with 3 significant figures: "+2.40%". */
export const pct = (x: number): string => `${signed(sig(x))}%`;
/** Signed % of a price from the reference price. */
export const pricePct = (p: Decimal, ref: Decimal): string => pct(pctFrom(p, ref));
export const fixed = (x: number | null, dp: number, signedOut = false): string =>
  x === null ? '-' : signedOut ? signed(x.toFixed(dp)) : x.toFixed(dp);

/** Money in k / M: $41k, $1.2M. */
export function money(v: Decimal): string {
  const x = v.toNumber();
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${Math.round(x / 1e3)}k`;
  return `$${Math.round(x)}`;
}

/** ISO-8601 UTC without milliseconds. */
export const iso = (t: number): string => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
export const hms = (t: number): string => iso(t).slice(11);
export const canon = (d: Decimal): string => toCanonical(d);
