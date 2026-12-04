import type { Clock, Logger } from '@alpha/core';

export type Priority = 'order' | 'data';

export interface RateLimitInfo {
  rateLimitType: string; // REQUEST_WEIGHT | ORDERS | RAW_REQUESTS
  interval: string; // SECOND | MINUTE | DAY
  intervalNum: number;
  limit: number;
}

/** A second budget some endpoints share (e.g. fundingRate + fundingInfo: 500 per 5 min per IP). */
export interface EndpointBucket {
  key: string;
  limit: number;
  windowMs: number;
}

export interface BannedEvent {
  venue: string;
  until: number;
  retryAfterMs: number;
}

export interface LimiterOptions {
  venue: string;
  clock: Clock;
  weightLimit: number; // request weight per minute
  maxUsage?: number; // keep usage under this share of every limit (0.7)
  orderReserve?: number; // share of the capped weight budget that data requests may not use (0.2)
  defaultRetryAfterMs?: number; // when a 429/418 carries no Retry-After
  sleep?: (ms: number) => Promise<void>;
  onBanned?: (e: BannedEvent) => void;
  logger?: Logger;
}

const MINUTE = 60_000;
const ORDER_WINDOWS: Record<string, number> = { '10S': 10_000, '1M': MINUTE };

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface LimiterSnapshot {
  weightLimit: number;
  usedWeight: number;
  usage: number; // usedWeight / weightLimit
  peakUsage: number; // highest usage seen in any window
  inflight: number;
  dataPausedUntil: number;
  allPausedUntil: number;
  orderCounts: Record<string, number>;
}

/**
 * Per-venue limiter (design: Market data layer, Rate limits).
 * - Weight: reads X-MBX-USED-WEIGHT-1M and keeps the minute's usage under maxUsage of the exchangeInfo limit.
 *   Data requests stop at maxUsage * (1 - orderReserve); orders may use the reserved rest, so they never wait behind data.
 * - HTTP 429: pauses all non-order requests for Retry-After. HTTP 418: pauses everything and calls onBanned.
 * - Order count headers (X-MBX-ORDER-COUNT-10S/1M) delay new orders only when a short window is near its limit.
 */
