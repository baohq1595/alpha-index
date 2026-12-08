import { D, newId, toCanonical, type Decimal, type OrderIntent, type OrderRole, type OrderSide, type OrderState, type OrderStateName, type Side, type VenueId } from '@alpha/core';
import { tx, type Db, type Param } from '@alpha/db';
import type { TradeResult } from './costs.ts';

/** trades.state CHECK values. */
export type TradeState = 'planned' | 'approved' | 'entering' | 'protecting' | 'open' | 'exiting' | 'closed' | 'cancelled' | 'expired' | 'emergency';
/** trades.exit_reason CHECK values. */
export type ExitReason = 'stop' | 'target' | 'trail' | 'time' | 'rule' | 'owner' | 'panic' | 'emergency' | 'liquidation' | 'adl' | 'delisting' | 'external';

export const ACTIVE_TRADE_STATES: readonly TradeState[] = ['planned', 'approved', 'entering', 'protecting', 'open', 'exiting', 'emergency'];
export const TERMINAL_ORDER_STATES: readonly OrderStateName[] = ['filled', 'cancelled', 'rejected', 'expired'];

export interface TradeRow {
  id: string;
  cardId: string | null;
  familyVersionId: string | null;
  symbol: string;
  venue: VenueId;
  side: Side;
  state: TradeState;
  qty: Decimal | null;
  avgEntry: Decimal | null;
  avgExit: Decimal | null;
  riskAmount: Decimal;
  openedAt: number | null;
  closedAt: number | null;
  exitReason: ExitReason | null;
  grossPnl: Decimal | null;
  feeEntry: Decimal | null;
  feeExit: Decimal | null;
  slipEntry: Decimal | null;
  slipExit: Decimal | null;
  fundingTotal: Decimal | null;
  netPnl: Decimal | null;
  grossR: number | null;
  netR: number | null;
  /** journal (WP-20), filled after the close: delay cost, worst and best excursion in R, and whether the plan's exits ran */
  delayCostR: number | null;
  maeR: number | null;
  mfeR: number | null;
  followedPlan: boolean | null;
  /** levels (trading 0008): the card's stop at open, the stop of record (moved by confirmed stop moves), the card's targets; null on rows the migration could not fill */
  initialStop: Decimal | null;
  stopPrice: Decimal | null;
  targetPrices: Decimal[] | null;
}

export interface JournalFields { delayCostR: number; maeR: number | null; mfeR: number | null; followedPlan: boolean | null }

export interface OrderRow {
  id: string;
  tradeId: string;
  clientId: string;
  exchangeId: string | null;
  venueClientId: string | null;
  isTrigger: boolean;
  role: OrderRole;
  type: OrderIntent['type'];
  side: OrderSide;
  tif: string | null;
  price: Decimal | null;
  triggerPrice: Decimal | null;
  qty: Decimal | null;
  reduceOnly: boolean;
  closePosition: boolean;
  workingType: string | null;
  state: OrderStateName;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface FillRow {
  id: string;
  orderId: string;
  clientId: string;
  role: OrderRole;
  side: OrderSide;
  price: Decimal;
  qty: Decimal;
  fee: Decimal;
  feeAsset: string;
  isMaker: boolean;
  midAtDecision: Decimal | null;
  ts: number;
}

export interface NewTrade {
  id: string;
  cardId?: string | undefined;
  familyVersionId?: string | undefined;
  symbol: string;
  venue: VenueId;
  side: Side;
  state: TradeState;
  riskAmount: Decimal;
  /** the card's stop and targets; the stop is also the first stop of record */
  stopPrice?: Decimal | undefined;
  targetPrices?: readonly Decimal[] | undefined;
}

type Row = Record<string, unknown>;
const dec = (v: unknown): Decimal | null => (v === null || v === undefined ? null : D(v as string));
const str = (v: Decimal | undefined | null): string | null => (v ? toCanonical(v) : null);

function tradeRow(r: Row): TradeRow {
  return {
    id: r.id as string, cardId: (r.card_id as string) ?? null, familyVersionId: (r.family_version_id as string) ?? null,
    symbol: r.symbol as string, venue: r.venue as string, side: r.side as Side, state: r.state as TradeState,
    qty: dec(r.qty), avgEntry: dec(r.avg_entry), avgExit: dec(r.avg_exit), riskAmount: D(r.risk_amount as string),
    openedAt: (r.opened_at as number) ?? null, closedAt: (r.closed_at as number) ?? null, exitReason: (r.exit_reason as ExitReason) ?? null,
    grossPnl: dec(r.gross_pnl), feeEntry: dec(r.fee_entry), feeExit: dec(r.fee_exit), slipEntry: dec(r.slip_entry), slipExit: dec(r.slip_exit),
    fundingTotal: dec(r.funding_total), netPnl: dec(r.net_pnl), grossR: (r.gross_r as number) ?? null, netR: (r.net_r as number) ?? null,
    delayCostR: (r.delay_cost_r as number) ?? null, maeR: (r.mae_r as number) ?? null, mfeR: (r.mfe_r as number) ?? null,
    followedPlan: r.followed_plan === null || r.followed_plan === undefined ? null : r.followed_plan === 1,
    initialStop: dec(r.initial_stop), stopPrice: dec(r.stop_price),
    targetPrices: r.target_prices_json == null ? null : (JSON.parse(r.target_prices_json as string) as Array<string | number>).map((p) => D(p)),
  };
}

function orderRow(r: Row): OrderRow {
  return {
    id: r.id as string, tradeId: r.trade_id as string, clientId: r.client_id as string, exchangeId: (r.exchange_id as string) ?? null,
    venueClientId: (r.venue_client_id as string) ?? null, isTrigger: r.is_trigger === 1, role: r.role as OrderRole,
    type: r.type as OrderIntent['type'], side: r.side as OrderSide, tif: (r.tif as string) ?? null, price: dec(r.price),
    triggerPrice: dec(r.trigger_price), qty: dec(r.qty), reduceOnly: r.reduce_only === 1, closePosition: r.close_position === 1,
    workingType: (r.working_type as string) ?? null, state: r.state as OrderStateName, lastError: (r.last_error as string) ?? null,
    createdAt: r.created_at as number, updatedAt: r.updated_at as number,
  };
}

/** The broker's slice of the trading DB (paper.db or live.db): trades, orders, fills, funding. */
export class BrokerStore {
  constructor(readonly db: Db) {}

