import { createHmac } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { D, type Clock, type Decimal } from '@alpha/core';
import type { FetchFn } from '../src/index.ts';
import type { WsLike } from '../src/user-stream.ts';

/**
 * A fake Binance USDT-M exchange that follows the documented API (S2 facts, 6 Dec 2026): signed REST with HMAC and
 * recvWindow, regular orders on /fapi/v1/order, stops only through /fapi/v1/algoOrder (-4120 on the old endpoint),
 * GTX rejected with -5022 and never recorded, one-way net positions, userTrades per symbol in 7-day windows, and
 * the user-data stream (ORDER_TRADE_UPDATE, ALGO_UPDATE, ACCOUNT_UPDATE) on /private/ws/<listenKey>.
 *
 * Prices: one mark per symbol, used as last price, bid and ask. Market orders fill at the mark (taker); resting
 * limits fill when the mark reaches them (maker); stops trigger on the mark and place a MARKET order with a
 * venue-made client id (which client id Binance gives it is not documented), linked by `actualOrderId` / `ai`.
 */

type Side = 'BUY' | 'SELL';
interface Ord {
  orderId: number; clientOrderId: string; symbol: string; side: Side; type: 'LIMIT' | 'MARKET'; status: string; tif: string;
  origQty: Decimal; executedQty: Decimal; cumQuote: Decimal; price: Decimal; reduceOnly: boolean; time: number; updateTime: number;
}
interface Algo {
  algoId: number; clientAlgoId: string; symbol: string; side: Side; orderType: 'STOP_MARKET'; algoStatus: string;
  quantity: Decimal | null; triggerPrice: Decimal; closePosition: boolean; reduceOnly: boolean; workingType: string;
  createTime: number; updateTime: number; actualOrderId: string; rm: string;
}
interface Trade { id: number; orderId: number; symbol: string; side: Side; price: Decimal; qty: Decimal; commission: Decimal; maker: boolean; time: number }
interface Pos { qty: Decimal; entry: Decimal; margin: 'ISOLATED' | 'CROSSED'; leverage: number }
export interface Fault { method?: string; path: string; when: 'before' | 'after'; kind?: 'network' | '503'; match?: (q: URLSearchParams) => boolean }

const ZERO = D(0);
const FEE = { maker: D('0.0002'), taker: D('0.0005') };
const ID = /^[.A-Z:/a-z0-9_-]{1,36}$/;

class ApiErr extends Error {
  constructor(readonly code: number, msg: string, readonly status = 400) { super(msg); }
}

export class FakeWs extends EventEmitter implements WsLike {
  closed = false;
  constructor(readonly url: string, private readonly onClose: (w: FakeWs) => void) { super(); }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose(this);
    setImmediate(() => this.emit('close', 1000, Buffer.from('')));
  }
  terminate(): void { this.close(); }
  push(m: unknown): void { if (!this.closed) this.emit('message', Buffer.from(JSON.stringify(m))); }
}

export class FakeUsdm {
  readonly apiKey = 'fake-api-key';
  readonly secret = 'fake-api-secret';
  hedgeMode = false;
  multiAssets = false;
  /** server clock = clock.now() + skew */
  skewMs = 0;
  readonly marks = new Map<string, Decimal>();
  readonly calls: Array<{ method: string; path: string; q: URLSearchParams }> = [];
  readonly faults: Fault[] = [];
  readonly sockets: FakeWs[] = [];
  readonly listenKeys = new Set<string>();
  readonly minNotional = D('5');
  private readonly orders = new Map<number, Ord>();
  private readonly algos = new Map<number, Algo>();
  private readonly trades: Trade[] = [];
  /** the account's income history (FUNDING_FEE rows), what `/fapi/v1/income` answers */
  readonly income: Array<{ symbol: string; incomeType: string; income: string; asset: string; info: string; time: number; tranId: number; tradeId: string }> = [];
  readonly positions = new Map<string, Pos>();
  private readonly config = new Map<string, { margin: 'ISOLATED' | 'CROSSED'; leverage: number }>();
  private seq = 1000;

  constructor(private readonly clock: Clock) {}

  get now(): number { return this.clock.now() + this.skewMs; }

  // ---- test controls ----

