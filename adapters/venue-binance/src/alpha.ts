import {
  AppError, createLogger, D, instrumentId, systemClock, TF_MS,
  type AlphaData, type AlphaTicker, type AlphaToken, type Candle, type Clock, type Decimal, type Logger, type Tf, type VenueId,
} from '@alpha/core';
import { HttpClient, type FetchFn } from './http.ts';
import { RateLimiter } from './limiter.ts';

/** Venue id of the Binance Alpha market (read only: F11, no Alpha order path exists). */
export const ALPHA_VENUE_ID: VenueId = 'binance-alpha';

/**
 * The read-only Alpha paths Binance documents (spike S4, official since 20 Jan 2026). Public, no key. These are the
 * only `/bapi/defi/` paths in the code; a test fails if any other appears (no Alpha order, account or wallet call).
 */
export const ALPHA_READ_PATHS = {
  tokenList: '/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list',
  klines: '/bapi/defi/v1/public/alpha-trade/klines',
  ticker: '/bapi/defi/v1/public/alpha-trade/ticker',
} as const;

const OK = '000000';
const ALPHA_INTERVALS: ReadonlySet<Tf> = new Set<Tf>(['15m', '1h', '4h', '1d', '1w']);

interface Envelope<T> { code: string; message: string | null; success?: boolean; data: T }
type RawToken = Record<string, unknown>;

export interface BinanceAlphaDataOptions {
  clock?: Clock;
  logger?: Logger;
  fetch?: FetchFn;
  /** https://www.binance.com; S4: https://www.binance.info answers when the main host is blocked */
  baseUrl?: string;
  sleep?: (ms: number) => Promise<void>;
  retries?: number;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const dec = (v: unknown): Decimal | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  try { const x = D(String(v)); return x.isFinite() ? x : null; } catch { return null; }
};
const int = (v: unknown): number | null => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
  return Number.isFinite(x) ? Math.trunc(x) : null;
};

/**
 * Binance Alpha market data (WP-35): the token list, klines and the 24 h ticker. Every response is the
 * `{code: "000000", data}` envelope; anything else is an error. The token list is parsed leniently: a row without
 * `alphaId` or `symbol` is skipped (fail closed per token, never for the whole list); unknown fields are ignored.
 */
export class BinanceAlphaData implements AlphaData {
  readonly venue = ALPHA_VENUE_ID;
  private readonly http: HttpClient;
  private readonly clock: Clock;
  private readonly logger: Logger;

  constructor(o: BinanceAlphaDataOptions = {}) {
    this.clock = o.clock ?? systemClock;
    this.logger = o.logger ?? createLogger({ name: ALPHA_VENUE_ID });
    // limits are not published; 1 weight a call and a low ceiling keep us polite
    const limiter = new RateLimiter({ venue: ALPHA_VENUE_ID, clock: this.clock, weightLimit: 300, logger: this.logger, ...(o.sleep ? { sleep: o.sleep } : {}) });
    this.http = new HttpClient({
      venue: ALPHA_VENUE_ID, baseUrl: o.baseUrl ?? 'https://www.binance.com', limiter, logger: this.logger,
      ...(o.fetch ? { fetch: o.fetch } : {}), ...(o.sleep ? { sleep: o.sleep } : {}), ...(o.retries !== undefined ? { retries: o.retries } : {}),
    });
  }

  private async get<T>(path: string, params: Record<string, string | number | undefined>): Promise<T> {
    const r = await this.http.get<Envelope<T>>(path, params, { weight: 1 });
    if (r?.code !== OK || r.data === undefined || r.data === null) throw new AppError('ALPHA_BAD_RESPONSE', `${path}: code ${String(r?.code)} ${r?.message ?? ''}`.trim());
    return r.data;
  }

  async tokens(): Promise<AlphaToken[]> {
    const rows = await this.get<RawToken[]>(ALPHA_READ_PATHS.tokenList, {});
    if (!Array.isArray(rows)) throw new AppError('ALPHA_BAD_RESPONSE', 'token list is not an array');
    const out: AlphaToken[] = [];
    let skipped = 0;
    for (const r of rows) {
      const t = mapAlphaToken(r);
      if (t) out.push(t); else skipped++;
    }
    if (skipped) this.logger.warn({ venue: this.venue, skipped }, 'alpha token rows skipped (no alphaId or symbol)');
    return out;
  }

  async candles(alphaId: string, tf: Tf, from: number, to: number): Promise<Candle[]> {
    if (!ALPHA_INTERVALS.has(tf)) throw new AppError('ALPHA_BAD_INTERVAL', `${tf} is not an Alpha kline interval`);
    const symbol = `${alphaId}USDT`;
    const rows = await this.get<unknown[][]>(ALPHA_READ_PATHS.klines, { symbol, interval: tf, startTime: from, endTime: to + TF_MS[tf] - 1, limit: 1500 });
    const now = this.clock.now();
    const inst = instrumentId(this.venue, symbol);
    return rows.map((k) => mapAlphaKline(inst, tf, k)).filter((c) => c.openTime >= from && c.openTime <= to && c.closeTime < now);
  }

  async ticker(alphaId: string): Promise<AlphaTicker> {
    const symbol = `${alphaId}USDT`;
    const t = await this.get<Record<string, unknown>>(ALPHA_READ_PATHS.ticker, { symbol });
    return {
      instrument: instrumentId(this.venue, symbol), last: dec(t.lastPrice) ?? D(0), changePct: Number(t.priceChangePercent ?? 0),
      quoteVolume24h: dec(t.quoteVolume) ?? D(0), ts: int(t.closeTime) ?? this.clock.now(),
    };
  }
}

/** One token-list row → the port shape; null when it has no id or symbol. */
export function mapAlphaToken(r: RawToken): AlphaToken | null {
  const alphaId = str(r.alphaId);
  const symbol = str(r.symbol);
  if (!alphaId || !symbol) return null;
  return {
    alphaId, instrument: instrumentId(ALPHA_VENUE_ID, `${alphaId}USDT`), symbol, name: str(r.name) ?? symbol, chain: String(r.chainId ?? ''),
    contract: str(r.contractAddress), listedAt: int(r.listingTime),
    live: r.offline !== true && r.offsell !== true && r.fullyDelisted !== true,
    onCex: Number(r.cexStates ?? 0) === 1, cexCoin: str(r.cexCoinName), stock: r.stockState === true,
    priceUsd: dec(r.price), liquidityUsd: dec(r.liquidity), marketCapUsd: dec(r.marketCap), volume24hUsd: dec(r.volume24h), holders: int(r.holders),
    trades24h: int(r.count24h), listingCex: typeof r.listingCex === 'boolean' ? r.listingCex : null,
  };
}

/** Alpha klines are spot-ordered 12-element rows, every element a string (timestamps too). */
export function mapAlphaKline(instrument: Candle['instrument'], tf: Tf, k: unknown[]): Candle {
  const openTime = Number(k[0]);
  return {
    instrument, tf, openTime, closeTime: openTime + TF_MS[tf] - 1,
    open: D(String(k[1])), high: D(String(k[2])), low: D(String(k[3])), close: D(String(k[4])),
    volume: D(String(k[5])), quoteVolume: D(String(k[7])), takerBuyQuote: D(String(k[10])), ...(Number.isFinite(Number(k[8])) ? { trades: Number(k[8]) } : {}),
  };
}
