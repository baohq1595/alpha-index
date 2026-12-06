// Open trades as data for the web desk: entry, size, working stop and targets, and the result now in R and USD.
// The same numbers /pos prints, from the broker store and the mark.
import type { CardRepo } from '@alpha/db';
import { TERMINAL_ORDER_STATES, type BrokerStore } from '@alpha/broker';
import type { ContextSources } from './context.ts';
import { tradeInstrument } from './context.ts';

export interface OpenTradeView {
  id: string;
  instrument: string;
  side: 'long' | 'short';
  state: string;
  qty: number;
  entry: number | null;
  mark: number | null;
  stop: number | null;
  targets: number[];
  riskAmount: number;
  /** result now: R against the trade's risk amount, and unrealised USD before exit costs */
  rNow: number | null;
  pnlNow: number | null;
  openedAt: number | null;
  /** the family behind it, or 'owner' for a /plan, chat or ticket card */
  source: string;
}

export function openTradesView(sources: ContextSources, store: BrokerStore, cards: CardRepo): OpenTradeView[] {
  return store.activeTrades().map((t) => {
    const fills = store.fills(t.id).filter((f) => f.role === 'en');
    const qty = fills.reduce((a, f) => a + f.qty.toNumber(), 0);
    const entry = qty > 0 ? fills.reduce((a, f) => a + f.price.toNumber() * f.qty.toNumber(), 0) / qty : null;
    const instrument = tradeInstrument(t);
    const mark = sources.mark(instrument)?.price.toNumber() ?? null;
    const live = store.orders(t.id).filter((o) => !TERMINAL_ORDER_STATES.includes(o.state));
    const px = (o: (typeof live)[number]) => o.triggerPrice?.toNumber() ?? o.price?.toNumber() ?? null;
    const sl = live.filter((o) => o.role === 'sl').at(-1);
    const sign = t.side === 'long' ? 1 : -1;
    const risk = t.riskAmount.toNumber();
    const pnlNow = entry !== null && mark !== null ? sign * (mark - entry) * qty : null;
    const card = t.cardId ? cards.get(t.cardId) : undefined;
    return {
      id: t.id, instrument, side: t.side, state: t.state, qty, entry, mark,
      stop: sl ? px(sl) : null,
      targets: live.filter((o) => o.role === 'tp1' || o.role === 'tp2').map(px).filter((x): x is number => x !== null),
      riskAmount: risk, rNow: pnlNow !== null && risk > 0 ? pnlNow / risk : null, pnlNow, openedAt: t.openedAt,
      source: t.familyVersionId ?? (card?.detail.source === 'web_ticket' ? 'ticket' : card?.draftedBy === 'llm' ? 'chat' : 'owner'),
    };
  });
}
