import {
  AppError, D, ZERO, floorToStep, instrumentId, newId,
  type Clock, type Decimal, type Fill, type Instrument, type InstrumentId, type OrderIntent, type OrderRole, type OrderState, type PositionState,
  type Side, type VenueEvent, type VenueExecution, type VenueId,
} from '@alpha/core';
import { roundPriceForSide } from './book.ts';
import { tradeResult, type CostFill, type TradeResult } from './costs.ts';
import { canModify } from './paper-execution.ts';
import { BrokerStore, TERMINAL_ORDER_STATES, type ExitReason, type FillRow, type OrderRow, type TradeRow, type TradeState } from './store.ts';

/** The R0 plan card the broker accepts (a subset of PlanCard). Prices and sizes are Decimal. */
export interface PlanCardInput {
  symbol: string; // venue symbol, or the full instrument id
  venue: VenueId;
  side: Side;
  entryPrice: Decimal;
  stopPrice: Decimal;
  targetPrices: Decimal[]; // at most two (roles tp1, tp2)
  qty: Decimal;
  riskAmount: Decimal;
  entryType: 'limit' | 'market';
  midAtDecision: Decimal;
  leverage?: number;
  margin?: 'isolated' | 'cross';
  cardId?: string;
  familyVersionId?: string;
}

/** What ensureProtected did: nothing needed, a stop re-created, a close (re)sent, or the trade is flat. */
export type EnsureResult = 'ok' | 'stop_placed' | 'closing' | 'flat';

export interface TradeBrokerOptions {
  mode: 'paper' | 'live';
  execution: VenueExecution;
  store: BrokerStore;
  clock: Clock;
  instruments: Instrument[];
  /** Waits `ms` on the injected clock. Default: a real timer. Tests pass one that advances a ManualClock. */
  sleep?: (ms: number) => Promise<void>;
  /** The stop must be confirmed working within this window, else emergency close (default 3000). */
  stopConfirmMs?: number;
  pollMs?: number; // default 250
  /** An order call that throws is UNKNOWN: query every `unknownPollMs` for `unknownWindowMs` (defaults 1000 / 10000). */
  unknownPollMs?: number;
  unknownWindowMs?: number;
  /** Venues without market orders: IOC limits at a protective price from this reference (e.g. mark). */
  referencePrice?: (i: InstrumentId) => Promise<Decimal>;
  entryProtectionPct?: number; // default 0.5 (risk_config.maxEntrySlippagePct)
  exitProtectionPct?: number; // default 2
  onAlert?: (code: string, detail: Record<string, unknown>) => void;
}

const realSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const isTerminal = (s: OrderRow['state'] | OrderState['state']): boolean => TERMINAL_ORDER_STATES.includes(s);
const STOP_OK = new Set<OrderState['state']>(['working', 'triggered', 'partially_filled', 'filled']);
const STOP_DEAD = new Set<OrderState['state']>(['rejected', 'expired', 'cancelled']);
type FillWithMid = Fill & { midAtDecision?: Decimal };

/**
 * Venue-neutral trade lifecycle over any VenueExecution (paper or live), persisted to the trading DB.
 * prepare → entry → on first fill the stop → confirm the stop → targets → OPEN. Capabilities decide the details.
 * All work runs one step at a time (a serial queue); venue events only schedule a sync of the affected trade.
 */
export class TradeBroker {
  readonly mode: 'paper' | 'live';
  readonly venue: VenueId;
  private readonly x: VenueExecution;
  private readonly store: BrokerStore;
  private readonly clock: Clock;
  private readonly instruments = new Map<InstrumentId, Instrument>();
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly midByClientId = new Map<string, Decimal>();
  private readonly pending = new Set<string>();
  private flushQueued = false;
  private tail: Promise<unknown> = Promise.resolve();
  private readonly unsubscribe: () => void;

  constructor(private readonly o: TradeBrokerOptions) {
    this.mode = o.mode;
    this.x = o.execution;
    this.venue = o.execution.venue;
    this.store = o.store;
    this.clock = o.clock;
    this.sleep = o.sleep ?? realSleep;
    for (const i of o.instruments) this.instruments.set(i.id, i);
    this.unsubscribe = this.x.userStream((e) => this.onVenueEvent(e));
  }

  close(): void {
    this.unsubscribe();
  }

