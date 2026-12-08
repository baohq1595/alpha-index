import {
  AppError, D, instrumentId, splitInstrumentId,
  type Clock, type Decimal, type Fill, type FundingPayment, type Instrument, type InstrumentId, type Logger, type OrderAck, type OrderIntent,
  type OrderState, type OrderStateName, type PositionState, type Unsubscribe, type VenueEvent, type VenueExecution, type VenueId,
} from '@alpha/core';
import { binanceVenueCapabilities, VENUE_ID } from './config.ts';
import { BinanceApiError, isBinanceCode, type SignedClient } from './signed.ts';
import { UserDataStream, type UserStreamOptions } from './user-stream.ts';

// ---- Binance wire shapes (only the fields we read) ----
export interface BnOrder {
  orderId: number; clientOrderId: string; symbol: string; side: 'BUY' | 'SELL'; type: string; status: string;
  origQty: string; executedQty: string; price: string; avgPrice?: string; stopPrice?: string; timeInForce?: string;
  reduceOnly?: boolean; closePosition?: boolean; updateTime?: number; time?: number;
}
export interface BnAlgo {
  algoId: number; clientAlgoId: string; symbol: string; side: 'BUY' | 'SELL'; orderType: string; algoStatus: string;
  quantity?: string; triggerPrice?: string; price?: string; closePosition?: boolean; reduceOnly?: boolean; workingType?: string;
  updateTime?: number; createTime?: number; actualOrderId?: string | number; actualQty?: string; actualPrice?: string;
}
interface BnTrade {
  id: number; orderId: number; symbol: string; side: 'BUY' | 'SELL'; price: string; qty: string; commission: string;
  commissionAsset: string; maker: boolean; time: number;
}
interface BnIncome {
  symbol: string; incomeType: string; income: string; asset: string; time: number; tranId: number | string; info?: string;
}
interface BnPosition {
  symbol: string; positionSide: string; positionAmt: string; entryPrice: string; markPrice?: string; liquidationPrice?: string;
  isolatedWallet?: string; isolatedMargin?: string;
}

const REGULAR_STATE: Record<string, OrderStateName> = {
  NEW: 'working', PARTIALLY_FILLED: 'partially_filled', FILLED: 'filled', CANCELED: 'cancelled',
  EXPIRED: 'expired', EXPIRED_IN_MATCH: 'expired', REJECTED: 'rejected',
};
/** Algo statuses (S2): TRIGGERING / TRIGGERED = handed to the matching engine; FINISHED = that order filled or was cancelled. */
const ALGO_STATE: Record<string, OrderStateName> = {
  NEW: 'working', TRIGGERING: 'triggered', TRIGGERED: 'triggered', CANCELED: 'cancelled', REJECTED: 'rejected', EXPIRED: 'expired',
};
/** Binance codes that mean "refused, not placed", mapped to the reasons paper uses. */
const REJECT_REASON: Record<number, string> = {
  [-5022]: 'POST_ONLY_WOULD_CROSS', // GTX that would take: an error response, never recorded (since 2023-03)
  [-2019]: 'MARGIN_INSUFFICIENT',
  [-4164]: 'MIN_NOTIONAL',
  [-2022]: 'REDUCE_ONLY_NO_POSITION',
  [-2021]: 'WOULD_IMMEDIATELY_TRIGGER',
  [-4120]: 'STOP_ORDER_SWITCH_ALGO',
  [-4015]: 'BAD_CLIENT_ID',
  [-4061]: 'POSITION_SIDE_NOT_MATCH',
  [-4130]: 'CLOSE_POSITION_STOP_EXISTS', // one closePosition stop per side and symbol
};
const NOT_FOUND = [-2013, -2011];
const isNotFound = (e: unknown) => isBinanceCode(e, ...NOT_FOUND) || (e instanceof BinanceApiError && /not exist|unknown order/i.test(e.binanceMsg));

