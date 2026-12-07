// The journal for the web desk: the /pnl numbers plus one row per closed trade, so the owner can review trades
// (costs, worst and best point, waiting cost, whether the plan's exits ran) without Telegram.
import { TF_MS } from '@alpha/core';
import type { CardRepo } from '@alpha/db';
import type { BrokerStore, TradeRow } from '@alpha/broker';
import { pnlSummary, type PnlSummary } from './journal.ts';
import { tradeInstrument } from './context.ts';

export interface JournalTrade {
  id: string;
  instrument: string;
  side: 'long' | 'short';
  /** the strategy version, or ticket (the web trade ticket), chat (a copilot card) or owner (/plan, other owner cards) */
  source: string;
  openedAt: number | null;
  closedAt: number | null;
  qty: number | null;
  entry: number | null;
  exit: number | null;
  riskAmount: number;
  exitReason: string | null;
  netR: number | null;
  grossR: number | null;
  netUsd: number | null;
  feesUsd: number;
  slippageUsd: number;
  fundingUsd: number;
  maeR: number | null;
  mfeR: number | null;
  delayCostR: number | null;
  followedPlan: boolean | null;
}

export interface JournalView {
  summary: PnlSummary;
  /** like summary.byFamily, but owner trades split into ticket / chat / owner */
  bySource: Array<{ source: string; trades: number; netR: number; netUsd: number; wins: number }>;
  /** newest close first */
  trades: JournalTrade[];
}

const n = (d: { toNumber(): number } | null) => (d === null ? null : d.toNumber());
const z = (d: { toNumber(): number } | null) => d?.toNumber() ?? 0;

export function tradeSource(t: Pick<TradeRow, 'familyVersionId' | 'id'>, cards: CardRepo): string {
  if (t.familyVersionId) return t.familyVersionId;
  const card = cards.byTrade(t.id);
  return card?.detail.source === 'web_ticket' ? 'ticket' : card?.draftedBy === 'llm' ? 'chat' : 'owner';
}

export function journalView(store: BrokerStore, cards: CardRepo, now: number, days: number | null): JournalView {
  const rows = store.closedTrades(days === null ? 0 : now - days * TF_MS['1d'], now);
  const trades: JournalTrade[] = rows.map((t) => ({
    id: t.id, instrument: tradeInstrument(t), side: t.side, source: tradeSource(t, cards),
    openedAt: t.openedAt, closedAt: t.closedAt, qty: n(t.qty), entry: n(t.avgEntry), exit: n(t.avgExit), riskAmount: t.riskAmount.toNumber(),
    exitReason: t.exitReason, netR: t.netR, grossR: t.grossR, netUsd: n(t.netPnl),
    feesUsd: z(t.feeEntry) + z(t.feeExit), slippageUsd: z(t.slipEntry) + z(t.slipExit), fundingUsd: z(t.fundingTotal),
    maeR: t.maeR, mfeR: t.mfeR, delayCostR: t.delayCostR, followedPlan: t.followedPlan,
  })).sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0));
  const by = new Map<string, { trades: number; netR: number; netUsd: number; wins: number }>();
  for (const t of trades) {
    const s = by.get(t.source) ?? { trades: 0, netR: 0, netUsd: 0, wins: 0 };
    s.trades++; s.netR += t.netR ?? 0; s.netUsd += t.netUsd ?? 0; if ((t.netR ?? 0) > 0) s.wins++;
    by.set(t.source, s);
  }
  return {
    summary: pnlSummary(store, now, days),
    bySource: [...by.entries()].map(([source, s]) => ({ source, ...s })).sort((a, b) => b.netR - a.netR),
    trades,
  };
}