  /** Resolves when every queued step (including syncs scheduled by venue events) has run. */
  async idle(): Promise<void> {
    let t: Promise<unknown>;
    do {
      t = this.tail;
      await t;
    } while (t !== this.tail);
  }

  // ---- Broker ----

  openTrade(card: PlanCardInput): Promise<string> {
    return this.serial(() => this.doOpen(card));
  }

  /** Move the protective stop: modify in place if the venue can, else place the new stop, confirm it, then cancel the old one. */
  moveStop(tradeId: string, newStop: Decimal): Promise<void> {
    return this.serial(() => this.doMoveStop(tradeId, newStop));
  }

  /** Close with a reduce-only order; the stop stays until the close fills. */
  closeTrade(tradeId: string, reason: ExitReason): Promise<void> {
    return this.serial(() => this.doClose(tradeId, reason));
  }

  /** Close every active trade on this venue. `halt` maps to exit_reason 'rule'. */
  flattenAll(reason: 'panic' | 'halt'): Promise<void> {
    return this.serial(async () => {
      const failed: Array<{ tradeId: string; error: string }> = [];
      for (const t of this.store.activeTrades(this.venue)) {
        try {
          await this.doClose(t.id, reason === 'panic' ? 'panic' : 'rule');
        } catch (e) {
          failed.push({ tradeId: t.id, error: (e as Error).message });
        }
      }
      if (failed.length) throw new AppError('FLATTEN_INCOMPLETE', `${failed.length} trade(s) not flat`, failed);
    });
  }

  /**
   * Restart recovery and reconciliation (WP-30): an active trade with an open position gets a working stop before
   * anything else; one that never reached OPEN also gets its targets. Emergency trades are closed again instead.
   */
  ensureProtected(tradeId: string, hasPosition = true): Promise<EnsureResult> {
    return this.serial(() => this.doEnsure(tradeId, hasPosition));
  }

  /**
   * A position on the venue with no local trade (reconciler): record it as an `external` trade, entry at the venue's
   * entry price, and protect it with a stop at `stopPrice`. Returns the new trade id.
   */
  adoptExternal(p: PositionState, stopPrice: Decimal): Promise<string> {
    return this.serial(() => this.doAdopt(p, stopPrice));
  }

  /** Open quantity of a trade from its stored fills (entry minus exits). */
  openQty(tradeId: string): Decimal {
    const fills = this.store.fills(tradeId);
    return sumQty(fills.filter((f) => f.role === 'en')).minus(sumQty(fills.filter((f) => f.role !== 'en')));
  }

  /** Pull orders and fills for one trade from the venue and advance its state. */
  sync(tradeId: string): Promise<void> {
    return this.serial(() => this.doSync(tradeId));
  }

  // ---- steps ----

  private async doOpen(card: PlanCardInput): Promise<string> {
    if (card.venue !== this.venue) throw new AppError('VENUE_MISMATCH', `card venue ${card.venue} but broker runs on ${this.venue}`);
    const inst = this.instrumentFor(card.symbol);
    const qty = floorToStep(card.qty, inst.stepSize);
    if (qty.lte(0)) throw new AppError('QTY_BELOW_STEP', `qty ${card.qty.toFixed()} below step ${inst.stepSize.toFixed()}`);
    if (card.riskAmount.lte(0)) throw new AppError('BAD_RISK_AMOUNT', 'riskAmount must be > 0');
    const long = card.side === 'long';
    if (long ? card.stopPrice.gte(card.entryPrice) : card.stopPrice.lte(card.entryPrice)) throw new AppError('STOP_WRONG_SIDE', 'stop is on the wrong side of entry');
    if (card.targetPrices.length > 2) throw new AppError('TOO_MANY_TARGETS', 'at most two targets (tp1, tp2)');
    for (const t of card.targetPrices) {
      if (long ? t.lte(card.entryPrice) : t.gte(card.entryPrice)) throw new AppError('TARGET_WRONG_SIDE', `target ${t.toFixed()} is on the wrong side of entry`);
    }
    if (this.activeTradeFor(inst.id)) throw new AppError('TRADE_ALREADY_OPEN', `an active trade exists on ${inst.id} (one-way positions)`);

    await this.x.prepare(inst, card.leverage ?? 1, card.margin ?? 'isolated');
    const now = this.clock.now();
    const tradeId = newId('trd', now);
    const entrySide = long ? 'buy' : 'sell';
    const entry = await this.entryIntent(tradeId, inst, card, entrySide, qty);
    this.midByClientId.set(entry.clientId, card.midAtDecision);
    this.store.insertTradeWithOrder({
      id: tradeId, cardId: card.cardId, familyVersionId: card.familyVersionId, symbol: inst.venueSymbol, venue: this.venue, side: card.side,
      state: 'entering', riskAmount: card.riskAmount,
    }, entry, now);
    this.store.audit('broker', 'trade.open', { tradeId, mode: this.mode, card }, now);
    await this.send(entry);
    await this.doSync(tradeId);
    return tradeId;
  }