const OUR_ID = /^trd_[0-9A-Z]+-(en|sl|tp1|tp2|x)-[0-9a-z]+$/;
const roleOf = (clientId: string) => OUR_ID.exec(clientId)?.[1];
const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** income history keeps 3 months; read a little less */
const INCOME_RETENTION = 89 * DAY;
/** userTrades keeps 3 months (since 2026-08-26); read a little less */
const TRADES_RETENTION = 89 * DAY;
const num = (s: string | undefined) => (s === undefined || s === '' ? undefined : D(s));
const positive = (s: string | undefined) => { const x = num(s); return x && x.gt(0) ? x : undefined; };

export interface BinanceUsdmExecutionOptions {
  client: SignedClient;
  clock: Clock;
  logger: Logger;
  /**
   * The instrument of an order we sent, by client id (from the broker store). Regular-order query and cancel need the
   * symbol; after a restart the in-memory map is empty, so the store answers.
   */
  orderInstrument?(clientId: string): InstrumentId | undefined;
  /** user-data stream: private WS base (…/private) and its options */
  stream: Omit<UserStreamOptions, 'client' | 'logger' | 'onMessage' | 'onStatus'>;
  /** told about every user-stream connect / disconnect (the server reconciles after a reconnect) */
  onStreamStatus?(connected: boolean, reason: string): void;
  venue?: VenueId;
}

/**
 * VenueExecution for Binance USDT-M (WP-29). One-way mode only. Entries, targets and closes are regular orders
 * (`/fapi/v1/order`); stops are algo orders (`/fapi/v1/algoOrder`, CONDITIONAL STOP_MARKET, closePosition, mark-price
 * trigger, `clientAlgoId` = our client id), since 2025-12-09 the only way to place a stop. Every call is sent with
 * order priority. Writes are never retried here: a write that fails without a Binance error code is thrown, and the
 * broker queries it.
 */
export class BinanceUsdmExecution implements VenueExecution {
  readonly venue: VenueId;
  readonly capabilities = binanceVenueCapabilities.usdm;
  private readonly x: SignedClient;
  private readonly symbols = new Map<string, InstrumentId>(); // clientId → instrument
  private readonly acks = new Map<string, OrderAck>(); // last ack per clientId (idempotent place in this process)
  private readonly mids = new Map<string, Decimal>(); // clientId → mid at decision
  private readonly byOrderId = new Map<string, string>(); // `${symbol}:${orderId}` → our clientId (algo children included)
  private readonly prepared = new Map<InstrumentId, { leverage: number; margin: 'isolated' | 'cross' }>();
  private oneWayChecked = false;
  private mode: { positionMode: 'one_way' | 'hedge'; multiAssets: boolean } | undefined;

  constructor(private readonly o: BinanceUsdmExecutionOptions) {
    this.venue = o.venue ?? VENUE_ID.usdm;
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
  private call<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, params: Record<string, string | number | boolean | undefined>, weight: number, newOrder = false): Promise<T> {
    return this.x.call<T>(method, path, params, { weight, priority: 'order', newOrder });
  }

  async prepare(i: Instrument, leverage: number, margin: 'isolated' | 'cross'): Promise<void> {
    const symbol = this.sym(i.id);
    if (!(leverage >= 1 && leverage <= i.maxLeverage)) throw new AppError('LEVERAGE_OUT_OF_RANGE', `leverage ${leverage} outside 1..${i.maxLeverage}`);
    const p = this.prepared.get(i.id);
    if (p && p.leverage === leverage && p.margin === margin) return;
    if (!this.oneWayChecked) {
      const r = await this.call<{ dualSidePosition: boolean }>('GET', '/fapi/v1/positionSide/dual', {}, 30);
      if (r.dualSidePosition) throw new AppError('HEDGE_MODE', 'the account is in hedge mode; the desk runs one-way mode only (switch it on Binance)');
      this.oneWayChecked = true;
    }
    try {
      await this.call('POST', '/fapi/v1/marginType', { symbol, marginType: margin === 'isolated' ? 'ISOLATED' : 'CROSSED' }, 1);
    } catch (e) {
      if (!isBinanceCode(e, -4046)) throw e; // -4046: already that margin type
    }
    await this.call('POST', '/fapi/v1/leverage', { symbol, leverage }, 1);
    this.prepared.set(i.id, { leverage, margin });
  }

