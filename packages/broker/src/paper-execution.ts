import {
  AppError, ZERO, floorToStep,
  type Book, type Clock, type Decimal, type Fill, type Instrument, type InstrumentId, type OrderAck, type OrderIntent,
  type OrderState, type PositionState, type Unsubscribe, type VenueCapabilities, type VenueData, type VenueEvent, type VenueExecution, type VenueId,
} from '@alpha/core';
import type { TradingRepo } from '@alpha/db';
import { bestAsk, bestBid, midPrice, roundPriceForSide, walkBook } from './book.ts';
import { feeFor } from './costs.ts';

/** Where paper gets order books: the simulated venue's VenueData (or anything with the same `book`). */
export type BookSource = Pick<VenueData, 'book'>;
/** Fee rates by venue, liquidity and time: TradingRepo or a stub with the same method. */
export type FeeSource = Pick<TradingRepo, 'feeRate'>;
export type Liquidity = 'maker' | 'taker';

export interface PaperExecutionOptions {
  /** The venue being simulated: fees and instrument ids follow it. */
  venue: VenueId;
  /** That venue's capabilities: paper refuses what the venue would refuse. */
  capabilities: VenueCapabilities;
  instruments?: Instrument[];
  fees: FeeSource;
  clock: Clock;
  /** Fetched for every taker execution; without it only books pushed with onBook() are used. */
  books?: BookSource;
  /** Visible depth (default 20, the depth20 snapshot). */
  depth?: number;
  /** Apply fee_schedule.bnb_discount (default false: fees paid in the settle asset). */
  applyFeeDiscount?: boolean;
}

/** A paper fill carries what the ledger needs for slippage and fee checks. */
export interface PaperFill extends Fill {
  midAtDecision: Decimal;
  notional: Decimal;
  feeRate: Decimal;
}

/** Optional execution extension for venues with capabilities.modifyTrigger. */
export interface ModifiableExecution {
  modify(clientId: string, patch: { triggerPrice?: Decimal; price?: Decimal }): Promise<OrderAck>;
}
export const canModify = (x: unknown): x is ModifiableExecution => typeof (x as Partial<ModifiableExecution>).modify === 'function';

interface Rec {
  intent: OrderIntent;
  state: OrderState;
  workingType: 'mark' | 'last';
  filledNotional: Decimal;
  fills: number;
}
interface Pos {
  qty: Decimal;
  entryPrice: Decimal;
}

const OPEN_STATES = new Set<OrderState['state']>(['working', 'partially_filled']);
const isOpen = (r: Rec): boolean => OPEN_STATES.has(r.state.state);

/**
 * VenueExecution for any venue, simulated on that venue's order book.
 * - market / IOC: walk the visible book, fill at the VWAP of the levels consumed, taker; more than the visible depth → rejected.
 * - limit GTX: rejected if it would cross; otherwise rests and fills as maker at its price when a later book or trade crosses it.
 * - limit GTC: the crossing part fills as taker (walk within the limit), the rest rests.
 * - stop_market: triggers on the mark (onMarkPrice) or last (onTrade) price per workingType, then walks the book as taker.
 */
export class PaperExecution implements VenueExecution, ModifiableExecution {
  readonly venue: VenueId;
  readonly capabilities: VenueCapabilities;
  private readonly instruments = new Map<InstrumentId, Instrument>();
  private readonly orders = new Map<string, Rec>();
  private readonly positionsByInst = new Map<InstrumentId, Pos>();
  private readonly prepared = new Map<InstrumentId, { leverage: number; margin: 'isolated' | 'cross' }>();
  private readonly allFills: PaperFill[] = [];
  private readonly books = new Map<InstrumentId, Book>();
  private readonly lastMark = new Map<InstrumentId, Decimal>();
  private readonly lastTrade = new Map<InstrumentId, Decimal>();
  private readonly listeners = new Set<(e: VenueEvent) => void>();
  private readonly depth: number;
  private seq = 0;

