// The trade ticket's arithmetic and words, kept out of the component so it can be tested. The server is the source of
// truth for the size and the verdict (the risk engine); this only gives instant R:R while the owner types.
import type { Level, TicketBody, TicketPrice, TicketSetup } from '../api/types';

/** one price field: typed by the owner, or picked from the levels (the field then shows the level's price) */
export type PriceField = { mode: 'price'; text: string } | { mode: 'level'; levelId: string };

export interface TicketForm {
  side: 'long' | 'short';
  stop: PriceField;
  /** 1 or 2 targets (the broker places tp1 and tp2) */
  targets: PriceField[];
  /** the signal this ticket started from */
  fromSignal?: string;
  /** a ticket opened from a radar Watch row: `radar:<event id>` (journal tag; the server caps its risk at 0.25%) */
  origin?: string;
  /** the hypothesis: the setup (unset: event for a 1h idea) and why, in the owner's words */
  setup?: TicketSetup;
  because?: string;
}

/** the setups the ticket offers, with what the guardian checks for each (guardian thesis-templates.ts) */
export const TICKET_SETUPS: Array<{ id: TicketSetup; label: string; checks: string }> = [
  { id: 'event', label: 'Event run (1h)', checks: 'Wrong if a 1h close goes under the low of the 6 hours before entry, it gives back most of a +1R gain, or the 4h trend turns. Should reach +1R within 24h.' },
  { id: 'breakout', label: 'Breakout (4h)', checks: 'Wrong if a 4h close goes back under the bar before entry. Should reach +1R within 6 bars (24h).' },
  { id: 'pullback', label: 'Pullback (4h)', checks: 'Wrong if a 4h close goes under the low of the 3 bars before entry. Should reach +1R within 6 bars.' },
  { id: 'reversal', label: 'Level rejection (4h)', checks: 'Recorded only (wick bases cost R in the replay). Should reach +1R within 4 bars.' },
];

export const emptyForm = (side: 'long' | 'short' = 'long'): TicketForm => ({ side, stop: { mode: 'price', text: '' }, targets: [{ mode: 'price', text: '' }] });

const NUM = /^\d+(\.\d+)?$/;

export function fieldPrice(f: PriceField, levels: readonly Level[]): number | null {
  if (f.mode === 'level') {
    const l = levels.find((x) => x.id === f.levelId);
    return l ? Number(l.price) : null;
  }
  const t = f.text.trim().replace(/,/g, '');
  return NUM.test(t) && Number(t) > 0 ? Number(t) : null;
}

export function fieldText(f: PriceField, levels: readonly Level[]): string {
  if (f.mode === 'price') return f.text;
  return levels.find((x) => x.id === f.levelId)?.price ?? '';
}

const toTicketPrice = (f: PriceField): TicketPrice | null => {
  if (f.mode === 'level') return { levelId: f.levelId };
  const t = f.text.trim().replace(/,/g, '');
  return NUM.test(t) && Number(t) > 0 ? { price: t } : null;
};

/** the request body, or null while a field is empty or not a number */
export function ticketBody(instrument: string, f: TicketForm): TicketBody | null {
  const stop = toTicketPrice(f.stop);
  const targets = f.targets.map(toTicketPrice);
  if (!stop || !targets.length || targets.some((t) => !t)) return null;
  return { instrument, side: f.side, stop, targets: targets as TicketPrice[], ...(f.fromSignal ? { fromSignal: f.fromSignal } : {}), ...(f.origin ? { origin: f.origin } : {}),
    ...(f.setup ? { setup: f.setup } : {}), ...(f.because?.trim() ? { because: f.because.trim().slice(0, 300) } : {}) };
}

export interface Geometry {
  /** problems the owner can fix now (wrong side, missing) */
  problems: string[];
  stopPct: number | null;
  rr: Array<number | null>;
}

/** instant checks and R:R at `entry` (the live price), before the server preview comes back */
export function geometry(f: TicketForm, entry: number | null, levels: readonly Level[]): Geometry {
  const long = f.side === 'long';
  const stop = fieldPrice(f.stop, levels);
  const targets = f.targets.map((t) => fieldPrice(t, levels));
  const problems: string[] = [];
  if (entry === null) problems.push('no live price yet');
  if (stop === null) problems.push('set a stop');
  if (targets.some((t) => t === null)) problems.push('set every target');
  if (entry !== null && stop !== null && (long ? stop >= entry : stop <= entry)) problems.push(`the stop must be ${long ? 'below' : 'above'} the price for a ${f.side}`);
  if (entry !== null && targets.some((t) => t !== null && (long ? t <= entry : t >= entry))) problems.push(`targets must be ${long ? 'above' : 'below'} the price for a ${f.side}`);
  const risk = entry !== null && stop !== null ? Math.abs(entry - stop) : null;
  return {
    problems,
    stopPct: risk !== null && entry ? (risk / entry) * 100 : null,
    rr: targets.map((t) => (t !== null && risk && entry !== null ? Math.abs(t - entry) / risk : null)),
  };
}