  /**
   * The account mode for the risk engine's ACCOUNT_MODE check: position mode and multi-assets from the venue, margin
   * isolated (prepare sets it per symbol before every entry). Read with `refreshAccountMode`; null before the first read.
   */
  accountMode(): { margin: 'isolated'; positionMode: 'one_way' | 'hedge'; multiAssets: boolean } | null {
    return this.mode ? { margin: 'isolated', ...this.mode } : null;
  }

  async refreshAccountMode(): Promise<void> {
    const [dual, multi] = await Promise.all([
      this.call<{ dualSidePosition: boolean }>('GET', '/fapi/v1/positionSide/dual', {}, 30),
      this.call<{ multiAssetsMargin: boolean }>('GET', '/fapi/v1/multiAssetsMargin', {}, 30),
    ]);
    this.mode = { positionMode: dual.dualSidePosition ? 'hedge' : 'one_way', multiAssets: multi.multiAssetsMargin };
  }

  async place(intent: OrderIntent): Promise<OrderAck> {
    const seen = this.acks.get(intent.clientId);
    if (seen) return { ...seen };
    this.symbols.set(intent.clientId, intent.instrument);
    if (intent.midAtDecision) this.mids.set(intent.clientId, intent.midAtDecision);
    const symbol = this.sym(intent.instrument);
    const side = intent.side === 'buy' ? 'BUY' : 'SELL';
    const algo = intent.type === 'stop_market';
    try {
      let ack: OrderAck;
      if (algo) {
        if (!intent.triggerPrice) throw new AppError('BAD_INTENT', 'a stop needs a trigger price');
        const r = await this.call<BnAlgo>('POST', '/fapi/v1/algoOrder', {
          algoType: 'CONDITIONAL', symbol, side, type: 'STOP_MARKET', triggerPrice: intent.triggerPrice.toFixed(),
          workingType: (intent.workingType ?? 'mark') === 'mark' ? 'MARK_PRICE' : 'CONTRACT_PRICE', priceProtect: 'true',
          ...(intent.closePosition ? { closePosition: 'true' } : { quantity: intent.qty?.toFixed(), reduceOnly: intent.reduceOnly ? 'true' : undefined }),
          clientAlgoId: intent.clientId,
        }, 0, true);
        ack = this.fromAlgo(r);
      } else {
        const limit = intent.type === 'limit';
        const r = await this.call<BnOrder>('POST', '/fapi/v1/order', {
          symbol, side, type: limit ? 'LIMIT' : 'MARKET', quantity: intent.qty?.toFixed(),
          ...(limit ? { price: intent.price?.toFixed(), timeInForce: intent.tif ?? 'GTC' } : {}),
          reduceOnly: intent.reduceOnly ? 'true' : undefined, newClientOrderId: intent.clientId, newOrderRespType: 'RESULT',
        }, 0, true);
        ack = this.fromOrder(r);
      }
      this.acks.set(intent.clientId, ack);
      return { ...ack };
    } catch (e) {
      // a duplicate client id: the first send reached the venue; answer with that order
      if (isBinanceCode(e, -4116) || (algo && e instanceof BinanceApiError && /duplicat/i.test(e.binanceMsg))) {
        const q = await this.query(intent.clientId);
        if (q) return q;
      }
      const reason = e instanceof BinanceApiError ? (REJECT_REASON[e.binanceCode ?? 0] ?? `BINANCE_${e.binanceCode ?? e.status}`)
        : e instanceof AppError && e.code === 'VENUE_RATE_LIMITED' ? 'RATE_LIMITED'
          : e instanceof AppError && e.code === 'VENUE_BANNED' ? 'IP_BANNED'
            : undefined;
      if (!reason) throw e; // network / timeout / 5xx: unknown, the broker queries
      const ack = this.rejected(intent, reason, e instanceof BinanceApiError ? e.binanceMsg : (e as Error).message);
      this.acks.set(intent.clientId, ack);
      return { ...ack };
    }
  }

  async cancel(clientId: string): Promise<void> {
    try {
      if (this.isAlgo(clientId)) await this.call('DELETE', '/fapi/v1/algoOrder', { clientAlgoId: clientId }, 1);
      else await this.call('DELETE', '/fapi/v1/order', { symbol: this.sym(this.instrumentOf(clientId)), origClientOrderId: clientId }, 1);
      this.acks.delete(clientId);
    } catch (e) {
      if (isNotFound(e)) throw new AppError('UNKNOWN_ORDER', `no open order ${clientId} on ${this.venue}`);
      throw e;
    }
  }