  /** Moves the mark: triggers stops, then fills resting limits that the price reached. */
  setMark(symbol: string, price: string | Decimal): void {
    const px = D(price);
    this.marks.set(symbol, px);
    for (const a of [...this.algos.values()]) {
      if (a.symbol !== symbol || a.algoStatus !== 'NEW') continue;
      const hit = a.side === 'SELL' ? px.lte(a.triggerPrice) : px.gte(a.triggerPrice);
      if (hit) this.trigger(a, px);
    }
    for (const o of [...this.orders.values()]) {
      if (o.symbol !== symbol || o.type !== 'LIMIT' || !['NEW', 'PARTIALLY_FILLED'].includes(o.status)) continue;
      if (o.side === 'BUY' ? px.lte(o.price) : px.gte(o.price)) this.fillOrder(o, o.price, o.origQty.minus(o.executedQty), true);
    }
  }

  /** A position opened outside the desk (the app, another bot). */
  externalPosition(symbol: string, qty: string, entry: string): void {
    this.positions.set(symbol, { qty: D(qty), entry: D(entry), margin: 'ISOLATED', leverage: 2 });
    this.pushAccount(symbol, 'ORDER');
  }

  /** Charges funding on every open position: amount = −qty × mark × rate (a long pays a positive rate). */
  funding(symbol: string, rate: string): Decimal {
    const p = this.positions.get(symbol);
    if (!p) return ZERO;
    const amount = p.qty.times(this.marks.get(symbol) ?? p.entry).times(D(rate)).neg();
    // booked on the account whether or not a user-data socket is open (a stream gap loses the event, not the payment)
    this.income.push({ symbol, incomeType: 'FUNDING_FEE', income: amount.toFixed(), asset: 'USDT', info: 'FUNDING_FEE', time: this.now, tranId: ++this.seq, tradeId: '' });
    this.pushAll({ e: 'ACCOUNT_UPDATE', E: this.now, T: this.now, a: { m: 'FUNDING_FEE', S: symbol, B: [{ a: 'USDT', wb: '1000', cw: '1000', bc: amount.toFixed() }], P: [] } });
    return amount;
  }

  /** Cancels an order from outside (the app). */
  cancelOutside(clientId: string): void {
    const a = [...this.algos.values()].find((x) => x.clientAlgoId === clientId && x.algoStatus === 'NEW');
    if (a) { a.algoStatus = 'CANCELED'; a.updateTime = this.now; this.pushAlgo(a); return; }
    const o = [...this.orders.values()].find((x) => x.clientOrderId === clientId && ['NEW', 'PARTIALLY_FILLED'].includes(x.status));
    if (o) { o.status = 'CANCELED'; o.updateTime = this.now; this.pushOrder(o, 'CANCELED'); }
  }

  /** Drops every user-data socket (network loss). */
  dropSockets(): void { for (const s of [...this.sockets]) s.close(); }
  expireListenKeys(): void { for (const s of this.sockets) s.push({ e: 'listenKeyExpired', E: this.now, listenKey: 'x' }); this.listenKeys.clear(); }

  openAlgoCount(): number { return [...this.algos.values()].filter((a) => a.algoStatus === 'NEW').length; }
  position(symbol: string): Decimal { return this.positions.get(symbol)?.qty ?? ZERO; }
  orderByClient(clientId: string): Ord | undefined { return [...this.orders.values()].find((o) => o.clientOrderId === clientId); }
  algoByClient(clientId: string): Algo | undefined { return [...this.algos.values()].reverse().find((a) => a.clientAlgoId === clientId); }

  wsFactory = (url: string): FakeWs => {
    const ws = new FakeWs(url, (w) => { const i = this.sockets.indexOf(w); if (i >= 0) this.sockets.splice(i, 1); });
    const m = /\/private\/ws\/([^/?]+)$/.exec(url);
    setImmediate(() => {
      if (!m || !this.listenKeys.has(m[1]!)) { ws.close(); return; }
      this.sockets.push(ws);
      ws.emit('open');
    });
    return ws;
  };

  // ---- REST ----

