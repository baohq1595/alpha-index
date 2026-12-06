// Trading-state job and owner state commands (design: Risk engine → Trading states; R1 exit: daily and weekly stops).
// Every minute the server reads the paper account and feeds the state machine in @alpha/risk:
// - a loss stop whose period is over lifts first (daily at 00:00 UTC, weekly at Monday 00:00 UTC, counted from the
//   transition that set it), so a new day starts ACTIVE unless the week's limit is still hit;
// - then drawdown ≥ reducingDrawdownPct from the realised equity peak, the weekly loss limit, the daily loss limit
//   (weekly before daily, so the longer stop is the one recorded). Losses are realised R in the period plus the open
//   trades' current loss, as the risk engine counts them;
// - each change is written to risk_state_log and sent as an alert. REDUCING blocks new entries in the risk engine
//   (STATE code) and keeps exits, stops and reduce-only orders working.
// /halt moves ACTIVE → REDUCING; /resume lifts a halt or drawdown stop (a loss stop lifts only when its period ends).
// Paper has no exchange account to reconcile, so a paper /resume counts as clean.
import { DAY_MS, type CommandReply, type InboundCommand, type OutboundMessage } from '@alpha/core';
import { escapeHtml } from '@alpha/notify';
import type { BrokerStore } from '@alpha/broker';
import { RiskStateStore, type StateEvent, type Transition } from '@alpha/risk';
import { accountContext, tradeInstrument, type ContextSources } from './context.ts';

const dayStart = (t: number) => Math.floor(t / DAY_MS) * DAY_MS;
const weekStart = (t: number) => {
  const d = dayStart(t);
  return d - ((new Date(d).getUTCDay() + 6) % 7) * DAY_MS;
};

const REASON_WORDS: Record<string, string> = {
  start: 'start', resume: 'owner /resume', loss_period_end: 'the loss period ended',
  drawdown: 'drawdown from the equity peak', loss_daily: 'daily loss limit', loss_weekly: 'weekly loss limit', halt: 'owner /halt',
  panic: '/panic', ban_418: 'venue ban (418)', recon_mismatch: 'reconciliation mismatch', non_usdt_collateral: 'non-USDT collateral',
};

export interface StateTickResult {
  changes: Transition[];
  equity: number;
  peak: number;
  drawdownPct: number;
  lossTodayR: number;
  lossWeekR: number;
  heatPct: number;
}

/** The account numbers the state rules and /status read. */
export function accountNumbers(sources: ContextSources, now: number) {
  const a = accountContext(sources, now, () => null);
  const equity = a.equity.toNumber();
  const peak = a.peakEquity.toNumber();
  const openRisk = a.open.reduce((s, p) => s + p.riskAmount.toNumber(), 0);
  return {
    equity, peak, lossTodayR: a.lossTodayR, lossWeekR: a.lossWeekR, openTrades: a.open.length,
    drawdownPct: peak > 0 ? Math.max(0, ((peak - equity) / peak) * 100) : 0,
    heatPct: equity > 0 ? (openRisk / equity) * 100 : 0,
  };
}