  private async entryIntent(tradeId: string, inst: Instrument, card: PlanCardInput, side: 'buy' | 'sell', qty: Decimal): Promise<OrderIntent> {
    const base = { clientId: this.clientId(tradeId, 'en', 1), instrument: inst.id, role: 'en' as const, side, qty, reduceOnly: false, closePosition: false, midAtDecision: card.midAtDecision };
    if (card.entryType === 'limit') {
      return { ...base, type: 'limit', price: roundPriceForSide(side, card.entryPrice, inst.tickSize), tif: this.x.capabilities.postOnly ? 'GTX' : 'GTC' };
    }
    if (this.x.capabilities.marketOrders) return { ...base, type: 'market' };
    const ref = await this.reference(inst.id);
    return { ...base, type: 'limit', tif: 'IOC', price: this.protective(inst, side, ref, this.o.entryProtectionPct ?? 0.5) };
  }

  private async doSync(tradeId: string): Promise<void> {
    let t = this.store.trade(tradeId);
    if (!t || !this.isActive(t.state)) return;
    const orders = this.store.orders(tradeId);
    const now = this.clock.now();
    for (const o of orders) {
      if (isTerminal(o.state)) continue;
      const q = await this.x.query(o.clientId);
      if (q) this.store.applyOrderState(q, now);
    }
    const since = Math.min(...orders.map((o) => o.createdAt));
    const byClient = new Map(orders.map((o) => [o.clientId, o]));
    for (const f of (await this.x.fills(since, this.instrumentFor(t.symbol).id)) as FillWithMid[]) {
      const o = byClient.get(f.clientId);
      if (o) this.store.insertFill(o.id, f, f.midAtDecision ?? this.midByClientId.get(f.clientId));
    }

    t = this.store.trade(tradeId)!;
    const fresh = this.store.orders(tradeId);
    const fills = this.store.fills(tradeId);
    const entryQty = sumQty(fills.filter((f) => f.role === 'en'));
    const exitQty = sumQty(fills.filter((f) => f.role !== 'en'));
    const entriesDone = fresh.filter((o) => o.role === 'en').every((o) => isTerminal(o.state));

    if (t.state === 'entering') {
      if (entryQty.gt(0)) {
        await this.protect(t, entryQty, fills);
        await this.doSync(tradeId);
      } else if (entriesDone) {
        this.store.setTradeState(tradeId, 'cancelled', { closedAt: now });
      }
      return;
    }
    if (entryQty.gt(0) && entriesDone && exitQty.gte(entryQty)) {
      await this.finalize(t, fresh, fills);
      return;
    }
    // the protective stop died while the position is open (rejected or expired at trigger, cancelled outside the
    // desk): close reduce-only at once and alert (design: Perp bracket sequence, Failure handling)
    if (t.state === 'open' && entryQty.gt(exitQty)) {
      const stops = fresh.filter((o) => o.role === 'sl');
      const last = stops.at(-1);
      if (last && stops.every((o) => isTerminal(o.state)) && STOP_DEAD.has(last.state)) {
        if (last.state === 'cancelled') {
          // cancelled outside the desk (exchange app): put a stop back at once
          this.alert('STOP_CANCELLED_OUTSIDE', { tradeId, clientId: last.clientId });
          await this.reprotect(t, entryQty.minus(exitQty), stops);
        } else {
          await this.emergency(t, last.clientId, 'STOP_DEAD');
        }
      }
    }
  }

