// Live-only collectors (attention radar AR-5, market migration 0008): liquidations per 5-minute bucket with the
// stream's coverage, and Alpha token list snapshots. Append-only: a bucket or a slot, once written, never changes.
import type { InstrumentId } from '@alpha/core';
import { tx, type Db } from './sqlite.ts';

type Row = Record<string, unknown>;

export interface LiquidationBucketRow {
  instrument: InstrumentId;
  bucketStart: number;
  longCount: number;
  longUsd: string;
  shortCount: number;
  shortUsd: string;
}

export interface LiquidationCoverageRow {
  venue: string;
  bucketStart: number;
  connectedMs: number;
  prints: number;
  sampling: string;
}

/** Liquidations of one instrument over a window, summed from 5-minute buckets. */
export interface LiquidationWindow {
  longCount: number;
  longUsd: number;
  shortCount: number;
  shortUsd: number;
  /** buckets in the window whose coverage row says the stream was connected the whole bucket */
  coveredBuckets: number;
  buckets: number;
  /** every bucket covered: the sums are known (zero is a real zero) */
  complete: boolean;
}

export interface AlphaSnapshotRow {
  alphaId: string;
  price: string | null;
  volume24h: string | null;
  trades24h: number | null;
  liquidityUsd: string | null;
  mcapUsd: string | null;
  holders: number | null;
  listingCex: boolean | null;
  onCex: boolean;
}

export const LIQ_BUCKET_MS = 5 * 60_000;
/** a bucket counts as covered when the stream was up for all of it but this much (a reconnect takes ~1 s) */
export const LIQ_COVERAGE_SLACK_MS = 5_000;

export class CollectorRepo {
  constructor(readonly db: Db) {}

  /** One closed bucket: its per-instrument rows and the venue's coverage row, in one transaction. */
  insertLiquidationBucket(rows: readonly LiquidationBucketRow[], coverage: LiquidationCoverageRow, source: string, finalAt: number): number {
    const st = this.db.prepare('INSERT OR IGNORE INTO liquidations_5m (instrument_id, bucket_start, long_count, long_usd, short_count, short_usd, source, final_at) VALUES (?,?,?,?,?,?,?,?)');
    let n = 0;
    tx(this.db, () => {
      for (const r of rows) n += Number(st.run(r.instrument, r.bucketStart, r.longCount, r.longUsd, r.shortCount, r.shortUsd, source, finalAt).changes);
      this.db.prepare('INSERT OR IGNORE INTO liquidation_coverage (venue, bucket_start, connected_ms, prints, sampling, final_at) VALUES (?,?,?,?,?,?)')
        .run(coverage.venue, coverage.bucketStart, coverage.connectedMs, coverage.prints, coverage.sampling, finalAt);
    });
    return n;
  }

  /**
   * Liquidations of `instrument` in buckets starting in [from, to), as known at `t` (rows final by then). Both ends
   * should sit on bucket boundaries. `complete` is false when any bucket lacks a full coverage row.
   */
  liquidations(instrument: InstrumentId, venue: string, from: number, to: number, t: number = Number.MAX_SAFE_INTEGER): LiquidationWindow {
    const r = this.db.prepare(`SELECT count(*) AS k, coalesce(sum(long_count),0) AS lc, coalesce(sum(CAST(long_usd AS REAL)),0) AS lu,
        coalesce(sum(short_count),0) AS sc, coalesce(sum(CAST(short_usd AS REAL)),0) AS su
      FROM liquidations_5m WHERE instrument_id=? AND bucket_start>=? AND bucket_start<? AND final_at<=?`).get(instrument, from, to, t) as Row;
    const c = this.db.prepare('SELECT count(*) AS k FROM liquidation_coverage WHERE venue=? AND bucket_start>=? AND bucket_start<? AND final_at<=? AND connected_ms>=?')
      .get(venue, from, to, t, LIQ_BUCKET_MS - LIQ_COVERAGE_SLACK_MS) as Row;
    const buckets = Math.max(0, Math.ceil((to - from) / LIQ_BUCKET_MS));
    const covered = Number(c.k);
    return {
      longCount: Number(r.lc), longUsd: Number(r.lu), shortCount: Number(r.sc), shortUsd: Number(r.su),
      coveredBuckets: covered, buckets, complete: buckets > 0 && covered >= buckets,
    };
  }

  /** The newest coverage row of a venue (job health). */
  lastLiquidationCoverage(venue: string): LiquidationCoverageRow | undefined {
    const r = this.db.prepare('SELECT * FROM liquidation_coverage WHERE venue=? ORDER BY bucket_start DESC LIMIT 1').get(venue) as Row | undefined;
    return r && { venue: String(r.venue), bucketStart: Number(r.bucket_start), connectedMs: Number(r.connected_ms), prints: Number(r.prints), sampling: String(r.sampling) };
  }

  /** One snapshot of the token list at slot `asOf`; a slot already stored is left as it is. Returns rows added. */
  insertAlphaSnapshots(asOf: number, rows: readonly AlphaSnapshotRow[], ingestedAt: number): number {
    const st = this.db.prepare(`INSERT OR IGNORE INTO alpha_snapshots (as_of, alpha_id, price, volume_24h, trades_24h, liquidity_usd, mcap_usd, holders, listing_cex, on_cex, ingested_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    let n = 0;
    tx(this.db, () => {
      for (const r of rows) {
        n += Number(st.run(asOf, r.alphaId, r.price, r.volume24h, r.trades24h, r.liquidityUsd, r.mcapUsd, r.holders,
          r.listingCex === null ? null : r.listingCex ? 1 : 0, r.onCex ? 1 : 0, ingestedAt).changes);
      }
    });
    return n;
  }

  /** Snapshots of one token in [from, to], oldest first. */
  alphaSnapshots(alphaId: string, from: number, to: number): Array<AlphaSnapshotRow & { asOf: number }> {
    return (this.db.prepare('SELECT * FROM alpha_snapshots WHERE alpha_id=? AND as_of>=? AND as_of<=? ORDER BY as_of').all(alphaId, from, to) as Row[]).map((r) => ({
      asOf: Number(r.as_of), alphaId: String(r.alpha_id), price: r.price as string | null, volume24h: r.volume_24h as string | null,
      trades24h: r.trades_24h === null ? null : Number(r.trades_24h), liquidityUsd: r.liquidity_usd as string | null, mcapUsd: r.mcap_usd as string | null,
      holders: r.holders === null ? null : Number(r.holders), listingCex: r.listing_cex === null ? null : Number(r.listing_cex) === 1, onCex: Number(r.on_cex) === 1,
    }));
  }

  /** The newest snapshot slot stored (null: none yet). */
  lastAlphaSnapshot(): number | null {
    const r = this.db.prepare('SELECT max(as_of) AS t FROM alpha_snapshots').get() as Row;
    return r.t === null ? null : Number(r.t);
  }
}