  async query(clientId: string): Promise<OrderState | null> {
    try {
      if (this.isAlgo(clientId)) {
        const r = await this.call<BnAlgo>('GET', '/fapi/v1/algoOrder', { clientAlgoId: clientId }, 1);
        return await this.algoWithChild(r);
      }
      // an order neither sent by this process nor in the broker store was never ours on the venue
      const inst = this.symbols.get(clientId) ?? this.o.orderInstrument?.(clientId);
      if (!inst) return null;
      const r = await this.call<BnOrder>('GET', '/fapi/v1/order', { symbol: this.sym(this.instrumentOf(clientId)), origClientOrderId: clientId }, 1);
      return this.fromOrder(r);
    } catch (e) {
      if (isNotFound(e)) return null;
      throw e;
    }
  }

  async positions(): Promise<PositionState[]> {
    const rows = await this.call<BnPosition[]>('GET', '/fapi/v3/positionRisk', {}, 5);
    return rows.filter((r) => !D(r.positionAmt).isZero()).map((r) => this.fromPosition(r));
  }

  async openOrders(): Promise<OrderState[]> {
    const [orders, algos] = await Promise.all([
      this.call<BnOrder[]>('GET', '/fapi/v1/openOrders', {}, 40),
      this.call<BnAlgo[]>('GET', '/fapi/v1/openAlgoOrders', {}, 40),
    ]);
    return [...orders.map((r) => this.fromOrder(r)), ...algos.map((r) => this.fromAlgo(r))];
  }

  /**
   * Fills from `/fapi/v1/userTrades` (one symbol per call, 7-day windows, 3 months back). A trade carries an orderId,
   * not our client id: regular orders map through the order query, a triggered stop through its algo order's
   * `actualOrderId` (`allAlgoOrders`). Trades of orders that are not ours are left out.
   */
  async fills(since: number, instrument?: InstrumentId): Promise<Fill[]> {
    const symbols = instrument ? [this.sym(instrument)] : await this.activeSymbols();
    const out: Fill[] = [];
    const now = this.o.clock.now();
    for (const symbol of symbols) {
      const trades: BnTrade[] = [];
      for (let start = Math.max(since, now - TRADES_RETENTION); start <= now; start += WEEK) {
        const end = Math.min(start + WEEK - 1, now);
        let from = start;
        for (;;) {
          const page = await this.call<BnTrade[]>('GET', '/fapi/v1/userTrades', { symbol, startTime: from, endTime: end, limit: 1000 }, 5);
          trades.push(...page);
          if (page.length < 1000) break;
          from = page.at(-1)!.time + 1;
        }
      }
      for (const t of trades) {
        const clientId = await this.clientIdOf(symbol, t.orderId, since);
        if (!clientId) continue;
        const mid = this.mids.get(clientId);
        out.push({
          id: `${symbol}:${t.id}`, clientId, instrument: this.inst(symbol), side: t.side === 'BUY' ? 'buy' : 'sell',
          price: D(t.price), qty: D(t.qty), fee: D(t.commission), feeAsset: t.commissionAsset, isMaker: t.maker, ts: t.time,
          ...(mid ? { midAtDecision: mid } : {}),
        });
      }
    }
    return out;
  }

