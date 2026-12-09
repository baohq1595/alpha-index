/**
 * Notices when the whole process was paused (the Mac slept). On a laptop with the lid closed macOS wakes for a second
 * or two every ~15 minutes (dark wake): timers fire, every feed is hours old, and the desk used to send a brief and a
 * stale-data alert from that frozen state. A gap between two ticks far longer than the tick means a pause.
 *
 * `settling(now)` is true from a pause until the process has run without one for `settleMs`: briefs wait and stale
 * alerts stay quiet while it is. Once settled after pauses that add up to `reportMinMs` or more, `onResumed` gets the
 * whole span once (from the first pause to the last resume), so a night of dark wakes is one note, not thirty.
 */
export interface Pause { from: number; to: number; pausedMs: number }

export class SuspendWatch {
  private lastTick: number;
  private lastResume: number | null = null;
  private span: { from: number; to: number; pausedMs: number } | null = null;

  constructor(private readonly o: {
    now: () => number;
    /** a gap between ticks longer than this is a pause */
    gapMs?: number;
    settleMs?: number;
    reportMinMs?: number;
    onResumed?: (p: Pause) => void;
  }) {
    this.lastTick = o.now();
  }

  private get gapMs() { return this.o.gapMs ?? 30_000; }
  private get settleMs() { return this.o.settleMs ?? 5 * 60_000; }
  private get reportMinMs() { return this.o.reportMinMs ?? 10 * 60_000; }

  /** Start watching from now (startup itself is not a pause). */
  begin(): void {
    this.lastTick = this.o.now();
  }

  /** Call every few seconds. */
  tick(): void {
    const now = this.o.now();
    const gap = now - this.lastTick;
    this.lastTick = now;
    if (gap > this.gapMs) {
      this.lastResume = now;
      const from = now - gap;
      this.span = this.span ? { from: this.span.from, to: now, pausedMs: this.span.pausedMs + gap } : { from, to: now, pausedMs: gap };
      return;
    }
    if (this.span && !this.settling(now)) {
      const s = this.span;
      this.span = null;
      if (s.pausedMs >= this.reportMinMs) this.o.onResumed?.(s);
    }
  }

  /** True from a pause until `settleMs` of running without one. */
  settling(now: number): boolean {
    // a timer that runs before this watch's own tick after a pause sees the gap first
    if (now - this.lastTick > this.gapMs) return true;
    return this.lastResume !== null && now - this.lastResume < this.settleMs;
  }
}

/** The one note after a pause: when, how long in all, and what was not watched meanwhile. */
export function pausedHtml(p: Pause, o: { tz: string; mode: string }): string {
  const hm = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone: o.tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  const mins = Math.round(p.pausedMs / 60_000);
  const long = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  const stops = o.mode === 'paper'
    ? 'Paper stops and targets were not checked in that time; they fire on the next fresh price.'
    : 'Stops on the exchange kept working; the guardian, signals and alerts did not run.';
  return `<b>Desk was paused</b> ${hm(p.from)} → ${hm(p.to)} (${long} in all): the computer was asleep. ${stops} Data is caught up now.`;
}
