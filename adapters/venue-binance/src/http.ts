import { AppError, type Logger } from '@alpha/core';
import type { EndpointBucket, Priority, RateLimiter } from './limiter.ts';

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
type Params = Record<string, string | number | undefined>;

export interface HttpOptions {
  venue: string;
  baseUrl: string;
  limiter: RateLimiter;
  logger: Logger;
  fetch?: FetchFn;
  timeoutMs?: number; // per request (10 s)
  retries?: number; // GET retries on 429, 5xx, timeouts and network errors (2)
  retryDelayMs?: number; // base backoff between retries (500 ms)
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestOptions {
  weight: number;
  priority?: Priority;
  bucket?: EndpointBucket;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Public REST over fetch. Every call goes through the limiter, has a timeout and logs {venue, endpoint, status, latency_ms}. */
export class HttpClient {
  private readonly fetchFn: FetchFn;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly o: HttpOptions) {
    this.fetchFn = o.fetch ?? ((url, init) => fetch(url, init));
    this.sleep = o.sleep ?? realSleep;
  }

  async get<T>(path: string, params: Params, ro: RequestOptions): Promise<T> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
    const url = `${this.o.baseUrl}${path}${qs.size ? `?${qs}` : ''}`;
    const priority = ro.priority ?? 'data';
    const retries = this.o.retries ?? 2;
    for (let attempt = 0; ; attempt++) {
      await this.o.limiter.acquire(ro.weight, priority, ro.bucket ? { bucket: ro.bucket } : {});
      const t0 = performance.now();
      let res: Response;
      try {
        res = await this.fetchFn(url, { method: 'GET', signal: AbortSignal.timeout(this.o.timeoutMs ?? 10_000) });
      } catch (err) {
        this.o.limiter.release(ro.weight);
        const latency_ms = Math.round(performance.now() - t0);
        this.o.logger.warn({ venue: this.o.venue, endpoint: path, status: 0, latency_ms, err: (err as Error).message }, 'venue request failed');
        if (attempt < retries) {
          await this.sleep((this.o.retryDelayMs ?? 500) * 2 ** attempt);
          continue;
        }
        throw new AppError('VENUE_UNAVAILABLE', `${this.o.venue} ${path}: ${(err as Error).message}`, { endpoint: path });
      }
      const latency_ms = Math.round(performance.now() - t0);
      this.o.limiter.onResponse(ro.weight, res.status, res.headers);
      const line = { venue: this.o.venue, endpoint: path, status: res.status, latency_ms };
      if (res.ok) {
        this.o.logger.debug(line, 'venue request');
        return (await res.json()) as T;
      }
      this.o.logger.warn(line, 'venue request failed');
      const body = await res.text().catch(() => '');
      let code: number | undefined;
      let msg = body.slice(0, 200);
      try {
        const j = JSON.parse(body) as { code?: number; msg?: string };
        code = j.code;
        msg = j.msg ?? msg;
      } catch {
        /* not JSON */
      }
      const details = { endpoint: path, status: res.status, code, msg };
      if (res.status === 418) throw new AppError('VENUE_BANNED', `${this.o.venue} ${path}: IP banned`, details);
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < retries) {
        // after a 429 the limiter holds the next acquire for Retry-After
        if (res.status !== 429) await this.sleep((this.o.retryDelayMs ?? 500) * 2 ** attempt);
        continue;
      }
      if (res.status === 429) throw new AppError('VENUE_RATE_LIMITED', `${this.o.venue} ${path}: rate limited`, details);
      throw new AppError('VENUE_HTTP', `${this.o.venue} ${path}: HTTP ${res.status} ${code ?? ''} ${msg}`.trim(), details);
    }
  }
}