  /**
   * Funding payments from `/fapi/v1/income` (`incomeType=FUNDING_FEE`, weight 30, 3 months kept), one symbol, in
   * 7-day windows (the docs set no window cap; the windows keep each call small and match `userTrades`), paged by
   * time at 1,000 rows. Sent at data priority: a backfill never takes the order reserve. `ref` = `tranId` (unique per
   * income type for an account), so a page overlap is dropped.
   */
  async fundingPayments(instrument: InstrumentId, from: number, to: number): Promise<FundingPayment[]> {
    const symbol = this.sym(instrument);
    const end = Math.min(to, this.o.clock.now());
    const seen = new Map<string, FundingPayment>();
    for (let start = Math.max(from, end - INCOME_RETENTION); start <= end; start += WEEK) {
      const wEnd = Math.min(start + WEEK - 1, end);
      let s = start;
      for (;;) {
        const page = await this.x.call<BnIncome[]>('GET', '/fapi/v1/income', { symbol, incomeType: 'FUNDING_FEE', startTime: s, endTime: wEnd, limit: 1000 }, { weight: 30, priority: 'data' });
        for (const r of page) {
          if (r.incomeType !== 'FUNDING_FEE' || r.symbol !== symbol || r.asset !== 'USDT') continue;
          const amount = D(r.income);
          if (amount.isZero()) continue;
          const ref = String(r.tranId);
          seen.set(ref, { instrument, amount, ts: Number(r.time), ref });
        }
        if (page.length < 1000) break;
        s = Math.max(...page.map((r) => Number(r.time))) + 1;
        if (s > wEnd) break;
      }
    }
    return [...seen.values()].sort((a, b) => a.ts - b.ts);
  }

  userStream(onEvent: (e: VenueEvent) => void): Unsubscribe {
    const s = new UserDataStream({
      ...this.o.stream, client: this.x, logger: this.o.logger,
      onStatus: (connected, reason) => { onEvent({ kind: 'status', connected, reason, ts: this.o.clock.now() }); this.o.onStreamStatus?.(connected, reason); },
      onMessage: (m) => { for (const e of this.mapEvent(m)) onEvent(e); },
    });
    s.start();
    return () => s.stop();
  }

  // ---- events ----

  /** One user-data message → venue events. Exported through the class for the stream tests. */
  mapEvent(m: unknown): VenueEvent[] {
    const msg = m as { e?: string; E?: number; T?: number; o?: Record<string, unknown>; a?: Record<string, unknown> };
    const ts = Number(msg.T ?? msg.E ?? this.o.clock.now());
    if (msg.e === 'ORDER_TRADE_UPDATE' && msg.o) {
      const o = msg.o as Record<string, string | number | boolean>;
      const symbol = String(o.s);
      const own = String(o.c);
      if (/^(autoclose-|adl_autoclose)/.test(own)) return [{ kind: 'liquidation', instrument: this.inst(symbol), ts }];
      const viaAlgo = this.byOrderId.get(`${symbol}:${o.i}`);
      const clientId = roleOf(own) ? own : viaAlgo;
      if (!clientId) return [];
      if (clientId === own) this.byOrderId.set(`${symbol}:${o.i}`, own);
      const out: VenueEvent[] = [];
      // a triggered stop's matching-engine order: its fills belong to the stop; its state comes from ALGO_UPDATE
      if (clientId === own) {
        out.push({ kind: 'order', order: this.fromOrder({
          orderId: Number(o.i), clientOrderId: own, symbol, side: o.S as 'BUY' | 'SELL', type: String(o.o), status: String(o.X),
          origQty: String(o.q), executedQty: String(o.z), price: String(o.p), avgPrice: String(o.ap), stopPrice: String(o.sp ?? ''), updateTime: ts,
        }) });
      }
      if (o.x === 'TRADE' && Number(o.l) > 0) {
        out.push({ kind: 'fill', fill: {
          id: `${symbol}:${o.t}`, clientId, instrument: this.inst(symbol), side: o.S === 'BUY' ? 'buy' : 'sell', price: D(String(o.L)),
          qty: D(String(o.l)), fee: D(String(o.n ?? '0')), feeAsset: String(o.N ?? 'USDT'), isMaker: o.m === true, ts,
        } });
      }
      return out;
    }
    if (msg.e === 'ALGO_UPDATE' && msg.o) {
      const o = msg.o as Record<string, string | number | boolean>;
      const symbol = String(o.s);
      const clientId = String(o.caid);
      if (!roleOf(clientId)) return [];
      if (o.ai !== undefined && o.ai !== '' && Number(o.ai) > 0) this.byOrderId.set(`${symbol}:${o.ai}`, clientId);
      const filled = num(String(o.aq ?? '')) ?? D(0);
      return [{ kind: 'order', order: this.fromAlgo({
        algoId: Number(o.aid), clientAlgoId: clientId, symbol, side: o.S as 'BUY' | 'SELL', orderType: String(o.o), algoStatus: String(o.X),
        quantity: String(o.q ?? ''), triggerPrice: String(o.tp ?? ''), closePosition: o.cp === true, updateTime: ts,
      }, filled, num(String(o.ap ?? '')), typeof o.rm === 'string' && o.rm ? o.rm : undefined) }];
    }
    if (msg.e === 'ACCOUNT_UPDATE' && msg.a) {
      const a = msg.a as { m?: string; S?: string; B?: Array<{ a: string; bc: string }>; P?: Array<{ s: string; pa: string; ep: string; mt?: string; ps?: string }> };
      const out: VenueEvent[] = [];
      if (a.m === 'FUNDING_FEE' && a.S) {
        const usdt = a.B?.find((b) => b.a === 'USDT');
        if (usdt && !D(usdt.bc).isZero()) out.push({ kind: 'funding', instrument: this.inst(a.S), amount: D(usdt.bc), ts });
      }
      for (const p of a.P ?? []) {
        if (p.ps && p.ps !== 'BOTH') continue;
        out.push({ kind: 'position', position: { instrument: this.inst(p.s), qty: D(p.pa), entryPrice: D(p.ep), margin: p.mt === 'cross' ? 'cross' : 'isolated' } });
      }
      return out;
    }
    return [];
  }

