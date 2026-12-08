import { setMaxListeners } from 'node:events';
import { InfoClient, SubscriptionClient, HttpTransport, WebSocketTransport } from '@nktkas/hyperliquid';
import type { IRequestTransport, ISubscription, ISubscriptionTransport } from '@nktkas/hyperliquid';
import {
  AppError, barOpen, D, splitInstrumentId, TF_MS,
  type Book, type Candle, type Clock, type FundingRow, type Instrument, type InstrumentId, type Logger, type MarketEvent,
  type MarketTopic, type OiRow, type Tf, type Unsubscribe, type VenueData, type VenueSchedule,
} from '@alpha/core';
import {
  HL_INTERVAL, instrumentId, mapAsset, mapBook, mapCandle, mapFunding, mapOi, VENUE_ID,
  mapBbo, type HlAsset, type HlAssetCtx, type HlBbo, type HlBook, type HlCandle, type HlFunding,
} from './map.ts';

/**
 * Hyperliquid `VenueData` (WP-42) on `@nktkas/hyperliquid`. Market data always comes from mainnet (testnet prices are
 * not real); tests inject transports that replay recorded responses.
 */
export const HL_SCHEDULE: VenueSchedule = {
  candleSyncDelayMs: 10_000,
  oiSyncMs: 300_000,
  fundingIntervalH: 1,
  exchangeInfoSyncMs: 900_000,
};

/** A stream transport plus what the adapter needs to report connection status and to close it. */
export interface HlStreamTransport extends ISubscriptionTransport {
  onStatus?(cb: (connected: boolean, reason: string) => void): void;
  close(): void | Promise<void>;
}

export interface HyperliquidVenueDataOptions {
  clock: Clock;
  logger: Logger;
  /** info requests; default: HTTP to mainnet */
  request?: IRequestTransport;
  /** streams; default: one WebSocket to mainnet with the SDK's keep-alive and re-subscription */
  stream?: () => HlStreamTransport;
  /** REST weight a minute this adapter allows itself (the venue's per-IP limit is 1,200) */
  weightPerMinute?: number;
  /** how long one metaAndAssetCtxs read serves open-interest and instrument calls */
  ctxCacheMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Request weights from the docs (rate limits page, read 6 Dec 2026). */
const W = { meta: 20, l2Book: 2, candleBase: 20, perCandles: 60, fundingBase: 20, perFunding: 20 } as const;
/** a candleSnapshot response holds at most this many rows (only the latest 5,000 candles exist) */
const MAX_CANDLES = 5000;
const FUNDING_PAGE = 500;

/** A WebSocket to mainnet (market data) or, for the user stream of a testnet account, to testnet. */
export function defaultStream(isTestnet = false): HlStreamTransport {
  const t = new WebSocketTransport({ isTestnet });
  // the SDK adds one listener per subscription to one event target (a channel's listeners filter by coin); a watch
  // list passes Node's default warning level of 10, which is not a leak here
  const target = (t as unknown as { _hlEvents?: EventTarget })._hlEvents;
  if (target) setMaxListeners(500, target);
  const listeners: Array<(c: boolean, r: string) => void> = [];
  t.socket.addEventListener('open', () => { for (const l of listeners) l(true, 'open'); });
  t.socket.addEventListener('close', () => { for (const l of listeners) l(false, 'closed'); });
  return {
    subscribe: (channel, payload, listener, options) => t.subscribe(channel, payload, listener, options),
    onStatus: (cb) => void listeners.push(cb),
    close: () => t.close(),
  };
}

export class HyperliquidVenueData implements VenueData {
  readonly venue = VENUE_ID;
  readonly schedule = HL_SCHEDULE;
  private readonly info: InfoClient;
  private readonly spent: Array<{ at: number; w: number }> = [];
  private ctx: { at: number; assets: HlAsset[]; ctxs: HlAssetCtx[] } | null = null;
  private stream: { transport: HlStreamTransport; client: SubscriptionClient; users: number } | null = null;

  constructor(private readonly o: HyperliquidVenueDataOptions) {
    this.info = new InfoClient({ transport: o.request ?? new HttpTransport({ isTestnet: false }) });
  }

  async instruments(): Promise<Instrument[]> {
    const { assets } = await this.contexts(true);
    return assets.map(mapAsset);
  }

  /** The perp's asset index (its position in meta.universe), for orders. */
  async assetIndex(i: InstrumentId): Promise<number> {
    const coin = this.coinOf(i);
    const { assets } = await this.contexts();
    const k = assets.findIndex((a) => a.name === coin);
    if (k < 0) throw new AppError('UNKNOWN_INSTRUMENT', `${i} is not listed on ${VENUE_ID}`);
    return k;
  }

