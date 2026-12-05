// Trade journal (WP-20, design: Ledger and journal): after a trade closes, fill in what the PnL alone does not say.
// - delay_cost_r: what waiting for the owner's tap cost. The card's entry is the price when the card was made; the
//   entry fill's mid-at-decision is the price `approvals.latency_ms` later, when the tap arrived. The adverse move
//   between the two, in R. Slippage is measured from that later mid, so the two never count the same move. Auto paper
//   trades and cards with no approval have no wait: 0.
// - mae_r / mfe_r: the worst move against the trade (<= 0) and the best move for it (>= 0) while it was open, in R from
//   the average entry. Measured on the finest stored bars that lie wholly inside the trade, plus the fill prices; a
//   wick inside the partial bars at entry or exit is missed (understated, never overstated).
// - followed_plan: 1 when the plan's own exits closed it (stop, target, trail, time stop, a risk rule, the guardian's
//   delisting close, an emergency flatten); 0 when the owner closed it by hand, /panic, a liquidation (the stop should
//   have gone first), an ADL or a close outside the desk.
// R is the trade's risk amount over its quantity, the same unit as net_r.
import { TF_MS, type Candle, type Logger, type Tf } from '@alpha/core';
import type { CardRepo, MarketRepo } from '@alpha/db';
import type { BrokerStore, ExitReason, JournalFields, TradeRow } from '@alpha/broker';
import { escapeHtml } from '@alpha/notify';
import { tradeInstrument } from './context.ts';

/** finest first (the stored timeframes) */
export const JOURNAL_TFS: Tf[] = ['15m', '1h', '4h', '1d'];

const FOLLOWED: Record<ExitReason, boolean> = {
  stop: true, target: true, trail: true, time: true, rule: true, delisting: true, emergency: true,
  owner: false, panic: false, liquidation: false, adl: false, external: false,
};

export interface JournalInput {
  trade: TradeRow;
  /** entry fills: price and the mid at the moment the order was decided */
  entries: Array<{ price: number; qty: number; midAtDecision: number | null }>;
  exits: Array<{ price: number }>;
  card?: { entryPrice: string; createdAt: number } | undefined;
  approval?: { decision: string; latencyMs: number | null } | undefined;
  /** bars wholly inside [openedAt, closedAt] */
  bars: Array<Pick<Candle, 'high' | 'low'>>;
}

export function journalFields(j: JournalInput): JournalFields {
  const t = j.trade;
  const qty = j.entries.reduce((a, f) => a + f.qty, 0);
  const entry = qty > 0 ? j.entries.reduce((a, f) => a + f.price * f.qty, 0) / qty : t.avgEntry?.toNumber() ?? NaN;
  const rUnit = qty > 0 ? t.riskAmount.toNumber() / qty : NaN; // price move worth 1 R
  const sign = t.side === 'long' ? 1 : -1;
  const inR = (move: number) => (Number.isFinite(rUnit) && rUnit > 0 ? (sign * move) / rUnit : null);

  let delayCostR = 0;
  const waited = j.approval?.decision === 'approve' && (j.approval.latencyMs ?? 0) > 0;
  const mid = j.entries.find((f) => f.midAtDecision !== null)?.midAtDecision ?? null;
  if (waited && j.card && mid !== null) delayCostR = inR(mid - Number(j.card.entryPrice)) ?? 0;

  const highs = [...j.bars.map((b) => b.high.toNumber()), ...j.entries.map((f) => f.price), ...j.exits.map((f) => f.price)];
  const lows = [...j.bars.map((b) => b.low.toNumber()), ...j.entries.map((f) => f.price), ...j.exits.map((f) => f.price)];
  let maeR: number | null = null;
  let mfeR: number | null = null;
  if (highs.length && Number.isFinite(entry)) {
    const up = inR(Math.max(...highs) - entry);
    const down = inR(Math.min(...lows) - entry);
    if (up !== null && down !== null) {
      const [against, forIt] = t.side === 'long' ? [down, up] : [up, down];
      maeR = Math.min(0, against);
      mfeR = Math.max(0, forIt);
    }
  }
  return { delayCostR: round4(delayCostR), maeR: maeR === null ? null : round4(maeR), mfeR: mfeR === null ? null : round4(mfeR), followedPlan: t.exitReason ? FOLLOWED[t.exitReason] : null };
}

const round4 = (x: number) => Math.round(x * 1e4) / 1e4 || 0;

/** The finest timeframe with bars wholly inside the trade. */
function barsInside(market: MarketRepo, t: TradeRow): Candle[] {
  if (t.openedAt === null || t.closedAt === null) return [];
  const inst = tradeInstrument(t);
  for (const tf of JOURNAL_TFS) {
    if (t.closedAt - t.openedAt < TF_MS[tf]) continue;
    const bars = market.candles(inst, tf, t.openedAt, t.closedAt).filter((b) => b.openTime >= t.openedAt! && b.closeTime <= t.closedAt!);
    if (bars.length) return bars;
  }
  return [];
}