  /** First entry fill: stop, confirm it, targets, then OPEN; an unconfirmed stop → emergency close. */
  private async protect(t: TradeRow, entryQty: Decimal, fills: FillRow[]): Promise<void> {
    const inst = this.instrumentFor(t.symbol);
    this.store.setTradeState(t.id, 'protecting', { openedAt: fills.find((f) => f.role === 'en')!.ts });
    const exitSide = t.side === 'long' ? 'sell' : 'buy';
    const card = this.cardOf(t.id);
    const stop = this.stopIntent(t.id, inst, exitSide, card.stopPrice, entryQty, 1);
    const ack = await this.send(stop);
    if (!(await this.confirmStop(stop.clientId, ack))) {
      await this.emergency(t, stop.clientId, 'STOP_NOT_CONFIRMED');
      return;
    }
    await this.placeTargets(t, inst, entryQty, card.targetPrices);
    this.store.setTradeState(t.id, 'open');
  }

  /** Reduce-only targets sized to the filled entry: tp1 takes 1/n, the last takes what is left. Skips roles already placed. */
  private async placeTargets(t: TradeRow, inst: Instrument, entryQty: Decimal, targets: Decimal[]): Promise<void> {
    const caps = this.x.capabilities;
    const exitSide = t.side === 'long' ? 'sell' : 'buy';
    // a target row lost in a crash (never reached the venue) is sent again under the same client id
    const placed = new Set(this.store.orders(t.id).filter((o) => (o.role === 'tp1' || o.role === 'tp2') && !(o.state === 'rejected' && o.lastError === 'NOT_ON_VENUE')).map((o) => o.role));
    let left = entryQty;
    for (let k = 0; k < targets.length; k++) {
      const last = k === targets.length - 1;
      const q = last ? left : floorToStep(entryQty.div(targets.length), inst.stepSize);
      left = left.minus(q);
      const role: OrderRole = k === 0 ? 'tp1' : 'tp2';
      if (q.lte(0) || placed.has(role)) continue;
      const intent: OrderIntent = {
        clientId: this.clientId(t.id, role, 1), instrument: inst.id, role, side: exitSide, type: 'limit', qty: q,
        price: roundPriceForSide(exitSide, targets[k]!, inst.tickSize), tif: caps.postOnly ? 'GTX' : 'GTC', reduceOnly: caps.reduceOnly, closePosition: false,
      };
      const a = await this.send(intent);
      if (a.state === 'rejected') this.alert('TARGET_REJECTED', { tradeId: t.id, clientId: intent.clientId, reason: a.reason });
    }
  }

  private stopIntent(tradeId: string, inst: Instrument, side: 'buy' | 'sell', price: Decimal, qty: Decimal, seq: number): OrderIntent {
    const caps = this.x.capabilities;
    const intent: OrderIntent = {
      clientId: this.clientId(tradeId, 'sl', seq), instrument: inst.id, role: 'sl', side, type: 'stop_market',
      triggerPrice: roundPriceForSide(side, price, inst.tickSize), closePosition: caps.closePositionStop, reduceOnly: !caps.closePositionStop && caps.reduceOnly,
    };
    if (!caps.closePositionStop) intent.qty = qty;
    if (caps.stopTrigger.includes('mark')) intent.workingType = 'mark';
    else if (caps.stopTrigger.includes('last')) intent.workingType = 'last';
    return intent;
  }

  /** Poll until the stop is working (or already acting), dead, or the confirm window ends. */
  private async confirmStop(clientId: string, ack: OrderState | null): Promise<boolean> {
    const deadline = this.clock.now() + (this.o.stopConfirmMs ?? 3000);
    let s = ack;
    for (;;) {
      if (s && STOP_OK.has(s.state)) return true;
      if (s && STOP_DEAD.has(s.state)) return false;
      if (this.clock.now() >= deadline) return false;
      await this.sleep(this.o.pollMs ?? 250);
      const q = await this.x.query(clientId);
      if (q) {
        this.store.applyOrderState(q, this.clock.now());
        s = q;
      }
    }
  }

  private async emergency(t: TradeRow, stopClientId: string, why: string): Promise<void> {
    const now = this.clock.now();
    this.store.setTradeState(t.id, 'emergency', { exitReason: 'emergency' });
    this.alert(why, { tradeId: t.id, stopClientId });
    await this.cancelQuietly(stopClientId);
    this.store.audit('broker', 'trade.emergency', { tradeId: t.id, why }, now);
    try {
      await this.sendClose(t, 'emergency');
    } catch {
      // alerted in sendClose; the trade stays 'emergency' for the owner and the reconciler
    }
  }

