import { TF_MS, type InstrumentId, type Logger, type MarketEvent, type Tf } from '@alpha/core';

/** A feed whose age is checked before any decision or prompt (design: Market data layer, Freshness rules). */
export type FeedKind = 'mark' | 'book' | 'funding' | 'oi' | `candles:${Tf}`;

export const candlesFeed = (tf: Tf): FeedKind => `candles:${tf}`;

/** Max age on the decision path. Closed candles: one bar of their timeframe + 60 s. */
export const MAX_AGE_MS = { mark: 5_000, book: 3_000, funding: 600_000, oi: 600_000, candleGrace: 60_000 } as const;

export function maxAgeMs(feed: FeedKind, limits: typeof MAX_AGE_MS = MAX_AGE_MS): number {
  if (feed.startsWith('candles:')) return TF_MS[feed.slice(8) as Tf] + limits.candleGrace;
  return limits[feed as 'mark' | 'book' | 'funding' | 'oi'];
}

export interface StaleFeed {
  instrument: InstrumentId;
  feed: FeedKind;
  lastAt: number | null; // null: never received
  ageMs: number; // Infinity when never received
  maxAgeMs: number;
}

export interface ReconnectInfo {
  reason: string;
  ts: number;
  downSince: number;
}

export interface FreshnessChange {
  raised: StaleFeed[];
  cleared: Array<{ instrument: InstrumentId; feed: FeedKind }>;
}

const key = (i: InstrumentId, f: FeedKind) => `${i}|${f}`;

/**
 * Last event time per (instrument, feed). `isStale` and `staleFeeds` answer "may I decide on this now";
 * `check` turns that into raised/cleared flags for the guardian, and stream reconnects run the onReconnect hooks
 * (the server wires reconciliation and a candle catch-up there).
 */
export class FreshnessTracker {
  private readonly last = new Map<string, { instrument: InstrumentId; feed: FeedKind; at: number | null }>();
  private readonly flagged = new Set<string>();
  private readonly reconnectHooks = new Set<(info: ReconnectInfo) => void | Promise<void>>();
  private readonly changeHooks = new Set<(c: FreshnessChange) => void>();
  private downSince: number | null = null;

  private readonly limits: typeof MAX_AGE_MS;

  constructor(private readonly opts: { limits?: typeof MAX_AGE_MS; logger?: Logger } = {}) {
    this.limits = opts.limits ?? MAX_AGE_MS;
  }

  /** Expect this feed: it counts as stale until its first event. */
  track(instrument: InstrumentId, feed: FeedKind): void {
    const k = key(instrument, feed);
    if (!this.last.has(k)) this.last.set(k, { instrument, feed, at: null });
  }

  untrack(instrument: InstrumentId, feed: FeedKind): void {
    this.last.delete(key(instrument, feed));
    this.flagged.delete(key(instrument, feed));
  }

  /** Record an event time (venue time, UTC ms). Older times never move a feed backwards. */
  record(instrument: InstrumentId, feed: FeedKind, at: number): void {
    const k = key(instrument, feed);
    const prev = this.last.get(k);
    if (!prev || prev.at === null || at > prev.at) this.last.set(k, { instrument, feed, at });
  }

  lastAt(instrument: InstrumentId, feed: FeedKind): number | null {
    return this.last.get(key(instrument, feed))?.at ?? null;
  }

  /** Feed a market stream event: mark price, book, closed klines and connection status. */
  ingest(e: MarketEvent): void {
    switch (e.kind) {
      case 'markPrice':
        this.record(e.instrument, 'mark', e.ts);
        break;
      case 'depth':
        this.record(e.book.instrument, 'book', e.book.ts);
        break;
      case 'kline':
        if (e.closed) this.record(e.candle.instrument, candlesFeed(e.candle.tf), e.candle.closeTime);
        break;
      case 'status':
        if (!e.connected) {
          this.downSince ??= e.ts;
        } else if (this.downSince !== null) {
          const info = { reason: e.reason, ts: e.ts, downSince: this.downSince };
          this.downSince = null;
          for (const h of this.reconnectHooks) this.runHook(h, info);
        }
        break;
    }
  }

  isStale(instrument: InstrumentId, feed: FeedKind, now: number): boolean {
    const at = this.lastAt(instrument, feed);
    return at === null || now - at > maxAgeMs(feed, this.limits);
  }

  staleFeeds(now: number): StaleFeed[] {
    const out: StaleFeed[] = [];
    for (const { instrument, feed, at } of this.last.values()) {
      const max = maxAgeMs(feed, this.limits);
      const age = at === null ? Infinity : now - at;
      if (age > max) out.push({ instrument, feed, lastAt: at, ageMs: age, maxAgeMs: max });
    }
    return out.sort((a, b) => (a.instrument + a.feed).localeCompare(b.instrument + b.feed));
  }

  /** Compare against the last check: which feeds just went stale and which recovered. Runs the change hooks. */
  check(now: number): FreshnessChange {
    const stale = this.staleFeeds(now);
    const nowKeys = new Set(stale.map((s) => key(s.instrument, s.feed)));
    const raised = stale.filter((s) => !this.flagged.has(key(s.instrument, s.feed)));
    const cleared: FreshnessChange['cleared'] = [];
    for (const k of this.flagged) {
      if (nowKeys.has(k)) continue;
      const v = this.last.get(k);
      if (v) cleared.push({ instrument: v.instrument, feed: v.feed });
    }
    this.flagged.clear();
    for (const k of nowKeys) this.flagged.add(k);
    const change = { raised, cleared };
    if (raised.length || cleared.length) for (const h of this.changeHooks) h(change);
    return change;
  }

  /** Is the market stream currently down (a disconnect without a reconnect yet)? */
  get streamDown(): boolean {
    return this.downSince !== null;
  }

  private runHook(h: (info: ReconnectInfo) => void | Promise<void>, info: ReconnectInfo): void {
    const fail = (err: unknown) => this.opts.logger?.error({ err: (err as Error)?.message ?? String(err) }, 'reconnect hook failed');
    try {
      const r = h(info);
      if (r instanceof Promise) r.catch(fail);
    } catch (err) {
      fail(err);
    }
  }

  onReconnect(fn: (info: ReconnectInfo) => void | Promise<void>): () => void {
    this.reconnectHooks.add(fn);
    return () => this.reconnectHooks.delete(fn);
  }

  onChange(fn: (c: FreshnessChange) => void): () => void {
    this.changeHooks.add(fn);
    return () => this.changeHooks.delete(fn);
  }
}