/** a stop `pct` % away from the entry on the loss side */
export const stopAtPct = (side: 'long' | 'short', entry: number, pct: number): number => entry * (side === 'long' ? 1 - pct / 100 : 1 + pct / 100);

/** a target `r` × the stop distance away on the profit side */
export const targetAtR = (side: 'long' | 'short', entry: number, stop: number, r: number): number => entry + (side === 'long' ? 1 : -1) * r * Math.abs(entry - stop);

/** round to the price's own precision for display in the field */
export const roundLike = (x: number, ref: number): string => {
  const dp = ref >= 1000 ? 1 : ref >= 10 ? 2 : ref >= 1 ? 4 : 6;
  return x.toFixed(dp);
};

/** levels on one side of the price, nearest first */
export function sideLevels(levels: readonly Level[], entry: number | null, below: boolean, n = 8): Level[] {
  if (entry === null) return [];
  return levels
    .filter((l) => (below ? Number(l.price) < entry : Number(l.price) > entry))
    .sort((a, b) => Math.abs(Number(a.price) - entry) - Math.abs(Number(b.price) - entry))
    .slice(0, n);
}

/** the risk engine's codes in plain words */
export const REJECT_WORDS: Record<string, string> = {
  STATE_HALTED: 'Trading is halted.',
  STATE_REDUCING: 'Trading is reducing after a loss limit: no new entries.',
  FAMILY_STATUS: 'This strategy is not allowed on this broker.',
  EVENT_LISTING_AGE: 'Listed less than 30 days ago (or listing date unknown): no longs.',
  EVENT_DELIST_NOTICE: 'A delisting notice is out.',
  EVENT_UNLOCK: 'A large token unlock is due within 30 days: no longs.',
  STALE_FEED: 'Some market data for this symbol is stale.',
  POSITION_OPEN: 'You already have a trade open on this symbol.',
  STOP_WRONG_SIDE: 'The stop is on the wrong side of the entry.',
  STOP_TOO_CLOSE: 'The stop is too close (under 0.3% or 3 ticks).',
  TOO_MANY_TARGETS: 'At most two targets (the broker places tp1 and tp2).',
  VOL_UNKNOWN: 'No 90-day volatility for this symbol.',
  CROWDING_BRAKE: 'Longs are crowded (funding and open interest both extreme).',
  COST_TOO_HIGH: 'Fees, slippage and funding eat too much of the risk: widen the stop.',
  SIZE_ZERO: 'The size rounds down to zero.',
  SIZE_BELOW_MIN_NOTIONAL: 'The order is below the exchange minimum.',
  LIQ_NO_BOOK: 'No order book depth for this symbol.',
  LIQ_BOOK_SHARE: 'The order is too big for the order book.',
  RISK_HEAT_CAP: 'Too much open risk in the same direction already.',
  MAX_OPEN_TRADES: 'The desk already holds the most open trades allowed.',
  LEV_NO_BRACKET: 'No leverage bracket covers this size.',
  LEV_CAP: 'This needs more leverage than allowed.',
  LEV_LIQ_TOO_CLOSE: 'Liquidation would sit too close to the stop.',
  LOSS_LIMIT_DAILY: 'The daily loss limit is reached.',
  LOSS_LIMIT_WEEKLY: 'The weekly loss limit is reached.',
  TURNOVER_CAP: 'Too many new live entries today.',
  ACCOUNT_MODE: 'The futures account mode is wrong (needs isolated, one-way).',
  CLOCK_SKEW: 'This machine\'s clock is more than 0.5 s off the exchange: no new entries until it is back in sync.',
  ATTN_CHASE: 'Radar chase block: a Blow-off or Pump-risk label in the last 24 h. No new longs until it ends.',
  ATTN_UNSHORTABLE: 'Radar: a spike on a coin that cannot be shorted. No new longs for 24 h.',
  ATTN_DEPTH_CAP: 'Too big for this coin\'s book: over 5% of the ±2% depth.',
  ATTN_SQUEEZE: 'Squeeze guard: shorts already pay heavy funding. No new short.',
  ATTN_SHORT_STOP: 'Squeeze guard: put the stop above the spike high plus half an ATR.',
};

/** the server's `CODE: detail` errors in plain words */
export function errorWords(e: string): string {
  const code = e.split(':')[0] ?? '';
  const detail = e.slice(code.length + 1).trim();
  switch (code) {
    case 'BAD_GEOMETRY': return detail.charAt(0).toUpperCase() + detail.slice(1);
    case 'NO_PRICE': return 'No live price yet for this symbol.';
    case 'NO_LEVEL': return 'That level is gone (levels refresh); pick another.';
    case 'WRONG_VENUE': return detail;
    case 'UNKNOWN_INSTRUMENT': return 'The desk does not trade this symbol.';
    case 'TARGETS': return 'Give 1 or 2 targets.';
    case 'DRIFT': return detail.charAt(0).toUpperCase() + detail.slice(1);
    default: return e;
  }
}
