import { createHmac } from 'node:crypto';
import { AppError, type Logger } from '@alpha/core';
import type { FetchFn } from './http.ts';
import type { Priority, RateLimiter } from './limiter.ts';

type Params = Record<string, string | number | boolean | undefined>;
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * How a call is authenticated (Binance security types): `signed` = TRADE / USER_DATA (key header, timestamp,
 * recvWindow, HMAC signature), `key` = USER_STREAM (key header only), `none` = public.
 */
export type Security = 'signed' | 'key' | 'none';

export interface SignedClientOptions {
  venue: string;
  baseUrl: string;
  apiKey: string;
  secret: string;
  limiter: RateLimiter;
  logger: Logger;
  fetch?: FetchFn;
  /** local wall clock (default Date.now); the server offset is measured against it */
  now?: () => number;
  timeoutMs?: number; // 10 s
  recvWindow?: number; // 5000 (Binance default)
  /** GET retries on network errors, timeouts and 5xx (2); order POST / DELETE are never retried */
  retries?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** path of the server time endpoint used for the offset (USDT-M: /fapi/v1/time) */
  timePath?: string;
  /** every offset measurement (startup, periodic sync, the resync after -1021): the desk's clock-skew guard reads it */
  onOffset?: (m: { offsetMs: number; rttMs: number }) => void;
}

export interface CallOptions {
  weight: number;
  security?: Security; // default signed
  /** an order-placing call: counted against the order limits, sent with order priority */
  newOrder?: boolean;
  /** limiter priority (default: order for a new order, else data); execution sends everything as order */
  priority?: Priority;
}

/** A refusal from Binance with its error code: the request was read and not executed. */
export class BinanceApiError extends AppError {
  constructor(readonly status: number, readonly binanceCode: number | undefined, readonly binanceMsg: string, endpoint: string) {
    super('VENUE_REJECTED', `${endpoint}: HTTP ${status} ${binanceCode ?? ''} ${binanceMsg}`.replace(/\s+/g, ' ').trim(), { endpoint, status, code: binanceCode, msg: binanceMsg });
  }
}

export const isBinanceCode = (err: unknown, ...codes: number[]): err is BinanceApiError =>
  err instanceof BinanceApiError && err.binanceCode !== undefined && codes.includes(err.binanceCode);

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Signed REST for Binance (WP-29, S9). Every request carries `timestamp` corrected by the measured server offset and
 * `recvWindow=5000`; the signature is HMAC-SHA256 of the query string (all parameters are sent in the query string,
 * which Binance accepts for every method). Secrets never reach a log line: lines carry {venue, endpoint, status,
 * latency_ms, code} only.
 *
 * Failure rules the broker relies on:
 * - a Binance error body (4xx with a code) → `BinanceApiError` (`VENUE_REJECTED`): not executed;
 * - `-1021` (timestamp outside recvWindow) → offset measured again and the call sent once more (it was not executed);
 * - 418 → `VENUE_BANNED`, 429 → `VENUE_RATE_LIMITED`: not executed;
 * - network error, timeout, 5xx (503 "unknown error" included) → `VENUE_UNAVAILABLE`: **the outcome is unknown** for
 *   a write. Only GETs are retried; the broker queries a write instead of sending it again.
 */
export class SignedClient {
  private readonly fetchFn: FetchFn;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private offset = 0;
  private synced = false;

  constructor(private readonly o: SignedClientOptions) {
    this.fetchFn = o.fetch ?? ((url, init) => fetch(url, init));
    this.sleep = o.sleep ?? realSleep;
    this.now = o.now ?? Date.now;
  }

  /** server time − local time, ms (positive: the server is ahead) */
  get offsetMs(): number {
    return this.offset;
  }

  /** Measures the offset to the server clock from one round trip (S9: at start and every 10 minutes). */
  async syncTime(): Promise<number> {
    const t0 = this.now();
    const r = await this.call<{ serverTime: number }>('GET', this.o.timePath ?? '/fapi/v1/time', {}, { weight: 1, security: 'none' });
    const t1 = this.now();
    const prev = this.offset;
    this.offset = Math.round(r.serverTime - (t0 + t1) / 2);
    if (this.synced && Math.abs(this.offset - prev) > 500) this.o.logger.warn({ venue: this.o.venue, offsetMs: this.offset, prevMs: prev, rttMs: t1 - t0 }, 'venue clock drift');
    this.synced = true;
    this.o.onOffset?.({ offsetMs: this.offset, rttMs: t1 - t0 });
    return this.offset;
  }

