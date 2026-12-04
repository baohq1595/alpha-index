import { z, type ZodType } from 'zod';

export type ContextBlockKind = 'deriv_agg' | 'news' | 'onchain' | 'unlocks' | 'sentiment';
export type Block<T> = T & { asOf: number; src: string; stale: boolean };

/**
 * The canonical key of a market-wide block (one value for the whole market, not one coin), e.g. a fear and greed
 * index. `*` can never be a coin symbol, so it cannot collide with a coin's canonical.
 */
export const MARKET_WIDE = '*';

export const SENTIMENT_LABELS = ['extreme_fear', 'fear', 'neutral', 'greed', 'extreme_greed'] as const;
export type SentimentLabel = (typeof SENTIMENT_LABELS)[number];

/**
 * The `sentiment` block, the same for every source: a 0–100 fear and greed index (0 = extreme fear) and its band.
 * Unknown keys (asOf, src, stale) are stripped on parse, so `schema.parse(block)` gives the stored payload.
 */
export const SentimentBlockSchema = z.object({
  fearGreed: z.number().int().min(0).max(100),
  label: z.enum(SENTIMENT_LABELS),
});
export type SentimentBlock = z.infer<typeof SentimentBlockSchema>;

/** The block schema of each kind built so far; a source of that kind uses exactly this schema. */
export const CONTEXT_BLOCK_SCHEMAS: Partial<Record<ContextBlockKind, ZodType>> = { sentiment: SentimentBlockSchema };

export interface ContextSource<B = unknown> {
  /** the source name in CONTEXT_SOURCES; stored as `context_blocks.source` and carried as the block's `src` tag */
  readonly id: string;
  readonly block: ContextBlockKind;
  readonly schema: ZodType<B>; // fixed per block kind, not per source
  /** older than this at t, a block is stale */
  readonly maxAgeMs: number;
  /** `market`: one block for the whole market, fetched with canonical = MARKET_WIDE; `coin`: one per coin */
  readonly scope: 'market' | 'coin';
  /** how often the sync job fetches it */
  readonly refreshMs: number;
  /** the newest block known now; null when the source has none for this canonical */
  fetch(canonical: string, t: number): Promise<Block<B> | null>;
}