  constructor(private readonly o: PaperExecutionOptions) {
    this.venue = o.venue;
    this.capabilities = o.capabilities;
    this.depth = o.depth ?? 20;
    for (const i of o.instruments ?? []) this.instruments.set(i.id, i);
  }

  /**
   * Restart recovery (paper only): this simulated venue keeps positions and working orders in memory, so a restart
   * starts it empty while the trade store still holds open trades. Before the broker's first sync the desk puts back
   * each open position (signed qty: + long, - short) and each order that was working, as the store last saw them.
   * Without it a close after a restart was rejected (REDUCE_ONLY_NO_POSITION) and a stop never triggered.
   * Emits nothing: the store already has this state.
   */
  restore(state: { positions: Array<{ instrument: InstrumentId; qty: Decimal; entryPrice: Decimal }>; orders: Array<{ intent: OrderIntent; filledQty: Decimal; avgPrice?: Decimal }> }): void {
    const now = this.o.clock.now();
    for (const p of state.positions) {
      if (p.qty.isZero()) continue;
      const cur = this.positionsByInst.get(p.instrument);
      if (cur && !cur.qty.isZero()) throw new AppError('PAPER_RESTORE_CONFLICT', `${p.instrument} already has a position`);
      this.positionsByInst.set(p.instrument, { qty: p.qty, entryPrice: p.entryPrice });
    }
    for (const o of state.orders) {
      if (this.orders.has(o.intent.clientId)) continue;
      const rec = this.newRec(o.intent, now);
      rec.state = {
        ...rec.state, state: o.filledQty.gt(0) ? 'partially_filled' : 'working', filledQty: o.filledQty,
        ...(o.intent.qty ? { qty: o.intent.qty } : {}), ...(o.intent.price ? { price: o.intent.price } : {}),
        ...(o.intent.triggerPrice ? { triggerPrice: o.intent.triggerPrice } : {}), ...(o.avgPrice ? { avgPrice: o.avgPrice } : {}),
      };
      if (o.avgPrice) rec.filledNotional = o.avgPrice.mul(o.filledQty);
      this.orders.set(o.intent.clientId, rec);
    }
  }

  /**
   * Instruments listed (or changed) after startup, from the exchange-info sync: new ones become tradable, a changed
   * status replaces the old row (a halted coin refuses new entries). Other venues' instruments are ignored.
   */
  addInstruments(list: Instrument[]): void {
    for (const i of list) if (i.venue === this.venue) this.instruments.set(i.id, i);
  }

  // ---- VenueExecution ----

  async prepare(i: Instrument, leverage: number, margin: 'isolated' | 'cross'): Promise<void> {
    if (i.venue !== this.venue) throw new AppError('VENUE_MISMATCH', `${i.id} is not on ${this.venue}`);
    if (i.market === 'spot') {
      // spot has no leverage or margin mode (as on the venue): only the instrument is registered
      this.instruments.set(i.id, i);
      return;
    }
    if (!this.capabilities.marginModes.includes(margin)) throw new AppError('MARGIN_MODE_UNSUPPORTED', `${margin} margin not supported`);
    if (!(leverage >= 1 && leverage <= i.maxLeverage)) throw new AppError('LEVERAGE_OUT_OF_RANGE', `leverage ${leverage} outside 1..${i.maxLeverage}`);
    this.instruments.set(i.id, i);
    this.prepared.set(i.id, { leverage, margin });
  }

