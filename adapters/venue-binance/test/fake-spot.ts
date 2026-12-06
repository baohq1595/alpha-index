import { createHmac } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { D, floorToStep, type Clock, type Decimal } from '@alpha/core';
import type { FetchFn } from '../src/index.ts';
import type { WsLike } from '../src/user-stream.ts';

/**
 * A fake Binance spot exchange that follows the documented API and what the demo spike recorded on 6 Dec 2026
 * (docs/spikes/spot-samples): signed REST, LIMIT / LIMIT_MAKER / MARKET / STOP_LOSS_LIMIT orders, OPOCO and OPO lists
 * (the pending legs start once the working buy has fully filled, sized from what was received: quantity minus the fee
 * taken in the base asset, floored to the step; the remainder stays free as dust), OCO lists, one-leg cancel ending the
 * whole list, myTrades in 24-hour windows or by fromId, balances with free and locked, and the user-data stream as a
 * WebSocket API subscription (`userDataStream.subscribe.signature`, events as `{subscriptionId, event}`).
 *
 * Prices: one last price per symbol. Market orders fill at it (taker); a limit that crosses on arrival fills at it
 * (taker); resting limits fill at their price when the last price reaches them (maker); a stop triggers when the last
 * price reaches it and becomes a resting limit at its limit price (it fills at once, as a taker, if the price is above it).
 * Fees: 0.1% of the received asset (base on a buy, quote on a sell).
 */

type Side = 'BUY' | 'SELL';
type OType = 'LIMIT' | 'LIMIT_MAKER' | 'MARKET' | 'STOP_LOSS_LIMIT';
interface Ord {
  orderId: number; listId: number; clientOrderId: string; symbol: string; side: Side; type: OType; status: string; tif: string;
  origQty: Decimal; executedQty: Decimal; cumQuote: Decimal; price: Decimal; stopPrice: Decimal; triggered: boolean; time: number; updateTime: number;
}
interface List { id: number; clientId: string; kind: 'OTO' | 'OCO'; symbol: string; working?: number; pending: number[]; status: 'EXECUTING' | 'ALL_DONE' }
interface Trade { id: number; orderId: number; listId: number; symbol: string; side: Side; price: Decimal; qty: Decimal; commission: Decimal; commissionAsset: string; maker: boolean; time: number }
export interface SpotFault { method?: string; path: string; when: 'before' | 'after' }
interface Sym { base: string; quote: string; step: Decimal; tick: Decimal }

const ZERO = D(0);
const FEE = D('0.001');
const MIN_NOTIONAL = D('5');
const OPEN = ['NEW', 'PARTIALLY_FILLED'];

class ApiErr extends Error {
  constructor(readonly code: number, msg: string, readonly status = 400) { super(msg); }
}

export class FakeWsApi extends EventEmitter implements WsLike {
  closed = false;
  subscribed = false;
  constructor(readonly url: string, private readonly onSend: (w: FakeWsApi, data: string) => void, private readonly onClose: (w: FakeWsApi) => void) { super(); }
  send(data: string): void { if (!this.closed) setImmediate(() => this.onSend(this, data)); }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose(this);
    setImmediate(() => this.emit('close', 1000, Buffer.from('')));
  }
  terminate(): void { this.close(); }
  push(m: unknown): void { if (!this.closed) this.emit('message', Buffer.from(JSON.stringify(m))); }
}

export class FakeSpot {
  readonly apiKey = 'fake-spot-key';
  readonly secret = 'fake-spot-secret';
  readonly prices = new Map<string, Decimal>();
  readonly calls: Array<{ method: string; path: string; q: URLSearchParams }> = [];
  readonly faults: SpotFault[] = [];
  readonly sockets: FakeWsApi[] = [];
  /** asset → total (free + locked); locked is computed from open orders */
  readonly totals = new Map<string, Decimal>([['USDT', D('10000')]]);
  readonly syms = new Map<string, Sym>([['BTCUSDT', { base: 'BTC', quote: 'USDT', step: D('0.00001'), tick: D('0.01') }]]);
  /** refuse subscriptions (the venue is down for the user stream) */
  refuseSubscribe = false;
  private readonly orders = new Map<number, Ord>();
  private readonly lists = new Map<number, List>();
  private readonly trades: Trade[] = [];
  private seq = 5000;
  private listSeq = 100;
  private tradeSeq = 9000;