/** One pass of the state rules. `notify` gets one alert per change. */
export async function riskStateTick(o: {
  sources: ContextSources;
  risk?: RiskStateStore;
  now: number;
  notify?: (m: OutboundMessage) => Promise<void>;
}): Promise<StateTickResult> {
  const risk = o.risk ?? new RiskStateStore(o.sources.trading);
  const { config } = o.sources.trading.riskConfig();
  const n = accountNumbers(o.sources, o.now);
  const changes: Transition[] = [];
  const apply = async (e: StateEvent, note: string) => {
    const from = risk.current();
    const t = risk.apply(e, 'risk-job', o.now, config, note);
    if (!t.changed) return;
    changes.push(t);
    await o.notify?.({
      html: `<b>Trading state: ${from.state} → ${t.state}</b>\n${escapeHtml(REASON_WORDS[t.reason] ?? t.reason)}: ${escapeHtml(note)}\n`
        + (t.state === 'ACTIVE' ? 'New entries allowed again.' : 'New entries are blocked; exits, stops and reduce-only orders still work.'),
      severity: t.state === 'ACTIVE' ? 'info' : 'high', key: `risk_state:${t.state}:${t.reason}`, audience: 'owner',
    });
  };

  const cur = risk.current();
  if (cur.state === 'REDUCING' && (cur.reason === 'loss_daily' || cur.reason === 'loss_weekly')) {
    const since = o.sources.trading.db.prepare('SELECT ts FROM risk_state_log ORDER BY id DESC LIMIT 1').get() as { ts: number } | undefined;
    const period = cur.reason === 'loss_daily' ? 'daily' : 'weekly';
    const start = period === 'daily' ? dayStart : weekStart;
    if (since && start(o.now) > start(since.ts)) await apply({ kind: 'loss_period_end', period }, `new ${period === 'daily' ? 'day' : 'week'} (UTC)`);
  }
  await apply({ kind: 'drawdown', drawdownPct: n.drawdownPct }, `equity ${n.equity.toFixed(2)} is ${n.drawdownPct.toFixed(1)}% below its peak ${n.peak.toFixed(2)} (limit ${config.reducingDrawdownPct}%)`);
  if (n.lossWeekR >= config.weeklyLossR) await apply({ kind: 'loss_limit', period: 'weekly' }, `loss this week ${n.lossWeekR.toFixed(2)} R ≥ ${config.weeklyLossR} R`);
  if (n.lossTodayR >= config.dailyLossR) await apply({ kind: 'loss_limit', period: 'daily' }, `loss today ${n.lossTodayR.toFixed(2)} R ≥ ${config.dailyLossR} R`);
  return { changes, equity: n.equity, peak: n.peak, drawdownPct: n.drawdownPct, lossTodayR: n.lossTodayR, lossWeekR: n.lossWeekR, heatPct: n.heatPct };
}

/** What /panic needs from the broker and the reconciler (live desk, R3). */
export interface PanicDeps {
  sources: ContextSources;
  broker?: { flattenAll(reason: 'panic' | 'halt'): Promise<void> };
  store: BrokerStore;
  now: () => number;
  /** wall-clock ms for the timing in the reply (default Date.now) */
  wallMs?: () => number;
}
export interface PanicResult { state: string; flat: boolean; openTrades: number; ms: number; error?: string }

/**
 * /panic (F3, WP-31): HALTED first, so nothing new can open while it runs, then every active trade is closed
 * reduce-only at market (unfilled entries are cancelled). The exchange stops stay until each close fills.
 */
export async function panic(o: PanicDeps, actor: string): Promise<PanicResult> {
  const wall = o.wallMs ?? Date.now;
  const t0 = wall();
  const risk = new RiskStateStore(o.sources.trading);
  const t = risk.apply({ kind: 'panic' }, actor, o.now(), o.sources.trading.riskConfig().config);
  let error: string | undefined;
  try {
    await o.broker?.flattenAll('panic');
  } catch (e) {
    error = (e as Error).message;
  }
  const open = o.store.activeTrades().length;
  const res: PanicResult = { state: t.state, flat: open === 0, openTrades: open, ms: wall() - t0, ...(error ? { error } : {}) };
  o.sources.trading.audit(actor, 'panic', res, o.now());
  return res;
}