  async place(intent: OrderIntent): Promise<OrderAck> {
    const existing = this.orders.get(intent.clientId);
    if (existing) return { ...existing.state };
    const now = this.o.clock.now();
    const inst = this.instruments.get(intent.instrument);
    const rec = this.newRec(intent, now);
    // Registered before any await: a concurrent duplicate place returns this same order.
    this.orders.set(intent.clientId, rec);

    const reason = inst ? this.validate(rec, inst, now) : 'UNKNOWN_INSTRUMENT';
    if (reason) return this.finish(rec, 'rejected', reason);
    const i = inst!;
    const it = rec.intent;

    if (it.type === 'stop_market') {
      const ref = rec.workingType === 'mark' ? this.lastMark.get(i.id) : this.lastTrade.get(i.id);
      if (ref && this.stopHit(it, ref)) return this.finish(rec, 'rejected', 'WOULD_IMMEDIATELY_TRIGGER');
      return this.finish(rec, 'working');
    }

    const book = await this.bookFor(i.id);
    if (it.type === 'market' || it.tif === 'IOC') {
      if (!book) return this.finish(rec, 'rejected', 'NO_BOOK');
      const qty = this.executableQty(rec);
      if (qty.lte(0)) return this.finish(rec, 'rejected', 'REDUCE_ONLY_NO_POSITION');
      const w = walkBook(book, it.side, qty, { depth: this.depth, ...(it.type === 'limit' && it.price ? { limit: it.price } : {}) });
      if (!w.complete) return this.finish(rec, 'rejected', 'INSUFFICIENT_DEPTH');
      if (!it.reduceOnly && w.notional.lt(i.minNotional)) return this.finish(rec, 'rejected', 'MIN_NOTIONAL');
      const mid = it.midAtDecision ?? midPrice(book);
      if (!mid) return this.finish(rec, 'rejected', 'NO_BOOK');
      this.applyFill(rec, w.filledQty, w.notional, 'taker', mid);
      return { ...rec.state };
    }

    // resting limit
    const price = it.price!;
    const crosses = book ? this.limitCrosses(it.side, price, book) : false;
    if (it.tif === 'GTX') {
      if (crosses) return this.finish(rec, 'rejected', 'POST_ONLY_WOULD_CROSS');
      return this.finish(rec, 'working');
    }
    // GTC: the crossing part takes liquidity within the limit; the remainder rests.
    this.finish(rec, 'working');
    if (crosses && book) {
      const qty = this.executableQty(rec);
      const w = walkBook(book, it.side, qty, { depth: this.depth, limit: price });
      const mid = it.midAtDecision ?? midPrice(book) ?? price;
      if (w.filledQty.gt(0)) this.applyFill(rec, w.filledQty, w.notional, 'taker', mid);
    }
    return { ...rec.state };
  }

  async cancel(clientId: string): Promise<void> {
    const r = this.orders.get(clientId);
    if (!r) throw new AppError('UNKNOWN_ORDER', `no order ${clientId}`);
    if (isOpen(r)) this.finish(r, 'cancelled');
  }

  /** Change a working stop's trigger (or a resting limit's price) in place; only when the venue can. */
  async modify(clientId: string, patch: { triggerPrice?: Decimal; price?: Decimal }): Promise<OrderAck> {
    if (!this.capabilities.modifyTrigger) throw new AppError('MODIFY_UNSUPPORTED', `${this.venue} cannot modify orders`);
    const r = this.orders.get(clientId);
    if (!r) throw new AppError('UNKNOWN_ORDER', `no order ${clientId}`);
    if (!isOpen(r)) throw new AppError('ORDER_NOT_OPEN', `${clientId} is ${r.state.state}`);
    const inst = this.instruments.get(r.intent.instrument)!;
    if (patch.triggerPrice) {
      const t = roundPriceForSide(r.intent.side, patch.triggerPrice, inst.tickSize);
      const ref = r.workingType === 'mark' ? this.lastMark.get(inst.id) : this.lastTrade.get(inst.id);
      if (ref && this.stopHit({ ...r.intent, triggerPrice: t }, ref)) throw new AppError('WOULD_IMMEDIATELY_TRIGGER', `${clientId} trigger ${t.toFixed()}`);
      r.intent = { ...r.intent, triggerPrice: t };
      r.state = { ...r.state, triggerPrice: t };
    }
    if (patch.price) {
      const p = roundPriceForSide(r.intent.side, patch.price, inst.tickSize);
      r.intent = { ...r.intent, price: p };
      r.state = { ...r.state, price: p };
    }
    r.state = { ...r.state, updatedAt: this.o.clock.now() };
    this.emit({ kind: 'order', order: { ...r.state } });
    return { ...r.state };
  }

