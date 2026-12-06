import {
  AppError, D, ZERO, floorToStep, instrumentId, splitInstrumentId,
  type Clock, type Decimal, type Fill, type Instrument, type InstrumentId, type Logger, type OrderAck, type OrderIntent, type OrderList,
  type OrderState, type OrderStateName, type PositionState, type Unsubscribe, type VenueEvent, type VenueExecution, type VenueId,
} from '@alpha/core';
import { binanceVenueCapabilities, VENUE_ID } from './config.ts';
import { BinanceApiError, isBinanceCode, type SignedClient } from './signed.ts';
import { SpotUserStream, type SpotUserStreamOptions } from './spot-user-stream.ts';

// ---- Binance spot wire shapes (only the fields we read) ----
export interface BnSpotOrder {
  orderId: number; orderListId?: number; clientOrderId: string; origClientOrderId?: string; symbol: string; side: 'BUY' | 'SELL';
  type: string; status: string; origQty: string; executedQty: string; cummulativeQuoteQty?: string; price: string; stopPrice?: string;
  timeInForce?: string; time?: number; updateTime?: number; transactTime?: number; workingTime?: number;
}
interface BnList {
  orderListId: number; contingencyType: string; listStatusType: string; listOrderStatus: string; listClientOrderId: string;
  transactionTime: number; symbol: string; orders: Array<{ symbol: string; orderId: number; clientOrderId: string }>;
  orderReports?: BnSpotOrder[];
}
interface BnSpotTrade {
  id: number; orderId: number; orderListId?: number; symbol: string; price: string; qty: string; commission: string; commissionAsset: string;
  time: number; isBuyer: boolean; isMaker: boolean;
}
interface BnBalance { asset: string; free: string; locked: string }

/** PENDING_NEW (a list leg waiting for its entry to fill) is "sent, not active yet": the broker's `submitting`. */
const STATE: Record<string, OrderStateName> = {
  NEW: 'working', PENDING_NEW: 'submitting', PARTIALLY_FILLED: 'partially_filled', FILLED: 'filled', CANCELED: 'cancelled',
  PENDING_CANCEL: 'working', EXPIRED: 'expired', EXPIRED_IN_MATCH: 'expired', REJECTED: 'rejected',
};
/** -2010 messages (spot puts the reason in the text) → the reasons paper uses. */
const REJECT_TEXT: Array<[RegExp, string]> = [
  [/immediately match and take/i, 'POST_ONLY_WOULD_CROSS'],
  [/insufficient balance/i, 'BALANCE_INSUFFICIENT'],
  [/trigger immediately/i, 'WOULD_IMMEDIATELY_TRIGGER'],
  [/relationship of the prices/i, 'BAD_PRICE_RELATION'],
  [/NOTIONAL/, 'MIN_NOTIONAL'],
  [/LOT_SIZE|Invalid quantity/i, 'QTY_FILTER'],
  [/PRICE_FILTER|PERCENT_PRICE/i, 'PRICE_FILTER'],
  [/MAX_NUM_(ALGO_)?ORDERS|MAX_NUM_ORDER_LISTS/i, 'TOO_MANY_ORDERS'],
];
const isNotFound = (e: unknown) => isBinanceCode(e, -2013, -2011, -2018) || (e instanceof BinanceApiError && /does not exist|unknown order/i.test(e.binanceMsg));
const isDuplicate = (e: unknown) => e instanceof BinanceApiError && /duplicate/i.test(e.binanceMsg);

const OUR_ID = /^trd_[0-9A-Z]+-(en|sl|tp1|tp2|x)-[0-9a-z]+$/;
const roleOf = (clientId: string) => OUR_ID.exec(clientId)?.[1];
const DAY = 86_400_000;
/** read fills at most this far back (myTrades has no stated retention; trades older than this are reconciled by hand) */
const FILLS_BACK = 90 * DAY;
const positive = (s: string | undefined) => { if (s === undefined || s === '') return undefined; const x = D(s); return x.gt(0) ? x : undefined; };

