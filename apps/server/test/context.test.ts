import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createLogger, D, ManualClock, MARKET_WIDE, SentimentBlockSchema,
  type Block, type ContextSource, type Instrument, type SentimentBlock,
} from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { ContextSync } from '@alpha/context';
import { canonicalJson, render, renderBrief, snapshot, type Snapshot, type SnapshotSources } from '@alpha/snapshot';
import { FearGreedSource } from '@alpha/adapter-ctx-fear-greed';
import { contextSources } from '../src/context.ts';

const log = createLogger({ level: 'silent' });
/** the adapter's recorded response of 4 Dec 2026 09:21:18 UTC */
const RAW = readFileSync(new URL('../../../adapters/ctx-fear-greed/test/fixtures/fng-latest-2026-12-04.json', import.meta.url), 'utf8');
const T = Date.UTC(2026, 11, 4, 9, 21, 18);
const inst: Instrument = {
  id: 'v1:BTCUSDT', venue: 'v1', venueSymbol: 'BTCUSDT', market: 'perp', canonical: 'BTC', base: 'BTC', quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('100'), maxLeverage: 125,
};

/** A stand-in for a second provider of the same index (another name, the same numbers). */
class MirrorSentiment implements ContextSource<SentimentBlock> {
  readonly id = 'fear-greed-mirror';
  readonly block = 'sentiment' as const;
  readonly schema = SentimentBlockSchema;
  readonly scope = 'market' as const;
  readonly refreshMs = 15 * 60_000;
  readonly maxAgeMs = 36 * 3_600_000;
  async fetch(canonical: string, t: number): Promise<Block<SentimentBlock> | null> {
    if (canonical !== MARKET_WIDE) return null;
    const asOf = Date.UTC(2026, 11, 4);
    return { fearGreed: 6, label: 'extreme_fear', asOf, src: this.id, stale: t - asOf > this.maxAgeMs };
  }
}

/** sync one source into a fresh market DB, then build the snapshot the server would */
async function pipeline(src: ContextSource): Promise<Snapshot> {
  const clock = new ManualClock(T - 60_000);
  const market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue('v1', 'test', {}, 0);
  market.upsertInstruments([inst], 0);
  market.insertCandles([{ instrument: inst.id, tf: '1h', openTime: T - 2 * 3_600_000, closeTime: T - 3_600_000 - 1, open: D('100'), high: D('110'), low: D('90'), close: D('105'), volume: D('1'), quoteVolume: D('100') }], 0);
  const sync = new ContextSync({ sources: [src], repo: market, clock, log });
  for (const s of sync.due()) await sync.run(s);
  const sources: SnapshotSources = {
    market, analysisVersion: 'analysis@1.0.0', levels: () => [], context: [src],
    risk: () => ({ state: 'ACTIVE', heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' }),
  };
  return snapshot(sources, inst.id, T);
}

describe('context sources in the server (WP-39)', () => {
  it('CONTEXT_SOURCES builds the named adapters; empty builds none; an unknown name stops startup', () => {
    expect(contextSources({ CONTEXT_SOURCES: ['fear-greed'] }, { clock: new ManualClock(T), log }).map((s) => [s.id, s.block, s.scope])).toEqual([['fear-greed', 'sentiment', 'market']]);
    expect(contextSources({ CONTEXT_SOURCES: [] }, { clock: new ManualClock(T), log })).toEqual([]);
    expect(() => contextSources({ CONTEXT_SOURCES: ['coinalyze'] }, { clock: new ManualClock(T), log })).toThrow(/no adapter for "coinalyze"/);
  });

  it('done-when: the real adapter and a second source with the same data give the same snapshot and text, except the src tag', async () => {
    const real = new FearGreedSource({ clock: new ManualClock(T), logger: log, fetch: async () => new Response(RAW, { status: 200 }) });
    const a = await pipeline(real);
    const b = await pipeline(new MirrorSentiment());
    expect(a.sentiment).toEqual({ fearGreed: 6, label: 'extreme_fear', asOf: Date.UTC(2026, 11, 4), src: 'fear-greed', stale: false });
    expect(b.sentiment?.src).toBe('fear-greed-mirror');
    const untagged = (s: Snapshot) => canonicalJson({ ...s, sentiment: { ...s.sentiment!, src: '' } });
    expect(untagged(b)).toBe(untagged(a));
    for (const view of ['plan', 'triage'] as const) expect(render(b, view).text).toBe(render(a, view).text);
    const brief = (s: Snapshot) => renderBrief({ t: T, risk: s.risk, openTrades: 0, snapshots: [s] }).text;
    expect(brief(b)).toBe(brief(a));
    expect(render(a, 'plan').text).toContain('sentiment: fear_greed=6 (extreme_fear) [as_of 2026-12-04T00:00Z]');
  });
});