  // ---- mapping ----

  private isAlgo(clientId: string): boolean {
    return roleOf(clientId) === 'sl';
  }

  private instrumentOf(clientId: string): InstrumentId {
    const i = this.symbols.get(clientId) ?? this.o.orderInstrument?.(clientId);
    if (!i) throw new AppError('UNKNOWN_ORDER_SYMBOL', `no symbol known for ${clientId}`);
    this.symbols.set(clientId, i);
    return i;
  }

  private fromOrder(r: BnOrder): OrderState {
    this.byOrderId.set(`${r.symbol}:${r.orderId}`, r.clientOrderId);
    const type = r.type === 'LIMIT' ? 'limit' : r.type === 'MARKET' ? 'market' : 'stop_market';
    const filled = D(r.executedQty || '0');
    return {
      clientId: r.clientOrderId, venueClientId: r.clientOrderId, exchangeId: String(r.orderId), instrument: this.inst(r.symbol),
      state: REGULAR_STATE[r.status] ?? 'unknown', side: r.side === 'BUY' ? 'buy' : 'sell', type,
      ...(positive(r.origQty) ? { qty: D(r.origQty) } : {}), filledQty: filled,
      ...(positive(r.avgPrice) ? { avgPrice: D(r.avgPrice!) } : {}),
      ...(positive(r.price) ? { price: D(r.price) } : {}),
      ...(positive(r.stopPrice) ? { triggerPrice: D(r.stopPrice!) } : {}),
      isTrigger: false, updatedAt: r.updateTime ?? r.time ?? this.o.clock.now(),
    };
  }

  /** FINISHED: the triggered order filled (→ filled) or was cancelled with nothing filled (→ expired). */
  private fromAlgo(r: BnAlgo, filled = D(0), avg?: Decimal, reason?: string): OrderState {
    const state: OrderStateName = r.algoStatus === 'FINISHED' ? (filled.gt(0) ? 'filled' : 'expired') : (ALGO_STATE[r.algoStatus] ?? 'unknown');
    if (r.actualOrderId !== undefined && r.actualOrderId !== '' && Number(r.actualOrderId) > 0) this.byOrderId.set(`${r.symbol}:${r.actualOrderId}`, r.clientAlgoId);
    return {
      clientId: r.clientAlgoId, venueClientId: r.clientAlgoId, exchangeId: `algo:${r.algoId}`, instrument: this.inst(r.symbol),
      state, side: r.side === 'BUY' ? 'buy' : 'sell', type: 'stop_market',
      ...(positive(r.quantity) ? { qty: D(r.quantity!) } : {}), filledQty: filled,
      ...(avg && avg.gt(0) ? { avgPrice: avg } : {}),
      ...(positive(r.triggerPrice) ? { triggerPrice: D(r.triggerPrice!) } : {}),
      isTrigger: true, ...(reason ? { reason } : {}), updatedAt: r.updateTime ?? r.createTime ?? this.o.clock.now(),
    };
  }