/** Fill the journal fields of every closed trade that lacks them. Returns how many were written. */
export function journalClosedTrades(o: { store: BrokerStore; cards: CardRepo; market: MarketRepo; log?: Logger }): number {
  let n = 0;
  for (const t of o.store.unjournaled()) {
    const fills = o.store.fills(t.id);
    const card = o.cards.byTrade(t.id);
    const approval = card ? o.cards.approvals(card.id).filter((a) => a.decision === 'approve' || a.decision === 'auto_paper').at(-1) : undefined;
    const j = journalFields({
      trade: t,
      entries: fills.filter((f) => f.role === 'en').map((f) => ({ price: f.price.toNumber(), qty: f.qty.toNumber(), midAtDecision: f.midAtDecision?.toNumber() ?? null })),
      exits: fills.filter((f) => f.role !== 'en').map((f) => ({ price: f.price.toNumber() })),
      card, approval, bars: barsInside(o.market, t),
    });
    o.store.setJournal(t.id, j);
    n++;
  }
  if (n) o.log?.info({ trades: n }, 'journal: trades filled');
  return n;
}

// ---- /pnl ----

export interface PnlSummary {
  days: number | null;
  trades: number;
  netUsd: number;
  grossUsd: number;
  feesUsd: number;
  slippageUsd: number;
  fundingUsd: number;
  netR: number;
  grossR: number;
  delayCostR: number;
  followed: number;
  judged: number;
  meanMaeR: number | null;
  meanMfeR: number | null;
  byFamily: Array<{ family: string; trades: number; netR: number; netUsd: number }>;
}

const num = (d: { toNumber(): number } | null) => d?.toNumber() ?? 0;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function pnlSummary(store: BrokerStore, now: number, days: number | null): PnlSummary {
  const trades = store.closedTrades(days === null ? 0 : now - days * TF_MS['1d'], now);
  const fam = new Map<string, { trades: number; netR: number; netUsd: number }>();
  for (const t of trades) {
    const k = t.familyVersionId ?? 'owner / no family';
    const f = fam.get(k) ?? { trades: 0, netR: 0, netUsd: 0 };
    f.trades++; f.netR += t.netR ?? 0; f.netUsd += num(t.netPnl);
    fam.set(k, f);
  }
  const judged = trades.filter((t) => t.followedPlan !== null);
  return {
    days, trades: trades.length,
    netUsd: trades.reduce((a, t) => a + num(t.netPnl), 0),
    grossUsd: trades.reduce((a, t) => a + num(t.grossPnl), 0),
    feesUsd: trades.reduce((a, t) => a + num(t.feeEntry) + num(t.feeExit), 0),
    slippageUsd: trades.reduce((a, t) => a + num(t.slipEntry) + num(t.slipExit), 0),
    fundingUsd: trades.reduce((a, t) => a + num(t.fundingTotal), 0),
    netR: trades.reduce((a, t) => a + (t.netR ?? 0), 0),
    grossR: trades.reduce((a, t) => a + (t.grossR ?? 0), 0),
    delayCostR: trades.reduce((a, t) => a + (t.delayCostR ?? 0), 0),
    followed: judged.filter((t) => t.followedPlan).length, judged: judged.length,
    meanMaeR: mean(trades.flatMap((t) => (t.maeR === null ? [] : [t.maeR]))),
    meanMfeR: mean(trades.flatMap((t) => (t.mfeR === null ? [] : [t.mfeR]))),
    byFamily: [...fam.entries()].map(([family, f]) => ({ family, ...f })).sort((a, b) => b.netR - a.netR),
  };
}

const usd = (x: number) => `${x < 0 ? '−' : ''}$${Math.abs(x).toFixed(2)}`;
const r = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} R`;

/** `/pnl [7d|30d|all]`: costs are shown as what they took away (fees, slippage, funding paid). */
export function pnlHtml(s: PnlSummary, mode: string): string {
  const head = `<b>PnL, ${s.days === null ? 'all time' : `last ${s.days} days`}</b> (${escapeHtml(mode)})`;
  if (!s.trades) return `${head}\nNo closed trades in this window.`;
  const lines = [
    head,
    `${s.trades} closed trade${s.trades === 1 ? '' : 's'}: net <b>${usd(s.netUsd)}</b> (${r(s.netR)})`,
    `Before costs ${usd(s.grossUsd)} (${r(s.grossR)})`,
    `Costs: fees ${usd(-s.feesUsd)} · slippage ${usd(-s.slippageUsd)} · funding ${usd(-s.fundingUsd)}`,
    `Waiting for approval: ${r(-s.delayCostR)} (price moved between the card and the tap)`,
    `Plan followed on ${s.followed} of ${s.judged}`,
    s.meanMaeR === null ? '' : `Average worst point ${r(s.meanMaeR)}, average best point ${r(s.meanMfeR ?? 0)}`,
    '',
    '<b>By strategy</b>',
    ...s.byFamily.map((f) => `${escapeHtml(f.family)}: ${f.trades} · ${r(f.netR)} · ${usd(f.netUsd)}`),
  ];
  return lines.filter((l, k) => l !== '' || k > 0).join('\n');
}

/** Parse `/pnl` arguments: 7d (default), 30d, Nd up to 365, or all. */
export function pnlWindow(args: string): number | null {
  const a = args.trim().toLowerCase();
  if (a === 'all') return null;
  const m = /^(\d{1,3})d?$/.exec(a);
  return m ? Math.min(365, Math.max(1, Number(m[1]))) : 7;
}