  async query(clientId: string): Promise<OrderState | null> {
    const r = this.orders.get(clientId);
    return r ? { ...r.state } : null;
  }

  async positions(): Promise<PositionState[]> {
    const out: PositionState[] = [];
    for (const [id, p] of this.positionsByInst) {
      if (p.qty.isZero()) continue;
      const prep = this.prepared.get(id);
      const ps: PositionState = { instrument: id, qty: p.qty, entryPrice: p.entryPrice, margin: prep?.margin ?? 'isolated' };
      const mark = this.lastMark.get(id);
      if (mark) ps.markPrice = mark;
      if (prep) ps.leverage = prep.leverage;
      out.push(ps);
    }
    return out;
  }

  async openOrders(): Promise<OrderState[]> {
    return [...this.orders.values()].filter(isOpen).map((r) => ({ ...r.state }));
  }

  async fills(since: number, instrument?: InstrumentId): Promise<PaperFill[]> {
    return this.allFills.filter((f) => f.ts >= since && (!instrument || f.instrument === instrument)).map((f) => ({ ...f }));
  }

  userStream(onEvent: (e: VenueEvent) => void): Unsubscribe {
    this.listeners.add(onEvent);
    return () => this.listeners.delete(onEvent);
  }

  // ---- market inputs ----

  /** A new book snapshot: becomes the latest book and fills resting limits it crosses (as maker, at the limit price). */
  onBook(book: Book): void {
    this.books.set(book.instrument, book);
    for (const r of [...this.orders.values()]) {
      if (!isOpen(r) || r.intent.type !== 'limit' || r.intent.instrument !== book.instrument) continue;
      if (this.limitCrosses(r.intent.side, r.intent.price!, book)) this.fillResting(r);
    }
  }

  /** A trade print: fills resting limits it trades through, then triggers stops working on the last price. */
  async onTrade(instrument: InstrumentId, price: Decimal): Promise<void> {
    this.lastTrade.set(instrument, price);
    for (const r of [...this.orders.values()]) {
      if (!isOpen(r) || r.intent.type !== 'limit' || r.intent.instrument !== instrument) continue;
      const through = r.intent.side === 'buy' ? price.lt(r.intent.price!) : price.gt(r.intent.price!);
      if (through) this.fillResting(r);
    }
    await this.triggerStops(instrument, 'last', price);
  }

  /** A mark price update: triggers stops working on the mark price. */
  async onMarkPrice(instrument: InstrumentId, price: Decimal): Promise<void> {
    this.lastMark.set(instrument, price);
    await this.triggerStops(instrument, 'mark', price);
  }

  /** A funding settlement: cash = −signed qty × mark × rate (a long pays a positive rate). Emits a funding event with the rate. */
  /** One settlement. `fundingTime` keys the payment (the store keeps one per trade and time), so a replay whose clock
   *  is already past the settlement must pass it: two settlements stamped with the same clock time would count once. */
  applyFunding(instrument: InstrumentId, rate: Decimal, markPrice: Decimal, fundingTime = this.o.clock.now()): Decimal {
    const p = this.positionsByInst.get(instrument);
    if (!p || p.qty.isZero()) return ZERO;
    const amount = p.qty.mul(markPrice).mul(rate).neg();
    const e: Extract<VenueEvent, { kind: 'funding' }> & { rate: Decimal; markPrice: Decimal } = {
      kind: 'funding', instrument, amount, ts: fundingTime, rate, markPrice,
    };
    this.emit(e);
    return amount;
  }

  /** Latest cached book (from onBook or the last fetch). */
  latestBook(instrument: InstrumentId): Book | undefined {
    return this.books.get(instrument);
  }

  // ---- internals ----