export interface BinanceSpotExecutionOptions {
  client: SignedClient;
  clock: Clock;
  logger: Logger;
  /** the venue's spot instruments (tick and step sizes, and the base asset of each balance) */
  instruments(): Instrument[];
  /** the instrument of an order we sent, by client id (from the broker store), for queries after a restart */
  orderInstrument?(clientId: string): InstrumentId | undefined;
  /** user-data stream on the WebSocket API */
  stream: Omit<SpotUserStreamOptions, 'client' | 'logger' | 'onMessage' | 'onStatus'>;
  onStreamStatus?(connected: boolean, reason: string): void;
  /** a stop is a STOP_LOSS_LIMIT whose limit sits this far beyond the trigger (design: 1%, configurable) */
  stopLimitOffsetPct?: number;
  /** the quote asset of the instruments it trades (USDT) */
  quote?: string;
  venue?: VenueId;
}

/**
 * VenueExecution for Binance spot (WP-34). Long only: an entry buys, every exit sells. The entry and its protection
 * are one order list: OPOCO (`/api/v3/orderList/opoco`): a LIMIT buy that works first, then a STOP_LOSS_LIMIT stop and a
 * LIMIT_MAKER target that the venue starts once the buy has fully filled, sized from what was received with the fee
 * deducted (OTOCO's fixed pendingQuantity would ask for coins the base-asset fee took). After that, protection is an
 * OCO (`/api/v3/orderList/oco`), or the stop alone. Cancelling any leg cancels its list. A market close sells at most
 * the free balance, floored to the step. Fills come from `myTrades`; the user stream is the WebSocket API subscription.
 * Writes are never retried here; a write that fails without a Binance error is thrown and the broker queries it.
 */
export class BinanceSpotExecution implements VenueExecution {
  readonly venue: VenueId;
  readonly capabilities = binanceVenueCapabilities.spot;
  private readonly x: SignedClient;
  private readonly symbols = new Map<string, InstrumentId>(); // clientId → instrument
  private readonly acks = new Map<string, OrderAck>();
  private readonly mids = new Map<string, Decimal>();
  private readonly byOrderId = new Map<string, string>(); // `${symbol}:${orderId}` → clientId ('' = not ours)
  private readonly tradeCache = new Map<string, { from: number; lastId: number; trades: BnSpotTrade[] }>();

  constructor(private readonly o: BinanceSpotExecutionOptions) {
    this.venue = o.venue ?? VENUE_ID.spot;
    this.x = o.client;
  }

