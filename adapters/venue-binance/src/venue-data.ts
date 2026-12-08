import {
  AppError, createLogger, D, splitInstrumentId, systemClock, TF_MS,
  type Book, type Candle, type Clock, type Decimal, type FundingRow, type Instrument, type InstrumentId, type Logger,
  type LsRow, type MarketEvent, type MarketTopic, type OiRow, type SupplyRow, type Tf, type Unsubscribe, type VenueData, type VenueSchedule,
} from '@alpha/core';
import { BINANCE_SCHEDULE, DEFAULT_WEIGHT_LIMIT, endpoints, PATHS, VENUE_ID, type BinanceKind, type StreamRoute } from './config.ts';
import { HttpClient, type FetchFn } from './http.ts';
import { RateLimiter, type BannedEvent, type EndpointBucket } from './limiter.ts';
import { closedInWindow, depthLimit, mapDepth, mapExchangeInfo, mapKline, type RawDepth, type RawExchangeInfo, type RawKline } from './map.ts';
import { DEFAULT_TUNING, type StreamTuning, type WsFactory } from './stream/client.ts';
import { StreamManager } from './stream/manager.ts';

export interface BinanceVenueDataOptions {
  kind: BinanceKind;
  testnet?: boolean;
  clock?: Clock;
  logger?: Logger;
  fetch?: FetchFn;
  restBaseUrl?: string; // overrides the testnet/live switch
  timeoutMs?: number;
  retries?: number;
  sleep?: (ms: number) => Promise<void>;
  onBanned?: (e: BannedEvent) => void;
  includeTradFi?: boolean; // map TRADIFI_PERPETUAL contracts too (off)
  defaultMaxLeverage?: number; // public exchangeInfo has no leverage brackets (20)
  wsUrls?: Partial<Record<StreamRoute, string>>;
  wsFactory?: WsFactory;
  streamTuning?: Partial<StreamTuning>;
  random?: () => number;
}

const KLINE_LIMIT = 1000;
const KLINE_WEIGHT: Record<BinanceKind, number> = { usdm: 5, spot: 2 };
const FUNDING_LIMIT = 1000;
/** fundingRate and fundingInfo share 500 requests per 5 min per IP on top of request weight. */
const FUNDING_BUCKET: EndpointBucket = { key: 'funding', limit: 500, windowMs: 300_000 };
/** /futures/data/* share their own IP limit of 1,000 requests per 5 minutes (Binance docs); 500 leaves room. */
const FUTURES_DATA_BUCKET: EndpointBucket = { key: 'futures-data', limit: 500, windowMs: 300_000 };
const LS_LIMIT = 500;
const DEFAULT_FUNDING_H = 8;

/** Public market data for one Binance market (USDT-M perps or spot) behind the VenueData port. */
export class BinanceVenueData implements VenueData {
  readonly venue: string;
  readonly schedule: VenueSchedule = BINANCE_SCHEDULE;
  readonly limiter: RateLimiter;
  readonly kind: BinanceKind;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly http: HttpClient;
  private readonly streams: StreamManager;
  private fundingHours: { at: number; map: Map<string, number> } | undefined;