  private newRec(intent: OrderIntent, now: number): Rec {
    this.seq += 1;
    const workingType = intent.workingType ?? (this.capabilities.stopTrigger.includes('mark') ? 'mark' : 'last');
    const state: OrderState = {
      clientId: intent.clientId, venueClientId: intent.clientId, exchangeId: `px-${this.seq}`, instrument: intent.instrument,
      state: 'submitting', side: intent.side, type: intent.type, filledQty: ZERO, isTrigger: intent.type === 'stop_market', updatedAt: now,
    };
    return { intent: { ...intent }, state, workingType, filledNotional: ZERO, fills: 0 };
  }

  /** Validate against the simulated venue and round to the instrument grid. Returns a reject reason or undefined. */
  private validate(r: Rec, i: Instrument, now: number): string | undefined {
    const c = this.capabilities;
    const it = r.intent;
    if (it.clientId.length > c.clientId.maxLen || !new RegExp(c.clientId.pattern).test(it.clientId)) return 'BAD_CLIENT_ID';
    const reducing = it.reduceOnly || it.closePosition;
    if (i.status !== 'trading' && !reducing) return 'INSTRUMENT_NOT_TRADING';
    if (it.type === 'market' && !c.marketOrders) return 'MARKET_ORDERS_UNSUPPORTED';
    if (it.tif === 'GTX' && (it.type !== 'limit' || !c.postOnly)) return it.type !== 'limit' ? 'BAD_TIF' : 'POST_ONLY_UNSUPPORTED';
    if (it.reduceOnly && !c.reduceOnly) return 'REDUCE_ONLY_UNSUPPORTED';
    if (it.closePosition && it.type !== 'stop_market') return 'CLOSE_POSITION_STOP_ONLY';
    if (it.closePosition && !c.closePositionStop) return 'CLOSE_POSITION_UNSUPPORTED';
    if (it.type === 'stop_market') {
      if (!it.triggerPrice || it.triggerPrice.lte(0)) return 'TRIGGER_PRICE_REQUIRED';
      if (!c.stopTrigger.includes(r.workingType)) return 'TRIGGER_TYPE_UNSUPPORTED';
      const t = roundPriceForSide(it.side, it.triggerPrice, i.tickSize);
      if (t.lte(0)) return 'BAD_PRICE';
      it.triggerPrice = t;
      r.state.triggerPrice = t;
    }
    if (it.type === 'limit') {
      if (!it.price || it.price.lte(0)) return 'PRICE_REQUIRED';
      const p = roundPriceForSide(it.side, it.price, i.tickSize);
      if (p.lte(0)) return 'BAD_PRICE';
      it.price = p;
      r.state.price = p;
    }
    if (!it.closePosition) {
      if (!it.qty || it.qty.lte(0)) return 'QTY_REQUIRED';
      const q = floorToStep(it.qty, i.stepSize); // never increases size
      if (q.lte(0)) return 'QTY_BELOW_STEP';
      it.qty = q;
      r.state.qty = q;
      const ref = it.price ?? it.triggerPrice;
      if (!reducing && ref && q.mul(ref).lt(i.minNotional)) return 'MIN_NOTIONAL';
    }
    if (!this.o.fees.feeRate(this.venue, 'taker', now) || !this.o.fees.feeRate(this.venue, 'maker', now)) return 'NO_FEE_SCHEDULE';
    if (it.reduceOnly && !it.closePosition && this.opposingQty(it.instrument, it.side).lte(0)) return 'REDUCE_ONLY_NO_POSITION';
    // spot (WP-34): a sell sells coins held, never borrowed ones (the venue's -2010 "insufficient balance")
    if (this.spotSell(r) && this.opposingQty(it.instrument, it.side).lte(0)) return 'BALANCE_INSUFFICIENT';
    const rests = it.type === 'stop_market' || (it.type === 'limit' && it.tif !== 'IOC');
    if (rests && [...this.orders.values()].filter(isOpen).length >= c.maxOpenOrders) return 'MAX_OPEN_ORDERS';
    return undefined;
  }