  async call<T>(method: HttpMethod, path: string, params: Params, co: CallOptions): Promise<T> {
    const security = co.security ?? 'signed';
    if (security === 'signed' && !this.synced) await this.syncTime();
    let resynced = false;
    const retries = method === 'GET' ? (this.o.retries ?? 2) : 0;
    for (let attempt = 0; ; attempt++) {
      const url = this.url(path, params, security);
      await this.o.limiter.acquire(co.weight, co.priority ?? (co.newOrder ? 'order' : 'data'), co.newOrder ? { newOrder: true } : {});
      const t0 = performance.now();
      let res: Response;
      try {
        res = await this.fetchFn(url, {
          method,
          headers: security === 'none' ? {} : { 'X-MBX-APIKEY': this.o.apiKey },
          signal: AbortSignal.timeout(this.o.timeoutMs ?? 10_000),
        });
      } catch (err) {
        this.o.limiter.release(co.weight);
        this.o.logger.warn({ venue: this.o.venue, endpoint: path, method, status: 0, latency_ms: Math.round(performance.now() - t0), err: (err as Error).message }, 'venue request failed');
        if (attempt < retries) {
          await this.sleep((this.o.retryDelayMs ?? 500) * 2 ** attempt);
          continue;
        }
        throw new AppError('VENUE_UNAVAILABLE', `${this.o.venue} ${method} ${path}: ${(err as Error).message}`, { endpoint: path, method });
      }
      const latency_ms = Math.round(performance.now() - t0);
      this.o.limiter.onResponse(co.weight, res.status, res.headers);
      if (res.ok) {
        this.o.logger.debug({ venue: this.o.venue, endpoint: path, method, status: res.status, latency_ms }, 'venue request');
        return (await res.json()) as T;
      }
      const body = await res.text().catch(() => '');
      let code: number | undefined;
      let msg = body.slice(0, 200);
      try {
        const j = JSON.parse(body) as { code?: number | string; msg?: string };
        code = j.code === undefined ? undefined : Number(j.code);
        msg = j.msg ?? msg;
      } catch {
        /* not JSON */
      }
      this.o.logger.warn({ venue: this.o.venue, endpoint: path, method, status: res.status, latency_ms, code }, 'venue request failed');
      const details = { endpoint: path, method, status: res.status, code, msg };
      if (res.status === 418) throw new AppError('VENUE_BANNED', `${this.o.venue} ${path}: IP banned`, details);
      if (res.status === 429) throw new AppError('VENUE_RATE_LIMITED', `${this.o.venue} ${path}: rate limited`, details);
      if (res.status >= 500) {
        if (attempt < retries) {
          await this.sleep((this.o.retryDelayMs ?? 500) * 2 ** attempt);
          continue;
        }
        throw new AppError('VENUE_UNAVAILABLE', `${this.o.venue} ${method} ${path}: HTTP ${res.status} ${msg}`.trim(), details);
      }
      if (code === -1021 && !resynced && security === 'signed') {
        resynced = true;
        await this.syncTime();
        attempt--; // not a retry: the request was refused before it ran
        continue;
      }
      throw new BinanceApiError(res.status, code, msg, path);
    }
  }

  /**
   * Signed params for a WebSocket API request (spot `userDataStream.subscribe.signature`): apiKey, recvWindow and the
   * server-corrected timestamp added, then HMAC-SHA256 of all params sorted by name as a query string. Never logged.
   */
  wsSigned(params: Record<string, string | number> = {}): Record<string, string | number> {
    const all: Record<string, string | number> = { ...params, apiKey: this.o.apiKey, recvWindow: this.o.recvWindow ?? 5000, timestamp: this.now() + this.offset };
    const payload = Object.keys(all).sort().map((k) => `${k}=${all[k]}`).join('&');
    return { ...all, signature: createHmac('sha256', this.o.secret).update(payload).digest('hex') };
  }

  private url(path: string, params: Params, security: Security): string {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
    if (security === 'signed') {
      qs.set('recvWindow', String(this.o.recvWindow ?? 5000));
      qs.set('timestamp', String(this.now() + this.offset));
      qs.set('signature', createHmac('sha256', this.o.secret).update(qs.toString()).digest('hex'));
    }
    const q = qs.toString();
    return `${this.o.baseUrl}${path}${q ? `?${q}` : ''}`;
  }
}