  /** `hasPosition` false (the venue is flat on this instrument): only drop lost orders and sync, never place a stop. */
  private async doEnsure(tradeId: string, hasPosition = true): Promise<EnsureResult> {
    if (!this.store.trade(tradeId)) return 'flat';
    // orders the venue never received (lost in a crash between the DB write and the send) are dead, not pending
    for (const o of this.store.orders(tradeId)) {
      if (o.state !== 'intent' && o.state !== 'submitting' && o.state !== 'unknown') continue;
      const q = await this.x.query(o.clientId).catch(() => undefined);
      if (q === null) this.store.setOrderState(o.clientId, 'rejected', this.clock.now(), 'NOT_ON_VENUE');
    }
    await this.doSync(tradeId);
    const t = this.store.trade(tradeId);
    if (!t || !this.isActive(t.state)) return 'flat';
    if (!hasPosition) return 'ok';
    const open = this.openQty(tradeId);
    if (open.lte(0)) return 'flat';
    const orders = this.store.orders(tradeId);
    if (t.state === 'emergency' || t.state === 'exiting') {
      if (!orders.some((o) => o.role === 'x' && !isTerminal(o.state))) {
        await this.sendClose(t, t.state === 'emergency' ? 'emergency' : (t.exitReason ?? 'rule')).catch(() => undefined);
        await this.doSync(tradeId);
      }
      return 'closing';
    }
    const inst = this.instrumentFor(t.symbol);
    const card = this.cardOf(tradeId);
    let result: EnsureResult = 'ok';
    const stops = orders.filter((o) => o.role === 'sl');
    if (!stops.some((o) => STOP_OK.has(o.state))) {
      if (t.state === 'entering') this.store.setTradeState(tradeId, 'protecting', { openedAt: this.store.fills(tradeId)[0]?.ts ?? this.clock.now() });
      if (!(await this.reprotect(t, open, stops))) return 'closing';
      result = 'stop_placed';
    }
    const cur = this.store.trade(tradeId)!;
    if (cur.state === 'protecting' || cur.state === 'entering') {
      await this.placeTargets(cur, inst, sumQty(this.store.fills(tradeId).filter((f) => f.role === 'en')), card.targetPrices);
      this.store.setTradeState(tradeId, 'open');
    }
    return result;
  }

  /** Place a new stop at the stop of record (the last one that reached the venue, else the card's); unconfirmed → emergency. */
  private async reprotect(t: TradeRow, open: Decimal, stops: OrderRow[]): Promise<boolean> {
    const inst = this.instrumentFor(t.symbol);
    const exitSide = t.side === 'long' ? 'sell' : 'buy';
    const price = stops.filter((o) => o.triggerPrice && o.state !== 'rejected').at(-1)?.triggerPrice ?? this.cardOf(t.id).stopPrice;
    const stop = this.stopIntent(t.id, inst, exitSide, price, open, stops.length + 1);
    this.store.audit('broker', 'stop.recreate', { tradeId: t.id, clientId: stop.clientId, triggerPrice: stop.triggerPrice }, this.clock.now());
    const ack = await this.send(stop);
    if (await this.confirmStop(stop.clientId, ack)) return true;
    await this.emergency(this.store.trade(t.id)!, stop.clientId, 'STOP_NOT_CONFIRMED');
    return false;
  }

