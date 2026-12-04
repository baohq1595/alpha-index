import { z } from 'zod';
import {
  AppError, MARKET_WIDE, SENTIMENT_LABELS, SentimentBlockSchema,
  type Block, type Clock, type ContextSource, type Logger, type SentimentBlock, type SentimentLabel,
} from '@alpha/core';
import { WindowLimiter } from './limiter.ts';

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** The provider: the Crypto Fear & Greed Index of alternative.me (public, no key). Its name stays in this adapter. */
export const PROVIDER = 'alternative.me';
export const BASE_URL = 'https://api.alternative.me';
export const ENDPOINT = '/fng/';
/** the config name in CONTEXT_SOURCES and the src tag of its blocks */
export const SOURCE_ID = 'fear-greed';

export interface FearGreedOptions {
  clock: Clock;
  logger: Logger;
  fetch?: FetchFn;
  baseUrl?: string;
  timeoutMs?: number;
  limiter?: WindowLimiter;
}

/** The provider's response (values are strings; timestamp is unix seconds, 00:00 UTC of the day the value is for). */
const Response_ = z.object({
  data: z.array(z.object({ value: z.string(), value_classification: z.string(), timestamp: z.string() })),
  metadata: z.object({ error: z.string().nullable() }).optional(),
});

const LABELS = new Set<string>(SENTIMENT_LABELS);
const toLabel = (s: string): SentimentLabel | undefined => {
  const k = s.trim().toLowerCase().replace(/\s+/g, '_');
  return LABELS.has(k) ? (k as SentimentLabel) : undefined;
};

/**
 * Market-wide `sentiment` block from the daily Fear & Greed index. One value a day, published at 00:00 UTC; fetched
 * hourly so a new day's value lands within the hour; stale after 36 h (a day plus a 12 h publishing delay).
 */
export class FearGreedSource implements ContextSource<SentimentBlock> {
  readonly id = SOURCE_ID;
  readonly block = 'sentiment' as const;
  readonly schema = SentimentBlockSchema;
  readonly scope = 'market' as const;
  readonly refreshMs = 60 * 60_000;
  readonly maxAgeMs = 36 * 60 * 60_000;
  private readonly fetchFn: FetchFn;
  private readonly limiter: WindowLimiter;

  constructor(private readonly o: FearGreedOptions) {
    this.fetchFn = o.fetch ?? ((url, init) => fetch(url, init));
    // the provider allows 60 requests a minute; stay at half
    this.limiter = o.limiter ?? new WindowLimiter({ clock: o.clock, limit: 30, windowMs: 60_000 });
  }

  async fetch(canonical: string, t: number): Promise<Block<SentimentBlock> | null> {
    if (canonical !== MARKET_WIDE) return null; // market-wide only
    const body = await this.get();
    const parsed = Response_.safeParse(body);
    if (!parsed.success) throw new AppError('CONTEXT_INVALID', `${this.id}: unexpected response shape`);
    if (parsed.data.metadata?.error) throw new AppError('CONTEXT_HTTP', `${this.id}: provider error ${parsed.data.metadata.error.slice(0, 200)}`);
    const row = parsed.data.data[0];
    if (!row) return null;
    const fearGreed = Number(row.value);
    const label = toLabel(row.value_classification);
    const asOf = Number(row.timestamp) * 1000;
    const block = SentimentBlockSchema.safeParse({ fearGreed, label });
    if (!block.success || !Number.isSafeInteger(asOf) || asOf <= 0) throw new AppError('CONTEXT_INVALID', `${this.id}: bad value ${JSON.stringify(row).slice(0, 200)}`);
    return { ...block.data, asOf, src: this.id, stale: t - asOf > this.maxAgeMs };
  }

  /** One GET through the limiter, with a timeout; logs {source, endpoint, status, latency_ms} like the venue adapters. */
  private async get(): Promise<unknown> {
    await this.limiter.acquire();
    const url = `${this.o.baseUrl ?? BASE_URL}${ENDPOINT}?limit=1`;
    const t0 = performance.now();
    let res: Response;
    try {
      res = await this.fetchFn(url, { method: 'GET', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(this.o.timeoutMs ?? 10_000) });
    } catch (err) {
      const latency_ms = Math.round(performance.now() - t0);
      this.o.logger.warn({ source: this.id, endpoint: ENDPOINT, status: 0, latency_ms, err: (err as Error).message }, 'context request failed');
      throw new AppError('CONTEXT_UNAVAILABLE', `${this.id} ${ENDPOINT}: ${(err as Error).message}`);
    }
    const line = { source: this.id, endpoint: ENDPOINT, status: res.status, latency_ms: Math.round(performance.now() - t0) };
    if (res.ok) {
      this.o.logger.debug(line, 'context request');
      return res.json();
    }
    this.o.logger.warn(line, 'context request failed');
    if (res.status === 429) {
      const ra = Number(res.headers.get('retry-after'));
      this.limiter.pause(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 60_000);
      throw new AppError('CONTEXT_RATE_LIMITED', `${this.id} ${ENDPOINT}: rate limited`);
    }
    throw new AppError('CONTEXT_HTTP', `${this.id} ${ENDPOINT}: HTTP ${res.status}`);
  }
}

export const createFearGreedSource = (o: FearGreedOptions): FearGreedSource => new FearGreedSource(o);