  async candles(i: InstrumentId, tf: Tf, from: number, to: number): Promise<Candle[]> {
    const coin = this.coinOf(i);
    const len = TF_MS[tf];
    const now = this.o.clock.now();
    const out: Candle[] = [];
    let start = from;
    while (start <= to) {
      await this.charge(W.candleBase + Math.ceil(MAX_CANDLES / W.perCandles));
      const rows = (await this.info.candleSnapshot({ coin, interval: HL_INTERVAL[tf], startTime: start, endTime: to + len - 1 })) as HlCandle[];
      const fresh = rows.filter((r) => r.t >= start && r.t <= to).sort((a, b) => a.t - b.t);
      for (const r of fresh) if (r.t + len - 1 < now && (!out.length || r.t > out.at(-1)!.openTime)) out.push(mapCandle(i, tf, r));
      if (fresh.length < MAX_CANDLES) break;
      start = fresh.at(-1)!.t + len;
    }
    return out;
  }

  /** The candle that is still open: one snapshot request from the current bar's open. */
  async formingCandle(i: InstrumentId, tf: Tf): Promise<Candle | null> {
    const coin = this.coinOf(i);
    const now = this.o.clock.now();
    const open = barOpen(tf, now);
    await this.charge(W.candleBase + 1);
    const rows = (await this.info.candleSnapshot({ coin, interval: HL_INTERVAL[tf], startTime: open, endTime: now })) as HlCandle[];
    const row = rows.find((r) => r.t === open);
    return row ? mapCandle(i, tf, row) : null;
  }

  /**
   * When the coin was listed on Hyperliquid: the open of its first daily candle (the venue gives no listing time, and
   * keeps the latest 5,000 candles, which for 1d reaches back past the venue's launch). One request; null when the
   * coin has no candles. The event-risk listing-age check reads it through a stored listing event.
   */
  async listedAt(i: InstrumentId): Promise<number | null> {
    const coin = this.coinOf(i);
    const now = this.o.clock.now();
    await this.charge(W.candleBase + Math.ceil(MAX_CANDLES / W.perCandles));
    const rows = (await this.info.candleSnapshot({ coin, interval: '1d', startTime: 0, endTime: now })) as HlCandle[];
    return rows.length ? Math.min(...rows.map((r) => r.t)) : null;
  }

  async funding(i: InstrumentId, from: number, to: number): Promise<FundingRow[]> {
    const coin = this.coinOf(i);
    const out: FundingRow[] = [];
    let start = from;
    for (;;) {
      await this.charge(W.fundingBase + Math.ceil(FUNDING_PAGE / W.perFunding));
      const rows = ((await this.info.fundingHistory({ coin, startTime: start, endTime: to })) as HlFunding[]).filter((r) => r.time >= start && r.time <= to);
      for (const r of rows) if (!out.length || r.time > out.at(-1)!.fundingTime) out.push(mapFunding(i, r));
      if (rows.length < FUNDING_PAGE) break;
      start = rows.at(-1)!.time + 1;
    }
    return out;
  }

  async openInterest(i: InstrumentId): Promise<OiRow> {
    const coin = this.coinOf(i);
    const c = await this.contexts();
    const k = c.assets.findIndex((a) => a.name === coin);
    if (k < 0 || !c.ctxs[k]) throw new AppError('UNKNOWN_INSTRUMENT', `${i} has no asset context`);
    return mapOi(i, c.ctxs[k], c.at);
  }

  async book(i: InstrumentId, depth: number): Promise<Book> {
    const coin = this.coinOf(i);
    await this.charge(W.l2Book);
    const b = (await this.info.l2Book({ coin })) as HlBook | null;
    if (!b) throw new AppError('UNKNOWN_INSTRUMENT', `${i} has no book`);
    return mapBook(i, b, depth);
  }

