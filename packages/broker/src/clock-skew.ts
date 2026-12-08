// Design (Observability and operations): the server refuses to send orders when the local clock is more than 500 ms off
// the venue's server time. Only new entries are refused: exits, stop moves, panic and reconciliation never are.
import type { Clock } from '@alpha/core';

export const CLOCK_SKEW_LIMIT_MS = 500;

/** what the guard knows about one execution venue */
export interface ClockSkewState {
  venue: string;
  /** venue server time minus local time, ms (positive: the local clock is behind); null = not measured yet */
  offsetMs: number | null;
  /** round trip of the measurement; the offset is uncertain by about half of it */
  rttMs: number | null;
  measuredAt: number | null;
  /** new entries refused */
  blocked: boolean;
  /** why, in words (null when not blocked) */
  reason: string | null;
}

/** a change worth telling the owner: refusal starts (also a first measurement over the limit) or ends */
export interface ClockSkewChange extends ClockSkewState {
  limitMs: number;
}

export interface ClockSkewGuardOptions {
  clock: Clock;
  limitMs?: number;
  onChange?: (c: ClockSkewChange) => void;
}

/**
 * One state per execution venue, fed by every server-time measurement the venue client makes (startup, the periodic
 * time sync, a resync after a timestamp error). A watched venue is refused until its first measurement under the
 * limit (fail closed at startup); a venue never watched is not gated.
 */
export class ClockSkewGuard {
  private readonly venues = new Map<string, ClockSkewState>();

  constructor(private readonly o: ClockSkewGuardOptions) {}

  get limitMs(): number {
    return this.o.limitMs ?? CLOCK_SKEW_LIMIT_MS;
  }

  /** Start gating a venue. Until a measurement arrives its new entries are refused. */
  watch(venue: string): void {
    if (!this.venues.has(venue)) {
      this.venues.set(venue, { venue, offsetMs: null, rttMs: null, measuredAt: null, blocked: true, reason: `clock offset to ${venue} not measured yet` });
    }
  }

  /** A measurement of the venue's server time against the local clock. */
  record(venue: string, offsetMs: number, rttMs?: number): ClockSkewState {
    this.watch(venue);
    const prev = this.venues.get(venue)!;
    const limit = this.limitMs;
    const blocked = Math.abs(offsetMs) > limit;
    const reason = blocked
      ? `local clock is ${Math.abs(offsetMs)} ms ${offsetMs > 0 ? 'behind' : 'ahead of'} ${venue} server time (limit ${limit} ms)`
      : null;
    const next: ClockSkewState = { venue, offsetMs, rttMs: rttMs ?? null, measuredAt: this.o.clock.now(), blocked, reason };
    this.venues.set(venue, next);
    // the first good measurement at startup is not news; a first bad one is
    const changed = prev.measuredAt === null ? blocked : prev.blocked !== blocked;
    if (changed) this.o.onChange?.({ ...next, limitMs: limit });
    return next;
  }

  /** Why new entries on this venue are refused now; null = allowed (or the venue is not gated). */
  entryBlock(venue: string): string | null {
    const s = this.venues.get(venue);
    return s?.blocked ? s.reason : null;
  }

  state(venue: string): ClockSkewState | undefined {
    return this.venues.get(venue);
  }

  states(): ClockSkewState[] {
    return [...this.venues.values()];
  }
}