/** /halt, /resume, /panic and /pos (owner only; the router enforces it). */
export function stateCommands(o: {
  sources: ContextSources; store: BrokerStore; now: () => number; mode: string;
  /** the live broker; without it /panic only halts (paper: the paper broker) */
  broker?: PanicDeps['broker'];
  /** a reconciliation pass; /resume from HALTED needs one with no mismatch (live). Paper has no account to reconcile. */
  reconcile?: () => Promise<{ mismatches: unknown[] }>;
}) {
  const risk = new RiskStateStore(o.sources.trading);
  const actor = (cmd: InboundCommand) => `owner:msg${cmd.messageId}`;
  const reply = (t: Transition, what: string): CommandReply => ({
    html: t.refused ? `${what}: not done. ${escapeHtml(t.refused)}.`
      : t.changed ? `${what}: trading state is now <b>${t.state}</b> (${escapeHtml(REASON_WORDS[t.reason] ?? t.reason)}).`
        : `${what}: nothing to change, trading state is <b>${t.state}</b>.`,
  });
  return {
    async halt(cmd: InboundCommand): Promise<CommandReply> {
      const t = risk.apply({ kind: 'halt' }, actor(cmd), o.now(), o.sources.trading.riskConfig().config, cmd.args.trim() || undefined);
      return reply(t, '/halt');
    },
    async resume(cmd: InboundCommand): Promise<CommandReply> {
      // paper has no exchange account to reconcile; live runs a reconciliation pass and needs it clean
      let clean = o.mode === 'paper';
      if (!clean && o.reconcile) clean = (await o.reconcile().catch(() => ({ mismatches: ['reconcile failed'] }))).mismatches.length === 0;
      const t = risk.apply({ kind: 'resume', cleanReconciliation: clean }, actor(cmd), o.now(), o.sources.trading.riskConfig().config);
      return reply(t, '/resume');
    },
    async panic(cmd: InboundCommand): Promise<CommandReply> {
      const r = await panic({ sources: o.sources, store: o.store, now: o.now, ...(o.broker ? { broker: o.broker } : {}) }, actor(cmd));
      const head = r.flat ? `<b>PANIC</b>: flat in ${(r.ms / 1000).toFixed(1)} s` : `<b>PANIC</b>: <b>${r.openTrades} trade(s) not flat</b> after ${(r.ms / 1000).toFixed(1)} s`;
      return { html: `${head}. Trading state <b>${r.state}</b>; /resume needs a clean reconciliation.${r.error ? ` Error: ${escapeHtml(r.error)}` : ''}` };
    },
    async pos(): Promise<CommandReply> {
      return { html: positionsHtml(o.sources, o.store, o.now()) };
    },
  };
}

const fmt = (x: number) => (Math.abs(x) >= 100 ? x.toFixed(2) : x.toPrecision(6).replace(/\.?0+$/, ''));
const sr = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} R`;

/** /pos: each open trade with its result now, and how far the stop and the targets are, in R. */
export function positionsHtml(sources: ContextSources, store: BrokerStore, now: number): string {
  const trades = store.activeTrades();
  const n = accountNumbers(sources, now);
  const head = `<b>Open trades: ${trades.length}</b> · heat ${n.heatPct.toFixed(1)}% · loss today ${n.lossTodayR.toFixed(2)} R · this week ${n.lossWeekR.toFixed(2)} R`;
  if (!trades.length) return head;
  const lines = trades.map((t) => {
    const fills = store.fills(t.id).filter((f) => f.role === 'en');
    const qty = fills.reduce((a, f) => a + f.qty.toNumber(), 0);
    const entry = qty > 0 ? fills.reduce((a, f) => a + f.price.toNumber() * f.qty.toNumber(), 0) / qty : NaN;
    const rUnit = qty > 0 ? t.riskAmount.toNumber() / qty : NaN;
    const sign = t.side === 'long' ? 1 : -1;
    const mark = sources.mark(tradeInstrument(t))?.price.toNumber();
    const live = store.orders(t.id).filter((o) => !['filled', 'cancelled', 'rejected', 'expired'].includes(o.state));
    const level = (o: { triggerPrice: { toNumber(): number } | null; price: { toNumber(): number } | null }) => o.triggerPrice?.toNumber() ?? o.price?.toNumber() ?? NaN;
    const stop = live.find((o) => o.role === 'sl');
    const targets = live.filter((o) => o.role === 'tp1' || o.role === 'tp2');
    const parts = [`<b>${escapeHtml(t.symbol)}</b> ${t.side.toUpperCase()} ${fmt(qty)} @ ${fmt(entry)}`];
    if (mark !== undefined && Number.isFinite(rUnit)) parts.push(`now ${fmt(mark)} (${sr((sign * (mark - entry)) / rUnit)})`);
    if (stop && mark !== undefined) parts.push(`stop ${fmt(level(stop))} (${(Math.abs(mark - level(stop)) / rUnit).toFixed(2)} R away)`);
    else parts.push('<b>no working stop</b>');
    for (const tp of targets) if (mark !== undefined) parts.push(`${tp.role} ${fmt(level(tp))} (${(Math.abs(level(tp) - mark) / rUnit).toFixed(2)} R away)`);
    if (t.familyVersionId) parts.push(escapeHtml(t.familyVersionId));
    return parts.join(' · ');
  });
  return [head, ...lines].join('\n');
}
