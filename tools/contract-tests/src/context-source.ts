import { describe, expect, it } from 'vitest';
import { AppError, CONTEXT_BLOCK_SCHEMAS, MARKET_WIDE, type ContextSource } from '@alpha/core';

export interface ContextSourceSuiteOptions {
  /** the adapter over recorded fixtures (no network) */
  make: () => ContextSource | Promise<ContextSource>;
  /** the adapter over a transport that fails (HTTP 5xx or a network error) */
  makeFailing: () => ContextSource | Promise<ContextSource>;
  /** a canonical the fixtures hold a block for (MARKET_WIDE for a market-wide source) */
  canonical: string;
  /** a time at which the recorded block is the newest (the recording time) */
  t: number;
}

const BLOCK_KINDS = ['deriv_agg', 'news', 'onchain', 'unlocks', 'sentiment'];

/**
 * Shared ContextSource suite: the block is the kind's fixed shape, carries the source's id as its src tag, is stale
 * exactly past maxAgeMs, and a failing provider is an error, never a made-up block.
 */
export function contextSourceContract(name: string, o: ContextSourceSuiteOptions): void {
  describe(`ContextSource contract: ${name}`, () => {
    it('declares a block kind with its fixed schema, a scope and intervals a healthy sync keeps fresh', async () => {
      const s = await o.make();
      expect(s.id).toMatch(/^[a-z0-9-]+$/);
      expect(BLOCK_KINDS).toContain(s.block);
      const kindSchema = CONTEXT_BLOCK_SCHEMAS[s.block];
      if (kindSchema) expect(s.schema).toBe(kindSchema);
      expect(['market', 'coin']).toContain(s.scope);
      expect(s.refreshMs).toBeGreaterThan(0);
      expect(s.maxAgeMs).toBeGreaterThan(s.refreshMs);
      if (s.scope === 'market') expect(o.canonical).toBe(MARKET_WIDE);
    });

    it('fetch gives a block of the kind schema, tagged with the source id, known by t', async () => {
      const s = await o.make();
      const b = await s.fetch(o.canonical, o.t);
      expect(b).not.toBeNull();
      expect(s.schema.safeParse(b).success).toBe(true);
      expect(b!.src).toBe(s.id);
      expect(Number.isSafeInteger(b!.asOf)).toBe(true);
      expect(b!.asOf).toBeLessThanOrEqual(o.t);
      expect(b!.stale).toBe(o.t - b!.asOf > s.maxAgeMs);
      // the stored payload is the schema's fields only: what a source adds besides them never reaches the snapshot
      const payload = s.schema.parse(b) as object;
      expect(Object.keys(payload)).not.toContain('src');
      expect(await s.fetch(o.canonical, o.t)).toEqual(b);
    });

    it('a block is stale exactly when older than maxAgeMs', async () => {
      const s = await o.make();
      const b = (await s.fetch(o.canonical, o.t))!;
      expect((await s.fetch(o.canonical, b.asOf + s.maxAgeMs))!.stale).toBe(false);
      expect((await s.fetch(o.canonical, b.asOf + s.maxAgeMs + 1))!.stale).toBe(true);
    });

    it('a market-wide source has nothing for a single coin', async () => {
      const s = await o.make();
      if (s.scope === 'market') expect(await s.fetch('BTC', o.t)).toBeNull();
    });

    it('a failing provider throws a coded error, never a block', async () => {
      const s = await o.makeFailing();
      const err = await s.fetch(o.canonical, o.t).then(() => null, (e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toMatch(/^[A-Z_]+$/);
    });
  });
}
