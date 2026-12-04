import type { Clock } from '@alpha/core';

export interface WindowLimiterOptions {
  clock: Clock;
  /** requests allowed per window */
  limit: number;
  windowMs: number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Sliding-window request limiter on the injected clock: at most `limit` requests start in any `windowMs`, and a 429
 * pauses every request for its Retry-After.
 */
export class WindowLimiter {
  private readonly starts: number[] = [];
  private pausedUntil = 0;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly o: WindowLimiterOptions) {
    this.sleep = o.sleep ?? realSleep;
  }

  /** How long a request must wait now; 0 means go. */
  waitMs(now = this.o.clock.now()): number {
    while (this.starts.length && this.starts[0]! <= now - this.o.windowMs) this.starts.shift();
    const window = this.starts.length >= this.o.limit ? this.starts[0]! + this.o.windowMs - now : 0;
    return Math.max(window, this.pausedUntil - now, 0);
  }

  async acquire(): Promise<void> {
    for (;;) {
      const wait = this.waitMs();
      if (wait <= 0) { this.starts.push(this.o.clock.now()); return; }
      await this.sleep(wait);
    }
  }

  pause(ms: number): void {
    this.pausedUntil = Math.max(this.pausedUntil, this.o.clock.now() + ms);
  }
}