  private async doAdopt(p: PositionState, stopPrice: Decimal): Promise<string> {
    const inst = this.instruments.get(p.instrument);
    if (!inst) throw new AppError('UNKNOWN_INSTRUMENT', `${p.instrument} on ${this.venue}`);
    const now = this.clock.now();
    const tradeId = newId('trd', now);
    const side = p.qty.gt(0) ? 'long' : 'short';
    const qty = p.qty.abs();
    const entry: OrderIntent = {
      clientId: this.clientId(tradeId, 'en', 1), instrument: inst.id, role: 'en', side: side === 'long' ? 'buy' : 'sell', type: 'market', qty,
      reduceOnly: false, closePosition: false,
    };
    const card = { symbol: inst.venueSymbol, side, entryPrice: p.entryPrice, stopPrice, targetPrices: [] as Decimal[], qty, external: true };
    this.store.insertTradeWithOrder({
      id: tradeId, symbol: inst.venueSymbol, venue: this.venue, side, state: 'entering', riskAmount: qty.mul(p.entryPrice.minus(stopPrice).abs()),
    }, entry, now);
    this.store.audit('broker', 'trade.open', { tradeId, mode: this.mode, card }, now);
    this.store.audit('broker', 'trade.adopt', { tradeId, instrument: inst.id, qty: p.qty, entryPrice: p.entryPrice, stopPrice }, now);
    const orderId = this.store.orderByClientId(entry.clientId)!.id;
    this.store.insertFill(orderId, { id: `ext-${tradeId}`, price: p.entryPrice, qty, fee: ZERO, feeAsset: inst.settle, isMaker: false, ts: now });
    this.store.setOrderState(entry.clientId, 'filled', now, 'EXTERNAL_POSITION');
    this.alert('EXTERNAL_POSITION', { tradeId, instrument: inst.id, qty: p.qty.toFixed(), stopPrice: stopPrice.toFixed() });
    await this.doEnsure(tradeId);
    return tradeId;
  }

  private async doMoveStop(tradeId: string, newStop: Decimal): Promise<void> {
    const t = this.store.trade(tradeId);
    if (!t || t.state !== 'open') throw new AppError('TRADE_NOT_OPEN', `trade ${tradeId} is ${t?.state ?? 'missing'}`);
    const inst = this.instrumentFor(t.symbol);
    const exitSide = t.side === 'long' ? 'sell' : 'buy';
    const stops = this.store.orders(tradeId).filter((o) => o.role === 'sl');
    const current = stops.filter((o) => o.state === 'working').at(-1);
    if (!current) throw new AppError('NO_WORKING_STOP', `trade ${tradeId} has no working stop`);
    const price = roundPriceForSide(exitSide, newStop, inst.tickSize);
    const now = this.clock.now();
    this.store.audit('broker', 'stop.move', { tradeId, from: current.triggerPrice, to: price }, now);

    if (this.x.capabilities.modifyTrigger && canModify(this.x)) {
      const ack = await this.x.modify(current.clientId, { triggerPrice: price });
      this.store.applyOrderState(ack, this.clock.now());
      return;
    }
    const entryQty = sumQty(this.store.fills(tradeId).filter((f) => f.role === 'en'));
    const exitQty = sumQty(this.store.fills(tradeId).filter((f) => f.role !== 'en'));
    const next = this.stopIntent(tradeId, inst, exitSide, price, entryQty.minus(exitQty), stops.length + 1);
    const ack = await this.send(next);
    if (!(await this.confirmStop(next.clientId, ack))) {
      await this.cancelQuietly(next.clientId);
      this.alert('STOP_MOVE_FAILED', { tradeId, clientId: next.clientId, reason: ack.reason });
      throw new AppError('STOP_MOVE_FAILED', `new stop ${next.clientId} not confirmed; old stop kept`);
    }
    await this.x.cancel(current.clientId);
    const q = await this.x.query(current.clientId);
    if (q) this.store.applyOrderState(q, this.clock.now());
  }

  private async doClose(tradeId: string, reason: ExitReason): Promise<void> {
    const t = this.store.trade(tradeId);
    if (!t || !this.isActive(t.state)) return;
    await this.doSync(tradeId); // pick up fills first
    const cur = this.store.trade(tradeId)!;
    if (!this.isActive(cur.state)) return;
    const orders = this.store.orders(tradeId);
    for (const o of orders.filter((o) => o.role === 'en' && !isTerminal(o.state))) await this.cancelQuietly(o.clientId);
    const fills = this.store.fills(tradeId);
    if (sumQty(fills.filter((f) => f.role === 'en')).isZero()) {
      await this.doSync(tradeId); // entry cancelled, nothing filled → cancelled
      return;
    }
    if (cur.state !== 'emergency') this.store.setTradeState(tradeId, 'exiting', { exitReason: reason });
    await this.sendClose(cur, reason);
    await this.doSync(tradeId);
  }

