import { barOpen, TF_MS, type Candle, type Clock, type InstrumentId, type Logger, type MarketEvent, type Tf, type VenueData } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { candlesFeed, type FreshnessTracker } from './freshness.ts';

export interface CandleSyncOptions {
  venue: VenueData;
  repo: MarketRepo;
  clock: Clock;
  freshness?: FreshnessTracker;
  logger?: Logger;
  concurrency?: number; // parallel instrument fetches (4); the venue limiter does the pacing
  initialBars?: number; // bars to fetch for an instrument with nothing stored (500)
}

export interface SyncResult {
  fetched: number;
  written: number;
  failed: Array<{ instrument: InstrumentId; tf: Tf; error: string }>;
}

/** Run fn over items with at most n in flight. */
export async function forEachLimit<T>(items: T[], n: number, fn: (t: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
}

/**
 * Fetches closed bars after each close (+ the venue's candleSyncDelayMs) and appends them to market.db.
 * Each run re-reads the last stored bar too, so a venue-side correction appends a correction row.
 */
export class CandleSync {
  private readonly lastRun = new Map<Tf, number>();

  constructor(private readonly o: CandleSyncOptions) {}

  /** The open time of the newest bar whose predecessor closed at least candleSyncDelayMs ago. */
  private boundary(tf: Tf, now: number): number {
    return barOpen(tf, now - this.o.venue.schedule.candleSyncDelayMs);
  }

  /** Timeframes with a close since their last run. */
  dueTimeframes(tfs: Tf[], now = this.o.clock.now()): Tf[] {
    return tfs.filter((tf) => this.boundary(tf, now) > (this.lastRun.get(tf) ?? -Infinity));
  }

  /** When the next sync should run: the soonest close + delay. */
  nextRunAt(tfs: Tf[], now = this.o.clock.now()): number {
    const d = this.o.venue.schedule.candleSyncDelayMs;
    return Math.min(...tfs.map((tf) => this.boundary(tf, now) + TF_MS[tf] + d));
  }

  /** Sync the due timeframes; null when nothing is due. */
  async tick(instruments: InstrumentId[], tfs: Tf[]): Promise<SyncResult | null> {
    const now = this.o.clock.now();
    const due = this.dueTimeframes(tfs, now);
    if (!due.length) return null;
    const r = await this.sync(instruments, due);
    for (const tf of due) this.lastRun.set(tf, this.boundary(tf, now));
    return r;
  }

  /** Fetch and store every closed bar after the last stored one, for each instrument and timeframe. */
  async sync(instruments: InstrumentId[], tfs: Tf[]): Promise<SyncResult> {
    const res: SyncResult = { fetched: 0, written: 0, failed: [] };
    const jobs = instruments.flatMap((instrument) => tfs.map((tf) => ({ instrument, tf })));
    await forEachLimit(jobs, this.o.concurrency ?? 4, async ({ instrument, tf }) => {
      try {
        const { fetched, written } = await this.syncOne(instrument, tf);
        res.fetched += fetched;
        res.written += written;
      } catch (err) {
        const error = (err as Error).message;
        res.failed.push({ instrument, tf, error });
        this.o.logger?.warn({ instrument, tf, err: error }, 'candle sync failed');
      }
    });
    return res;
  }

  async syncOne(instrument: InstrumentId, tf: Tf): Promise<{ fetched: number; written: number }> {
    const now = this.o.clock.now();
    const lastClosedOpen = barOpen(tf, now) - TF_MS[tf];
    const range = this.o.repo.candleRange(instrument, tf);
    const from = range ? range.last : lastClosedOpen - ((this.o.initialBars ?? 500) - 1) * TF_MS[tf];
    if (from > lastClosedOpen) return { fetched: 0, written: 0 };
    const cs = await this.o.venue.candles(instrument, tf, from, lastClosedOpen);
    const written = this.o.repo.insertCandles(cs, now);
    const newest = Math.max(cs.at(-1)?.closeTime ?? -Infinity, range ? range.last + TF_MS[tf] - 1 : -Infinity);
    if (Number.isFinite(newest)) this.o.freshness?.record(instrument, candlesFeed(tf), newest);
    return { fetched: cs.length, written };
  }

  /** Write a closed kline from the market stream (the REST sync still runs and fills any gap). */
  ingest(e: MarketEvent): Candle | null {
    if (e.kind !== 'kline' || !e.closed) return null;
    this.o.repo.insertCandles([e.candle], this.o.clock.now());
    this.o.freshness?.record(e.candle.instrument, candlesFeed(e.candle.tf), e.candle.closeTime);
    return e.candle;
  }
}
