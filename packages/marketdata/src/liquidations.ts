// Liquidation collector (attention radar AR-5, §7): sums a venue's live liquidation prints per instrument per 5-minute
// bucket and records how long the stream was connected in each bucket. A bucket is written once, `graceMs` after it
// closes (late prints after that are counted and dropped). Coverage is what makes zero meaningful: a bucket the stream
// fully covered with no print for a coin is a real zero; a gap is unknown. Nothing is written for time the process was
// not running, so a restart leaves no row (unknown) rather than a false zero.
import { toCanonical, ZERO, type Decimal, type InstrumentId, type LiquidationPrint } from '@alpha/core';
import { LIQ_BUCKET_MS, type CollectorRepo, type LiquidationBucketRow } from '@alpha/db';

export interface LiquidationCollectorOptions {
  repo: CollectorRepo;
  venue: string;
  source: string;
  sampling: string;
  /** when the collector starts: the first bucket is partial (and so not covered) unless it starts on a boundary */
  now: number;
  /** a closed bucket waits this long for late prints before it is written (5 s) */
  graceMs?: number;
}

interface Acc { longCount: number; longUsd: Decimal; shortCount: number; shortUsd: Decimal }

export interface FlushResult {
  buckets: number;
  rows: number;
  /** the newest bucket written: start and connected ms (null when none was due) */
  last: { bucketStart: number; connectedMs: number } | null;
}

export const bucketOf = (t: number): number => Math.floor(t / LIQ_BUCKET_MS) * LIQ_BUCKET_MS;

export class LiquidationCollector {
  private readonly buckets = new Map<number, Map<InstrumentId, Acc>>();
  private readonly prints = new Map<number, number>();
  /** closed connection intervals not yet fully flushed, and the open one */
  private intervals: Array<[number, number]> = [];
  private upSince: number | null = null;
  /** the next bucket to write */
  private next: number;
  private readonly graceMs: number;
  late = 0;

  constructor(private readonly o: LiquidationCollectorOptions) {
    this.next = bucketOf(o.now);
    this.graceMs = o.graceMs ?? 5_000;
  }

  /** the stream connected (true) or dropped (false) at `at` */
  onStatus(connected: boolean, at: number): void {
    if (connected && this.upSince === null) this.upSince = at;
    else if (!connected && this.upSince !== null) {
      this.intervals.push([this.upSince, at]);
      this.upSince = null;
    }
  }

  get connected(): boolean {
    return this.upSince !== null;
  }

  onPrint(p: LiquidationPrint): void {
    const b = bucketOf(p.ts);
    if (b < this.next) {
      this.late++;
      return;
    }
    let m = this.buckets.get(b);
    if (!m) this.buckets.set(b, (m = new Map()));
    let a = m.get(p.instrument);
    if (!a) m.set(p.instrument, (a = { longCount: 0, longUsd: ZERO, shortCount: 0, shortUsd: ZERO }));
    if (p.side === 'long') { a.longCount++; a.longUsd = a.longUsd.plus(p.notionalUsd); }
    else { a.shortCount++; a.shortUsd = a.shortUsd.plus(p.notionalUsd); }
    this.prints.set(b, (this.prints.get(b) ?? 0) + 1);
  }

  /** Connected ms in [s, e) as known at `now`. */
  private connectedMs(s: number, e: number, now: number): number {
    const all = this.upSince !== null ? [...this.intervals, [this.upSince, now] as [number, number]] : this.intervals;
    let ms = 0;
    for (const [a, b] of all) ms += Math.max(0, Math.min(b, e) - Math.max(a, s));
    return Math.min(ms, e - s);
  }

  /** Write every bucket that closed at least `graceMs` before `now`. */
  flush(now: number): FlushResult {
    const res: FlushResult = { buckets: 0, rows: 0, last: null };
    while (this.next + LIQ_BUCKET_MS + this.graceMs <= now) {
      const s = this.next;
      const e = s + LIQ_BUCKET_MS;
      const m = this.buckets.get(s) ?? new Map<InstrumentId, Acc>();
      const rows: LiquidationBucketRow[] = [...m].map(([instrument, a]) => ({
        instrument, bucketStart: s, longCount: a.longCount, longUsd: toCanonical(a.longUsd.toDecimalPlaces(2)),
        shortCount: a.shortCount, shortUsd: toCanonical(a.shortUsd.toDecimalPlaces(2)),
      }));
      const connectedMs = this.connectedMs(s, e, now);
      res.rows += this.o.repo.insertLiquidationBucket(rows, { venue: this.o.venue, bucketStart: s, connectedMs, prints: this.prints.get(s) ?? 0, sampling: this.o.sampling }, this.o.source, now);
      res.buckets++;
      res.last = { bucketStart: s, connectedMs };
      this.buckets.delete(s);
      this.prints.delete(s);
      this.next = e;
      this.intervals = this.intervals.filter(([, b]) => b > e);
    }
    return res;
  }
}
