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

/**
 * The `news` block (WP-23): raw items from a news source, market-wide. This text is untrusted. Only the quarantined
 * news reader (no tools, a fixed enum schema) ever puts it in a prompt; snapshots, views and every other feature read
 * the reader's structured `news_items` rows instead.
 */
export const NewsRawItemSchema = z.object({
  /** the source's own item id; with the source id it is the item's `raw_ref` */
  id: z.string().min(1).max(200),
  publishedAt: z.number().int(),
  title: z.string().max(500),
  body: z.string().max(4000).optional(),
  url: z.string().max(500).optional(),
});
export type NewsRawItem = z.infer<typeof NewsRawItemSchema>;
export const NewsBlockSchema = z.object({ items: z.array(NewsRawItemSchema).max(200) });
export type NewsBlock = z.infer<typeof NewsBlockSchema>;

/**
 * The `onchain` block (WP-37): holder concentration and liquidity of a token on its chain, per coin. Shares are
 * percent of total supply (0–100). The adjusted top-10 share leaves out contracts, locked holders, LP, burn and
 * tagged (exchange, pool) addresses: on new tokens a vesting or custody contract often holds most of the supply, and
 * the raw share would flag nearly every one (spike S4). Liquidity is one entry per source as a decimal string; the
 * sources can disagree by orders of magnitude, so every one is kept and shown.
 */
export const ONCHAIN_WARNINGS = ['TOP10_EXTREME', 'TOP10_HIGH', 'TOP_HOLDER_HIGH', 'LIQUIDITY_LOW', 'LIQUIDITY_DISAGREE', 'HONEYPOT'] as const;
export type OnchainWarning = (typeof ONCHAIN_WARNINGS)[number];
export const OnchainBlockSchema = z.object({
  chain: z.string().min(1).max(40),
  contract: z.string().min(1).max(100),
  holderCount: z.number().int().nonnegative().nullable(),
  top10RawPct: z.number().min(0).max(100).nullable(),
  top10AdjPct: z.number().min(0).max(100).nullable(),
  topHolderAdjPct: z.number().min(0).max(100).nullable(),
  /** how many of the top 10 the adjusted share leaves out */
  excludedHolders: z.number().int().min(0).max(10),
  liquidity: z.array(z.object({ src: z.string().min(1).max(40), usd: z.string().regex(/^\d+(\.\d+)?$/).max(60) })).max(5),
  honeypot: z.boolean().nullable(),
  warnings: z.array(z.enum(ONCHAIN_WARNINGS)).max(ONCHAIN_WARNINGS.length),
});
export type OnchainBlock = z.infer<typeof OnchainBlockSchema>;

/**
 * Thresholds, sourced (S4 section E): GMGN's risk workflow (top-10 share above 50% "extreme concentration", 20–50%
 * caution; liquidity under $10k "extreme exit slippage risk") and Solana Tracker (one holder above 10% is danger).
 * Applied to the adjusted shares. Sources more than 10× apart on liquidity are flagged instead of picking one.
 */
export const ONCHAIN_THRESHOLDS = { top10ExtremePct: 50, top10HighPct: 20, topHolderPct: 10, liquidityLowUsd: 10_000, liquidityDisagreeX: 10 } as const;

/** The warnings of an `onchain` block from its numbers (pure; the adapter stores them with the block). */
export function onchainWarnings(b: Omit<OnchainBlock, 'warnings'>, th = ONCHAIN_THRESHOLDS): OnchainWarning[] {
  const w: OnchainWarning[] = [];
  if (b.top10AdjPct !== null && b.top10AdjPct > th.top10ExtremePct) w.push('TOP10_EXTREME');
  else if (b.top10AdjPct !== null && b.top10AdjPct > th.top10HighPct) w.push('TOP10_HIGH');
  if (b.topHolderAdjPct !== null && b.topHolderAdjPct > th.topHolderPct) w.push('TOP_HOLDER_HIGH');
  const liq = b.liquidity.map((l) => Number(l.usd)).filter((x) => Number.isFinite(x));
  if (liq.length && Math.max(...liq) < th.liquidityLowUsd) w.push('LIQUIDITY_LOW');
  const pos = liq.filter((x) => x > 0);
  if (pos.length > 1 && Math.max(...pos) / Math.min(...pos) > th.liquidityDisagreeX) w.push('LIQUIDITY_DISAGREE');
  if (b.honeypot === true) w.push('HONEYPOT');
  return w;
}

/**
 * Where a coin lives on chain, for coin-scope on-chain sources: the venue's chain id as the Alpha token list gives it,
 * the contract, and the venue's own liquidity and holder count when it has them. Unknown coins have none.
 */
export interface OnchainTokenRef {
  chain: string;
  contract: string;
  venueLiquidityUsd: string | null;
  venueHolders: number | null;
}

/** Holder warnings are the concentration ones; the snapshot and the Alpha alert lead with them. */
export const HOLDER_WARNINGS: ReadonlySet<OnchainWarning> = new Set(['TOP10_EXTREME', 'TOP10_HIGH', 'TOP_HOLDER_HIGH']);

/** The block schema of each kind built so far; a source of that kind uses exactly this schema. */
export const CONTEXT_BLOCK_SCHEMAS: Partial<Record<ContextBlockKind, ZodType>> = { sentiment: SentimentBlockSchema, news: NewsBlockSchema, onchain: OnchainBlockSchema };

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
