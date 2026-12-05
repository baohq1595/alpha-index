// Reference labels for guardian replay items (WP-28). A label comes from what the price did next, never from a model.
// The rule is fixed and versioned here before the first model run; any change is a new LABELS_VERSION and a new set.

export const LABELS_VERSION = 'labels@1';
export const REF_LABELS = ['HOLD', 'TIGHTEN', 'TAKE_PARTIAL', 'INVALIDATED'] as const;
export type RefLabel = (typeof REF_LABELS)[number];

export interface PathBar { high: number; low: number }

export interface LabelInput {
  side: 'long' | 'short';
  entry: number;
  /** the first stop: entry − initialStop is 1 R */
  initialStop: number;
  /** the stop working at the event */
  eventStop: number;
  /** the mark at the event */
  eventPrice: number;
  exitPrice: number;
  /** the bars after the event, oldest first, up to and including the bar the trade exited in */
  path: readonly PathBar[];
}

export interface LabelResult {
  label: RefLabel;
  /** R at the event and at the exit, from the entry */
  eventR: number;
  exitR: number;
  /** the best move after the event, in R from the event price */
  peakR: number;
  reached1R: boolean;
  /** the price reached the event-time stop before it moved +1 R */
  stopFirst: boolean;
}

/**
 * labels@1, checked in this order:
 *   1. INVALIDATED: the price reached the stop that was working at the event before it moved +1 R from the event
 *      price. Stops only tighten, so that touch is the exit: the whole remaining risk was lost.
 *   2. TAKE_PARTIAL: the price moved +1 R from the event, and afterwards gave back at least half of its best move
 *      from the event (the exit price counts as the last point).
 *   3. TIGHTEN: the trade finished below its event-time R (exit R < event R), e.g. a stop trailed in later gave the
 *      move back, or a time exit.
 *   4. HOLD otherwise.
 * The stop exits on the way through a bar, so within one bar the stop is checked before the +1 R move; after +1 R
 * the favourable extreme of a bar is taken first, and the give-back check starts on the next bar, so one wide bar
 * never counts as both the +1 R move and its give-back.
 * "The stop" is the one working at the event, not the trade's final stop: a trade trailed out in profit is not
 * invalidated (every trade in the backtests exits on a stop or a trailing stop).
 */
export function labelEvent(o: LabelInput): LabelResult {
  const dir = o.side === 'long' ? 1 : -1;
  const risk = Math.abs(o.entry - o.initialStop);
  if (!(risk > 0)) throw new Error('labelEvent: the initial stop equals the entry');
  const eventR = (dir * (o.eventPrice - o.entry)) / risk;
  const exitR = (dir * (o.exitPrice - o.entry)) / risk;
  const fromEvent = (px: number) => (dir * (px - o.eventPrice)) / risk;
  const stopR = fromEvent(o.eventStop);

  let peak = 0;
  let reachedAt = -1;
  let stopFirst = false;
  let gaveBack = false;
  for (const [k, b] of o.path.entries()) {
    const fav = fromEvent(dir === 1 ? b.high : b.low);
    const adv = fromEvent(dir === 1 ? b.low : b.high);
    if (reachedAt < 0 && adv <= stopR) {
      stopFirst = true;
      break;
    }
    if (reachedAt >= 0 && k > reachedAt && peak - adv >= 0.5 * peak) gaveBack = true;
    peak = Math.max(peak, fav);
    if (reachedAt < 0 && peak >= 1) reachedAt = k;
  }
  if (reachedAt >= 0 && peak - fromEvent(o.exitPrice) >= 0.5 * peak) gaveBack = true;
  const reached1R = reachedAt >= 0;

  const label: RefLabel =
    stopFirst ? 'INVALIDATED'
    : reached1R && gaveBack ? 'TAKE_PARTIAL'
    : exitR < eventR ? 'TIGHTEN'
    : 'HOLD';
  return { label, eventR, exitR, peakR: peak, reached1R, stopFirst };
}