  constructor(private readonly clock: Clock) {}

  get now(): number { return this.clock.now(); }

  // ---- test controls ----

  /** Moves the last price: stops trigger, then resting limits the price reached fill. */
  setPrice(symbol: string, price: string | Decimal): void {
    const px = D(price);
    this.prices.set(symbol, px);
    for (const o of this.open(symbol)) {
      if (o.type !== 'STOP_LOSS_LIMIT' || o.triggered) continue;
      if (o.side === 'SELL' ? px.lte(o.stopPrice) : px.gte(o.stopPrice)) {
        o.triggered = true;
        o.updateTime = this.now;
        this.endSiblings(o);
        if (o.side === 'SELL' ? px.gte(o.price) : px.lte(o.price)) this.fill(o, px, o.origQty.minus(o.executedQty), false);
      }
    }
    for (const o of this.open(symbol)) {
      if (o.type === 'MARKET' || (o.type === 'STOP_LOSS_LIMIT' && !o.triggered)) continue;
      if (o.side === 'BUY' ? px.lte(o.price) : px.gte(o.price)) this.fill(o, o.price, o.origQty.minus(o.executedQty), true);
    }
  }

  /** A partial fill of a resting order at its price (maker). */
  partialFill(clientId: string, qty: string): void {
    const o = this.byClient(clientId)!;
    this.fill(o, o.price, D(qty), true);
  }

  /** Coins the owner holds that no desk trade bought. */
  deposit(asset: string, qty: string): void { this.totals.set(asset, this.total(asset).plus(D(qty))); }

  /** Cancels from outside (the app): a list leg ends its list. */
  cancelOutside(clientId: string): void {
    const o = this.byClient(clientId);
    if (o && this.isOpen(o)) this.cancelOrder(o);
  }

  dropSockets(): void { for (const s of [...this.sockets]) s.close(); }

  balance(asset: string): { free: Decimal; locked: Decimal } {
    const locked = this.locked(asset);
    return { free: this.total(asset).minus(locked), locked };
  }
  byClient(clientId: string): Ord | undefined { return [...this.orders.values()].reverse().find((o) => o.clientOrderId === clientId); }
  openCount(): number { return [...this.orders.values()].filter((o) => this.isOpen(o)).length; }
  listCount(status: 'EXECUTING' | 'ALL_DONE' = 'EXECUTING'): number { return [...this.lists.values()].filter((l) => l.status === status).length; }

  // ---- WebSocket API ----

  wsFactory = (url: string): FakeWsApi => {
    const ws = new FakeWsApi(url, (w, data) => this.wsRequest(w, data), (w) => { const i = this.sockets.indexOf(w); if (i >= 0) this.sockets.splice(i, 1); });
    setImmediate(() => { this.sockets.push(ws); ws.emit('open'); });
    return ws;
  };

  private wsRequest(w: FakeWsApi, data: string): void {
    const m = JSON.parse(data) as { id: string; method: string; params: Record<string, string | number> };
    if (m.method !== 'userDataStream.subscribe.signature') { w.push({ id: m.id, status: 400, error: { code: -1100, msg: 'unknown method' } }); return; }
    const { signature, ...rest } = m.params;
    const payload = Object.keys(rest).sort().map((k) => `${k}=${rest[k]}`).join('&');
    if (this.refuseSubscribe || rest.apiKey !== this.apiKey || createHmac('sha256', this.secret).update(payload).digest('hex') !== signature) {
      w.push({ id: m.id, status: 400, error: { code: -1022, msg: 'Signature for this request is not valid.' } });
      return;
    }
    w.subscribed = true;
    w.push({ id: m.id, status: 200, result: { subscriptionId: 0 } });
  }

