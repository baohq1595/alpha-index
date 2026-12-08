// AR-5 live-only collectors (docs/plans/attention-radar.md §7), wired here so runtime.ts only starts and stops them.
// - Liquidations: the USDT-M all-market stream into 5-minute buckets; job `liquidations:<venue>` flushes every 30 s and
//   fails (health page) when the newest bucket was not fully covered, i.e. the stream is down or was down.
// - Alpha snapshots: one token-list snapshot per slot, taken from the Alpha watch's own poll (no extra call).
import type { AlphaToken, Clock, InstrumentId, LiquidationFeed, Logger } from '@alpha/core';
import { LIQ_BUCKET_MS, LIQ_COVERAGE_SLACK_MS, type CollectorRepo } from '@alpha/db';
import { LiquidationCollector, recordAlphaSnapshot } from '@alpha/marketdata';
import { BinanceLiquidationFeed } from '@alpha/adapter-venue-binance';

const FLUSH_MS = 30_000;

export interface Liquidations {
  /** long and short USD in [from, to) as known at t; null unless every bucket was covered */
  window(i: InstrumentId, from: number, to: number, t: number): { longUsd: number; shortUsd: number } | null;
  /** the 30 s job: write closed buckets, fail while the stream is down or the last bucket had a gap */
  tick(): Promise<void>;
  start(): void;
  stop(): void;
}

/** The feed per venue id; only venues listed here have a liquidation stream. */
const FEEDS: Record<string, (log: Logger) => LiquidationFeed> = {
  'binance-usdm': (log) => new BinanceLiquidationFeed({ logger: log }),
};

export function liquidations(o: {
  venues: readonly string[]; repo: CollectorRepo; clock: Clock; log: Logger;
  job: (name: string, fn: () => Promise<void>) => Promise<void>;
  /** tests: a feed instead of the venue's */
  feed?: (venue: string) => LiquidationFeed | undefined;
}): Liquidations | undefined {
  const feeds = o.venues.map((v) => o.feed ? o.feed(v) : FEEDS[v]?.(o.log)).filter((f): f is LiquidationFeed => !!f);
  if (!feeds.length) return undefined;
  const t0 = o.clock.now();
  const parts = feeds.map((feed) => ({
    feed,
    c: new LiquidationCollector({ repo: o.repo, venue: feed.venue, source: feed.source, sampling: feed.sampling, now: t0 }),
    /** the newest written bucket was fully covered (the partial first bucket after a start does not count) */
    lastFull: true,
  }));
  const byVenue = new Map(parts.map((p) => [p.feed.venue as string, p]));
  let timer: NodeJS.Timeout | undefined;
  const write = (p: (typeof parts)[number]) => {
    const r = p.c.flush(o.clock.now());
    if (r.last && r.last.bucketStart > t0) p.lastFull = r.last.connectedMs >= LIQ_BUCKET_MS - LIQ_COVERAGE_SLACK_MS;
  };
  const flush = async (p: (typeof parts)[number]) => {
    write(p);
    if (p.c.late) o.log.debug({ venue: p.feed.venue, late: p.c.late }, 'liquidations: late prints dropped');
    if (!p.c.connected) throw new Error('liquidation stream down: liquidations are unknown until it reconnects');
    if (!p.lastFull) throw new Error('the last 5-minute bucket was not fully covered (stream gap): unknown, not zero');
  };
  return {
    window(i, from, to, t) {
      const p = byVenue.get(i.slice(0, i.indexOf(':')));
      if (!p) return null;
      write(p); // the buckets closed since the last tick, so a close just after the hour sees all of it
      const w = o.repo.liquidations(i, p.feed.venue, from, to, t);
      return w.complete ? { longUsd: w.longUsd, shortUsd: w.shortUsd } : null;
    },
    async tick() {
      for (const p of parts) await o.job(`liquidations:${p.feed.venue}`, () => flush(p));
    },
    start() {
      for (const p of parts) {
        p.feed.start({
          onPrint: (x) => p.c.onPrint(x),
          onStatus: (connected, reason) => {
            p.c.onStatus(connected, o.clock.now());
            o.log.info({ venue: p.feed.venue, connected, reason }, 'liquidation stream');
          },
        });
      }
      timer = setInterval(() => void this.tick(), FLUSH_MS);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
      for (const p of parts) p.feed.stop();
    },
  };
}

/** Alpha snapshot every `minutes` from the watch's token list; job `alpha-snapshot` records rows or the failure. */
export function alphaSnapshots(o: { repo: CollectorRepo; clock: Clock; minutes: number; job: (name: string, fn: () => Promise<void>) => Promise<void> }) {
  if (o.minutes <= 0) return undefined;
  return (tokens: readonly AlphaToken[]) => o.job('alpha-snapshot', async () => {
    recordAlphaSnapshot(o.repo, tokens, o.clock.now(), o.minutes * 60_000);
  });
}