  /**
   * Marks: `assetCtxs` gives every perp's context in one message about every 15 s; the coins named by the other topics
   * of the same call (the watch list) also get `activeAssetCtx`, about once a second. Klines from `candle`, which
   * sends only the open bar: a bar is reported closed when the next bar's first message arrives. Depth events are the
   * top of book from `bbo`.
   */
  subscribe(topics: MarketTopic[], onEvent: (e: MarketEvent) => void): Unsubscribe {
    const subs: ISubscription[] = [];
    let stopped = false;
    const s = this.openStream(onEvent);
    const add = (p: Promise<ISubscription>) => {
      p.then((x) => (stopped ? void x.unsubscribe() : subs.push(x))).catch((err) => {
        this.o.logger.warn({ venue: this.venue, err: (err as Error).message }, 'subscription failed');
        onEvent({ kind: 'status', connected: false, reason: `subscribe: ${(err as Error).message}`, ts: this.o.clock.now() });
      });
    };
    const mark = (coin: string, ctx: HlAssetCtx) =>
      onEvent({ kind: 'markPrice', instrument: instrumentId(coin), price: D(ctx.markPx), fundingRate: D(ctx.funding), ts: this.o.clock.now() });
    for (const t of topics) {
      if (t.kind === 'markPrice') {
        add(s.client.assetCtxs({ dex: '' }, (d) => {
          void this.contexts(d.ctxs.length !== this.ctx?.assets.length).then(({ assets }) => {
            d.ctxs.forEach((ctx, k) => { const a = assets[k]; if (a && !a.isDelisted && !stopped) mark(a.name, ctx as unknown as HlAssetCtx); });
          }).catch((err) => this.o.logger.warn({ venue: this.venue, err: (err as Error).message }, 'asset contexts: universe read failed'));
        }));
        const watched = new Set(topics.flatMap((x) => (x.kind === 'markPrice' ? [] : [this.coinOf(x.instrument)])));
        for (const coin of watched) add(s.client.activeAssetCtx({ coin }, (d) => mark(coin, (d as { ctx: HlAssetCtx }).ctx)));
      } else if (t.kind === 'kline') {
        const coin = this.coinOf(t.instrument);
        const tf = t.tf;
        let open: HlCandle | null = null;
        add(s.client.candle({ coin, interval: HL_INTERVAL[tf] }, (raw) => {
          const r = raw as HlCandle;
          const ts = this.o.clock.now();
          if (open && r.t > open.t) onEvent({ kind: 'kline', candle: mapCandle(t.instrument, tf, open), closed: true, ts });
          if (!open || r.t >= open.t) open = r;
          onEvent({ kind: 'kline', candle: mapCandle(t.instrument, tf, r), closed: false, ts });
        }));
      } else {
        // The full l2Book stream reached us about every 12 s on mainnet (6 Dec 2026; the docs say 0.5 s), too slow for
        // the 3 s book freshness check. `bbo` streams the top of book on every change (median 73 ms), so depth events
        // carry the best bid and ask only; full depth comes from book() by REST.
        const id = t.instrument;
        const coin = this.coinOf(id);
        add(s.client.bbo({ coin }, (d) => {
          const b = d as HlBbo;
          onEvent({ kind: 'depth', book: mapBbo(id, b) });
        }));
      }
    }
    return () => {
      stopped = true;
      for (const x of subs.splice(0)) void x.unsubscribe().catch(() => undefined);
      this.releaseStream();
    };
  }

  /** Close the stream connection. */
  close(): void {
    if (this.stream) void this.stream.transport.close();
    this.stream = null;
  }

  private openStream(onEvent: (e: MarketEvent) => void): { client: SubscriptionClient } {
    if (!this.stream) {
      const transport = (this.o.stream ?? (() => defaultStream(false)))();
      transport.onStatus?.((connected, reason) => onEvent({ kind: 'status', connected, reason, ts: this.o.clock.now() }));
      this.stream = { transport, client: new SubscriptionClient({ transport }), users: 0 };
    }
    this.stream.users++;
    return this.stream;
  }

  private releaseStream(): void {
    if (this.stream && --this.stream.users <= 0) this.close();
  }

  /** metaAndAssetCtxs, cached for `ctxCacheMs` (10 s); `fresh` skips the cache. */
  private async contexts(fresh = false): Promise<{ at: number; assets: HlAsset[]; ctxs: HlAssetCtx[] }> {
    const now = this.o.clock.now();
    if (!fresh && this.ctx && now - this.ctx.at < (this.o.ctxCacheMs ?? 10_000)) return this.ctx;
    await this.charge(W.meta);
    const [meta, ctxs] = (await this.info.metaAndAssetCtxs()) as unknown as [{ universe: HlAsset[] }, HlAssetCtx[]];
    if (!meta?.universe?.length || !Array.isArray(ctxs)) throw new AppError('BAD_RESPONSE', `${VENUE_ID} metaAndAssetCtxs: no universe`);
    this.ctx = { at: now, assets: meta.universe, ctxs };
    return this.ctx;
  }

  /** Wait until `w` more weight fits in the last minute. */
  private async charge(w: number): Promise<void> {
    const cap = this.o.weightPerMinute ?? 1_000;
    for (;;) {
      const now = this.o.clock.now();
      while (this.spent.length && this.spent[0]!.at <= now - 60_000) this.spent.shift();
      const used = this.spent.reduce((s, x) => s + x.w, 0);
      if (used + w <= cap || !this.spent.length) {
        this.spent.push({ at: now, w });
        return;
      }
      await (this.o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(this.spent[0]!.at + 60_000 - now);
    }
  }

  private coinOf(i: InstrumentId): string {
    const { venue, symbol } = splitInstrumentId(i);
    if (venue !== this.venue) throw new AppError('WRONG_VENUE', `${i} is not a ${this.venue} instrument`);
    return symbol;
  }
}

export const createHyperliquidVenueData = (o: HyperliquidVenueDataOptions): HyperliquidVenueData => new HyperliquidVenueData(o);