  /** A new trade and its first order intent, in one transaction. Returns the order row id. */
  insertTradeWithOrder(t: NewTrade, intent: OrderIntent, now: number): string {
    return tx(this.db, () => {
      this.db.prepare(`INSERT INTO trades (id, card_id, family_version_id, symbol, venue, side, state, risk_amount, initial_stop, stop_price, target_prices_json)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(t.id, t.cardId ?? null, t.familyVersionId ?? null, t.symbol, t.venue, t.side, t.state, toCanonical(t.riskAmount),
          str(t.stopPrice), str(t.stopPrice), t.targetPrices ? JSON.stringify(t.targetPrices.map((p) => toCanonical(p))) : null);
      return this.insertOrder(t.id, intent, now);
    });
  }

  /** Write an order intent (state 'intent') before it is sent. */
  insertOrder(tradeId: string, o: OrderIntent, now: number): string {
    const id = newId('ord', now);
    this.db.prepare(`INSERT INTO orders (id, trade_id, client_id, is_trigger, role, type, side, tif, price, trigger_price, qty,
      reduce_only, close_position, working_type, state, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, tradeId, o.clientId, o.type === 'stop_market' ? 1 : 0, o.role, o.type, o.side, o.tif ?? null, str(o.price), str(o.triggerPrice), str(o.qty),
        o.reduceOnly ? 1 : 0, o.closePosition ? 1 : 0, o.workingType ?? null, 'intent', now, now);
    return id;
  }

  setOrderState(clientId: string, state: OrderStateName, now: number, lastError?: string): void {
    this.db.prepare('UPDATE orders SET state=?, last_error=COALESCE(?, last_error), updated_at=? WHERE client_id=?').run(state, lastError ?? null, now, clientId);
  }

  /** Mirror the venue's view of an order (the venue is the source of truth). */
  applyOrderState(s: OrderState, now: number): void {
    this.db.prepare(`UPDATE orders SET state=?, exchange_id=COALESCE(?, exchange_id), venue_client_id=COALESCE(?, venue_client_id),
      qty=COALESCE(?, qty), price=COALESCE(?, price), trigger_price=COALESCE(?, trigger_price), last_error=COALESCE(?, last_error), updated_at=? WHERE client_id=?`)
      .run(s.state, s.exchangeId ?? null, s.venueClientId ?? null, str(s.qty), str(s.price), str(s.triggerPrice), s.reason ?? null, now, s.clientId);
  }

  setTradeState(id: string, state: TradeState, patch: { openedAt?: number; exitReason?: ExitReason; closedAt?: number } = {}): void {
    this.db.prepare('UPDATE trades SET state=?, opened_at=COALESCE(?, opened_at), exit_reason=COALESCE(?, exit_reason), closed_at=COALESCE(?, closed_at) WHERE id=?')
      .run(state, patch.openedAt ?? null, patch.exitReason ?? null, patch.closedAt ?? null, id);
  }

  /** The stop of record after a stop move the venue confirmed. */
  setTradeStop(id: string, stopPrice: Decimal): void {
    this.db.prepare('UPDATE trades SET stop_price=? WHERE id=?').run(toCanonical(stopPrice), id);
  }

  trade(id: string): TradeRow | undefined {
    const r = this.db.prepare('SELECT * FROM trades WHERE id=?').get(id) as Row | undefined;
    return r && tradeRow(r);
  }

  activeTrades(venue?: VenueId): TradeRow[] {
    const states = ACTIVE_TRADE_STATES.map(() => '?').join(',');
    const params: Param[] = [...ACTIVE_TRADE_STATES];
    let sql = `SELECT * FROM trades WHERE state IN (${states})`;
    if (venue !== undefined) {
      sql += ' AND venue=?';
      params.push(venue);
    }
    return (this.db.prepare(sql + ' ORDER BY id').all(...params) as Row[]).map(tradeRow);
  }

  /** Closed trades with closed_at in [from, to], oldest first. */
  closedTrades(from: number, to: number): TradeRow[] {
    return (this.db.prepare("SELECT * FROM trades WHERE state='closed' AND closed_at BETWEEN ? AND ? ORDER BY closed_at, id").all(from, to) as Row[]).map(tradeRow);
  }

  /** Closed trades the journal has not filled yet (delay_cost_r is always set by it). */
  unjournaled(limit = 100): TradeRow[] {
    return (this.db.prepare("SELECT * FROM trades WHERE state='closed' AND delay_cost_r IS NULL ORDER BY closed_at, id LIMIT ?").all(limit) as Row[]).map(tradeRow);
  }

  setJournal(id: string, j: JournalFields): void {
    this.db.prepare('UPDATE trades SET delay_cost_r=?, mae_r=?, mfe_r=?, followed_plan=? WHERE id=?')
      .run(j.delayCostR, j.maeR, j.mfeR, j.followedPlan === null ? null : j.followedPlan ? 1 : 0, id);
  }

  orders(tradeId: string): OrderRow[] {
    return (this.db.prepare('SELECT * FROM orders WHERE trade_id=? ORDER BY created_at, client_id').all(tradeId) as Row[]).map(orderRow);
  }

  orderByClientId(clientId: string): OrderRow | undefined {
    const r = this.db.prepare('SELECT * FROM orders WHERE client_id=?').get(clientId) as Row | undefined;
    return r && orderRow(r);
  }

  /** Insert a fill once (fills.id is the venue fill id). Returns true when new. */
  insertFill(orderId: string, f: { id: string; price: Decimal; qty: Decimal; fee: Decimal; feeAsset: string; isMaker: boolean; ts: number }, midAtDecision?: Decimal): boolean {
    const r = this.db.prepare(`INSERT OR IGNORE INTO fills (id, order_id, price, qty, fee, fee_asset, is_maker, mid_at_decision, ts) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(f.id, orderId, toCanonical(f.price), toCanonical(f.qty), toCanonical(f.fee), f.feeAsset, f.isMaker ? 1 : 0, str(midAtDecision), f.ts);
    return Number(r.changes) > 0;
  }

  fills(tradeId: string): FillRow[] {
    const rows = this.db.prepare(`SELECT f.*, o.client_id, o.role, o.side FROM fills f JOIN orders o ON o.id=f.order_id WHERE o.trade_id=? ORDER BY f.ts, f.id`).all(tradeId) as Row[];
    return rows.map((r) => ({
      id: r.id as string, orderId: r.order_id as string, clientId: r.client_id as string, role: r.role as OrderRole, side: r.side as OrderSide,
      price: D(r.price as string), qty: D(r.qty as string), fee: D(r.fee as string), feeAsset: r.fee_asset as string, isMaker: r.is_maker === 1,
      midAtDecision: dec(r.mid_at_decision), ts: r.ts as number,
    }));
  }

  /** One funding settlement for a trade; `amount` is the cash flow (positive = received). Idempotent on (trade, time). */
  insertFunding(tradeId: string, fundingTime: number, rate: Decimal | null, amount: Decimal): void {
    this.db.prepare('INSERT OR IGNORE INTO funding_payments (trade_id, funding_time, rate, amount) VALUES (?,?,?,?)')
      .run(tradeId, fundingTime, rate ? toCanonical(rate) : '', toCanonical(amount));
  }

  funding(tradeId: string): Array<{ fundingTime: number; rate: string; amount: Decimal }> {
    return (this.db.prepare('SELECT * FROM funding_payments WHERE trade_id=? ORDER BY funding_time').all(tradeId) as Row[])
      .map((r) => ({ fundingTime: r.funding_time as number, rate: r.rate as string, amount: D(r.amount as string) }));
  }

  /** Close a trade with its result and cost terms, in one transaction. funding_total is a cost (positive = paid). */
  closeTrade(id: string, r: TradeResult, exitReason: ExitReason, closedAt: number): void {
    tx(this.db, () => {
      this.db.prepare(`UPDATE trades SET state='closed', closed_at=?, exit_reason=?, qty=?, avg_entry=?, avg_exit=?, gross_pnl=?,
        fee_entry=?, fee_exit=?, slip_entry=?, slip_exit=?, funding_total=?, net_pnl=?, gross_r=?, net_r=? WHERE id=?`)
        .run(closedAt, exitReason, toCanonical(r.qty), toCanonical(r.avgEntry), str(r.avgExit), toCanonical(r.grossPnl),
          toCanonical(r.costs.feeIn), toCanonical(r.costs.feeOut), toCanonical(r.costs.slipIn), toCanonical(r.costs.slipOut), toCanonical(r.costs.funding),
          toCanonical(r.netPnl), r.grossR, r.netR, id);
    });
  }

  audit(actor: string, action: string, detail: unknown, now: number): void {
    this.db.prepare('INSERT INTO audit_log (actor, action, detail_json, ts) VALUES (?,?,?,?)').run(actor, action, JSON.stringify(detail ?? null), now);
  }
}