  /** A FINISHED stop: read its matching-engine order for the filled quantity. */
  private async algoWithChild(r: BnAlgo): Promise<OrderState> {
    const child = r.actualOrderId !== undefined && r.actualOrderId !== '' && Number(r.actualOrderId) > 0 ? String(r.actualOrderId) : undefined;
    if (r.algoStatus !== 'FINISHED' || !child) return this.fromAlgo(r, num(r.actualQty) && r.algoStatus === 'FINISHED' ? D(r.actualQty!) : D(0));
    const o = await this.call<BnOrder>('GET', '/fapi/v1/order', { symbol: r.symbol, orderId: child }, 1).catch(() => undefined);
    if (o) this.byOrderId.set(`${r.symbol}:${child}`, r.clientAlgoId);
    return this.fromAlgo(r, o ? D(o.executedQty || '0') : (num(r.actualQty) ?? D(0)), o ? positive(o.avgPrice) : undefined);
  }

  private fromPosition(r: BnPosition): PositionState {
    const id = this.inst(r.symbol);
    const p = this.prepared.get(id);
    const isolated = p ? p.margin === 'isolated' : Number(r.isolatedWallet ?? r.isolatedMargin ?? 0) > 0;
    return {
      instrument: id, qty: D(r.positionAmt), entryPrice: D(r.entryPrice),
      ...(positive(r.markPrice) ? { markPrice: D(r.markPrice!) } : {}),
      ...(positive(r.liquidationPrice) ? { liqPrice: D(r.liquidationPrice!) } : {}),
      ...(p ? { leverage: p.leverage } : {}), margin: isolated ? 'isolated' : 'cross',
    };
  }

  private rejected(intent: OrderIntent, reason: string, detail: string): OrderAck {
    this.o.logger.warn({ venue: this.venue, clientId: intent.clientId, reason, detail }, 'order refused by the venue');
    return {
      clientId: intent.clientId, venueClientId: intent.clientId, instrument: intent.instrument, state: 'rejected', side: intent.side,
      type: intent.type, ...(intent.qty ? { qty: intent.qty } : {}), filledQty: D(0), ...(intent.price ? { price: intent.price } : {}),
      ...(intent.triggerPrice ? { triggerPrice: intent.triggerPrice } : {}), isTrigger: intent.type === 'stop_market', reason, updatedAt: this.o.clock.now(),
    };
  }

  /** orderId → our client id: known from acks and events, else the order itself, else the symbol's algo history. */
  private async clientIdOf(symbol: string, orderId: number, since: number): Promise<string | undefined> {
    const key = `${symbol}:${orderId}`;
    const known = this.byOrderId.get(key);
    if (known !== undefined) return roleOf(known) ? known : undefined;
    const o = await this.call<BnOrder>('GET', '/fapi/v1/order', { symbol, orderId }, 1).catch(() => undefined);
    if (o && roleOf(o.clientOrderId)) { this.byOrderId.set(key, o.clientOrderId); return o.clientOrderId; }
    // a triggered stop: its matching-engine order carries a venue-made client id; the algo order links to it
    const now = this.o.clock.now();
    for (let start = Math.max(since, now - 89 * DAY); start <= now; start += WEEK) {
      const algos = await this.call<BnAlgo[]>('GET', '/fapi/v1/allAlgoOrders', { symbol, startTime: start, endTime: Math.min(start + WEEK - 1, now), limit: 100 }, 5).catch(() => [] as BnAlgo[]);
      for (const a of algos) if (a.actualOrderId !== undefined && Number(a.actualOrderId) > 0) this.byOrderId.set(`${symbol}:${a.actualOrderId}`, a.clientAlgoId);
      const hit = this.byOrderId.get(key);
      if (hit) return roleOf(hit) ? hit : undefined;
    }
    this.byOrderId.set(key, o?.clientOrderId ?? ''); // not ours: remember, so the next read does not ask again
    return undefined;
  }

  private async activeSymbols(): Promise<string[]> {
    const [pos, open] = await Promise.all([this.positions(), this.openOrders()]);
    return [...new Set([...pos.map((p) => p.instrument), ...open.map((o) => o.instrument)].map((i) => this.sym(i)))];
  }
}