  private inst(symbol: string): InstrumentId {
    return instrumentId(this.venue, symbol);
  }
  private sym(id: InstrumentId): string {
    const s = splitInstrumentId(id);
    if (s.venue !== this.venue) throw new AppError('VENUE_MISMATCH', `${id} is not on ${this.venue}`);
    return s.symbol;
  }
  private instrument(id: InstrumentId): Instrument {
    const i = this.o.instruments().find((x) => x.id === id);
    if (!i) throw new AppError('UNKNOWN_INSTRUMENT', `${id} on ${this.venue}`);
    return i;
  }
  private call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Record<string, string | number | boolean | undefined>, weight: number, newOrder = false): Promise<T> {
    return this.x.call<T>(method, path, params, { weight, priority: 'order', newOrder });
  }

  /** Spot has no leverage or margin mode; only checks the instrument is known. */
  async prepare(i: Instrument): Promise<void> {
    this.instrument(i.id);
  }

  async place(intent: OrderIntent): Promise<OrderAck> {
    const seen = this.acks.get(intent.clientId);
    if (seen) return { ...seen };
    this.remember(intent);
    try {
      let qty = intent.qty;
      // a market sell sells at most what is free, floored to the step: fees taken in the coin leave less than bought
      if (intent.type === 'market' && intent.side === 'sell' && qty) qty = await this.sellable(intent.instrument, qty);
      if (qty && qty.lte(0)) return this.reject(intent, 'BALANCE_INSUFFICIENT', 'nothing free to sell');
      const r = await this.call<BnSpotOrder>('POST', '/api/v3/order', {
        symbol: this.sym(intent.instrument), newClientOrderId: intent.clientId, newOrderRespType: 'RESULT',
        ...this.orderParams({ ...intent, ...(qty ? { qty } : {}) }),
      }, 1, true);
      return this.ack(intent.clientId, this.fromOrder(r));
    } catch (e) {
      if (isDuplicate(e)) {
        const q = await this.query(intent.clientId);
        if (q) return q;
      }
      return this.refused(intent, e);
    }
  }

  async placeList(list: OrderList): Promise<OrderAck[]> {
    const legs = [list.entry, list.stop, list.target].filter((x): x is OrderIntent => !!x);
    const seen = legs.map((l) => this.acks.get(l.clientId));
    if (seen.every((a) => a)) return seen.map((a) => ({ ...a! }));
    for (const l of legs) this.remember(l);
    if (list.stop.side !== 'sell' || (list.target && list.target.side !== 'sell') || (list.entry && list.entry.side !== 'buy')) {
      throw new AppError('SPOT_LONG_ONLY', 'spot lists buy the entry and sell the exits');
    }
    if (!list.entry && !list.target) return [await this.place(list.stop)];
    const symbol = this.sym(list.stop.instrument);
    const inst = this.instrument(list.stop.instrument);
    const listClientOrderId = list.stop.clientId.replace('-sl-', '-L-');
    const stop = this.stopLimit(list.stop, inst);
    try {
      let r: BnList;
      if (list.entry) {
        const e = list.entry;
        if (e.type !== 'limit' || !e.price || !e.qty) throw new AppError('BAD_INTENT', 'an order-list entry is a limit with a price and a quantity');
        const working = {
          symbol, listClientOrderId, newOrderRespType: 'RESULT', workingSide: 'BUY', workingClientOrderId: e.clientId, workingQuantity: e.qty.toFixed(),
          workingPrice: e.price.toFixed(), ...(e.tif === 'GTX' ? { workingType: 'LIMIT_MAKER' } : { workingType: 'LIMIT', workingTimeInForce: e.tif === 'IOC' ? 'IOC' : 'GTC' }),
          pendingSide: 'SELL',
        };
        r = list.target
          ? await this.call<BnList>('POST', '/api/v3/orderList/opoco', {
            ...working,
            pendingAboveType: 'LIMIT_MAKER', pendingAboveClientOrderId: list.target.clientId, pendingAbovePrice: list.target.price!.toFixed(),
            pendingBelowType: 'STOP_LOSS_LIMIT', pendingBelowClientOrderId: list.stop.clientId, pendingBelowStopPrice: stop.stopPrice,
            pendingBelowPrice: stop.price, pendingBelowTimeInForce: 'GTC',
          }, 1, true)
          : await this.call<BnList>('POST', '/api/v3/orderList/opo', {
            ...working,
            pendingType: 'STOP_LOSS_LIMIT', pendingClientOrderId: list.stop.clientId, pendingStopPrice: stop.stopPrice, pendingPrice: stop.price, pendingTimeInForce: 'GTC',
          }, 1, true);
      } else {
        const t = list.target!;
        r = await this.call<BnList>('POST', '/api/v3/orderList/oco', {
          symbol, listClientOrderId, newOrderRespType: 'RESULT', side: 'SELL', quantity: list.stop.qty!.toFixed(),
          aboveType: 'LIMIT_MAKER', aboveClientOrderId: t.clientId, abovePrice: t.price!.toFixed(),
          belowType: 'STOP_LOSS_LIMIT', belowClientOrderId: list.stop.clientId, belowStopPrice: stop.stopPrice, belowPrice: stop.price, belowTimeInForce: 'GTC',
        }, 1, true);
      }
      const reports = new Map((r.orderReports ?? []).map((o) => [o.clientOrderId, o]));
      return legs.map((l) => {
        const rep = reports.get(l.clientId);
        const id = r.orders.find((o) => o.clientOrderId === l.clientId)?.orderId;
        if (id !== undefined) this.byOrderId.set(`${symbol}:${id}`, l.clientId);
        return this.ack(l.clientId, rep ? this.fromOrder(rep) : { ...this.draft(l), state: 'submitting', ...(id !== undefined ? { exchangeId: String(id) } : {}) });
      });
    } catch (e) {
      if (isDuplicate(e)) {
        const qs = await Promise.all(legs.map((l) => this.query(l.clientId)));
        if (qs.every((q) => q)) return qs as OrderAck[];
      }
      const first = this.refused(legs[0]!, e);
      return [first, ...legs.slice(1).map((l) => this.ack(l.clientId, { ...this.draft(l), state: 'rejected', reason: first.reason! }))];
    }
  }

  async cancel(clientId: string): Promise<void> {
    try {
      // a leg of a list: Binance cancels the whole list
      await this.call('DELETE', '/api/v3/order', { symbol: this.sym(this.instrumentOf(clientId)), origClientOrderId: clientId }, 1);
      this.acks.delete(clientId);
    } catch (e) {
      if (isNotFound(e)) throw new AppError('UNKNOWN_ORDER', `no open order ${clientId} on ${this.venue}`);
      throw e;
    }
  }

  async query(clientId: string): Promise<OrderState | null> {
    const inst = this.symbols.get(clientId) ?? this.o.orderInstrument?.(clientId);
    if (!inst) return null; // neither sent by this process nor in the broker store: never ours
    try {
      const r = await this.call<BnSpotOrder>('GET', '/api/v3/order', { symbol: this.sym(this.instrumentOf(clientId)), origClientOrderId: clientId }, 4);
      return this.fromOrder(r);
    } catch (e) {
      if (isNotFound(e)) return null;
      throw e;
    }
  }

  /**
   * Spot has balances, not positions: one row per instrument whose base asset has a balance (free + locked), long, with
   * no entry price. The owner's own coins show here too; the reconciler never adopts them (holdings: 'balance').
   */
  async positions(): Promise<PositionState[]> {
    const byBase = new Map(this.o.instruments().filter((i) => i.quote === (this.o.quote ?? 'USDT')).map((i) => [i.base, i]));
    const out: PositionState[] = [];
    for (const b of await this.balances()) {
      const i = byBase.get(b.asset);
      const qty = D(b.free).plus(D(b.locked));
      if (i && qty.gt(0)) out.push({ instrument: i.id, qty, entryPrice: ZERO, margin: 'cross' });
    }
    return out;
  }

  async openOrders(): Promise<OrderState[]> {
    const rows = await this.call<BnSpotOrder[]>('GET', '/api/v3/openOrders', {}, 80);
    return rows.map((r) => this.fromOrder(r));
  }

  /**
   * Fills from `/api/v3/myTrades` (one symbol per call, 24-hour windows). The first read of a symbol walks windows from
   * `since`; later reads page on from the last trade id (one call). Trades of orders that are not ours are left out.
   */
  async fills(since: number, instrument?: InstrumentId): Promise<Fill[]> {
    const symbols = instrument ? [this.sym(instrument)] : await this.activeSymbols();
    const out: Fill[] = [];
    for (const symbol of symbols) {
      for (const t of await this.trades(symbol, since)) {
        if (t.time < since) continue;
        const clientId = await this.clientIdOf(symbol, t.orderId);
        if (!clientId) continue;
        const mid = this.mids.get(clientId);
        out.push({
          id: `${symbol}:${t.id}`, clientId, instrument: this.inst(symbol), side: t.isBuyer ? 'buy' : 'sell', price: D(t.price), qty: D(t.qty),
          fee: D(t.commission), feeAsset: t.commissionAsset, isMaker: t.isMaker, ts: t.time, ...(mid ? { midAtDecision: mid } : {}),
        });
      }
    }
    return out;
  }

  userStream(onEvent: (e: VenueEvent) => void): Unsubscribe {
    const s = new SpotUserStream({
      ...this.o.stream, client: this.x, logger: this.o.logger,
      onStatus: (connected, reason) => { onEvent({ kind: 'status', connected, reason, ts: this.o.clock.now() }); this.o.onStreamStatus?.(connected, reason); },
      onMessage: (m) => { for (const e of this.mapEvent(m)) onEvent(e); },
    });
    s.start();
    return () => s.stop();
  }

  /** One user-data event → venue events: `executionReport` gives the order and, on a trade, the fill. */
  mapEvent(m: unknown): VenueEvent[] {
    const e = m as Record<string, string | number | boolean>;
    if (e.e !== 'executionReport') return [];
    const symbol = String(e.s);
    // a cancel carries a new client id in `c` and ours in `C`
    const clientId = e.x === 'CANCELED' && e.C ? String(e.C) : String(e.c);
    if (!roleOf(clientId)) return [];
    this.byOrderId.set(`${symbol}:${e.i}`, clientId);
    const ts = Number(e.T ?? e.E ?? this.o.clock.now());
    const out: VenueEvent[] = [{ kind: 'order', order: this.fromOrder({
      orderId: Number(e.i), clientOrderId: clientId, symbol, side: e.S as 'BUY' | 'SELL', type: String(e.o), status: String(e.X),
      origQty: String(e.q), executedQty: String(e.z), cummulativeQuoteQty: String(e.Z ?? '0'), price: String(e.p), stopPrice: String(e.P ?? ''), updateTime: ts,
    }) }];
    if (e.x === 'TRADE' && Number(e.l) > 0) {
      out.push({ kind: 'fill', fill: {
        id: `${symbol}:${e.t}`, clientId, instrument: this.inst(symbol), side: e.S === 'BUY' ? 'buy' : 'sell', price: D(String(e.L)), qty: D(String(e.l)),
        fee: D(String(e.n ?? '0')), feeAsset: String(e.N ?? ''), isMaker: e.m === true, ts,
      } });
    }
    return out;
  }

  // ---- mapping ----

  private remember(intent: OrderIntent): void {
    this.symbols.set(intent.clientId, intent.instrument);
    if (intent.midAtDecision) this.mids.set(intent.clientId, intent.midAtDecision);
  }

  private ack(clientId: string, a: OrderAck): OrderAck {
    this.acks.set(clientId, a);
    return { ...a };
  }

  /** stop_market → STOP_LOSS_LIMIT: trigger at the stop, limit `stopLimitOffsetPct` beyond it, on the tick. */
  private stopLimit(intent: OrderIntent, inst: Instrument): { stopPrice: string; price: string } {
    if (!intent.triggerPrice) throw new AppError('BAD_INTENT', 'a stop needs a trigger price');
    const off = D(this.o.stopLimitOffsetPct ?? 1).div(100);
    const raw = intent.side === 'sell' ? intent.triggerPrice.mul(D(1).minus(off)) : intent.triggerPrice.mul(D(1).plus(off));
    const ticks = raw.div(inst.tickSize);
    const price = (intent.side === 'sell' ? ticks.floor() : ticks.ceil()).mul(inst.tickSize);
    return { stopPrice: intent.triggerPrice.toFixed(), price: price.toFixed() };
  }

  private orderParams(intent: OrderIntent): Record<string, string | undefined> {
    const side = intent.side === 'buy' ? 'BUY' : 'SELL';
    const quantity = intent.qty?.toFixed();
    if (intent.type === 'market') return { side, type: 'MARKET', quantity };
    if (intent.type === 'stop_market') {
      const s = this.stopLimit(intent, this.instrument(intent.instrument));
      return { side, type: 'STOP_LOSS_LIMIT', quantity, stopPrice: s.stopPrice, price: s.price, timeInForce: 'GTC' };
    }
    if (intent.tif === 'GTX') return { side, type: 'LIMIT_MAKER', quantity, price: intent.price?.toFixed() };
    return { side, type: 'LIMIT', quantity, price: intent.price?.toFixed(), timeInForce: intent.tif ?? 'GTC' };
  }

  private fromOrder(r: BnSpotOrder): OrderState {
    const clientId = r.origClientOrderId && roleOf(r.origClientOrderId) ? r.origClientOrderId : r.clientOrderId;
    this.byOrderId.set(`${r.symbol}:${r.orderId}`, clientId);
    const stop = r.type === 'STOP_LOSS_LIMIT' || r.type === 'STOP_LOSS';
    const filled = D(r.executedQty || '0');
    const quote = positive(r.cummulativeQuoteQty);
    return {
      clientId, venueClientId: clientId, exchangeId: String(r.orderId), instrument: this.inst(r.symbol),
      state: STATE[r.status] ?? 'unknown', side: r.side === 'BUY' ? 'buy' : 'sell', type: r.type === 'MARKET' ? 'market' : stop ? 'stop_market' : 'limit',
      ...(positive(r.origQty) ? { qty: D(r.origQty) } : {}), filledQty: filled,
      ...(quote && filled.gt(0) ? { avgPrice: quote.div(filled) } : {}),
      ...(positive(r.price) ? { price: D(r.price) } : {}),
      ...(stop && positive(r.stopPrice) ? { triggerPrice: D(r.stopPrice!) } : {}),
      isTrigger: stop, updatedAt: r.updateTime ?? r.transactTime ?? r.time ?? this.o.clock.now(),
    };
  }

  private draft(intent: OrderIntent): OrderAck {
    return {
      clientId: intent.clientId, venueClientId: intent.clientId, instrument: intent.instrument, state: 'submitting', side: intent.side,
      type: intent.type, ...(intent.qty ? { qty: intent.qty } : {}), filledQty: D(0), ...(intent.price ? { price: intent.price } : {}),
      ...(intent.triggerPrice ? { triggerPrice: intent.triggerPrice } : {}), isTrigger: intent.type === 'stop_market', updatedAt: this.o.clock.now(),
    };
  }

  private reject(intent: OrderIntent, reason: string, detail: string): OrderAck {
    this.o.logger.warn({ venue: this.venue, clientId: intent.clientId, reason, detail }, 'order refused by the venue');
    return this.ack(intent.clientId, { ...this.draft(intent), state: 'rejected', reason });
  }

  /** A Binance refusal → a rejected ack; anything else (network, timeout, 5xx) is thrown: unknown, the broker queries. */
  private refused(intent: OrderIntent, e: unknown): OrderAck {
    if (e instanceof BinanceApiError) {
      const reason = REJECT_TEXT.find(([re]) => re.test(e.binanceMsg))?.[1] ?? `BINANCE_${e.binanceCode ?? e.status}`;
      return this.reject(intent, reason, e.binanceMsg);
    }
    if (e instanceof AppError && e.code === 'VENUE_RATE_LIMITED') return this.reject(intent, 'RATE_LIMITED', e.message);
    if (e instanceof AppError && e.code === 'VENUE_BANNED') return this.reject(intent, 'IP_BANNED', e.message);
    throw e;
  }

  private instrumentOf(clientId: string): InstrumentId {
    const i = this.symbols.get(clientId) ?? this.o.orderInstrument?.(clientId);
    if (!i) throw new AppError('UNKNOWN_ORDER_SYMBOL', `no symbol known for ${clientId}`);
    this.symbols.set(clientId, i);
    return i;
  }

  private balances(): Promise<BnBalance[]> {
    return this.call<{ balances: BnBalance[] }>('GET', '/api/v3/account', { omitZeroBalances: 'true' }, 20).then((r) => r.balances);
  }

  private async sellable(id: InstrumentId, want: Decimal): Promise<Decimal> {
    const inst = this.instrument(id);
    const free = D((await this.balances()).find((b) => b.asset === inst.base)?.free ?? '0');
    const q = floorToStep(free.lt(want) ? free : want, inst.stepSize);
    if (q.lt(want)) this.o.logger.info({ venue: this.venue, instrument: id, want: want.toFixed(), sell: q.toFixed() }, 'close sells the free balance');
    return q;
  }

  private async trades(symbol: string, since: number): Promise<BnSpotTrade[]> {
    const now = this.o.clock.now();
    const c = this.tradeCache.get(symbol);
    const page = (params: Record<string, number | string>) => this.call<BnSpotTrade[]>('GET', '/api/v3/myTrades', { symbol, limit: 1000, ...params }, 20);
    if (c && c.lastId > 0 && since >= c.from) {
      for (;;) {
        const p = await page({ fromId: c.lastId + 1 });
        c.trades.push(...p);
        if (p.length) c.lastId = p.at(-1)!.id;
        if (p.length < 1000) break;
      }
      return c.trades;
    }
    const all: BnSpotTrade[] = [];
    for (let start = Math.max(since, now - FILLS_BACK); start <= now; start += DAY) {
      let from = start;
      const end = Math.min(start + DAY - 1, now);
      for (;;) {
        const p = await page({ startTime: from, endTime: end });
        all.push(...p);
        if (p.length < 1000) break;
        from = p.at(-1)!.time + 1;
      }
    }
    const lastId = all.reduce((m, t) => Math.max(m, t.id), c?.lastId ?? 0);
    this.tradeCache.set(symbol, { from: Math.max(since, now - FILLS_BACK), lastId, trades: all });
    return all;
  }

  private async clientIdOf(symbol: string, orderId: number): Promise<string | undefined> {
    const key = `${symbol}:${orderId}`;
    const known = this.byOrderId.get(key);
    if (known !== undefined) return roleOf(known) ? known : undefined;
    const o = await this.call<BnSpotOrder>('GET', '/api/v3/order', { symbol, orderId }, 4).catch(() => undefined);
    this.byOrderId.set(key, o?.clientOrderId ?? '');
    return o && roleOf(o.clientOrderId) ? o.clientOrderId : undefined;
  }

  private async activeSymbols(): Promise<string[]> {
    const [pos, open] = await Promise.all([this.positions(), this.openOrders()]);
    return [...new Set([...pos.map((p) => p.instrument), ...open.map((o) => o.instrument)].map((i) => this.sym(i)))];
  }
}
