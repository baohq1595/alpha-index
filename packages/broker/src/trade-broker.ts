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
  /**
   * Order-list venues (atomicBracket): a limit entry that has partly filled and still works after this long is
   * cancelled, so what filled gets its stop (the venue starts the stop only once the entry has fully filled). Default 30 s.
   */
  partialEntryMs?: number;
  /** Order-list venues: a stop whose trigger the price has crossed and that is still unfilled after this long is replaced by a market close. Default 10 s. */
  stopFillMs?: number;
  onAlert?: (code: string, detail: Record<string, unknown>) => void;
  /**
   * A reason to refuse a new entry now (live: clock skew against the venue), checked when the open runs. Only
   * `openTrade` asks it: exits, stop moves, flatten and protection never do.
   */
  entryGuard?: () => string | null;
}

const realSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** a backfilled payment within this of a stored one is the same settlement (stream time vs income time) */
export const FUNDING_MATCH_MS = 60_000;
/** a reconnect backfill reads from this long before the stream went down */
export const FUNDING_GAP_MARGIN_MS = 5 * 60_000;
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
  /** stop client id → when the price was first seen through its trigger (order-list venues, see gappedStop) */
  private readonly crossedAt = new Map<string, number>();
  /** order-list venues: the open trade's working stop-limit per instrument, for the price-stream gap check (onPrice) */
  private readonly guarded = new Map<InstrumentId, { tradeId: string; side: Side; limit: Decimal }>();
  /** trades whose gap close is queued: one per trade, however many prices arrive meanwhile */
  private readonly gapQueued = new Set<string>();
  private readonly pending = new Set<string>();
  private flushQueued = false;
  private tail: Promise<unknown> = Promise.resolve();
  private readonly unsubscribe: () => void;
  /** user stream: seen connected at least once; when the current gap started (null while connected) */
  private streamSeen = false;
  private streamDownAt: number | null = null;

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

  /**
   * Instruments listed (or changed) after startup, from the exchange-info sync (open item 12): the broker can trade a
   * coin listed since the process started. Returns how many it did not know. Other venues' instruments are ignored.
   */
  addInstruments(list: Instrument[]): number {
    let added = 0;
    for (const i of list) {
      if (i.venue !== this.venue) continue;
      if (!this.instruments.has(i.id)) added++;
      this.instruments.set(i.id, i);
    }
    return added;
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
    return this.serial(() => {
      const refused = this.o.entryGuard?.();
      if (refused) throw new AppError('ENTRY_REFUSED', refused, { symbol: card.symbol, venue: this.venue });
      return this.doOpen(card);
    });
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

  /** Open quantity of a trade from its stored fills: entry received (fees taken in the bought asset deducted) minus exits. */
  openQty(tradeId: string): Decimal {
    const t = this.store.trade(tradeId);
    const fills = this.store.fills(tradeId);
    return t ? this.held(fills, this.instrumentFor(t.symbol)) : ZERO;
  }

  /**
   * Store the funding payments the user stream did not deliver (open item 24), on venues that can read them back
   * (`fundingPayments`; Binance USDT-M). For every active trade with a position: the venue's payments from `from`
   * (default: the trade's open) to now, minus the ones already stored (a stored row within FUNDING_MATCH_MS is the
   * same settlement: the stream's event time and the income row's time). Runs by itself at the first stream connect
   * (startup) and after a reconnect (from the gap's start); a rerun stores nothing new. Returns how many it stored.
   */
  backfillFunding(from?: number): Promise<number> {
    return this.serial(() => this.doBackfillFunding(from));
  }

  /**
   * A price from the market stream (spot: the last trade). Order-list venues only (open item 27): an open trade whose
   * stop-limit is still working while the price is beyond its limit price cannot be filled by it (the stop gapped):
   * cancel it and sell at market at once (STOP_GAPPED), instead of waiting for the next sync and `stopFillMs`.
   * Cheap on every tick: an in-memory lookup, refreshed after each broker step.
   */
  onPrice(instrument: InstrumentId, price: Decimal): void {
    const g = this.guarded.get(instrument);
    if (!g || this.gapQueued.has(g.tradeId)) return;
    if (g.side === 'long' ? !price.lt(g.limit) : !price.gt(g.limit)) return;
    this.gapQueued.add(g.tradeId);
    void this.serial(() => this.doGapClose(g.tradeId, price))
      .catch((err: unknown) => this.alert('SYNC_FAILED', { tradeId: g.tradeId, error: (err as Error).message }))
      .finally(() => this.gapQueued.delete(g.tradeId));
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
    // spot is long only (WP-34): a short entry would sell coins the desk never bought (the owner's own)
    if (inst.market === 'spot' && card.side === 'short') throw new AppError('SPOT_LONG_ONLY', `${inst.id} is a spot market: long only`);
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
      state: 'entering', riskAmount: card.riskAmount, stopPrice: card.stopPrice, targetPrices: card.targetPrices,
    }, entry, now);
    this.store.audit('broker', 'trade.open', { tradeId, mode: this.mode, card }, now);
    if (this.atomic) {
      // one order list: the stop and the first target start once the entry has fully filled, sized by the venue
      const exitSide = long ? 'sell' : 'buy';
      const stop = this.stopIntent(tradeId, inst, exitSide, card.stopPrice, qty, 1);
      const target = card.targetPrices[0] ? this.targetIntent(tradeId, inst, exitSide, card.targetPrices[0], qty, 1) : undefined;
      if (card.targetPrices.length > 1) this.store.audit('broker', 'targets.trimmed', { tradeId, kept: card.targetPrices[0], dropped: card.targetPrices.slice(1) }, now);
      await this.sendList({ entry, stop, ...(target ? { target } : {}) });
    } else {
      await this.send(entry);
    }
    await this.doSync(tradeId);
    return tradeId;
  }

  private async entryIntent(tradeId: string, inst: Instrument, card: PlanCardInput, side: 'buy' | 'sell', qty: Decimal): Promise<OrderIntent> {
    const base = { clientId: this.clientId(tradeId, 'en', 1), instrument: inst.id, role: 'en' as const, side, qty, reduceOnly: false, closePosition: false, midAtDecision: card.midAtDecision };
    if (card.entryType === 'limit') {
      return { ...base, type: 'limit', price: roundPriceForSide(side, card.entryPrice, inst.tickSize), tif: this.x.capabilities.postOnly ? 'GTX' : 'GTC' };
    }
    if (this.x.capabilities.marketOrders && !this.atomic) return { ...base, type: 'market' };
    const ref = await this.reference(inst.id);
    // an order list's entry must be a limit: a marketable GTC limit at the protective price (an IOC entry would end the list)
    return { ...base, type: 'limit', tif: this.atomic ? 'GTC' : 'IOC', price: this.protective(inst, side, ref, this.o.entryProtectionPct ?? 0.5) };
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
    const inst = this.instrumentFor(t.symbol);
    const fresh = this.store.orders(tradeId);
    const fills = this.store.fills(tradeId);
    // what the trade holds: the entry received (fees in the bought asset deducted), so exits never wait for coins the
    // fee took; anything under one step is dust and counts as flat
    const entryQty = this.received(fills, inst);
    const exitQty = sumQty(fills.filter((f) => f.role !== 'en'));
    const entriesDone = fresh.filter((o) => o.role === 'en').every((o) => isTerminal(o.state));

    if (t.state === 'entering' && this.atomic) {
      if (entryQty.gt(0)) await this.enteringList(t, inst, fresh, fills, entriesDone);
      else if (entriesDone) this.store.setTradeState(tradeId, 'cancelled', { closedAt: now });
      return;
    }
    if (t.state === 'entering') {
      if (entryQty.gt(0)) {
        await this.protect(t, entryQty, fills);
        await this.doSync(tradeId);
      } else if (entriesDone) {
        this.store.setTradeState(tradeId, 'cancelled', { closedAt: now });
      }
      return;
    }
    if (entryQty.gt(0) && entriesDone && entryQty.minus(exitQty).lt(inst.stepSize)) {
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
        } else if (this.atomic && last.state === 'expired') {
          // an order list ends its other leg when one fills: a target filled in part leaves the rest without a stop.
          // Cancel what is left of the target and put a stop (alone) on what is still held.
          for (const o of fresh.filter((o) => (o.role === 'tp1' || o.role === 'tp2') && !isTerminal(o.state))) await this.cancelQuietly(o.clientId);
          await this.reprotect(t, entryQty.minus(exitQty), stops);
        } else {
          await this.emergency(t, last.clientId, 'STOP_DEAD');
        }
      } else if (last && this.atomic && !isTerminal(last.state)) {
        await this.gappedStop(t, last);
      }
    }
  }

  /**
   * Order-list venues (spot) stop with a STOP_LOSS_LIMIT: a price that gaps past its limit leaves it resting unfilled,
   * so the holding has no working stop. The trigger crossed and the stop still unfilled after `stopFillMs` → close at
   * market and alert. Checked on every sync (user-stream events and the reconciler's 30 s pass).
   */
  private async gappedStop(t: TradeRow, stop: OrderRow): Promise<void> {
    if (!stop.triggerPrice || !this.o.referencePrice) return;
    const ref = await this.o.referencePrice(this.instrumentFor(t.symbol).id).catch(() => undefined);
    const crossed = ref !== undefined && (t.side === 'long' ? ref.lte(stop.triggerPrice) : ref.gte(stop.triggerPrice));
    if (!crossed) {
      this.crossedAt.delete(stop.clientId);
      return;
    }
    const since = this.crossedAt.get(stop.clientId) ?? this.clock.now();
    this.crossedAt.set(stop.clientId, since);
    if (this.clock.now() - since < (this.o.stopFillMs ?? 10_000)) return;
    this.crossedAt.delete(stop.clientId);
    // a stop that started filling since the sync read it is acting: the next sync books it
    const q = await this.x.query(stop.clientId);
    if (q) this.store.applyOrderState(q, this.clock.now());
    if (q && q.state !== 'working') return;
    await this.emergency(t, stop.clientId, 'STOP_GAPPED');
  }

  /** The price-stream gap close (onPrice): the stop is checked on the venue first; one that started filling is left to act. */
  private async doGapClose(tradeId: string, price: Decimal): Promise<void> {
    const t = this.store.trade(tradeId);
    const stop = this.store.orders(tradeId).filter((o) => o.role === 'sl').at(-1);
    if (!t || t.state !== 'open' || !stop || isTerminal(stop.state)) return;
    const q = await this.x.query(stop.clientId);
    if (q) this.store.applyOrderState(q, this.clock.now());
    if (q && q.state !== 'working') {
      await this.doSync(tradeId);
      return;
    }
    this.store.audit('broker', 'stop.gapped', { tradeId, price: price.toFixed(), limit: stop.price?.toFixed() ?? null }, this.clock.now());
    await this.emergency(t, stop.clientId, 'STOP_GAPPED');
    await this.doSync(tradeId);
  }

  /** Rebuild the onPrice lookup: each open trade's working stop-limit (order-list venues; the limit is known once read back). */
  private refreshGuards(): void {
    this.guarded.clear();
    if (!this.atomic) return;
    for (const t of this.store.activeTrades(this.venue)) {
      if (t.state !== 'open') continue;
      const stop = this.store.orders(t.id).filter((o) => o.role === 'sl').at(-1);
      const inst = this.instruments.get(t.symbol.includes(':') ? (t.symbol as InstrumentId) : instrumentId(this.venue, t.symbol));
      if (inst && stop && !isTerminal(stop.state) && stop.price) this.guarded.set(inst.id, { tradeId: t.id, side: t.side, limit: stop.price });
    }
  }

  /**
   * An order-list entry has fills (atomicBracket venues). Fully filled: the venue starts the stop and target itself;
   * confirm the stop, then OPEN. Ended with a part filled (the list ended with it): protect what was received. Still
   * working with a part filled: after `partialEntryMs`, cancel the rest (that ends the list), then protect.
   */
  private async enteringList(t: TradeRow, inst: Instrument, orders: OrderRow[], fills: FillRow[], entriesDone: boolean): Promise<void> {
    const entry = orders.filter((o) => o.role === 'en').at(-1)!;
    const stop = orders.filter((o) => o.role === 'sl').at(-1);
    const firstFill = fills.find((f) => f.role === 'en')!.ts;
    if (entry.state === 'filled' && stop) {
      this.store.setTradeState(t.id, 'protecting', { openedAt: firstFill });
      const s = await this.x.query(stop.clientId);
      if (s) this.store.applyOrderState(s, this.clock.now());
      if (!(await this.confirmStop(stop.clientId, s))) {
        await this.emergency(this.store.trade(t.id)!, stop.clientId, 'STOP_NOT_CONFIRMED');
        return;
      }
      this.store.setTradeState(t.id, 'open');
      return;
    }
    if (!entriesDone) {
      if (this.clock.now() - firstFill < (this.o.partialEntryMs ?? 30_000)) return;
      this.store.audit('broker', 'entry.partial_cancel', { tradeId: t.id, clientId: entry.clientId }, this.clock.now());
      await this.cancelQuietly(entry.clientId);
      const q = await this.x.query(entry.clientId);
      if (q) this.store.applyOrderState(q, this.clock.now());
      if (this.store.orderByClientId(entry.clientId)!.state === 'filled') return this.enteringList(t, inst, this.store.orders(t.id), this.store.fills(t.id), true);
    }
    // the list ended with the entry part filled: its stop and target never started (the venue ended them with it)
    for (const o of orders.filter((o) => o.role !== 'en' && !isTerminal(o.state))) {
      await this.cancelQuietly(o.clientId);
      const q = await this.x.query(o.clientId);
      if (q) this.store.applyOrderState(q, this.clock.now());
    }
    this.store.setTradeState(t.id, 'protecting', { openedAt: firstFill });
    const open = this.held(this.store.fills(t.id), inst);
    if (!(await this.reprotect(this.store.trade(t.id)!, open, orders.filter((o) => o.role === 'sl')))) return;
    this.store.setTradeState(t.id, 'open');
  }

  /** First entry fill: stop, confirm it, targets, then OPEN; an unconfirmed stop → emergency close. */
  private async protect(t: TradeRow, entryQty: Decimal, fills: FillRow[]): Promise<void> {
    const inst = this.instrumentFor(t.symbol);
    this.store.setTradeState(t.id, 'protecting', { openedAt: fills.find((f) => f.role === 'en')!.ts });
    const exitSide = t.side === 'long' ? 'sell' : 'buy';
    const card = this.levelsOf(t.id);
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
    // an order-list entry still working: its stop starts with the fill, or after the partial-entry wait (doSync)
    if (this.atomic && t.state === 'entering') return 'ok';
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
    const card = this.levelsOf(tradeId);
    let result: EnsureResult = 'ok';
    const stops = orders.filter((o) => o.role === 'sl');
    if (!stops.some((o) => STOP_OK.has(o.state))) {
      if (t.state === 'entering') this.store.setTradeState(tradeId, 'protecting', { openedAt: this.store.fills(tradeId)[0]?.ts ?? this.clock.now() });
      if (!(await this.reprotect(t, open, stops))) return 'closing';
      result = 'stop_placed';
    }
    const cur = this.store.trade(tradeId)!;
    if (cur.state === 'protecting' || cur.state === 'entering') {
      if (!this.atomic) await this.placeTargets(cur, inst, sumQty(this.store.fills(tradeId).filter((f) => f.role === 'en')), card.targetPrices);
      this.store.setTradeState(tradeId, 'open');
    }
    return result;
  }

  /** Place a new stop at the stop of record (the last one that reached the venue, else the card's); unconfirmed → emergency. */
  private async reprotect(t: TradeRow, open: Decimal, stops: OrderRow[]): Promise<boolean> {
    const inst = this.instrumentFor(t.symbol);
    const exitSide = t.side === 'long' ? 'sell' : 'buy';
    const price = stops.filter((o) => o.triggerPrice && o.state !== 'rejected').at(-1)?.triggerPrice ?? this.levelsOf(t.id).stopPrice;
    const stop = this.stopIntent(t.id, inst, exitSide, price, floorToStep(open, inst.stepSize), stops.length + 1);
    this.store.audit('broker', 'stop.recreate', { tradeId: t.id, clientId: stop.clientId, triggerPrice: stop.triggerPrice }, this.clock.now());
    const ack = this.atomic ? await this.sendProtection(t, inst, stop) : await this.send(stop);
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
      stopPrice, targetPrices: [],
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
      if (STOP_OK.has(ack.state)) this.store.setTradeStop(tradeId, price);
      return;
    }
    if (this.atomic) {
      // the stop and target are one list: cancel it (the coins come free), then a new list at the new stop. Between the
      // two the holding has no stop; a new list that is not confirmed closes the trade at market.
      await this.x.cancel(current.clientId);
      for (const o of this.store.orders(tradeId).filter((o) => o.role !== 'en' && !isTerminal(o.state))) {
        const q = await this.x.query(o.clientId);
        if (q) this.store.applyOrderState(q, this.clock.now());
      }
      const open = floorToStep(this.held(this.store.fills(tradeId), inst), inst.stepSize);
      const next = this.stopIntent(tradeId, inst, exitSide, price, open, stops.length + 1);
      const ack = await this.sendProtection(t, inst, next);
      if (!(await this.confirmStop(next.clientId, ack))) {
        await this.emergency(this.store.trade(tradeId)!, next.clientId, 'STOP_MOVE_FAILED');
        throw new AppError('STOP_MOVE_FAILED', `new stop ${next.clientId} not confirmed; trade closed at market`);
      }
      this.store.setTradeStop(tradeId, price);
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
    this.store.setTradeStop(tradeId, price);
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
    if (this.atomic) {
      // the stop and target lock the coins the close sells: cancel the list first (a reduce-only close cannot exist here)
      for (const o of orders.filter((o) => o.role !== 'en' && o.role !== 'x' && !isTerminal(o.state))) {
        await this.cancelQuietly(o.clientId);
        const q = await this.x.query(o.clientId);
        if (q) this.store.applyOrderState(q, this.clock.now());
      }
    }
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
    const inst = this.instrumentFor(t.symbol);
    const open = floorToStep(this.held(this.store.fills(t.id), inst), inst.stepSize);
    if (open.lte(0)) return;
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
    const inst = this.instrumentFor(t.symbol);
    // a fee taken in the bought asset (spot) is worth its quantity at the fill price
    const toCost = (f: FillRow): CostFill => ({ side: f.side, price: f.price, qty: f.qty, fee: f.feeAsset === inst.base ? f.fee.mul(f.price) : f.fee, midAtDecision: f.midAtDecision ?? undefined });
    const dust = this.held(fills, inst);
    if (dust.gt(0)) this.store.audit('broker', 'trade.dust', { tradeId: t.id, qty: dust.toFixed(), asset: inst.base }, this.clock.now());
    const result: TradeResult = tradeResult({
      side: t.side,
      entries: fills.filter((f) => f.role === 'en').map(toCost),
      exits: exits.map(toCost),
      funding: this.store.funding(t.id).map((p) => p.amount.neg()), // cash received → negative cost
      riskAmount: t.riskAmount,
    });
    this.store.closeTrade(t.id, result, exitReason, this.clock.now());
  }

  private async doBackfillFunding(from?: number): Promise<number> {
    if (!this.x.fundingPayments) return 0;
    const now = this.clock.now();
    let stored = 0;
    for (const t of this.store.activeTrades(this.venue)) {
      if (t.openedAt === null) continue; // no entry fill yet: no position, no funding
      const inst = this.instrumentFor(t.symbol);
      const start = Math.max(t.openedAt, from ?? t.openedAt);
      const pays = await this.x.fundingPayments(inst.id, start, now);
      const have = this.store.funding(t.id).map((p) => p.fundingTime);
      const added: Array<{ ts: number; amount: string; ref: string }> = [];
      for (const p of pays) {
        if (p.ts < t.openedAt || have.some((h) => Math.abs(h - p.ts) <= FUNDING_MATCH_MS)) continue;
        this.store.insertFunding(t.id, p.ts, null, p.amount);
        have.push(p.ts);
        added.push({ ts: p.ts, amount: p.amount.toFixed(), ref: p.ref });
      }
      if (added.length) this.store.audit('broker', 'funding.backfill', { tradeId: t.id, from: start, payments: added }, now);
      stored += added.length;
    }
    return stored;
  }

  // ---- events ----

  /** First connect (startup): backfill each trade from its open. Reconnect after a gap: from the gap's start. */
  private onStreamStatus(connected: boolean, ts: number): void {
    if (!connected) {
      this.streamDownAt ??= ts;
      return;
    }
    const first = !this.streamSeen;
    const gapFrom = this.streamDownAt;
    this.streamSeen = true;
    this.streamDownAt = null;
    if (!this.x.fundingPayments || (!first && gapFrom === null)) return;
    void this.backfillFunding(first ? undefined : gapFrom! - FUNDING_GAP_MARGIN_MS)
      .catch((err: unknown) => this.alert('FUNDING_BACKFILL_FAILED', { error: (err as Error).message }));
  }

  private onVenueEvent(e: VenueEvent): void {
    if (e.kind === 'status') {
      this.onStreamStatus(e.connected, e.ts);
      return;
    }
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

  /** Order-list path: the venue says stop and target are one list, and the execution can place lists. */
  private get atomic(): boolean {
    return this.x.capabilities.atomicBracket && typeof this.x.placeList === 'function';
  }

  /** Entry quantity received: fills minus fees taken in the bought asset (spot buys pay the fee in the base asset). */
  private received(fills: FillRow[], inst: Instrument): Decimal {
    const en = fills.filter((f) => f.role === 'en');
    const baseFee = sumQty(en.filter((f) => f.side === 'buy' && f.feeAsset === inst.base).map((f) => ({ qty: f.fee })));
    return sumQty(en).minus(baseFee);
  }

  /** What the trade still holds: received minus exits. */
  private held(fills: FillRow[], inst: Instrument): Decimal {
    return this.received(fills, inst).minus(sumQty(fills.filter((f) => f.role !== 'en')));
  }

  private targetIntent(tradeId: string, inst: Instrument, side: 'buy' | 'sell', price: Decimal, qty: Decimal, seq: number): OrderIntent {
    return {
      clientId: this.clientId(tradeId, 'tp1', seq), instrument: inst.id, role: 'tp1', side, type: 'limit', qty,
      price: roundPriceForSide(side, price, inst.tickSize), tif: this.x.capabilities.postOnly ? 'GTX' : 'GTC', reduceOnly: false, closePosition: false,
    };
  }

  /** A stop (and the card's first target, unless it has filled) as one list; returns the stop's ack. */
  private async sendProtection(t: TradeRow, inst: Instrument, stop: OrderIntent): Promise<OrderState> {
    const card = this.levelsOf(t.id);
    const tps = this.store.orders(t.id).filter((o) => o.role === 'tp1');
    const targetHit = tps.some((o) => o.state === 'filled' || o.state === 'partially_filled');
    const target = card.targetPrices[0] && !targetHit ? this.targetIntent(t.id, inst, stop.side, card.targetPrices[0], stop.qty!, tps.length + 1) : undefined;
    const acks = await this.sendList({ stop, ...(target ? { target } : {}) });
    return acks.find((a) => a.clientId === stop.clientId)!;
  }

  /** Like `send`, for one order list: every leg is written first; a thrown call is queried leg by leg, never resent. */
  private async sendList(list: { entry?: OrderIntent; stop: OrderIntent; target?: OrderIntent }): Promise<OrderState[]> {
    const legs = [list.entry, list.stop, list.target].filter((o): o is OrderIntent => !!o);
    for (const o of legs) {
      if (!this.store.orderByClientId(o.clientId)) this.store.insertOrder(o.clientId.slice(0, o.clientId.indexOf('-')), o, this.clock.now());
      this.store.setOrderState(o.clientId, 'submitting', this.clock.now());
    }
    let acks: OrderState[];
    try {
      acks = await this.x.placeList!(list);
    } catch (err) {
      for (const o of legs) this.store.setOrderState(o.clientId, 'unknown', this.clock.now(), (err as Error).message);
      const first = await this.resolveUnknown(legs[0]!.clientId);
      if (!first) {
        this.alert('ORDER_UNKNOWN', { clientId: legs[0]!.clientId, error: (err as Error).message });
        throw new AppError('ORDER_UNKNOWN', `${legs[0]!.clientId} unresolved after query window`);
      }
      acks = [first];
      for (const o of legs.slice(1)) {
        const q = await this.x.query(o.clientId).catch(() => null);
        if (q) acks.push(q);
      }
    }
    for (const a of acks) this.store.applyOrderState(a, this.clock.now());
    return acks;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const step = async (): Promise<T> => {
      try {
        return await fn();
      } finally {
        this.refreshGuards();
      }
    };
    const run = this.tail.then(step, step);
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

  /**
   * The trade's levels: the stop of record and the card's targets, from the trade row (trading 0008). A row from before
   * 0008 that the migration could not fill falls back to the card in the trade.open audit row.
   */
  private levelsOf(tradeId: string): { stopPrice: Decimal; targetPrices: Decimal[] } {
    const t = this.store.trade(tradeId);
    if (t?.stopPrice && t.targetPrices) return { stopPrice: t.stopPrice, targetPrices: t.targetPrices };
    const r = this.store.db.prepare(`SELECT detail_json FROM audit_log WHERE action='trade.open' AND json_extract(detail_json,'$.tradeId')=? ORDER BY id DESC LIMIT 1`)
      .get(tradeId) as { detail_json: string } | undefined;
    if (!r) throw new AppError('CARD_MISSING', `no card recorded for ${tradeId}`);
    const c = (JSON.parse(r.detail_json) as { card: { stopPrice: string; targetPrices: string[] } }).card;
    return { stopPrice: t?.stopPrice ?? D(c.stopPrice), targetPrices: t?.targetPrices ?? c.targetPrices.map((p) => D(p)) };
  }

  private alert(code: string, detail: Record<string, unknown>): void {
    this.o.onAlert?.(code, detail);
    this.store.audit('broker', `alert.${code}`, detail, this.clock.now());
  }
}

const sumQty = (fs: Array<{ qty: Decimal }>): Decimal => fs.reduce((a, f) => a.plus(f.qty), ZERO);
