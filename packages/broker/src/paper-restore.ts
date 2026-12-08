// Paper restart recovery: put the open trades' positions and working orders back on the simulated venue.
import { D, instrumentId, ZERO, type Decimal, type InstrumentId, type OrderIntent, type VenueId } from '@alpha/core';
import type { PaperExecution } from './paper-execution.ts';
import type { BrokerStore, OrderRow } from './store.ts';
import type { TradeBroker } from './trade-broker.ts';

const WORKING = new Set<OrderRow['state']>(['working', 'partially_filled']);

/**
 * Rebuild the paper venue's state from the trade store, at startup and before the broker's first sync:
 * - each active trade's position: its open quantity from stored fills (the broker's own count), at the average entry;
 * - each of its orders the store saw working (stop, targets, a resting entry), with what had filled.
 * Then each trade gets the broker's restart recovery (`ensureProtected`): a missing stop is placed again, and a trade
 * that was closing ('exiting', 'emergency') gets its close sent again.
 */
export async function restorePaper(o: { paper: PaperExecution; broker: TradeBroker; store: BrokerStore; venue: VenueId }): Promise<{ trades: number; positions: number; orders: number }> {
  const trades = o.store.activeTrades(o.venue);
  const net = new Map<InstrumentId, { qty: Decimal; cost: Decimal }>();
  const orders: Array<{ intent: OrderIntent; filledQty: Decimal; avgPrice?: Decimal }> = [];
  for (const t of trades) {
    const instrument = instrumentId(o.venue, t.symbol);
    const fills = o.store.fills(t.id);
    const open = o.broker.openQty(t.id);
    if (open.gt(0)) {
      const entries = fills.filter((f) => f.role === 'en');
      const qtyIn = entries.reduce((a, f) => a.plus(f.qty), ZERO);
      const avg = qtyIn.gt(0) ? entries.reduce((a, f) => a.plus(f.price.mul(f.qty)), ZERO).div(qtyIn) : (t.avgEntry ?? ZERO);
      const signed = t.side === 'long' ? open : open.neg();
      const cur = net.get(instrument) ?? { qty: ZERO, cost: ZERO };
      net.set(instrument, { qty: cur.qty.plus(signed), cost: cur.cost.plus(avg.mul(open)) });
    }
    for (const r of o.store.orders(t.id)) {
      if (!WORKING.has(r.state)) continue;
      const mine = fills.filter((f) => f.clientId === r.clientId);
      const filledQty = mine.reduce((a, f) => a.plus(f.qty), ZERO);
      const avgPrice = filledQty.gt(0) ? mine.reduce((a, f) => a.plus(f.price.mul(f.qty)), ZERO).div(filledQty) : undefined;
      orders.push({ intent: intentOf(r, instrument), filledQty, ...(avgPrice ? { avgPrice } : {}) });
    }
  }
  const positions = [...net].filter(([, p]) => !p.qty.isZero())
    .map(([instrument, p]) => ({ instrument, qty: p.qty, entryPrice: p.cost.div(p.qty.abs()) }));
  o.paper.restore({ positions, orders });
  for (const t of trades) await o.broker.ensureProtected(t.id);
  return { trades: trades.length, positions: positions.length, orders: orders.length };
}

function intentOf(r: OrderRow, instrument: InstrumentId): OrderIntent {
  return {
    clientId: r.clientId, instrument, role: r.role, side: r.side, type: r.type,
    ...(r.qty ? { qty: D(r.qty) } : {}), ...(r.price ? { price: D(r.price) } : {}), ...(r.triggerPrice ? { triggerPrice: D(r.triggerPrice) } : {}),
    ...(r.tif ? { tif: r.tif as NonNullable<OrderIntent['tif']> } : {}),
    reduceOnly: r.reduceOnly, closePosition: r.closePosition,
    ...(r.workingType === 'mark' || r.workingType === 'last' ? { workingType: r.workingType } : {}),
  };
}