  private async bookFor(i: InstrumentId): Promise<Book | undefined> {
    if (this.o.books) {
      const b = await this.o.books.book(i, this.depth);
      this.books.set(i, b);
      return b;
    }
    return this.books.get(i);
  }

  private limitCrosses(side: 'buy' | 'sell', price: Decimal, book: Book): boolean {
    const opp = side === 'buy' ? bestAsk(book) : bestBid(book);
    if (!opp) return false;
    return side === 'buy' ? opp.lte(price) : opp.gte(price);
  }

  private stopHit(it: Pick<OrderIntent, 'side' | 'triggerPrice'>, ref: Decimal): boolean {
    // sell stop protects a long: triggers when price falls to the trigger; buy stop the mirror.
    return it.side === 'sell' ? ref.lte(it.triggerPrice!) : ref.gte(it.triggerPrice!);
  }

  /** Position quantity an order on `side` would reduce (positive), or 0. */
  private opposingQty(i: InstrumentId, side: 'buy' | 'sell'): Decimal {
    const q = this.positionsByInst.get(i)?.qty ?? ZERO;
    if (side === 'sell') return q.gt(0) ? q : ZERO;
    return q.lt(0) ? q.abs() : ZERO;
  }

  /**
   * A sell on a spot instrument. Spot is long only: what it sells is the coins bought, so it is clipped to the
   * holding like a reduce-only order, and it ends when the holding is gone (as the venue ends an OCO's other leg).
   */
  private spotSell(r: Rec): boolean {
    return r.intent.side === 'sell' && this.instruments.get(r.intent.instrument)?.market === 'spot';
  }

  /** Remaining quantity, clipped to the position for reduce-only and closePosition orders (and spot sells). */
  private executableQty(r: Rec): Decimal {
    if (r.intent.closePosition) return this.opposingQty(r.intent.instrument, r.intent.side);
    const remaining = r.intent.qty!.minus(r.state.filledQty);
    if (!r.intent.reduceOnly && !this.spotSell(r)) return remaining;
    const opp = this.opposingQty(r.intent.instrument, r.intent.side);
    return remaining.lt(opp) ? remaining : opp;
  }

  private fillResting(r: Rec): void {
    const qty = this.executableQty(r);
    if (qty.lte(0)) {
      this.finish(r, 'expired', 'POSITION_CLOSED');
      return;
    }
    const price = r.intent.price!;
    // A resting limit gets its own price; its decision mid is the intent's, else the limit itself (zero slippage).
    this.applyFill(r, qty, price.mul(qty), 'maker', r.intent.midAtDecision ?? price);
  }

  private async triggerStops(instrument: InstrumentId, kind: 'mark' | 'last', price: Decimal): Promise<void> {
    const hits = [...this.orders.values()].filter((r) =>
      isOpen(r) && r.intent.type === 'stop_market' && r.intent.instrument === instrument && r.workingType === kind && this.stopHit(r.intent, price));
    for (const r of hits) this.finish(r, 'triggered'); // before any await: never triggers twice
    for (const r of hits) await this.executeTriggered(r);
  }

  /** A triggered stop becomes a market order: walk the book as taker; the decision mid is the book mid at trigger. */
  private async executeTriggered(r: Rec): Promise<void> {
    const qty = this.executableQty(r);
    if (qty.lte(0)) {
      this.finish(r, 'expired', 'NO_POSITION');
      return;
    }
    const book = await this.bookFor(r.intent.instrument);
    const mid = book && midPrice(book);
    if (!book || !mid) {
      this.finish(r, 'expired', 'NO_BOOK');
      return;
    }
    const w = walkBook(book, r.intent.side, qty, { depth: this.depth });
    if (!w.complete) {
      this.finish(r, 'expired', 'INSUFFICIENT_DEPTH');
      return;
    }
    this.applyFill(r, w.filledQty, w.notional, 'taker', mid);
  }

