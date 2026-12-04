import DecimalJs from 'decimal.js';

/** Every price, size and money value is a Decimal (D10). Never a JS number. */
export const Decimal = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_EVEN, toExpNeg: -40, toExpPos: 40 });
export type Decimal = DecimalJs;
export type DecimalInput = DecimalJs.Value;

export const D = (v: DecimalInput): Decimal => new Decimal(v);
export const ZERO = D(0);

/** Canonical decimal string for the DB and the API: no exponent, no trailing zeros, "-0" -> "0". */
export function toCanonical(v: DecimalInput): string {
  const d = D(v);
  if (!d.isFinite()) throw new Error(`non-finite decimal: ${String(v)}`);
  if (d.isZero()) return '0';
  const s = d.toFixed();
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** Parse a canonical decimal string from a DB row or an exchange payload. */
export function fromString(s: string): Decimal {
  if (!/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s.trim())) throw new Error(`not a decimal string: ${s}`);
  return D(s);
}

/** Round down to a multiple of step (quantity rounding never increases risk). */
export function floorToStep(v: DecimalInput, step: DecimalInput): Decimal {
  const s = D(step);
  if (s.lte(0)) throw new Error('step must be > 0');
  return D(v).div(s).floor().mul(s);
}

/** Round to the nearest multiple of tick (half-even). */
export function roundToTick(v: DecimalInput, tick: DecimalInput): Decimal {
  const t = D(tick);
  if (t.lte(0)) throw new Error('tick must be > 0');
  return D(v).div(t).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).mul(t);
}

/** Signed percent distance of `v` from `ref`, as a ratio number for display/statistics only. */
export function pctFrom(v: DecimalInput, ref: DecimalInput): number {
  return D(v).minus(ref).div(ref).mul(100).toNumber();
}

export const isDecimal = (v: unknown): v is Decimal => DecimalJs.isDecimal(v);