  /** Reduce-only close of the trade's open quantity: market, or IOC at a protective price on venues without market orders. */
  private async sendClose(t: TradeRow, reason: ExitReason): Promise<void> {
    const fills = this.store.fills(t.id);
    const open = sumQty(fills.filter((f) => f.role === 'en')).minus(sumQty(fills.filter((f) => f.role !== 'en')));
    if (open.lte(0)) return;
    const inst = this.instrumentFor(t.symbol);
    const side = t.side === 'long' ? 'sell' : 'buy';
    const seq = this.store.orders(t.id).filter((o) => o.role === 'x').length + 1;
    let intent: OrderIntent = {
      clientId: this.clientId(t.id, 'x', seq), instrument: inst.id, role: 'x', side, type: 'market', qty: open,
      reduceOnly: this.x.capabilities.reduceOnly, closePosition: false,
    };
    if (!this.x.capabilities.marketOrders) {
      const ref = await this.reference(inst.id);
      intent = { ...intent, type: 'limit', tif: 'IOC', price: this.protective(inst, side, ref, this.o.exitProtectionPct ?? 2) };
    }
    const ack = await this.send(intent);
    if (ack.state === 'rejected' || ack.state === 'expired') {
      this.alert('CLOSE_REJECTED', { tradeId: t.id, clientId: intent.clientId, reason: ack.reason, exitReason: reason });
      throw new AppError('CLOSE_REJECTED', `close ${intent.clientId} ${ack.state}: ${ack.reason ?? ''}`);
    }
  }

  /** Position flat: cancel what is left, compute PnL and cost terms, write the trade as closed. */
  private async finalize(t: TradeRow, orders: OrderRow[], fills: FillRow[]): Promise<void> {
    for (const o of orders) {
      if (isTerminal(o.state)) continue;
      await this.cancelQuietly(o.clientId);
      const q = await this.x.query(o.clientId);
      if (q) this.store.applyOrderState(q, this.clock.now());
    }
    const exits = fills.filter((f) => f.role !== 'en');
    const lastRole = exits.at(-1)!.role;
    const exitReason: ExitReason = lastRole === 'sl' ? 'stop'
      : lastRole === 'tp1' || lastRole === 'tp2' ? 'target'
        : t.state === 'emergency' ? 'emergency' : (t.exitReason ?? 'external');
    const toCost = (f: FillRow): CostFill => ({ side: f.side, price: f.price, qty: f.qty, fee: f.fee, midAtDecision: f.midAtDecision ?? undefined });
    const result: TradeResult = tradeResult({
      side: t.side,
      entries: fills.filter((f) => f.role === 'en').map(toCost),
      exits: exits.map(toCost),
      funding: this.store.funding(t.id).map((p) => p.amount.neg()), // cash received → negative cost
      riskAmount: t.riskAmount,
    });
    this.store.closeTrade(t.id, result, exitReason, this.clock.now());
  }

  // ---- events ----

  private onVenueEvent(e: VenueEvent): void {
    if (e.kind === 'order' || e.kind === 'fill') {
      const cid = e.kind === 'order' ? e.order.clientId : e.fill.clientId;
      const o = this.store.orderByClientId(cid);
      if (o) this.schedule(o.tradeId);
    } else if (e.kind === 'funding') {
      const t = this.activeTradeFor(e.instrument);
      if (!t) return;
      const rate = (e as { rate?: Decimal }).rate ?? null;
      this.store.insertFunding(t.id, e.ts, rate, e.amount);
    } else if (e.kind === 'liquidation') {
      const t = this.activeTradeFor(e.instrument);
      this.alert('LIQUIDATION', { instrument: e.instrument, tradeId: t?.id });
      if (t) this.schedule(t.id);
    }
  }

  private schedule(tradeId: string): void {
    this.pending.add(tradeId);
    if (this.flushQueued) return;
    this.flushQueued = true;
    void this.serial(async () => {
      this.flushQueued = false;
      const ids = [...this.pending];
      this.pending.clear();
      for (const id of ids) await this.doSync(id);
    }).catch((err: unknown) => this.alert('SYNC_FAILED', { error: (err as Error).message }));
  }

