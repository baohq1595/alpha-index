import { describe, expect, it } from 'vitest';
import { AppError, createLogger, ManualClock, MARKET_WIDE, SentimentBlockSchema, type Block, type ContextSource, type SentimentBlock } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { buildContextSources, ContextSync, type ContextFactory } from '../src/index.ts';

const log = createLogger({ level: 'silent' });
const T0 = Date.UTC(2026, 11, 4, 9);
const HOUR = 3_600_000;

/** A sentiment source over a script of answers; null = no block, an Error = the provider fails. */
class Scripted implements ContextSource<SentimentBlock> {
  readonly block = 'sentiment' as const;
  readonly schema = SentimentBlockSchema;
  readonly maxAgeMs = 36 * HOUR;
  readonly refreshMs = HOUR;
  calls: string[] = [];
  constructor(readonly id: string, private readonly answers: Array<Block<SentimentBlock> | null | Error | object>, readonly scope: 'market' | 'coin' = 'market') {}
  async fetch(canonical: string): Promise<Block<SentimentBlock> | null> {
    this.calls.push(canonical);
    const a = this.answers.length > 1 ? this.answers.shift()! : this.answers[0]!;
    if (a instanceof Error) throw a;
    return a as Block<SentimentBlock> | null;
  }
}
const blk = (fearGreed: number, asOf: number, src = 's'): Block<SentimentBlock> => ({ fearGreed, label: fearGreed < 25 ? 'extreme_fear' : 'neutral', asOf, src, stale: false });

const repo = () => new MarketRepo(openDb(':memory:', 'market'));

describe('buildContextSources (CONTEXT_SOURCES registry)', () => {
  const deps = { clock: new ManualClock(T0), logger: log, env: {} };
  const factories: Record<string, ContextFactory> = { a: () => new Scripted('a', [null]), b: () => new Scripted('b', [null]) };

  it('builds the named sources in config order; none configured gives none', () => {
    expect(buildContextSources(['b', 'a'], factories, deps).map((s) => s.id)).toEqual(['b', 'a']);
    expect(buildContextSources([], factories, deps)).toEqual([]);
  });
  it('refuses unknown names, duplicates and a schema that is not the block kind schema', () => {
    expect(() => buildContextSources(['nope'], factories, deps)).toThrow(/no adapter for "nope" \(known: a, b\)/);
    expect(() => buildContextSources(['a', 'a'], factories, deps)).toThrow(/listed twice/);
    const own = Object.assign(new Scripted('c', [null]), { schema: SentimentBlockSchema.extend({}) });
    expect(() => buildContextSources(['c'], { c: () => own as unknown as ContextSource }, deps)).toThrow(AppError);
  });
});

describe('ContextSync', () => {
  it('stores a market-wide block under MARKET_WIDE with the fetch time as ingested_at; a refetch adds nothing', async () => {
    const clock = new ManualClock(T0);
    const m = repo();
    const src = new Scripted('a', [blk(6, Date.UTC(2026, 11, 4))]);
    const sync = new ContextSync({ sources: [src], repo: m, clock, log });
    expect(sync.due().map((s) => s.id)).toEqual(['a']);
    expect(await sync.run(src)).toMatchObject({ stored: 1, same: 0, failed: 0 });
    expect(src.calls).toEqual([MARKET_WIDE]);
    expect(m.contextBlockAt('a', 'sentiment', MARKET_WIDE, T0 - 1, src.maxAgeMs)).toBeUndefined();
    expect(m.contextBlockAt('a', 'sentiment', MARKET_WIDE, T0, src.maxAgeMs)).toMatchObject({ fearGreed: 6, label: 'extreme_fear', src: 'a', stale: false });
    clock.advance(HOUR);
    expect(await sync.run(src)).toMatchObject({ stored: 0, same: 1 });
  });

  it('each source runs on its own interval', async () => {
    const clock = new ManualClock(T0);
    const fast = Object.assign(new Scripted('fast', [null]), { refreshMs: 10 * 60_000 });
    const slow = new Scripted('slow', [null]);
    const sync = new ContextSync({ sources: [fast, slow], repo: repo(), clock, log });
    for (const s of sync.due()) await sync.run(s);
    clock.advance(10 * 60_000);
    expect(sync.due().map((s) => s.id)).toEqual(['fast']);
    clock.advance(50 * 60_000);
    expect(sync.due().map((s) => s.id)).toEqual(['fast', 'slow']);
  });

  it('a failing provider throws (the job records it), stores nothing and is retried after 5 minutes', async () => {
    const clock = new ManualClock(T0);
    const m = repo();
    const src = new Scripted('a', [new AppError('CONTEXT_HTTP', 'HTTP 502'), blk(40, T0)]);
    const sync = new ContextSync({ sources: [src], repo: m, clock, log });
    await expect(sync.run(src)).rejects.toMatchObject({ code: 'CONTEXT_UNAVAILABLE' });
    expect(m.db.prepare('SELECT count(*) n FROM context_blocks').get()).toEqual({ n: 0 });
    clock.advance(5 * 60_000 - 1);
    expect(sync.due()).toEqual([]);
    clock.advance(1);
    expect(await sync.run(sync.due()[0]!)).toMatchObject({ stored: 1 });
  });

  it('a block that does not match its kind schema is refused, never stored', async () => {
    const m = repo();
    const src = new Scripted('a', [{ fearGreed: 140, label: 'neutral', asOf: T0, src: 'a', stale: false }]);
    await expect(new ContextSync({ sources: [src], repo: m, clock: new ManualClock(T0), log }).run(src)).rejects.toThrow(/does not match the sentiment schema/);
    expect(m.db.prepare('SELECT count(*) n FROM context_blocks').get()).toEqual({ n: 0 });
  });

  it('a coin-scope source is fetched once per watched coin', async () => {
    const src = new Scripted('per-coin', [null], 'coin');
    await new ContextSync({ sources: [src], repo: repo(), clock: new ManualClock(T0), log, canonicals: () => ['btc', 'ETH', 'BTC'] }).run(src);
    expect(src.calls).toEqual(['BTC', 'ETH']);
  });
});
