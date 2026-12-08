import { describe, expect, it } from 'vitest';
import { D, type AlphaToken, type InstrumentId, type LiquidationPrint } from '@alpha/core';
import { CollectorRepo, LIQ_BUCKET_MS, openDb } from '@alpha/db';
import { alphaSnapshotRows, LiquidationCollector, recordAlphaSnapshot } from '../src/index.ts';

const B = LIQ_BUCKET_MS;
const T0 = Date.UTC(2026, 11, 8, 3, 0); // on a bucket boundary
const V = 'venue-a';
const AAA = `${V}:AAAUSDT` as InstrumentId;
const BBB = `${V}:BBBUSDT` as InstrumentId;
const p = (instrument: InstrumentId, side: 'long' | 'short', usd: string, ts: number): LiquidationPrint => ({ instrument, side, qty: D(1), price: D(usd), notionalUsd: D(usd), ts });

function setup(start = T0) {
  const repo = new CollectorRepo(openDb(':memory:', 'market'));
  const c = new LiquidationCollector({ repo, venue: V, source: `${V}.stream`, sampling: 'latest_per_symbol_per_1s', now: start });
  return { repo, c };
}

describe('liquidation collector', () => {
  it('sums prints per instrument and side per 5-minute bucket, written once after the grace', () => {
    const { repo, c } = setup();
    c.onStatus(true, T0);
    c.onPrint(p(AAA, 'long', '1000.5', T0 + 1_000));
    c.onPrint(p(AAA, 'long', '500', T0 + 2_000));
    c.onPrint(p(AAA, 'short', '20', T0 + 3_000));
    c.onPrint(p(BBB, 'short', '7', T0 + B + 1)); // next bucket
    expect(c.flush(T0 + B + 4_000).buckets).toBe(0); // inside the grace
    expect(c.flush(T0 + B + 5_000)).toMatchObject({ buckets: 1, rows: 1, last: { bucketStart: T0, connectedMs: B } });
    c.onPrint(p(AAA, 'long', '99', T0 + B - 1)); // too late: the bucket is written
    expect(c.late).toBe(1);
    const w = repo.liquidations(AAA, V, T0, T0 + B);
    expect(w).toEqual({ longCount: 2, longUsd: 1500.5, shortCount: 1, shortUsd: 20, coveredBuckets: 1, buckets: 1, complete: true });
    // a coin with no print in a covered bucket is a real zero
    expect(repo.liquidations(BBB, V, T0, T0 + B)).toMatchObject({ longUsd: 0, shortUsd: 0, complete: true });
    // append-only: flushing again writes nothing
    expect(c.flush(T0 + B + 5_000).buckets).toBe(0);
  });

  it('a stream gap or a mid-bucket start makes the window unknown, not zero', () => {
    const { repo, c } = setup(T0 + 60_000); // started a minute into the first bucket
    c.onStatus(true, T0 + 61_000);
    c.onStatus(false, T0 + 2 * B + 10_000); // down for 20 s in the third bucket
    c.onStatus(true, T0 + 2 * B + 30_000);
    c.flush(T0 + 12 * B + 5_000);
    const hour = repo.liquidations(AAA, V, T0, T0 + 12 * B);
    expect(hour).toMatchObject({ buckets: 12, coveredBuckets: 10, complete: false });
    // the second bucket alone was fully covered
    expect(repo.liquidations(AAA, V, T0 + B, T0 + 2 * B).complete).toBe(true);
    expect(repo.liquidations(AAA, V, T0 + 2 * B, T0 + 3 * B).complete).toBe(false);
    // a window with no coverage rows at all (the server was not running) is unknown
    expect(repo.liquidations(AAA, V, T0 + 20 * B, T0 + 32 * B)).toMatchObject({ coveredBuckets: 0, complete: false });
  });

  it('point in time: a bucket written after t is not seen at t', () => {
    const { repo, c } = setup();
    c.onStatus(true, T0);
    c.onPrint(p(AAA, 'long', '10', T0 + 1));
    c.flush(T0 + B + 60_000); // written a minute after it closed
    expect(repo.liquidations(AAA, V, T0, T0 + B, T0 + B + 59_999).complete).toBe(false);
    expect(repo.liquidations(AAA, V, T0, T0 + B, T0 + B + 60_000)).toMatchObject({ longUsd: 10, complete: true });
  });
});

const tok = (id: string, o: Partial<AlphaToken> = {}): AlphaToken => ({
  alphaId: id, instrument: `alpha:${id}USDT` as InstrumentId, symbol: id, name: id, chain: '56', contract: null, listedAt: null, live: true, onCex: false, cexCoin: null,
  stock: false, priceUsd: D('0.0621'), liquidityUsd: D('3253697.83'), marketCapUsd: D('60970303.3'), volume24hUsd: D('953870.01'), holders: 63546, trades24h: 2824, listingCex: false, ...o,
});

describe('Alpha token list snapshots', () => {
  it('stores the live, non-stock tokens once per slot, exactly as given', () => {
    const repo = new CollectorRepo(openDb(':memory:', 'market'));
    const tokens = [tok('ALPHA_1'), tok('ALPHA_2', { live: false }), tok('ALPHA_3', { stock: true }), tok('ALPHA_4', { trades24h: null, holders: null, listingCex: null })];
    expect(alphaSnapshotRows(tokens).map((r) => r.alphaId)).toEqual(['ALPHA_1', 'ALPHA_4']);
    const t = T0 + 7 * 60_000; // slot T0 (15 min)
    expect(recordAlphaSnapshot(repo, tokens, t)).toBe(2);
    expect(recordAlphaSnapshot(repo, tokens, t + 60_000)).toBe(0); // same slot: the next poll stores nothing
    expect(recordAlphaSnapshot(repo, tokens, T0 + 15 * 60_000)).toBe(2); // next slot
    const rows = repo.alphaSnapshots('ALPHA_1', 0, Number.MAX_SAFE_INTEGER);
    expect(rows.map((r) => r.asOf)).toEqual([T0, T0 + 15 * 60_000]);
    expect(rows[0]).toMatchObject({ price: '0.0621', volume24h: '953870.01', trades24h: 2824, liquidityUsd: '3253697.83', mcapUsd: '60970303.3', holders: 63546, listingCex: false, onCex: false });
    expect(repo.alphaSnapshots('ALPHA_4', 0, Number.MAX_SAFE_INTEGER)[0]).toMatchObject({ trades24h: null, holders: null, listingCex: null });
    expect(recordAlphaSnapshot(repo, [], T0 + 30 * 60_000)).toBe(0); // an empty list stores nothing
  });
});