  private pushEvent(event: Record<string, unknown>): void {
    for (const s of this.sockets) if (s.subscribed) s.push({ subscriptionId: 0, event });
  }

  private report(o: Ord, x: string, trade?: Trade, origClientId?: string): void {
    this.pushEvent({
      e: 'executionReport', E: this.now, s: o.symbol, c: origClientId ? `cxl${o.orderId}` : o.clientOrderId, S: o.side, o: o.type, f: o.tif,
      q: o.origQty.toFixed(), p: o.price.toFixed(), P: o.stopPrice.toFixed(), g: o.listId, C: origClientId ?? '', x, X: o.status, r: 'NONE', i: o.orderId,
      l: trade ? trade.qty.toFixed() : '0', z: o.executedQty.toFixed(), L: trade ? trade.price.toFixed() : '0', n: trade ? trade.commission.toFixed() : '0',
      N: trade ? trade.commissionAsset : null, T: this.now, t: trade ? trade.id : -1, m: trade ? trade.maker : false, Z: o.cumQuote.toFixed(),
    });
  }

  // ---- REST ----

  fetch: FetchFn = async (url, init) => {
    const u = new URL(url);
    const method = init?.method ?? 'GET';
    const q = u.searchParams;
    this.calls.push({ method, path: u.pathname, q });
    const fi = this.faults.findIndex((f) => f.path === u.pathname && (!f.method || f.method === method));
    const f = fi >= 0 ? this.faults.splice(fi, 1)[0] : undefined;
    if (f?.when === 'before') throw new TypeError('fetch failed');
    let res: Response;
    try {
      res = this.json(this.route(method, u.pathname, q, new Headers(init?.headers)));
    } catch (e) {
      if (!(e instanceof ApiErr)) throw e;
      res = this.json({ code: e.code, msg: e.message }, e.status);
    }
    if (f?.when === 'after') throw new TypeError('fetch failed');
    return res;
  };