  constructor(private readonly o: BinanceVenueDataOptions) {
    this.kind = o.kind;
    this.venue = VENUE_ID[o.kind];
    this.clock = o.clock ?? systemClock;
    this.logger = o.logger ?? createLogger({ name: this.venue });
    const ep = endpoints(o.kind, o.testnet ?? false);
    this.limiter = new RateLimiter({
      venue: this.venue, clock: this.clock, weightLimit: DEFAULT_WEIGHT_LIMIT[o.kind], logger: this.logger,
      ...(o.sleep ? { sleep: o.sleep } : {}), ...(o.onBanned ? { onBanned: o.onBanned } : {}),
    });
    this.http = new HttpClient({
      venue: this.venue, baseUrl: o.restBaseUrl ?? ep.rest, limiter: this.limiter, logger: this.logger,
      ...(o.fetch ? { fetch: o.fetch } : {}), ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}),
      ...(o.retries !== undefined ? { retries: o.retries } : {}), ...(o.sleep ? { sleep: o.sleep } : {}),
    });
    this.streams = new StreamManager({
      venue: this.venue, kind: o.kind, urls: { ...ep.ws, ...o.wsUrls }, clock: this.clock, logger: this.logger,
      tuning: { ...DEFAULT_TUNING, ...o.streamTuning },
      ...(o.wsFactory ? { wsFactory: o.wsFactory } : {}), ...(o.random ? { random: o.random } : {}),
    });
  }

  async instruments(): Promise<Instrument[]> {
    const ei = await this.http.get<RawExchangeInfo>(PATHS[this.kind].exchangeInfo, {}, { weight: this.kind === 'usdm' ? 1 : 20 });
    this.limiter.setLimits(ei.rateLimits);
    return mapExchangeInfo(ei, {
      venue: this.venue, kind: this.kind, now: this.clock.now(),
      ...(this.o.includeTradFi !== undefined ? { includeTradFi: this.o.includeTradFi } : {}),
      ...(this.o.defaultMaxLeverage !== undefined ? { defaultMaxLeverage: this.o.defaultMaxLeverage } : {}),
    });
  }

  /**
   * The open time of the instrument's first daily candle on the venue, or null when it has none. Spot exchangeInfo
   * carries no onboard date, so the listing-age check would refuse every spot long; the server records this as the
   * listing instead (the same rule as Hyperliquid, R5). One kline call (weight 2 on spot).
   */
  async listedAt(i: InstrumentId): Promise<number | null> {
    const symbol = this.symbolOf(i);
    const rows = await this.http.get<RawKline[]>(PATHS[this.kind].klines, { symbol, interval: '1d', startTime: 0, limit: 1 }, { weight: KLINE_WEIGHT[this.kind] });
    return rows.length ? Number(rows[0]![0]) : null;
  }

  async candles(i: InstrumentId, tf: Tf, from: number, to: number): Promise<Candle[]> {
    const symbol = this.symbolOf(i);
    const now = this.clock.now();
    const lastClosedOpen = Math.min(to, now - TF_MS[tf]); // a bar is closed once now > openTime + len - 1
    const out: Candle[] = [];
    let cursor = from;
    while (cursor <= lastClosedOpen) {
      const rows = await this.http.get<RawKline[]>(PATHS[this.kind].klines,
        { symbol, interval: tf, startTime: cursor, endTime: lastClosedOpen, limit: KLINE_LIMIT },
        { weight: KLINE_WEIGHT[this.kind] });
      if (!rows.length) break;
      const page = rows.map((k) => mapKline(i, tf, k));
      for (const c of closedInWindow(page, from, to, now)) if (c.openTime > (out.at(-1)?.openTime ?? -Infinity)) out.push(c);
      const last = page.at(-1)!.openTime;
      if (rows.length < KLINE_LIMIT || last < cursor) break;
      cursor = last + 1;
    }
    return out;
  }

  /** The venue's latest kline when it is still open: one request, limit 1. */
  async formingCandle(i: InstrumentId, tf: Tf): Promise<Candle | null> {
    const rows = await this.http.get<RawKline[]>(PATHS[this.kind].klines, { symbol: this.symbolOf(i), interval: tf, limit: 1 },
      { weight: KLINE_WEIGHT[this.kind] });
    const row = rows.at(-1);
    if (!row) return null;
    const c = mapKline(i, tf, row);
    return c.openTime + TF_MS[tf] > this.clock.now() ? c : null;
  }

  async funding(i: InstrumentId, from: number, to: number): Promise<FundingRow[]> {
    if (this.kind !== 'usdm') return [];
    const symbol = this.symbolOf(i);
    const intervalH = (await this.fundingIntervals()).get(symbol) ?? DEFAULT_FUNDING_H;
    const out: FundingRow[] = [];
    let cursor = from;
    while (cursor <= to) {
      const rows = await this.http.get<Array<{ fundingTime: number; fundingRate: string; markPrice?: string }>>('/fapi/v1/fundingRate',
        { symbol, startTime: cursor, endTime: to, limit: FUNDING_LIMIT }, { weight: 1, bucket: FUNDING_BUCKET });
      for (const r of rows) {
        if (r.fundingTime < cursor || r.fundingTime > to) continue;
        out.push({ instrument: i, fundingTime: r.fundingTime, rate: D(r.fundingRate), ...(r.markPrice ? { markPrice: D(r.markPrice) } : {}), intervalH });
      }
      if (rows.length < FUNDING_LIMIT) break;
      cursor = rows.at(-1)!.fundingTime + 1;
    }
    return out;
  }

  async openInterest(i: InstrumentId, markPrice?: Decimal): Promise<OiRow> {
    if (this.kind !== 'usdm') throw new AppError('NOT_SUPPORTED', `${this.venue} has no open interest`);
    const symbol = this.symbolOf(i);
    const [oi, mark] = await Promise.all([
      this.http.get<{ openInterest: string; time: number }>('/fapi/v1/openInterest', { symbol }, { weight: 1 }),
      markPrice ?? this.http.get<{ markPrice: string; time: number }>('/fapi/v1/premiumIndex', { symbol }, { weight: 1 }).then((pi) => D(pi.markPrice)),
    ]);
    const contracts = D(oi.openInterest);
    return { instrument: i, ts: oi.time, oiContracts: contracts, oiUsd: contracts.mul(mark) };
  }

  /** USDT-M: every symbol's mark price from one /fapi/v1/premiumIndex call (weight 10); spot has none. */
  async markPrices(): Promise<Map<InstrumentId, Decimal>> {
    const out = new Map<InstrumentId, Decimal>();
    if (this.kind !== 'usdm') return out;
    const rows = await this.http.get<Array<{ symbol: string; markPrice: string }>>('/fapi/v1/premiumIndex', {}, { weight: 10 });
    for (const r of rows) if (r.markPrice && D(r.markPrice).gt(0)) out.set(`${this.venue}:${r.symbol}` as InstrumentId, D(r.markPrice));
    return out;
  }

  /**
   * 5-minute global long/short account ratio; the venue keeps the last 30 days. With startTime and endTime the venue
   * returns the NEWEST `limit` rows of the window, so pages walk backward from `to`.
   */
  async longShortRatio(i: InstrumentId, from: number, to: number): Promise<LsRow[]> {
    if (this.kind !== 'usdm') return [];
    const symbol = this.symbolOf(i);
    const start = Math.max(from, this.clock.now() - 30 * 86_400_000 + 300_000);
    const out: LsRow[] = [];
    let end = to;
    while (end >= start) {
      const rows = await this.http.get<Array<{ longShortRatio: string; timestamp: number }>>('/futures/data/globalLongShortAccountRatio',
        { symbol, period: '5m', startTime: start, endTime: end, limit: LS_LIMIT }, { weight: 1, bucket: FUTURES_DATA_BUCKET });
      for (const r of rows) {
        const ratio = Number(r.longShortRatio);
        if (r.timestamp < start || r.timestamp > end || !(ratio > 0)) continue;
        out.push({ instrument: i, ts: r.timestamp, ratio });
      }
      if (rows.length < LS_LIMIT) break;
      end = Math.min(...rows.map((r) => r.timestamp)) - 1;
    }
    return out.sort((a, b) => a.ts - b.ts);
  }

  /**
   * USDT-M: `CMCCirculatingSupply` from the daily /futures/data/openInterestHist row (in contract units, so 1000PEPE
   * needs no rescale; checked 7 Dec 2026). That endpoint has its own 1,000 requests per 5 min per IP. Spot has no
   * official supply figure: null.
   */
  async circulatingSupply(i: InstrumentId): Promise<SupplyRow | null> {
    if (this.kind !== 'usdm') return null;
    const symbol = this.symbolOf(i);
    const rows = await this.http.get<Array<{ CMCCirculatingSupply?: string; timestamp: number }>>('/futures/data/openInterestHist',
      { symbol, period: '1d', limit: 1 }, { weight: 1, bucket: FUTURES_DATA_BUCKET });
    const r = rows.at(-1);
    if (!r?.CMCCirculatingSupply) return null;
    const supply = D(r.CMCCirculatingSupply);
    return supply.gt(0) ? { instrument: i, ts: r.timestamp, supply, source: 'binance:openInterestHist' } : null;
  }

  /** USDT-M: hourly rows of /futures/data/openInterestHist (sum OI in contracts and in USD); spot has none. */
  async openInterestHistory(i: InstrumentId, hours: number): Promise<OiRow[]> {
    if (this.kind !== 'usdm') return [];
    const symbol = this.symbolOf(i);
    const rows = await this.http.get<Array<{ sumOpenInterest: string; sumOpenInterestValue: string; timestamp: number }>>(
      '/futures/data/openInterestHist', { symbol, period: '1h', limit: Math.min(500, Math.max(1, hours)) }, { weight: 1, bucket: FUTURES_DATA_BUCKET });
    return rows
      .map((r) => ({ instrument: i, ts: r.timestamp, oiContracts: D(r.sumOpenInterest), oiUsd: D(r.sumOpenInterestValue) }))
      .sort((a, b) => a.ts - b.ts);
  }

  async book(i: InstrumentId, depth: number): Promise<Book> {
    const symbol = this.symbolOf(i);
    const { limit, weight } = depthLimit(this.kind, depth);
    const raw = await this.http.get<RawDepth>(PATHS[this.kind].depth, { symbol, limit }, { weight });
    return mapDepth(i, raw, raw.T ?? raw.E ?? this.clock.now(), depth);
  }

  subscribe(topics: MarketTopic[], onEvent: (e: MarketEvent) => void): Unsubscribe {
    for (const t of topics) if (t.kind !== 'markPrice') this.symbolOf(t.instrument);
    return this.streams.subscribe(topics, onEvent);
  }

  /** Close every stream connection. */
  close(): void {
    this.streams.close();
  }

  streamStatus(): ReturnType<StreamManager['status']> {
    return this.streams.status();
  }

  private symbolOf(i: InstrumentId): string {
    const { venue, symbol } = splitInstrumentId(i);
    if (venue !== this.venue) throw new AppError('WRONG_VENUE', `${i} is not a ${this.venue} instrument`);
    return symbol;
  }

  /** Funding interval per symbol from /fapi/v1/fundingInfo (only symbols with adjusted settings are listed). */
  private async fundingIntervals(): Promise<Map<string, number>> {
    const now = this.clock.now();
    if (this.fundingHours && now - this.fundingHours.at < this.schedule.exchangeInfoSyncMs) return this.fundingHours.map;
    const rows = await this.http.get<Array<{ symbol: string; fundingIntervalHours: number }>>('/fapi/v1/fundingInfo', {}, { weight: 1, bucket: FUNDING_BUCKET });
    this.fundingHours = { at: now, map: new Map(rows.map((r) => [r.symbol, r.fundingIntervalHours])) };
    return this.fundingHours.map;
  }
}

export const createBinanceVenueData = (o: BinanceVenueDataOptions): BinanceVenueData => new BinanceVenueData(o);