export class RateLimiter {
  private weightLimit: number;
  private readonly maxUsage: number;
  private readonly orderReserve: number;
  private readonly defaultRetryAfterMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private window = -1;
  private used = 0;
  private inflight = 0;
  private peak = 0;
  private dataPausedUntil = 0;
  private allPausedUntil = 0;
  private readonly orderLimits = new Map<string, number>();
  private readonly orderCounts = new Map<string, { count: number; at: number }>();
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly o: LimiterOptions) {
    this.weightLimit = o.weightLimit;
    this.maxUsage = o.maxUsage ?? 0.7;
    this.orderReserve = o.orderReserve ?? 0.2;
    this.defaultRetryAfterMs = o.defaultRetryAfterMs ?? MINUTE;
    this.sleep = o.sleep ?? realSleep;
  }

  /** Read REQUEST_WEIGHT and ORDERS limits from exchangeInfo.rateLimits. */
  setLimits(limits: RateLimitInfo[]): void {
    for (const l of limits) {
      if (l.rateLimitType === 'REQUEST_WEIGHT' && l.interval === 'MINUTE' && l.intervalNum === 1) this.weightLimit = l.limit;
      if (l.rateLimitType === 'ORDERS') this.orderLimits.set(`${l.intervalNum}${l.interval[0]}`, l.limit);
    }
  }

  /** Wait until a request of this weight may be sent, then count it as in flight. */
  async acquire(weight: number, priority: Priority, opts: { bucket?: EndpointBucket; newOrder?: boolean } = {}): Promise<void> {
    for (;;) {
      const now = this.o.clock.now();
      const wait = this.waitMs(weight, priority, now, opts);
      if (wait <= 0) {
        this.used += weight;
        this.inflight += weight;
        this.peak = Math.max(this.peak, this.used / this.weightLimit);
        if (opts.bucket) this.bucketLog(opts.bucket.key).push(now);
        return;
      }
      await this.sleep(wait);
    }
  }

  /** Release a request that never reached the venue (network error, timeout). */
  release(weight: number): void {
    this.inflight = Math.max(0, this.inflight - weight);
  }

  /** Feed back the response: usage headers, 429 and 418. */
  onResponse(weight: number, status: number, headers: Headers): void {
    const now = this.o.clock.now();
    this.roll(now);
    this.release(weight);
    const usedHdr = headers.get('x-mbx-used-weight-1m');
    if (usedHdr !== null && Number.isFinite(Number(usedHdr))) {
      // The header is authoritative for what the venue has counted; add what is still in flight.
      this.used = Number(usedHdr) + this.inflight;
      this.peak = Math.max(this.peak, this.used / this.weightLimit);
    }
    for (const w of Object.keys(ORDER_WINDOWS)) {
      const v = headers.get(`x-mbx-order-count-${w.toLowerCase()}`);
      if (v !== null) this.orderCounts.set(w, { count: Number(v), at: now });
    }
    if (status === 429 || status === 418) {
      const ra = Number(headers.get('retry-after'));
      const retryAfterMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : this.defaultRetryAfterMs;
      if (status === 429) {
        this.dataPausedUntil = Math.max(this.dataPausedUntil, now + retryAfterMs);
        this.o.logger?.warn({ venue: this.o.venue, retry_after_ms: retryAfterMs }, 'rate limited (429): data requests paused');
      } else {
        this.allPausedUntil = Math.max(this.allPausedUntil, now + retryAfterMs);
        this.o.logger?.error({ venue: this.o.venue, retry_after_ms: retryAfterMs }, 'IP banned (418): all requests paused');
        this.o.onBanned?.({ venue: this.o.venue, until: this.allPausedUntil, retryAfterMs });
      }
    }
  }

  snapshot(): LimiterSnapshot {
    this.roll(this.o.clock.now());
    return {
      weightLimit: this.weightLimit,
      usedWeight: this.used,
      usage: this.used / this.weightLimit,
      peakUsage: this.peak,
      inflight: this.inflight,
      dataPausedUntil: this.dataPausedUntil,
      allPausedUntil: this.allPausedUntil,
      orderCounts: Object.fromEntries([...this.orderCounts].map(([k, v]) => [k, v.count])),
    };
  }

  /** How long a request must wait now; 0 means go. */
  waitMs(weight: number, priority: Priority, now: number, opts: { bucket?: EndpointBucket; newOrder?: boolean } = {}): number {
    if (now < this.allPausedUntil) return this.allPausedUntil - now;
    if (priority === 'data' && now < this.dataPausedUntil) return this.dataPausedUntil - now;
    this.roll(now);
    const cap = this.weightLimit * this.maxUsage;
    const budget = priority === 'order' ? cap : cap * (1 - this.orderReserve);
    const nextWindow = (this.window + 1) * MINUTE - now;
    if (this.used > 0 && this.used + weight > budget) return nextWindow;
    if (priority === 'order' && opts.newOrder) {
      for (const [w, len] of Object.entries(ORDER_WINDOWS)) {
        const limit = this.orderLimits.get(w);
        const c = this.orderCounts.get(w);
        if (!limit || !c) continue;
        const windowStart = Math.floor(now / len) * len;
        if (c.at >= windowStart && c.count + 1 > limit * this.maxUsage) return windowStart + len - now;
      }
    }
    if (opts.bucket) {
      const b = opts.bucket;
      const log = this.bucketLog(b.key);
      while (log.length && log[0]! <= now - b.windowMs) log.shift();
      if (log.length + 1 > Math.max(1, Math.floor(b.limit * this.maxUsage))) return log[0]! + b.windowMs - now;
    }
    return 0;
  }

  private bucketLog(key: string): number[] {
    let log = this.buckets.get(key);
    if (!log) this.buckets.set(key, (log = []));
    return log;
  }

  private roll(now: number): void {
    const w = Math.floor(now / MINUTE);
    if (w !== this.window) {
      this.window = w;
      this.used = this.inflight; // a new minute: only what is still in flight may land in it
    }
  }
}