  // ---- helpers ----

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  /** Write is done by the caller; mark submitting, send, mirror the ack. A thrown call is UNKNOWN: query, never resend. */
  private async send(intent: OrderIntent): Promise<OrderState> {
    if (!this.store.orderByClientId(intent.clientId)) {
      const tradeId = intent.clientId.slice(0, intent.clientId.indexOf('-'));
      this.store.insertOrder(tradeId, intent, this.clock.now());
    }
    this.store.setOrderState(intent.clientId, 'submitting', this.clock.now());
    let ack: OrderState | null;
    try {
      ack = await this.x.place(intent);
    } catch (err) {
      this.store.setOrderState(intent.clientId, 'unknown', this.clock.now(), (err as Error).message);
      ack = await this.resolveUnknown(intent.clientId);
      if (!ack) {
        this.alert('ORDER_UNKNOWN', { clientId: intent.clientId, error: (err as Error).message });
        throw new AppError('ORDER_UNKNOWN', `${intent.clientId} unresolved after query window`);
      }
    }
    this.store.applyOrderState(ack, this.clock.now());
    return ack;
  }

  private async resolveUnknown(clientId: string): Promise<OrderState | null> {
    const deadline = this.clock.now() + (this.o.unknownWindowMs ?? 10_000);
    while (this.clock.now() < deadline) {
      await this.sleep(this.o.unknownPollMs ?? 1000);
      const q = await this.x.query(clientId).catch(() => null);
      if (q) return q;
    }
    return null;
  }

  private async cancelQuietly(clientId: string): Promise<void> {
    try {
      await this.x.cancel(clientId);
    } catch {
      // already gone or never reached the venue: the next query tells the truth
    }
  }

  /** `${tradeId}-${role}-${seq}` with seq in base 36: a daily-trailed stop reaches seq 100 in about 3 months, and the
   *  decimal form would then pass the 36-character venue limit; base 36 fits 1,295 moves in the same 2 characters. */
  private clientId(tradeId: string, role: OrderRole, seq: number): string {
    const id = `${tradeId}-${role}-${seq.toString(36)}`;
    const c = this.x.capabilities.clientId;
    if (id.length > c.maxLen || !new RegExp(c.pattern).test(id)) throw new AppError('BAD_CLIENT_ID', `${id} does not fit the venue client id rule`);
    return id;
  }

  private instrumentFor(symbol: string): Instrument {
    const byId = this.instruments.get(symbol as InstrumentId) ?? this.instruments.get(instrumentId(this.venue, symbol));
    const i = byId ?? [...this.instruments.values()].find((x) => x.venue === this.venue && x.venueSymbol === symbol);
    if (!i) throw new AppError('UNKNOWN_INSTRUMENT', `${symbol} on ${this.venue}`);
    return i;
  }

  private activeTradeFor(i: InstrumentId): TradeRow | undefined {
    return this.store.activeTrades(this.venue).find((t) => this.instrumentFor(t.symbol).id === i);
  }

  private isActive(s: TradeState): boolean {
    return s !== 'closed' && s !== 'cancelled' && s !== 'expired';
  }

  private async reference(i: InstrumentId): Promise<Decimal> {
    if (!this.o.referencePrice) throw new AppError('NO_REFERENCE_PRICE', `${this.venue} has no market orders and no reference price source`);
    return this.o.referencePrice(i);
  }

  private protective(inst: Instrument, side: 'buy' | 'sell', ref: Decimal, pct: number): Decimal {
    const k = D(pct).div(100);
    return roundPriceForSide(side, side === 'buy' ? ref.mul(D(1).plus(k)) : ref.mul(D(1).minus(k)), inst.tickSize);
  }

  /** The card's levels, kept from the audit row written at open (trades has no stop/target columns). */
  private cardOf(tradeId: string): { stopPrice: Decimal; targetPrices: Decimal[] } {
    const r = this.store.db.prepare(`SELECT detail_json FROM audit_log WHERE action='trade.open' AND json_extract(detail_json,'$.tradeId')=? ORDER BY id DESC LIMIT 1`)
      .get(tradeId) as { detail_json: string } | undefined;
    if (!r) throw new AppError('CARD_MISSING', `no card recorded for ${tradeId}`);
    const c = (JSON.parse(r.detail_json) as { card: { stopPrice: string; targetPrices: string[] } }).card;
    return { stopPrice: D(c.stopPrice), targetPrices: c.targetPrices.map((p) => D(p)) };
  }

  private alert(code: string, detail: Record<string, unknown>): void {
    this.o.onAlert?.(code, detail);
    this.store.audit('broker', `alert.${code}`, detail, this.clock.now());
  }
}

const sumQty = (fs: Array<{ qty: Decimal }>): Decimal => fs.reduce((a, f) => a.plus(f.qty), ZERO);
