// A backtest run's broker store as it stood at a moment (WP-28): the guardian rules read orders and fills, so a replay at
// time t must see the stop that was working at t, not the final rows. Rows are loaded once per trade.
import { TERMINAL_ORDER_STATES, type BrokerStore, type FillRow, type OrderRow, type TradeRow } from '@alpha/broker';

export class AsOfStore {
  private t = 0;
  private readonly orderCache = new Map<string, OrderRow[]>();
  private readonly fillCache = new Map<string, FillRow[]>();

  constructor(private readonly store: BrokerStore) {}

  at(t: number): this {
    this.t = t;
    return this;
  }

  /** orders created by t; one that ended after t is still working at t */
  orders(tradeId: string): OrderRow[] {
    let all = this.orderCache.get(tradeId);
    if (!all) this.orderCache.set(tradeId, (all = this.store.orders(tradeId)));
    return all.filter((o) => o.createdAt <= this.t).map((o) => (TERMINAL_ORDER_STATES.includes(o.state) && o.updatedAt > this.t ? { ...o, state: 'working' as const } : o));
  }

  fills(tradeId: string): FillRow[] {
    let all = this.fillCache.get(tradeId);
    if (!all) this.fillCache.set(tradeId, (all = this.store.fills(tradeId)));
    return all.filter((f) => f.ts <= this.t);
  }

  /** the trade as it was while open (state open, no exit yet) */
  trade(tr: TradeRow): TradeRow {
    return { ...tr, state: 'open', closedAt: null, exitReason: null, avgExit: null };
  }

  /** drop a trade's cached rows once its replay is done */
  forget(tradeId: string): void {
    this.orderCache.delete(tradeId);
    this.fillCache.delete(tradeId);
  }

  /** this view in the BrokerStore shape the guardian rules and tradeViews read (orders, fills, trade) */
  asBrokerStore(): BrokerStore {
    return { orders: (id: string) => this.orders(id), fills: (id: string) => this.fills(id) } as unknown as BrokerStore;
  }
}