  fetch: FetchFn = async (url, init) => {
    const u = new URL(url);
    const method = init?.method ?? 'GET';
    const q = u.searchParams;
    this.calls.push({ method, path: u.pathname, q });
    const fault = this.faults.findIndex((f) => f.path === u.pathname && (!f.method || f.method === method) && (!f.match || f.match(q)));
    const f = fault >= 0 ? this.faults.splice(fault, 1)[0] : undefined;
    if (f?.when === 'before') throw new TypeError('fetch failed');
    let res: Response;
    try {
      res = this.json(this.route(method, u.pathname, q, new Headers(init?.headers)));
    } catch (e) {
      if (!(e instanceof ApiErr)) throw e;
      res = this.json({ code: e.code, msg: e.message }, e.status);
    }
    if (f?.when === 'after') {
      if (f.kind === '503') return this.json({ code: -1000, msg: 'Unknown error, please check your request or try again later.' }, 503);
      throw new TypeError('fetch failed');
    }
    return res;
  };

  private json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-mbx-used-weight-1m': '1' } });
  }

  private auth(q: URLSearchParams, h: Headers, signed: boolean): void {
    if (h.get('X-MBX-APIKEY') !== this.apiKey) throw new ApiErr(-2015, 'Invalid API-key, IP, or permissions for action.', 401);
    if (!signed) return;
    const raw = q.toString();
    const sig = q.get('signature');
    const payload = raw.slice(0, raw.lastIndexOf('&signature='));
    if (!sig || !raw.endsWith(`signature=${sig}`) || createHmac('sha256', this.secret).update(payload).digest('hex') !== sig) throw new ApiErr(-1022, 'Signature for this request is not valid.');
    const ts = Number(q.get('timestamp'));
    const rw = Number(q.get('recvWindow') ?? 5000);
    if (!(ts < this.now + 1000 && this.now - ts <= rw)) throw new ApiErr(-1021, 'Timestamp for this request is outside of the recvWindow.');
  }

  private route(method: string, path: string, q: URLSearchParams, h: Headers): unknown {
    const key = `${method} ${path}`;
    if (key === 'GET /fapi/v1/time') return { serverTime: this.now };
    if (path === '/fapi/v1/listenKey') {
      this.auth(q, h, false);
      if (method === 'POST') { const k = this.listenKeys.values().next().value ?? `lk${++this.seq}`; this.listenKeys.add(k); return { listenKey: k }; }
      const k = q.get('listenKey') ?? '';
      if (!this.listenKeys.has(k)) throw new ApiErr(-1125, 'This listenKey does not exist.');
      if (method === 'DELETE') this.listenKeys.delete(k);
      return { listenKey: k };
    }
    this.auth(q, h, true);
    const symbol = q.get('symbol') ?? '';
    switch (key) {
      case 'GET /fapi/v1/positionSide/dual': return { dualSidePosition: this.hedgeMode };
      case 'GET /fapi/v1/multiAssetsMargin': return { multiAssetsMargin: this.multiAssets };
      case 'POST /fapi/v1/marginType': {
        const c = this.cfg(symbol);
        const want = q.get('marginType') as 'ISOLATED' | 'CROSSED';
        if (c.margin === want) throw new ApiErr(-4046, 'No need to change margin type.');
        c.margin = want;
        return { code: 200, msg: 'success' };
      }
      case 'POST /fapi/v1/leverage': this.cfg(symbol).leverage = Number(q.get('leverage')); return { leverage: Number(q.get('leverage')), maxNotionalValue: '1000000', symbol };
      case 'POST /fapi/v1/order': return this.newOrder(q);
      case 'GET /fapi/v1/order': return this.view(this.findOrder(q));
      case 'DELETE /fapi/v1/order': {
        const o = this.findOrder(q, -2011, 'Unknown order sent.');
        if (!['NEW', 'PARTIALLY_FILLED'].includes(o.status)) throw new ApiErr(-2011, 'Unknown order sent.');
        o.status = 'CANCELED';
        o.updateTime = this.now;
        this.pushOrder(o, 'CANCELED');
        return this.view(o);
      }
      case 'GET /fapi/v1/openOrders': return [...this.orders.values()].filter((o) => ['NEW', 'PARTIALLY_FILLED'].includes(o.status) && (!symbol || o.symbol === symbol)).map((o) => this.view(o));
      case 'POST /fapi/v1/algoOrder': return this.newAlgo(q);
      case 'GET /fapi/v1/algoOrder': return this.algoView(this.findAlgo(q, -2013, 'Order does not exist.'), true);
      case 'DELETE /fapi/v1/algoOrder': {
        const a = this.findAlgo(q, -2011, 'Unknown order sent.');
        if (a.algoStatus !== 'NEW') throw new ApiErr(-2011, 'Unknown order sent.');
        a.algoStatus = 'CANCELED';
        a.updateTime = this.now;
        this.pushAlgo(a);
        return { algoId: a.algoId, clientAlgoId: a.clientAlgoId, code: '200', msg: 'success' };
      }
      case 'GET /fapi/v1/openAlgoOrders': return [...this.algos.values()].filter((a) => a.algoStatus === 'NEW' && (!symbol || a.symbol === symbol)).map((a) => this.algoView(a));
      case 'GET /fapi/v1/allAlgoOrders': {
        if (!symbol) throw new ApiErr(-1102, "Mandatory parameter 'symbol' was not sent.");
        const [s, e] = this.window(q);
        return [...this.algos.values()].filter((a) => a.symbol === symbol && a.createTime >= s && a.createTime <= e).map((a) => this.algoView(a));
      }
      case 'GET /fapi/v1/userTrades': {
        if (!symbol) throw new ApiErr(-1102, "Mandatory parameter 'symbol' was not sent.");
        const [s, e] = this.window(q);
        const limit = Math.min(Number(q.get('limit') ?? 500), 1000);
        return this.trades.filter((t) => t.symbol === symbol && t.time >= s && t.time <= e).slice(0, limit).map((t) => ({
          id: t.id, orderId: t.orderId, symbol: t.symbol, side: t.side, price: t.price.toFixed(), qty: t.qty.toFixed(), quoteQty: t.price.times(t.qty).toFixed(),
          commission: t.commission.toFixed(), commissionAsset: 'USDT', maker: t.maker, buyer: t.side === 'BUY', positionSide: 'BOTH', realizedPnl: '0', time: t.time,
        }));
      }
      case 'GET /fapi/v1/income': {
        // no window cap on the docs page; 7 days back when neither time is sent; ascending by time
        const e = Number(q.get('endTime') ?? this.now);
        const s = Number(q.get('startTime') ?? e - 7 * 86_400_000);
        const type = q.get('incomeType');
        const limit = Math.min(Number(q.get('limit') ?? 100), 1000);
        return this.income.filter((r) => (!symbol || r.symbol === symbol) && (!type || r.incomeType === type) && r.time >= s && r.time <= e).slice(0, limit);
      }
      case 'GET /fapi/v3/positionRisk': {
        const syms = new Set([...this.positions.keys(), ...[...this.orders.values()].filter((o) => o.status === 'NEW').map((o) => o.symbol)]);
        return [...syms].filter((s) => !symbol || s === symbol).map((s) => {
          const p = this.positions.get(s);
          return {
            symbol: s, positionSide: 'BOTH', positionAmt: (p?.qty ?? ZERO).toFixed(), entryPrice: (p?.entry ?? ZERO).toFixed(), markPrice: (this.marks.get(s) ?? ZERO).toFixed(),
            liquidationPrice: '0', isolatedWallet: p && p.margin === 'ISOLATED' ? '10' : '0', notional: '0', updateTime: this.now,
          };
        });
      }
      default: throw new ApiErr(-1000, `fake has no ${key}`, 404);
    }
  }

  private window(q: URLSearchParams): [number, number] {
    const e = Number(q.get('endTime') ?? this.now);
    const s = Number(q.get('startTime') ?? e - 7 * 86_400_000);
    if (e - s > 7 * 86_400_000) throw new ApiErr(-4166, 'Search window is restricted to recent 7 days only.');
    return [s, e];
  }

  private cfg(symbol: string) {
    let c = this.config.get(symbol);
    if (!c) this.config.set(symbol, (c = { margin: 'CROSSED', leverage: 20 }));
    return c;
  }

  private findOrder(q: URLSearchParams, code = -2013, msg = 'Order does not exist.'): Ord {
    const cid = q.get('origClientOrderId');
    const oid = q.get('orderId');
    const o = cid ? [...this.orders.values()].reverse().find((x) => x.clientOrderId === cid && x.symbol === q.get('symbol')) : this.orders.get(Number(oid));
    if (!o || o.symbol !== q.get('symbol')) throw new ApiErr(code, msg);
    return o;
  }

  private findAlgo(q: URLSearchParams, code: number, msg: string): Algo {
    const cid = q.get('clientAlgoId');
    const a = cid ? this.algoByClient(cid) : this.algos.get(Number(q.get('algoId')));
    if (!a) throw new ApiErr(code, msg);
    return a;
  }

  private newOrder(q: URLSearchParams): unknown {
    const symbol = q.get('symbol')!;
    const type = q.get('type')!;
    if (['STOP_MARKET', 'TAKE_PROFIT_MARKET', 'STOP', 'TAKE_PROFIT', 'TRAILING_STOP_MARKET'].includes(type)) throw new ApiErr(-4120, 'Order type not supported for this endpoint. Please use the Algo Order API endpoints instead.');
    const cid = q.get('newClientOrderId') ?? `web_${++this.seq}`;
    if (!ID.test(cid)) throw new ApiErr(-4015, 'Client order id is not valid.');
    if ([...this.orders.values()].some((o) => o.clientOrderId === cid && ['NEW', 'PARTIALLY_FILLED'].includes(o.status))) throw new ApiErr(-4116, 'ClientOrderId is duplicated.');
    const side = q.get('side') as Side;
    const mark = this.marks.get(symbol);
    if (!mark) throw new ApiErr(-1121, 'Invalid symbol.');
    let qty = D(q.get('quantity') ?? '0');
    const reduceOnly = q.get('reduceOnly') === 'true';
    if (reduceOnly) {
      const pos = this.position(symbol);
      const closing = side === 'SELL' ? pos.gt(0) : pos.lt(0);
      if (!closing) throw new ApiErr(-2022, 'ReduceOnly Order is rejected.');
      qty = Decimal_min(qty, pos.abs());
    }
    const price = type === 'LIMIT' ? D(q.get('price')!) : mark;
    if (!reduceOnly && qty.times(price).lt(this.minNotional)) throw new ApiErr(-4164, `Order's notional must be no smaller than ${this.minNotional.toFixed()} (unless you choose reduce only).`);
    const tif = q.get('timeInForce') ?? 'GTC';
    const crosses = type === 'MARKET' || (side === 'BUY' ? price.gte(mark) : price.lte(mark));
    if (type === 'LIMIT' && tif === 'GTX' && crosses) throw new ApiErr(-5022, 'Due to the order could not be executed as maker, the Post Only order will be rejected.');
    const o: Ord = {
      orderId: ++this.seq, clientOrderId: cid, symbol, side, type: type as 'LIMIT' | 'MARKET', status: 'NEW', tif, origQty: qty, executedQty: ZERO, cumQuote: ZERO,
      price: type === 'LIMIT' ? price : ZERO, reduceOnly, time: this.now, updateTime: this.now,
    };
    this.orders.set(o.orderId, o);
    this.pushOrder(o, 'NEW');
    if (crosses) this.fillOrder(o, type === 'LIMIT' ? Decimal_min(price, mark, side) : mark, qty, false);
    else if (tif === 'IOC') { o.status = 'EXPIRED'; this.pushOrder(o, 'EXPIRED'); }
    // since the CM-UM merge (2026-06-30) the placement ack carries no avgPrice / cumQuote
    const { avgPrice: _a, cumQuote: _c, ...ack } = this.view(o) as Record<string, unknown>;
    return ack;
  }

  private newAlgo(q: URLSearchParams): unknown {
    if (q.get('algoType') !== 'CONDITIONAL') throw new ApiErr(-1116, 'Invalid algoType.');
    const cid = q.get('clientAlgoId') ?? `algo_${++this.seq}`;
    if (!ID.test(cid)) throw new ApiErr(-4015, 'Client order id is not valid.');
    if ([...this.algos.values()].some((a) => a.clientAlgoId === cid && a.algoStatus === 'NEW')) throw new ApiErr(-4116, 'ClientOrderId is duplicated.');
    const closePosition = q.get('closePosition') === 'true';
    if (closePosition && (q.has('quantity') || q.has('reduceOnly'))) throw new ApiErr(-1106, "Parameter 'quantity' sent when not required.");
    if (this.openAlgoCount() >= 200) throw new ApiErr(-4045, 'Reach max stop order limit.');
    const symbol = q.get('symbol')!;
    const side = q.get('side') as Side;
    const trigger = D(q.get('triggerPrice')!);
    if (closePosition && [...this.algos.values()].some((a) => a.symbol === symbol && a.side === side && a.closePosition && a.algoStatus === 'NEW')) {
      throw new ApiErr(-4130, 'An open stop or take profit order with GTE and closePosition in the direction is existing.');
    }
    const mark = this.marks.get(symbol);
    if (mark && (side === 'SELL' ? mark.lte(trigger) : mark.gte(trigger))) throw new ApiErr(-2021, 'Order would immediately trigger.');
    const a: Algo = {
      algoId: ++this.seq, clientAlgoId: cid, symbol, side, orderType: 'STOP_MARKET', algoStatus: 'NEW', quantity: q.has('quantity') ? D(q.get('quantity')!) : null,
      triggerPrice: trigger, closePosition, reduceOnly: q.get('reduceOnly') === 'true', workingType: q.get('workingType') ?? 'CONTRACT_PRICE',
      createTime: this.now, updateTime: this.now, actualOrderId: '', rm: '',
    };
    this.algos.set(a.algoId, a);
    this.pushAlgo(a);
    return this.algoView(a);
  }

  private trigger(a: Algo, mark: Decimal): void {
    a.algoStatus = 'TRIGGERING';
    this.pushAlgo(a);
    const pos = this.position(a.symbol);
    const closing = a.side === 'SELL' ? pos.gt(0) : pos.lt(0);
    const qty = a.closePosition ? (closing ? pos.abs() : ZERO) : Decimal_min(a.quantity ?? ZERO, closing ? pos.abs() : ZERO);
    if (qty.isZero()) { a.algoStatus = 'EXPIRED'; a.rm = 'no position'; a.updateTime = this.now; this.pushAlgo(a); return; }
    const o: Ord = {
      orderId: ++this.seq, clientOrderId: `x-${a.algoId}`, symbol: a.symbol, side: a.side, type: 'MARKET', status: 'NEW', tif: 'GTC', origQty: qty, executedQty: ZERO,
      cumQuote: ZERO, price: ZERO, reduceOnly: true, time: this.now, updateTime: this.now,
    };
    this.orders.set(o.orderId, o);
    a.actualOrderId = String(o.orderId);
    a.algoStatus = 'TRIGGERED';
    a.updateTime = this.now;
    this.pushAlgo(a);
    this.pushOrder(o, 'NEW');
    this.fillOrder(o, mark, qty, false);
    a.algoStatus = 'FINISHED';
    a.updateTime = this.now;
    this.pushAlgo(a);
  }

  private fillOrder(o: Ord, price: Decimal, qty: Decimal, maker: boolean): void {
    if (qty.lte(0)) return;
    const fee = price.times(qty).times(maker ? FEE.maker : FEE.taker);
    const t: Trade = { id: ++this.seq, orderId: o.orderId, symbol: o.symbol, side: o.side, price, qty, commission: fee, maker, time: this.now };
    this.trades.push(t);
    o.executedQty = o.executedQty.plus(qty);
    o.cumQuote = o.cumQuote.plus(price.times(qty));
    o.status = o.executedQty.gte(o.origQty) ? 'FILLED' : 'PARTIALLY_FILLED';
    o.updateTime = this.now;
    this.applyPosition(o.symbol, o.side === 'BUY' ? qty : qty.neg(), price);
    this.pushOrder(o, 'TRADE', t);
    this.pushAccount(o.symbol, 'ORDER');
  }

  private applyPosition(symbol: string, delta: Decimal, price: Decimal): void {
    const p = this.positions.get(symbol);
    const old = p?.qty ?? ZERO;
    const next = old.plus(delta);
    if (next.isZero()) { this.positions.delete(symbol); return; }
    const c = this.cfg(symbol);
    let entry = p?.entry ?? price;
    if (old.isZero() || old.isNegative() !== next.isNegative()) entry = price;
    else if (old.abs().lt(next.abs())) entry = old.times(entry).plus(delta.times(price)).div(next);
    this.positions.set(symbol, { qty: next, entry, margin: c.margin, leverage: c.leverage });
  }

  private view(o: Ord): unknown {
    return {
      orderId: o.orderId, clientOrderId: o.clientOrderId, symbol: o.symbol, side: o.side, positionSide: 'BOTH', type: o.type, origType: o.type, status: o.status,
      origQty: o.origQty.toFixed(), executedQty: o.executedQty.toFixed(), cumQuote: o.cumQuote.toFixed(),
      avgPrice: o.executedQty.gt(0) ? o.cumQuote.div(o.executedQty).toFixed() : '0', price: o.price.toFixed(), stopPrice: '0',
      timeInForce: o.tif, reduceOnly: o.reduceOnly, closePosition: false, time: o.time, updateTime: o.updateTime, workingType: 'CONTRACT_PRICE',
    };
  }

  private algoView(a: Algo, one = false): unknown {
    const child = a.actualOrderId ? this.orders.get(Number(a.actualOrderId)) : undefined;
    return {
      algoId: a.algoId, clientAlgoId: a.clientAlgoId, algoType: 'CONDITIONAL', orderType: a.orderType, symbol: a.symbol, side: a.side, positionSide: 'BOTH',
      timeInForce: 'GTC', quantity: (a.quantity ?? ZERO).toFixed(), algoStatus: a.algoStatus, triggerPrice: a.triggerPrice.toFixed(), price: '0',
      workingType: a.workingType, closePosition: a.closePosition, priceProtect: true, reduceOnly: a.reduceOnly, createTime: a.createTime, updateTime: a.updateTime,
      triggerTime: 0, actualOrderId: a.actualOrderId, actualPrice: child && child.executedQty.gt(0) ? child.cumQuote.div(child.executedQty).toFixed() : '0',
      ...(one ? { actualType: 'MARKET', actualQty: (child?.executedQty ?? ZERO).toFixed() } : {}),
    };
  }

  // ---- user data ----

  private pushAll(m: unknown): void { for (const s of this.sockets) s.push(m); }

  private pushOrder(o: Ord, x: string, t?: Trade): void {
    this.pushAll({ e: 'ORDER_TRADE_UPDATE', E: this.now, T: this.now, o: {
      s: o.symbol, c: o.clientOrderId, S: o.side, o: o.type, f: o.tif, q: o.origQty.toFixed(), p: o.price.toFixed(),
      ap: o.executedQty.gt(0) ? o.cumQuote.div(o.executedQty).toFixed() : '0', sp: '0', x, X: o.status, i: o.orderId,
      l: t ? t.qty.toFixed() : '0', z: o.executedQty.toFixed(), L: t ? t.price.toFixed() : '0', N: 'USDT', n: t ? t.commission.toFixed() : '0',
      T: this.now, t: t?.id ?? 0, m: t?.maker ?? false, R: o.reduceOnly, wt: 'CONTRACT_PRICE', ot: o.type, ps: 'BOTH', cp: false, rp: '0',
    } });
  }

  private pushAlgo(a: Algo): void {
    const child = a.actualOrderId ? this.orders.get(Number(a.actualOrderId)) : undefined;
    this.pushAll({ e: 'ALGO_UPDATE', E: this.now, T: this.now, o: {
      caid: a.clientAlgoId, aid: a.algoId, at: 'CONDITIONAL', o: a.orderType, s: a.symbol, S: a.side, ps: 'BOTH', f: 'GTC', q: (a.quantity ?? ZERO).toFixed(),
      X: a.algoStatus, ai: a.actualOrderId, ap: child && child.executedQty.gt(0) ? child.cumQuote.div(child.executedQty).toFixed() : '0',
      aq: (child?.executedQty ?? ZERO).toFixed(), act: 'MARKET', tp: a.triggerPrice.toFixed(), p: '0', V: 'NONE', wt: a.workingType, pm: 'NONE',
      cp: a.closePosition, pP: true, R: a.reduceOnly, tt: 0, gtd: 0, rm: a.rm,
    } });
  }

  private pushAccount(symbol: string, m: string): void {
    const p = this.positions.get(symbol);
    this.pushAll({ e: 'ACCOUNT_UPDATE', E: this.now, T: this.now, a: { m, B: [], P: [{
      s: symbol, pa: (p?.qty ?? ZERO).toFixed(), ep: (p?.entry ?? ZERO).toFixed(), cr: '0', up: '0', mt: (p?.margin ?? 'ISOLATED') === 'ISOLATED' ? 'isolated' : 'cross', iw: '0', ps: 'BOTH',
    }] } });
  }
}

/** min of decimals; with a side, the fill price of a crossing limit: the better of limit and mark for the taker */
function Decimal_min(a: Decimal, b: Decimal, side?: Side): Decimal {
  if (side === 'SELL') return a.gt(b) ? a : b;
  return a.lt(b) ? a : b;
}