  private applyFill(r: Rec, qty: Decimal, notional: Decimal, liquidity: Liquidity, mid: Decimal): void {
    const now = this.o.clock.now();
    const fr = this.o.fees.feeRate(this.venue, liquidity, now);
    if (!fr) throw new AppError('NO_FEE_SCHEDULE', `no ${liquidity} fee for ${this.venue} at ${now}`);
    const inst = this.instruments.get(r.intent.instrument)!;
    const price = notional.div(qty);
    const fee = feeFor(notional, fr.rate, this.o.applyFeeDiscount ? fr.bnbDiscount : 0);
    r.fills += 1;
    const fill: PaperFill = {
      id: `${r.intent.clientId}-f${r.fills}`, clientId: r.intent.clientId, instrument: inst.id, side: r.intent.side,
      price, qty, fee, feeAsset: inst.market === 'perp' ? inst.settle : inst.quote, isMaker: liquidity === 'maker', ts: now,
      midAtDecision: mid, notional, feeRate: fr.rate,
    };
    this.allFills.push(fill);
    r.filledNotional = r.filledNotional.plus(notional);
    const filledQty = r.state.filledQty.plus(qty);
    const target = r.intent.closePosition ? filledQty : r.intent.qty!;
    const state = filledQty.gte(target) ? 'filled' : 'partially_filled';
    r.state = { ...r.state, state, filledQty, avgPrice: r.filledNotional.div(filledQty), updatedAt: now };
    if (r.intent.closePosition) r.state.qty = filledQty;
    this.updatePosition(inst.id, r.intent.side, qty, notional);
    this.emit({ kind: 'fill', fill: { ...fill } });
    this.emit({ kind: 'order', order: { ...r.state } });
    const p = this.positionsByInst.get(inst.id)!;
    this.emit({ kind: 'position', position: { instrument: inst.id, qty: p.qty, entryPrice: p.entryPrice, margin: this.prepared.get(inst.id)?.margin ?? 'isolated' } });
    if (p.qty.isZero()) {
      // Flat: reduce-only and closePosition orders have nothing left to reduce.
      for (const o of this.orders.values()) {
        if (o !== r && isOpen(o) && o.intent.instrument === inst.id && (o.intent.reduceOnly || o.intent.closePosition || this.spotSell(o))) this.finish(o, 'expired', 'POSITION_CLOSED');
      }
      if (isOpen(r)) this.finish(r, 'expired', 'POSITION_CLOSED');
    }
  }

  private updatePosition(i: InstrumentId, side: 'buy' | 'sell', qty: Decimal, notional: Decimal): void {
    const p = this.positionsByInst.get(i) ?? { qty: ZERO, entryPrice: ZERO };
    const signed = side === 'buy' ? qty : qty.neg();
    const next = p.qty.plus(signed);
    let entry: Decimal;
    if (p.qty.isZero() || p.qty.gt(0) === signed.gt(0)) {
      entry = p.qty.abs().mul(p.entryPrice).plus(notional).div(next.abs()); // adding
    } else if (next.isZero()) {
      entry = ZERO;
    } else if (next.gt(0) === p.qty.gt(0)) {
      entry = p.entryPrice; // reducing keeps the entry
    } else {
      entry = notional.div(qty); // flipped: the remainder opened at this fill's price
    }
    this.positionsByInst.set(i, { qty: next, entryPrice: entry });
  }

  private finish(r: Rec, state: OrderState['state'], reason?: string): OrderAck {
    r.state = { ...r.state, state, updatedAt: this.o.clock.now() };
    if (reason) r.state.reason = reason;
    this.emit({ kind: 'order', order: { ...r.state } });
    return { ...r.state };
  }

  private emit(e: VenueEvent): void {
    for (const l of this.listeners) {
      try {
        l(e);
      } catch {
        // a listener error never breaks the simulated venue
      }
    }
  }
}

/** Round a quantity down to the instrument step (never increases size). */
export const floorQty = (qty: Decimal, i: Pick<Instrument, 'stepSize'>): Decimal => floorToStep(qty, i.stepSize);