  private json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-mbx-used-weight-1m': '1' } });
  }

  private auth(q: URLSearchParams, h: Headers): void {
    if (h.get('X-MBX-APIKEY') !== this.apiKey) throw new ApiErr(-2015, 'Invalid API-key, IP, or permissions for action.', 401);
    const raw = q.toString();
    const sig = q.get('signature');
    const payload = raw.slice(0, raw.lastIndexOf('&signature='));
    if (!sig || createHmac('sha256', this.secret).update(payload).digest('hex') !== sig) throw new ApiErr(-1022, 'Signature for this request is not valid.');
  }

  private route(method: string, path: string, q: URLSearchParams, h: Headers): unknown {
    if (path === '/api/v3/time') return { serverTime: this.now };
    this.auth(q, h);
    const key = `${method} ${path}`;
    const symbol = q.get('symbol') ?? '';
    switch (key) {
      case 'GET /api/v3/account':
        return {
          canTrade: true, commissionRates: { maker: '0.001', taker: '0.001', buyer: '0', seller: '0' },
          balances: [...this.totals.keys()].map((a) => ({ asset: a, free: this.balance(a).free.toFixed(8), locked: this.balance(a).locked.toFixed(8) }))
            .filter((b) => q.get('omitZeroBalances') !== 'true' || D(b.free).plus(D(b.locked)).gt(0)),
        };
      case 'POST /api/v3/order': return this.newOrder(q);
      case 'GET /api/v3/order': return this.view(this.find(q, -2013, 'Order does not exist.'));
      case 'DELETE /api/v3/order': return this.cancelOrder(this.find(q, -2011, 'Unknown order sent.'), true);
      case 'GET /api/v3/openOrders': return [...this.orders.values()].filter((o) => (this.isOpen(o) || o.status === 'PENDING_NEW') && (!symbol || o.symbol === symbol)).map((o) => this.view(o));
      case 'POST /api/v3/orderList/opoco': return this.newList(q, 'opoco');
      case 'POST /api/v3/orderList/opo': return this.newList(q, 'opo');
      case 'POST /api/v3/orderList/oco': return this.newList(q, 'oco');
      case 'DELETE /api/v3/orderList': {
        const l = [...this.lists.values()].find((x) => x.clientId === q.get('listClientOrderId') && x.status === 'EXECUTING');
        if (!l) throw new ApiErr(-2011, 'Unknown order list sent.');
        return this.cancelOrder(this.orders.get(l.working ?? l.pending[0]!)!, true);
      }
      case 'GET /api/v3/myTrades': {
        const start = q.get('startTime');
        const end = q.get('endTime');
        if (start && end && Number(end) - Number(start) > 86_400_000) throw new ApiErr(-1127, 'More than 24 hours between startTime and endTime.');
        const fromId = q.get('fromId');
        const rows = this.trades.filter((t) => t.symbol === symbol && (fromId ? t.id >= Number(fromId) : true)
          && (start ? t.time >= Number(start) : true) && (end ? t.time <= Number(end) : true));
        return rows.slice(0, Number(q.get('limit') ?? 500)).map((t) => ({
          symbol: t.symbol, id: t.id, orderId: t.orderId, orderListId: t.listId, price: t.price.toFixed(8), qty: t.qty.toFixed(8), quoteQty: t.price.mul(t.qty).toFixed(8),
          commission: t.commission.toFixed(8), commissionAsset: t.commissionAsset, time: t.time, isBuyer: t.side === 'BUY', isMaker: t.maker, isBestMatch: true,
        }));
      }
      default:
        throw new ApiErr(-1100, `no route ${key}`, 404);
    }
  }

  // ---- orders ----

  private find(q: URLSearchParams, code: number, msg: string): Ord {
    const cid = q.get('origClientOrderId');
    const oid = q.get('orderId');
    const o = oid ? this.orders.get(Number(oid)) : [...this.orders.values()].reverse().find((x) => x.clientOrderId === cid && x.symbol === q.get('symbol'));
    if (!o) throw new ApiErr(code, msg);
    return o;
  }

  private sym(symbol: string): Sym {
    const s = this.syms.get(symbol);
    if (!s) throw new ApiErr(-1121, 'Invalid symbol.');
    return s;
  }

  private make(symbol: string, side: Side, type: OType, qty: Decimal, price: Decimal, stopPrice: Decimal, clientId: string, tif: string, listId = -1, status = 'NEW'): Ord {
    if (this.byClient(clientId) && [...this.orders.values()].some((o) => o.clientOrderId === clientId && (this.isOpen(o) || o.status === 'PENDING_NEW'))) {
      throw new ApiErr(-2010, 'Duplicate order sent.');
    }
    const o: Ord = {
      orderId: ++this.seq, listId, clientOrderId: clientId, symbol, side, type, status, tif, origQty: qty, executedQty: ZERO, cumQuote: ZERO,
      price, stopPrice, triggered: false, time: this.now, updateTime: this.now,
    };
    return o;
  }

  /** Filter and balance checks for an order arriving on the book now. */
  private check(o: Ord, lockFree = true): void {
    const s = this.sym(o.symbol);
    const px = this.prices.get(o.symbol)!;
    if (!o.origQty.div(s.step).isInteger() || o.origQty.lte(0)) throw new ApiErr(-1013, 'Filter failure: LOT_SIZE');
    if ((o.type === 'MARKET' ? px : o.price).mul(o.origQty).lt(MIN_NOTIONAL)) throw new ApiErr(-1013, 'Filter failure: NOTIONAL');
    if (o.type === 'LIMIT_MAKER' && (o.side === 'BUY' ? o.price.gte(px) : o.price.lte(px))) throw new ApiErr(-2010, 'Order would immediately match and take.');
    if (o.type === 'STOP_LOSS_LIMIT' && (o.side === 'SELL' ? o.stopPrice.gte(px) : o.stopPrice.lte(px))) throw new ApiErr(-2010, 'Order would trigger immediately.');
    if (!lockFree) return;
    const need = o.side === 'BUY' ? (o.type === 'MARKET' ? px : o.price).mul(o.origQty) : o.origQty;
    if (this.balance(o.side === 'BUY' ? s.quote : s.base).free.lt(need)) throw new ApiErr(-2010, 'Account has insufficient balance for requested action.');
  }

  private newOrder(q: URLSearchParams): unknown {
    const symbol = q.get('symbol')!;
    const type = q.get('type') as OType;
    const o = this.make(symbol, q.get('side') as Side, type, D(q.get('quantity') ?? '0'), D(q.get('price') ?? '0'), D(q.get('stopPrice') ?? '0'),
      q.get('newClientOrderId') ?? `x${this.seq}`, q.get('timeInForce') ?? (type === 'LIMIT_MAKER' ? 'GTC' : 'GTC'));
    this.check(o);
    this.orders.set(o.orderId, o);
    this.report(o, 'NEW');
    this.arrive(o);
    return this.view(o);
  }

  /** A new working order: market fills at once; a limit that crosses fills at the last price as a taker. */
  private arrive(o: Ord): void {
    const px = this.prices.get(o.symbol)!;
    if (o.type === 'MARKET') this.fill(o, px, o.origQty, false);
    else if (o.type === 'LIMIT' && (o.side === 'BUY' ? o.price.gte(px) : o.price.lte(px))) {
      this.fill(o, px, o.origQty, false);
      if (o.tif === 'IOC' && this.isOpen(o)) this.end(o, 'EXPIRED');
    } else if (o.type === 'LIMIT' && o.tif === 'IOC') this.end(o, 'EXPIRED');
  }

  private newList(q: URLSearchParams, kind: 'opoco' | 'opo' | 'oco'): unknown {
    const symbol = q.get('symbol')!;
    this.sym(symbol);
    const listClientId = q.get('listClientOrderId') ?? `l${this.listSeq}`;
    const id = ++this.listSeq;
    const legs: Ord[] = [];
    let working: Ord | undefined;
    if (kind === 'oco') {
      const side = q.get('side') as Side;
      const qty = D(q.get('quantity')!);
      const above = this.make(symbol, side, q.get('aboveType') as OType, qty, D(q.get('abovePrice') ?? '0'), D(q.get('aboveStopPrice') ?? '0'), q.get('aboveClientOrderId')!, q.get('aboveTimeInForce') ?? 'GTC', id);
      const below = this.make(symbol, side, q.get('belowType') as OType, qty, D(q.get('belowPrice') ?? '0'), D(q.get('belowStopPrice') ?? '0'), q.get('belowClientOrderId')!, q.get('belowTimeInForce') ?? 'GTC', id);
      this.check(above, false);
      this.check(below, false);
      if (side === 'SELL' && this.balance(this.sym(symbol).base).free.lt(qty)) throw new ApiErr(-2010, 'Account has insufficient balance for requested action.');
      legs.push(below, above);
    } else {
      if (q.get('workingSide') !== 'BUY' || q.get('pendingSide') !== 'SELL') throw new ApiErr(-2010, 'Unsupported order combination');
      working = this.make(symbol, 'BUY', q.get('workingType') as OType, D(q.get('workingQuantity')!), D(q.get('workingPrice')!), ZERO, q.get('workingClientOrderId')!, q.get('workingTimeInForce') ?? 'GTC', id);
      this.check(working);
      legs.push(working);
      const pend = (type: string, cid: string, price: string | null, stop: string | null, tif: string | null) =>
        this.make(symbol, 'SELL', type as OType, ZERO, D(price ?? '0'), D(stop ?? '0'), cid, tif ?? 'GTC', id, 'PENDING_NEW');
      if (kind === 'opoco') {
        legs.push(pend(q.get('pendingBelowType')!, q.get('pendingBelowClientOrderId')!, q.get('pendingBelowPrice'), q.get('pendingBelowStopPrice'), q.get('pendingBelowTimeInForce')));
        legs.push(pend(q.get('pendingAboveType')!, q.get('pendingAboveClientOrderId')!, q.get('pendingAbovePrice'), q.get('pendingAboveStopPrice'), q.get('pendingAboveTimeInForce')));
      } else {
        legs.push(pend(q.get('pendingType')!, q.get('pendingClientOrderId')!, q.get('pendingPrice'), q.get('pendingStopPrice'), q.get('pendingTimeInForce')));
      }
    }
    const list: List = { id, clientId: listClientId, kind: kind === 'oco' ? 'OCO' : 'OTO', symbol, ...(working ? { working: working.orderId } : {}), pending: legs.filter((l) => l !== working).map((l) => l.orderId), status: 'EXECUTING' };
    this.lists.set(id, list);
    for (const l of legs) { this.orders.set(l.orderId, l); this.report(l, 'NEW'); }
    const reports = () => legs.map((l) => this.view(l));
    const body = { orderListId: id, contingencyType: list.kind, listStatusType: 'EXEC_STARTED', listOrderStatus: 'EXECUTING', listClientOrderId: listClientId, transactionTime: this.now, symbol, orders: legs.map((l) => ({ symbol, orderId: l.orderId, clientOrderId: l.clientOrderId })) };
    const before = reports();
    if (working) this.arrive(working);
    // like Binance, the response shows the pending legs as PENDING_NEW even when the working order filled at once
    return { ...body, orderReports: before.map((r, i) => (working && i === 0 ? this.view(working) : r)) };
  }

  private fill(o: Ord, price: Decimal, qty: Decimal, maker: boolean): void {
    if (qty.lte(0)) return;
    const s = this.sym(o.symbol);
    const quote = price.mul(qty);
    const t: Trade = { id: ++this.tradeSeq, orderId: o.orderId, listId: o.listId, symbol: o.symbol, side: o.side, price, qty, commission: ZERO, commissionAsset: '', maker, time: this.now };
    if (o.side === 'BUY') {
      t.commission = qty.mul(FEE);
      t.commissionAsset = s.base;
      this.totals.set(s.quote, this.total(s.quote).minus(quote));
      this.totals.set(s.base, this.total(s.base).plus(qty).minus(t.commission));
    } else {
      t.commission = quote.mul(FEE);
      t.commissionAsset = s.quote;
      this.totals.set(s.base, this.total(s.base).minus(qty));
      this.totals.set(s.quote, this.total(s.quote).plus(quote).minus(t.commission));
    }
    this.trades.push(t);
    o.executedQty = o.executedQty.plus(qty);
    o.cumQuote = o.cumQuote.plus(quote);
    o.status = o.executedQty.gte(o.origQty) ? 'FILLED' : 'PARTIALLY_FILLED';
    o.updateTime = this.now;
    this.report(o, 'TRADE', t);
    const l = this.lists.get(o.listId);
    if (!l || l.status !== 'EXECUTING') return;
    if (l.working === o.orderId) {
      if (o.status === 'FILLED') this.activate(l);
    } else {
      this.endSiblings(o);
      if (o.status === 'FILLED') l.status = 'ALL_DONE';
    }
  }

  /** The working buy filled: its pending legs start, sized from what was received (fee in the base deducted), floored. */
  private activate(l: List): void {
    const w = this.orders.get(l.working!)!;
    const s = this.sym(w.symbol);
    const fee = this.trades.filter((t) => t.orderId === w.orderId).reduce((a, t) => a.plus(t.commission), ZERO);
    const qty = floorToStep(w.executedQty.minus(fee), s.step);
    for (const id of l.pending) {
      const p = this.orders.get(id)!;
      p.origQty = qty;
      p.status = 'NEW';
      p.updateTime = this.now;
      this.report(p, 'NEW');
    }
    if (l.pending.length === 1) l.working = undefined; // OPO: the stop alone; the list ends with it
  }

  /** One leg of an OCO pair acted (filled or triggered): the other leg expires. */
  private endSiblings(o: Ord): void {
    const l = this.lists.get(o.listId);
    if (!l || l.status !== 'EXECUTING') return;
    for (const id of l.pending) {
      const p = this.orders.get(id)!;
      if (p !== o && (this.isOpen(p) || p.status === 'PENDING_NEW')) this.end(p, 'EXPIRED');
    }
  }

  private end(o: Ord, status: 'CANCELED' | 'EXPIRED', origClientId?: string): void {
    o.status = status;
    o.updateTime = this.now;
    this.report(o, status === 'CANCELED' ? 'CANCELED' : 'EXPIRED', undefined, origClientId);
  }

  /** Cancels one order, or its whole list. With `respond`, answers as Binance does (list shape for a list leg). */
  private cancelOrder(o: Ord, respond = false): unknown {
    if (!this.isOpen(o) && o.status !== 'PENDING_NEW') throw new ApiErr(-2011, 'Unknown order sent.');
    const l = this.lists.get(o.listId);
    const legs = l && l.status === 'EXECUTING' ? [l.working, ...l.pending].filter((x): x is number => x !== undefined).map((id) => this.orders.get(id)!) : [o];
    for (const x of legs) if (this.isOpen(x) || x.status === 'PENDING_NEW') this.end(x, 'CANCELED', x.clientOrderId);
    if (l) l.status = 'ALL_DONE';
    if (!respond) return undefined;
    const rep = (x: Ord) => ({ ...this.view(x), origClientOrderId: x.clientOrderId, clientOrderId: `cxl${x.orderId}` });
    if (!l) return rep(o);
    return { orderListId: l.id, contingencyType: l.kind, listStatusType: 'ALL_DONE', listOrderStatus: 'ALL_DONE', listClientOrderId: l.clientId, transactionTime: this.now, symbol: l.symbol,
      orders: legs.map((x) => ({ symbol: x.symbol, orderId: x.orderId, clientOrderId: x.clientOrderId })), orderReports: legs.map(rep) };
  }

  private view(o: Ord): Record<string, unknown> {
    return {
      symbol: o.symbol, orderId: o.orderId, orderListId: o.listId, clientOrderId: o.clientOrderId, price: o.price.toFixed(8), origQty: o.origQty.toFixed(8),
      executedQty: o.executedQty.toFixed(8), cummulativeQuoteQty: o.cumQuote.toFixed(8), status: o.status, timeInForce: o.tif, type: o.type,
      side: o.side, stopPrice: o.stopPrice.toFixed(8), time: o.time, updateTime: o.updateTime, isWorking: o.status !== 'PENDING_NEW' && (o.type !== 'STOP_LOSS_LIMIT' || o.triggered),
    };
  }

  // ---- balances ----

  private total(asset: string): Decimal { return this.totals.get(asset) ?? ZERO; }

  private isOpen(o: Ord): boolean { return OPEN.includes(o.status); }

  private open(symbol: string): Ord[] { return [...this.orders.values()].filter((o) => o.symbol === symbol && this.isOpen(o)); }

  /** Locked = what open orders hold: buys their quote at the limit, sells their base; an OCO pair locks its coins once. */
  private locked(asset: string): Decimal {
    let sum = ZERO;
    const seenList = new Set<number>();
    for (const o of this.orders.values()) {
      if (!this.isOpen(o)) continue;
      const s = this.sym(o.symbol);
      const rest = o.origQty.minus(o.executedQty);
      if (o.side === 'BUY' && asset === s.quote && o.type !== 'MARKET') sum = sum.plus(rest.mul(o.price));
      if (o.side === 'SELL' && asset === s.base) {
        const l = this.lists.get(o.listId);
        if (l && l.pending.length > 1 && l.pending.includes(o.orderId)) {
          if (seenList.has(l.id)) continue;
          seenList.add(l.id);
          const legs = l.pending.map((id) => this.orders.get(id)!).filter((x) => this.isOpen(x));
          sum = sum.plus(legs.reduce((m, x) => { const r = x.origQty.minus(x.executedQty); return r.gt(m) ? r : m; }, ZERO));
        } else sum = sum.plus(rest);
      }
    }
    return sum;
  }
}
