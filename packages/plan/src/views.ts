import { D, type Decimal } from '@alpha/core';
import type { CardRow } from '@alpha/db';
import { TERMINAL_ORDER_STATES, type BrokerStore, type TradeRow } from '@alpha/broker';
import type { PlanView, PositionView } from '@alpha/snapshot';

/** The level id behind a card ref (`level:L…`); ATR and other refs have none. */
const levelOf = (ref: string): string | undefined => (ref.startsWith('level:') ? ref.slice('level:'.length) : undefined);

export interface TradeViews {
  position: PositionView;
  plan?: PlanView;
  /** the stop's level id when the stop sits on a level: the trade's invalidation level */
  stopLevelId?: string;
  /** the working stop price (the latest live stop order, else the card's stop) */
  stopPrice?: Decimal;
}

/**
 * The position and plan lines of one open trade for its snapshot (WP-24: the guardian annotates a trade from its
 * triage view). The stop and targets print as level ids when the card put them on levels; an ATR stop prints as
 * `atr`. R open is from the entry fills' VWAP against the card's initial stop.
 */
export function tradeViews(store: BrokerStore, tr: TradeRow, card: CardRow | undefined, mark: Decimal | undefined): TradeViews | undefined {
  const fills = store.fills(tr.id).filter((f) => f.role === 'en');
  const qty = fills.reduce((a, f) => a.plus(f.qty), D(0));
  const entry = tr.avgEntry ?? (qty.gt(0) ? fills.reduce((a, f) => a.plus(f.price.mul(f.qty)), D(0)).div(qty) : undefined);
  if (!entry) return undefined;
  const sl = store.orders(tr.id).filter((o) => o.role === 'sl' && !TERMINAL_ORDER_STATES.includes(o.state)).at(-1);
  const stopPrice = sl?.triggerPrice ?? (card ? D(card.stopPrice) : undefined);
  const stopLevelId = card ? levelOf(card.stopRef) : undefined;
  const risk = card ? entry.minus(card.stopPrice).abs() : undefined;
  const dir = tr.side === 'long' ? 1 : -1;
  const rOpen = mark && risk?.gt(0) ? mark.minus(entry).mul(dir).div(risk).toNumber() : 0;
  const position: PositionView = {
    id: tr.id,
    side: tr.side,
    entry,
    stopLevelId: stopLevelId ?? 'atr',
    targetLevelIds: (card?.targetRefs ?? []).map(levelOf).filter((x): x is string => !!x),
    rOpen,
    liqDistPct: card?.liqDistPct ?? null,
    riskPct: card?.riskPct ?? 0,
  };
  const plan: PlanView | undefined = stopLevelId ? { invalidation: `close ${tr.side === 'long' ? 'below' : 'above'} the stop level`, levelId: stopLevelId } : undefined;
  return { position, ...(plan ? { plan } : {}), ...(stopLevelId ? { stopLevelId } : {}), ...(stopPrice ? { stopPrice } : {}) };
}
