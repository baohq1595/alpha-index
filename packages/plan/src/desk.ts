// The plan desk (F6): a signal becomes a stored plan card through the plan builder and the risk engine. A paper family's
// card executes at once on the paper broker (samples accumulate without the owner). A card the owner asks for (/plan)
// goes to Telegram with Approve / Reject; on Approve the risk check runs again on fresh data and the card is refused if
// its TTL has passed or the price moved more than maxDriftR × the stop distance from the planned entry. Every decision
// is written to `approvals` with its latency. A live desk (R3, mode 'live') trades live families and never executes without Approve.
import { randomBytes } from 'node:crypto';
import { D, floorToStep, isTf, newId, TF_MS, ZERO, type Clock, type Decimal, type Instrument, type InstrumentId, type Logger, type MessageEdit, type OutboundMessage, type Tf } from '@alpha/core';
import type { ApprovalChannel, CardRepo, CardRow, SignalRepo } from '@alpha/db';
import type { TradeBroker } from '@alpha/broker';
import { checkDraft, MAX_TARGETS, type PlanCard, type Rejection, type RiskInput } from '@alpha/risk';
import type { SignalFamily } from '@alpha/signals';
import { buildDraft, type BuiltDraft, roundAway, roundToward, VOL_MULTIPLIER_FAMILIES } from './builder.ts';
import { accountContext, beta60d, marketContext, type ContextSources } from './context.ts';
import { escapeHtml } from '@alpha/notify';
import { cardHtml } from './render.ts';
import { CARD_CHART, cardChartSpec, type DeskChart } from './chart.ts';
import { eventFacts } from '@alpha/snapshot';

export interface DeskOptions {
  sources: ContextSources;
  cards: CardRepo;
  signals: SignalRepo;
  families: readonly SignalFamily<unknown>[];
  /** the broker of this process (paper or live); null when it has none */
  broker: TradeBroker | null;
  /**
   * paper (default): paper families, their cards execute at once. live (R3): live and live_half families only, the
   * risk engine checks with broker 'live' (live_half at half risk) and every card waits for the owner's Approve.
   */
  mode?: 'paper' | 'live';
  clock: Clock;
  /** sends a card or a notice to the owner; omitted when no notifier is running */
  notify?: (msg: OutboundMessage) => Promise<void>;
  /**
   * edits a message already sent (the notifiers' `editMessage`): a card that got its answer shows the outcome and
   * loses its buttons (open item 5). Omitted: the card keeps its buttons and only the reply says what happened.
   */
  edit?: (key: string, edit: MessageEdit) => Promise<void>;
  /** draws the chart a sent card carries; without it cards go as text only */
  chart?: DeskChart;
  /** median hold per family version in hours (expected funding); default 10 bars of the family's timeframe */
  medianHoldHours?: Record<string, number>;
  /**
   * The oldest a signal may be (now - its bar close) and still get a card. A restart scans the last closed bar again,
   * hours after the scan that should have traded it; the backtest enters at the next open, so a late entry is a
   * different trade. Default: a twentieth of the signal's bar, at least 15 minutes (1d: 72 min).
   */
  maxSignalAgeMs?: number;
  log?: Logger;
}

/** a card the risk engine refused because a feed was stale: no decision was made, so it may be drafted again */
const isStaleRejection = (c: CardRow): boolean => c.status === 'rejected' && c.rejectCodes.includes('STALE_FEED');

/** the default oldest signal the desk trades, by timeframe */
export const maxSignalAge = (tf: Tf): number => Math.max(15 * 60_000, TF_MS[tf] / 20);

/** what a stored signal row looks like to the desk */
export interface SignalLike {
  id: string;
  familyVersion: string;
  instrument: InstrumentId;
  side: 'long' | 'short';
  tf: Tf;
  barCloseTime: number;
}

export interface DeskOutcome {
  card: CardRow | null;
  /** why nothing was stored or executed, when that happened */
  skipped?: string;
  tradeId?: string;
}

/** A price on the ticket: typed by the owner, or one of the snapshot's levels (`L…` id). */
export type TicketPrice = { price: string } | { levelId: string };

/**
 * A manual trade from the web ticket: market entry at the mark, the owner's stop and 1 or 2 targets (the broker
 * places tp1 and tp2). The size is never the owner's: the risk engine sizes it as an owner card. `fromSignal` names
 * the signal the owner traded from; the card shows it, but the trade stays out of that family's statistics (its exits
 * are the owner's, not the family's template).
 */
export interface Ticket {
  instrument: InstrumentId;
  side: 'long' | 'short';
  stop: TicketPrice;
  targets: TicketPrice[];
  fromSignal?: string;
  /**
   * Where the idea came from, kept on the card for the journal: `radar:<event id>` (or `radar:<instrument>` for a row
   * without an event) for a manual ticket opened from a radar Watch row. Such a ticket is capped at the radar's
   * Watch risk (0.25%, owner decision 7 Dec) unless it starts from a family signal.
   */
  origin?: string;
  /** the hypothesis: the owner's setup (the guardian checks its template) and why, in their words */
  setup?: 'event' | 'breakout' | 'pullback' | 'reversal';
  because?: string;
}

/** risk cap for a manual ticket from a radar Watch row (owner decision 7 Dec 2026; raising it is the owner's call) */
export const RADAR_WATCH_RISK_CAP_PCT = 0.25;
const radarCap = (t: Ticket) => (t.origin?.startsWith('radar:') && !t.fromSignal ? { pct: RADAR_WATCH_RISK_CAP_PCT, reason: `radar watch (${t.origin})` } : undefined);

/** What the ticket would trade right now, with the risk engine's size and verdict. Nothing is stored. */
export interface TicketQuote {
  verdict: 'ok' | 'rejected' | 'invalid';
  /** invalid only: `CODE: detail` (no price, unknown level, stop or target on the wrong side) */
  error?: string;
  instrument: string;
  side: 'long' | 'short';
  entry?: string;
  stop?: string;
  targets?: string[];
  /** reward ÷ risk per target, before costs */
  rr?: number[];
  stopDistPct?: number | null;
  qty?: string | null;
  notional?: string | null;
  leverage?: number | null;
  riskPct?: number | null;
  riskAmount?: string | null;
  /** expected round-trip cost in R (fees, slippage, funding over the hold) */
  expCostR?: number | null;
  liqDistPct?: number | null;
  heatPct?: number | null;
  multipliers?: Array<{ name: string; value: number }>;
  rejections?: Rejection[];
  equity?: number;
  maxDriftR?: number;
}

/** an owner ticket holds the trade about 10 days for expected funding, like a chat card */
const TICKET_HOLD_HOURS = 240;

const TF_HOURS: Record<string, number> = { '15m': 0.25, '1h': 1, '4h': 4, '1d': 24 };

/** callback_data for a card button: `<a|r>:<cardId>:<nonce>` (the Telegram adapter's format, ≤ 64 bytes) */
export const cardButtonData = (action: 'a' | 'r', cardId: string, nonce: string) => `${action}:${cardId}:${nonce}`;
export function parseCardButton(data: string): { action: 'a' | 'r'; cardId: string; nonce: string } | null {
  const p = data.split(':');
  if (p.length !== 3 || (p[0] !== 'a' && p[0] !== 'r') || !p[1] || !p[2]) return null;
  return { action: p[0], cardId: p[1], nonce: p[2] };
}

export class PlanDesk {
  constructor(private readonly o: DeskOptions) {}

  private get brokerKind(): 'paper' | 'live' {
    return this.o.mode === 'live' ? 'live' : 'paper';
  }

  private family(version: string) {
    return this.o.families.find((f) => f.version === version);
  }

  private instrument(id: string): Instrument | undefined {
    return this.o.sources.market.instrument(id as InstrumentId);
  }

  private hold(f: SignalFamily<unknown>): number {
    return this.o.medianHoldHours?.[f.version] ?? 10 * (TF_HOURS[f.timeframes[0] ?? '1d'] ?? 24);
  }

  private riskInput(draft: RiskInput['draft'], inst: Instrument, now: number): RiskInput {
    const s = this.o.sources;
    const bench = s.benchmark?.(inst.venue) ?? (`${inst.venue}:BTCUSDT` as InstrumentId);
    const { config, version } = s.trading.riskConfig();
    const gate = draft.family ? s.venueGate?.(draft.family.versionId, inst.venue) : undefined;
    if (draft.family && gate !== undefined) draft = { ...draft, family: { ...draft.family, venueGatePass: gate } };
    return {
      draft, market: marketContext(s, inst, now), configVersion: version, config,
      account: accountContext(s, now, (i) => beta60d(s.market, i, bench, now)),
    };
  }

  /** Apply the signal family's exit template at the mark now (no risk check, nothing stored). */
  private build(sig: SignalLike, draftedBy: 'rule' | 'owner'): { skipped: string } | { built: BuiltDraft; fam: SignalFamily<unknown>; inst: Instrument; now: number } {
    const now = this.o.clock.now();
    const fam = this.family(sig.familyVersion);
    const inst = this.instrument(sig.instrument);
    const ver = this.o.signals.version(sig.familyVersion);
    if (!fam || !inst || !ver) return { skipped: `unknown ${!fam ? 'family' : !inst ? 'instrument' : 'family version'} for signal ${sig.id}` };
    const mid = this.o.sources.mark(inst.id)?.price ?? ZERO;
    const tpl = fam.exitTemplate;
    const usesLevels = tpl.stop === 'level' || tpl.targets.some((t) => t === 'level');
    const levels = usesLevels ? this.o.sources.levels?.(inst.id, now) : undefined;
    // the risk engine's minimum stop distance at this entry: a level stop nearer than that is skipped for the next level
    const rc = this.o.sources.trading.riskConfig().config;
    const pctDist = mid.mul(rc.minStopPct).div(100);
    const tickDist = inst.tickSize.mul(rc.minStopTicks);
    const minStopDist = pctDist.gt(tickDist) ? pctDist : tickDist;
    const built = buildDraft({
      market: this.o.sources.market, instrument: inst, family: fam, status: ver.status, side: sig.side, signalAt: sig.barCloseTime, tf: sig.tf,
      mid, broker: this.brokerKind, draftedBy, medianHoldHours: this.hold(fam), minStopDist, ...(levels ? { levels } : {}),
    });
    if ('error' in built) return { skipped: `${built.error}: ${built.detail}` };
    return { built, fam, inst, now };
  }

  /** Build, check and store a card for a signal; returns the stored card (or why none was stored). */
  private draftCard(sig: SignalLike, draftedBy: 'rule' | 'owner'): { card: CardRow; result: ReturnType<typeof checkDraft> } | { skipped: string } {
    const p = this.prepareCard(sig, draftedBy);
    if ('skipped' in p) return p;
    if (!this.o.cards.insert(p.row)) return { skipped: `a card for signal ${sig.id} already exists` };
    return { card: this.o.cards.get(p.row.id)!, result: p.result };
  }

  /**
   * Draft a rule card rejected for a stale feed again, in place. While the feeds are still stale nothing is written
   * (`stillStale`); once they are fresh the card takes the new draft, ok or rejected for another reason, and its
   * detail keeps when and why the first draft was rejected.
   */
  private redraftCard(prev: CardRow, sig: SignalLike): { card: CardRow; result: ReturnType<typeof checkDraft> } | { skipped: string } | { stillStale: true } {
    // cheap look first: a feed of this coin still stale means the draft would be rejected again
    if (this.o.sources.staleFeeds(sig.instrument, this.o.clock.now()).length) return { stillStale: true };
    const p = this.prepareCard(sig, 'rule');
    if ('skipped' in p) return p;
    if (p.row.rejectCodes.includes('STALE_FEED')) return { stillStale: true };
    const first = (prev.detail.staleRetry as { firstDraftAt?: number } | undefined)?.firstDraftAt ?? prev.createdAt;
    const detail = { ...p.row.detail, staleRetry: { firstDraftAt: first, firstCodes: prev.rejectCodes } };
    // the card keeps its id, signal and drafter; redraftStale writes only the draft's own fields
    if (!this.o.cards.redraftStale(prev.id, { ...p.row, detail })) return { skipped: `card ${prev.id} is no longer a stale-feed rejection` };
    return { card: this.o.cards.get(prev.id)!, result: p.result };
  }

  /** Build and check a card for a signal; nothing is stored. */
  private prepareCard(sig: SignalLike, draftedBy: 'rule' | 'owner'): { row: Omit<CardRow, 'tradeId'>; result: ReturnType<typeof checkDraft> } | { skipped: string } {
    const b = this.build(sig, draftedBy);
    if ('skipped' in b) return b;
    const { built, fam, inst, now } = b;
    const input = this.riskInput(built.draft, inst, now);
    const result = checkDraft(input);
    const c: Partial<PlanCard> = result.verdict === 'ok' ? result.card : result.partial;
    const rejections: Rejection[] = result.verdict === 'ok' ? [] : result.rejections;
    const ttl = input.config.cardTtlMs;
    const row: Omit<CardRow, 'tradeId'> = {
      id: newId('pln', now), signalId: sig.id, familyVersionId: fam.version, instrument: inst.id, venue: inst.venue, side: sig.side,
      entryRef: built.refs.entry, stopRef: built.refs.stop, targetRefs: built.refs.targets,
      entryPrice: built.draft.entry.toFixed(), stopPrice: built.draft.stop.toFixed(), targetPrices: built.draft.targets.map((t) => t.toFixed()),
      qty: c.qty?.toFixed() ?? null, leverage: c.leverage ?? null, riskPct: c.riskPct ?? null, riskAmount: c.riskAmount?.toFixed() ?? null,
      expCostR: c.expCostR !== undefined && Number.isFinite(c.expCostR) ? c.expCostR : null, liqDistPct: c.liqDistPct ?? null,
      verdict: result.verdict === 'ok' ? 'ok' : 'rejected', rejectCodes: rejections.map((r) => r.code), draftedBy,
      snapshotHash: `${sig.familyVersion}:${sig.barCloseTime}`, riskConfigVersion: input.configVersion, createdAt: now, expiresAt: now + ttl,
      nonce: randomBytes(5).toString('hex') /* unguessable: a tap must carry it */, status: result.verdict === 'ok' ? 'pending' : 'rejected',
      detail: {
        rejections, multipliers: c.multipliers ?? [], heatPct: c.heatPct ?? null, stopDistPct: c.stopDistPct ?? null, notional: c.notional?.toFixed() ?? null,
        mid: built.draft.entry.toFixed(), tf: sig.tf, signalAt: sig.barCloseTime,
        // the event-risk facts the risk engine judged (listing age, delisting notice, unlocks), shown on the card
        events: eventFacts(this.o.sources.market, inst, now),
      },
    };
    return { row, result };
  }

  /**
   * A card asked for in chat (WP-25): a market entry, the stop at one of the snapshot's levels (rounded a tick away
   * from the entry, no ATR buffer) and 1 or 2 level targets (rounded toward the entry; the broker places tp1 and tp2, so a
   * third target is refused here as TOO_MANY_TARGETS, never at execution). No family: the owner approves
   * it, so the risk engine checks it as an owner card, and it carries the thesis and invalidation in its detail. An
   * accepted card goes to the owner with Approve / Reject like a /plan card; nothing here executes.
   */
  async draftFromLevels(d: { instrument: InstrumentId; side: 'long' | 'short'; stopLevelId: string; targetLevelIds: readonly string[]; thesis: string; invalidation: string }): Promise<DeskOutcome> {
    const now = this.o.clock.now();
    const inst = this.instrument(d.instrument);
    if (!inst) return { card: null, skipped: `UNKNOWN_INSTRUMENT: ${d.instrument}` };
    if (d.targetLevelIds.length < 1) return { card: null, skipped: 'TARGETS: give 1 or 2 targets' };
    if (d.targetLevelIds.length > MAX_TARGETS) return { card: null, skipped: `TOO_MANY_TARGETS: ${d.targetLevelIds.length} targets; the broker places at most ${MAX_TARGETS} (tp1, tp2)` };
    const mid = this.o.sources.mark(inst.id)?.price;
    if (!mid?.gt(0)) return { card: null, skipped: `NO_PRICE: no mark price for ${inst.venueSymbol}` };
    const levels = this.o.sources.levels?.(inst.id, now) ?? [];
    const level = (id: string) => levels.find((l) => l.id === id);
    const stopL = level(d.stopLevelId);
    const targetLs = d.targetLevelIds.map(level);
    const missing = [d.stopLevelId, ...d.targetLevelIds].filter((id) => !level(id));
    if (!stopL || missing.length) return { card: null, skipped: `NO_LEVEL: ${missing.join(', ')} is not a level of ${inst.venueSymbol} now` };
    const tick = inst.tickSize;
    const entry = floorToStep(mid, tick);
    const stop = roundAway(stopL.price, d.side, tick, 'stop');
    const targets = targetLs.map((l) => roundToward(l!.price, d.side, tick));
    const long = d.side === 'long';
    const wrong = [
      ...(long ? stop.gte(entry) : stop.lte(entry)) ? [`the stop must be ${long ? 'below' : 'above'} the entry`] : [],
      ...targets.some((t) => (long ? t.lte(entry) : t.gte(entry))) ? [`every target must be ${long ? 'above' : 'below'} the entry`] : [],
    ];
    if (wrong.length) return { card: null, skipped: `BAD_GEOMETRY: ${wrong.join('; ')} (entry ${entry.toFixed()})` };
    const input = this.riskInput({ instrument: inst, side: d.side, entry, stop, targets, broker: this.brokerKind, draftedBy: 'owner', medianHoldHours: 240, family: null }, inst, now);
    const result = checkDraft(input);
    const c: Partial<PlanCard> = result.verdict === 'ok' ? result.card : result.partial;
    const rejections: Rejection[] = result.verdict === 'ok' ? [] : result.rejections;
    const row: Omit<CardRow, 'tradeId'> = {
      id: newId('pln', now), signalId: null, familyVersionId: null, instrument: inst.id, venue: inst.venue, side: d.side,
      entryRef: 'mark', stopRef: `level:${stopL.id}`, targetRefs: targetLs.map((l) => `level:${l!.id}`),
      entryPrice: entry.toFixed(), stopPrice: stop.toFixed(), targetPrices: targets.map((t) => t.toFixed()),
      qty: c.qty?.toFixed() ?? null, leverage: c.leverage ?? null, riskPct: c.riskPct ?? null, riskAmount: c.riskAmount?.toFixed() ?? null,
      expCostR: c.expCostR !== undefined && Number.isFinite(c.expCostR) ? c.expCostR : null, liqDistPct: c.liqDistPct ?? null,
      verdict: result.verdict === 'ok' ? 'ok' : 'rejected', rejectCodes: rejections.map((r) => r.code), draftedBy: 'llm',
      snapshotHash: `chat:${now}`, riskConfigVersion: input.configVersion, createdAt: now, expiresAt: now + input.config.cardTtlMs,
      nonce: randomBytes(5).toString('hex'), status: result.verdict === 'ok' ? 'pending' : 'rejected',
      detail: {
        rejections, multipliers: c.multipliers ?? [], heatPct: c.heatPct ?? null, stopDistPct: c.stopDistPct ?? null, notional: c.notional?.toFixed() ?? null,
        mid: entry.toFixed(), tf: stopL.tf, thesis: d.thesis, invalidation: d.invalidation, events: eventFacts(this.o.sources.market, inst, now),
      },
    };
    this.o.cards.insert(row);
    const card = this.o.cards.get(row.id)!;
    if (card.status === 'pending') await this.sendForApproval(card);
    return { card };
  }

  /** Price a ticket at the mark now: entry, stop and targets on the tick grid, plus the refs the card keeps. */
  private ticketDraft(t: Ticket, now: number):
    | { inst: Instrument; entry: Decimal; stop: Decimal; targets: Decimal[]; refs: { stop: string; targets: string[] }; tf: Tf | undefined }
    | { error: string } {
    const inst = this.instrument(t.instrument);
    if (!inst) return { error: `UNKNOWN_INSTRUMENT: ${t.instrument}` };
    if (this.o.broker && inst.venue !== this.o.broker.venue) return { error: `WRONG_VENUE: this desk trades ${this.o.broker.venue}, not ${inst.venue}` };
    if (t.targets.length < 1 || t.targets.length > MAX_TARGETS) return { error: 'TARGETS: give 1 or 2 targets (the broker places tp1 and tp2)' };
    const mid = this.o.sources.mark(inst.id)?.price;
    if (!mid?.gt(0)) return { error: `NO_PRICE: no mark price for ${inst.venueSymbol}` };
    const levels = this.o.sources.levels?.(inst.id, now) ?? [];
    let tf: Tf | undefined;
    const resolve = (p: TicketPrice): { price: Decimal; ref: string } | string => {
      if ('levelId' in p) {
        const l = levels.find((x) => x.id === p.levelId);
        if (!l) return `NO_LEVEL: ${p.levelId} is not a level of ${inst.venueSymbol} now`;
        if (!tf && isTf(l.tf)) tf = l.tf;
        return { price: l.price, ref: `level:${l.id}` };
      }
      let px: Decimal;
      try { px = D(p.price); } catch { return `BAD_PRICE: ${p.price}`; }
      if (!px.isFinite() || px.lte(0)) return `BAD_PRICE: ${p.price}`;
      return { price: px, ref: 'owner' };
    };
    const s = resolve(t.stop);
    if (typeof s === 'string') return { error: s };
    const ts = t.targets.map(resolve);
    const bad = ts.find((x): x is string => typeof x === 'string');
    if (bad) return { error: bad };
    const tick = inst.tickSize;
    const entry = floorToStep(mid, tick);
    const stop = roundAway(s.price, t.side, tick, 'stop');
    const targets = (ts as Array<{ price: Decimal; ref: string }>).map((x) => roundToward(x.price, t.side, tick));
    const long = t.side === 'long';
    const wrong = [
      ...(long ? stop.gte(entry) : stop.lte(entry)) ? [`the stop must be ${long ? 'below' : 'above'} the entry`] : [],
      ...targets.some((x) => (long ? x.lte(entry) : x.gte(entry))) ? [`every target must be ${long ? 'above' : 'below'} the entry`] : [],
    ];
    if (wrong.length) return { error: `BAD_GEOMETRY: ${wrong.join('; ')} (entry ${entry.toFixed()})` };
    return { inst, entry, stop, targets, refs: { stop: s.ref, targets: (ts as Array<{ ref: string }>).map((x) => x.ref) }, tf };
  }

  private ticketCheck(t: Ticket, now: number) {
    const d = this.ticketDraft(t, now);
    if ('error' in d) return d;
    const cap = radarCap(t);
    const input = this.riskInput({ instrument: d.inst, side: t.side, entry: d.entry, stop: d.stop, targets: d.targets, broker: this.brokerKind, draftedBy: 'owner', medianHoldHours: TICKET_HOLD_HOURS, family: null, ...(cap ? { riskCap: cap } : {}) }, d.inst, now);
    return { ...d, input, result: checkDraft(input) };
  }

  /** The web ticket's live preview: what Place would trade now. Stores nothing, executes nothing. */
  previewTicket(t: Ticket): TicketQuote {
    const now = this.o.clock.now();
    const k = this.ticketCheck(t, now);
    if ('error' in k) return { verdict: 'invalid', error: k.error, instrument: t.instrument, side: t.side };
    const c: Partial<PlanCard> = k.result.verdict === 'ok' ? k.result.card : k.result.partial;
    const risk = k.entry.minus(k.stop).abs();
    return {
      verdict: k.result.verdict, instrument: k.inst.id, side: t.side,
      entry: k.entry.toFixed(), stop: k.stop.toFixed(), targets: k.targets.map((x) => x.toFixed()),
      rr: k.targets.map((x) => x.minus(k.entry).abs().div(risk).toNumber()),
      stopDistPct: c.stopDistPct ?? risk.div(k.entry).mul(100).toNumber(), qty: c.qty?.toFixed() ?? null, notional: c.notional?.toFixed() ?? null,
      leverage: c.leverage ?? null, riskPct: c.riskPct ?? null, riskAmount: c.riskAmount?.toFixed() ?? null,
      expCostR: c.expCostR !== undefined && Number.isFinite(c.expCostR) ? c.expCostR : null, liqDistPct: c.liqDistPct ?? null, heatPct: c.heatPct ?? null,
      multipliers: c.multipliers ?? [], rejections: k.result.verdict === 'ok' ? [] : k.result.rejections,
      equity: k.input.account.equity.toNumber(), maxDriftR: k.input.config.maxDriftR,
    };
  }

  /**
   * Place the web ticket: priced again at the mark now, refused when the entry moved more than maxDriftR × the stop
   * distance from the entry the owner saw (`seenEntry`), stored as an owner card, then approved through `approve`
   * (TTL, drift and a fresh risk check, then the broker). Clicking Place is the owner's Approve.
   */
  async placeTicket(t: Ticket, seenEntry?: string): Promise<{ ok: boolean; message: string; cardId?: string; tradeId?: string; codes?: string[] }> {
    const now = this.o.clock.now();
    if (!this.o.broker) return { ok: false, message: `no ${this.brokerKind} broker in this process` };
    const k = this.ticketCheck(t, now);
    if ('error' in k) return { ok: false, message: k.error };
    if (seenEntry !== undefined) {
      let seen: Decimal;
      try { seen = D(seenEntry); } catch { return { ok: false, message: `BAD_PRICE: ${seenEntry}` }; }
      const driftR = k.entry.minus(seen).abs().div(seen.minus(k.stop).abs()).toNumber();
      if (!Number.isFinite(driftR) || driftR > k.input.config.maxDriftR) {
        return { ok: false, message: `DRIFT: the price moved ${Number.isFinite(driftR) ? driftR.toFixed(2) : '?'} R since your preview (max ${k.input.config.maxDriftR} R); check the ticket again` };
      }
    }
    const { result, input, inst } = k;
    const c: Partial<PlanCard> = result.verdict === 'ok' ? result.card : result.partial;
    const rejections: Rejection[] = result.verdict === 'ok' ? [] : result.rejections;
    const row: Omit<CardRow, 'tradeId'> = {
      id: newId('pln', now), signalId: null, familyVersionId: null, instrument: inst.id, venue: inst.venue, side: t.side,
      entryRef: 'mark', stopRef: k.refs.stop, targetRefs: k.refs.targets,
      entryPrice: k.entry.toFixed(), stopPrice: k.stop.toFixed(), targetPrices: k.targets.map((x) => x.toFixed()),
      qty: c.qty?.toFixed() ?? null, leverage: c.leverage ?? null, riskPct: c.riskPct ?? null, riskAmount: c.riskAmount?.toFixed() ?? null,
      expCostR: c.expCostR !== undefined && Number.isFinite(c.expCostR) ? c.expCostR : null, liqDistPct: c.liqDistPct ?? null,
      verdict: result.verdict === 'ok' ? 'ok' : 'rejected', rejectCodes: rejections.map((r) => r.code), draftedBy: 'owner',
      snapshotHash: `ticket:${now}`, riskConfigVersion: input.configVersion, createdAt: now, expiresAt: now + input.config.cardTtlMs,
      nonce: randomBytes(5).toString('hex'), status: result.verdict === 'ok' ? 'pending' : 'rejected',
      detail: {
        rejections, multipliers: c.multipliers ?? [], heatPct: c.heatPct ?? null, stopDistPct: c.stopDistPct ?? null, notional: c.notional?.toFixed() ?? null,
        mid: k.entry.toFixed(), tf: k.tf ?? '1h', source: 'web_ticket', ...(t.fromSignal ? { fromSignal: t.fromSignal } : {}), ...(t.origin ? { origin: t.origin } : {}),
        ...(t.setup ? { setup: t.setup } : {}), ...(t.because ? { because: t.because } : {}),
        events: eventFacts(this.o.sources.market, inst, now),
      },
    };
    this.o.cards.insert(row);
    const card = this.o.cards.get(row.id)!;
    if (card.status !== 'pending') return { ok: false, message: `Rejected by the risk engine: ${card.rejectCodes.join(', ')}`, cardId: card.id, codes: card.rejectCodes };
    const r = await this.approve(card.id, card.nonce!, 'web');
    return { ...r, cardId: card.id };
  }

  /**
   * What a signal's family would trade now (its exit template at the mark), for the ticket to start from. Nothing is
   * stored; the owner edits the stop and targets before Place.
   */
  suggestFromSignal(signalId: string): { side: 'long' | 'short'; instrument: string; familyVersion: string; stop: TicketPrice; targets: TicketPrice[] } | { error: string } {
    const sig = this.o.signals.signal(signalId);
    if (!sig) return { error: `UNKNOWN_SIGNAL: ${signalId}` };
    const b = this.build({ id: signalId, familyVersion: sig.familyVersionId, instrument: sig.instrument, side: sig.side, tf: sig.tf, barCloseTime: sig.barCloseTime }, 'owner');
    if ('skipped' in b) return { error: b.skipped };
    const price = (px: Decimal, ref: string): TicketPrice => (ref.startsWith('level:') ? { levelId: ref.slice(6) } : { price: px.toFixed() });
    return {
      side: sig.side, instrument: sig.instrument, familyVersion: sig.familyVersionId,
      stop: price(b.built.draft.stop, b.built.refs.stop),
      // the broker places at most two targets
      targets: b.built.draft.targets.slice(0, MAX_TARGETS).map((x, i) => price(x, b.built.refs.targets[i] ?? '')),
    };
  }

  /** A new signal: on paper, paper families get a card that executes at once; live, live families get a card for Approve. */
  /**
   * A signal becomes a card (stored whatever the verdict); a paper card executes at once, a live one goes for Approve.
   * A card rejected because a feed was stale (the Mac woke at the close and the streams were still reconnecting) was
   * never a decision: the signal is held and drafted again by `retryStale` (and by a restart's re-scan) until the feeds
   * are fresh or the signal is older than the age limit; until then its rejected card is the record.
   */
  async onSignal(sig: SignalLike): Promise<DeskOutcome> {
    const existing = this.o.cards.bySignal(sig.id);
    const retry = existing && isStaleRejection(existing) ? existing : undefined;
    if (existing && !retry) {
      this.staleHeld.delete(sig.id);
      return { card: existing, skipped: 'card already drafted for this signal' };
    }
    const ver = this.o.signals.version(sig.familyVersion);
    const live = this.o.mode === 'live';
    const wanted = live ? ver?.status === 'live' || ver?.status === 'live_half' : ver?.status === 'paper';
    if (!wanted || !this.o.broker) this.staleHeld.delete(sig.id);
    if (!wanted) return { card: retry ?? null, skipped: `${sig.familyVersion} is ${ver?.status ?? 'unknown'}: not traded by the ${live ? 'live' : 'paper'} desk` };
    if (!this.o.broker) return { card: retry ?? null, skipped: `no ${this.brokerKind} broker in this process` };
    const age = this.o.clock.now() - sig.barCloseTime;
    const maxAge = this.o.maxSignalAgeMs ?? maxSignalAge(sig.tf);
    if (age > maxAge) {
      const late = `${Math.round(age / 60_000)} min after its bar close (max ${Math.round(maxAge / 60_000)})`;
      if (retry) {
        const held = this.staleHeld.delete(sig.id);
        const skipped = `feeds stayed stale until the signal was too old: ${late}`;
        if (held) this.o.log?.info({ card: retry.id, signal: sig.id, reason: skipped }, 'plan: stale-feed retry ended');
        return { card: retry, skipped };
      }
      const skipped = `stale signal: ${late}`;
      this.o.log?.info({ signal: sig.id, reason: skipped }, 'plan: no card');
      return { card: null, skipped };
    }
    const d = retry ? this.redraftCard(retry, sig) : this.draftCard(sig, 'rule');
    if ('stillStale' in d) {
      this.staleHeld.set(sig.id, sig);
      return { card: retry!, skipped: 'a feed is still stale: drafted again on the next loop' };
    }
    if ('skipped' in d) {
      this.staleHeld.delete(sig.id);
      this.o.log?.info({ signal: sig.id, reason: d.skipped }, 'plan: no card');
      return { card: retry ?? null, skipped: d.skipped };
    }
    if (d.result.verdict !== 'ok') {
      const stale = isStaleRejection(d.card);
      if (stale) this.staleHeld.set(sig.id, sig);
      else this.staleHeld.delete(sig.id);
      this.o.log?.info({ card: d.card.id, codes: d.card.rejectCodes, ...(stale ? { retryUntil: new Date(sig.barCloseTime + maxAge).toISOString() } : {}), ...(retry ? { retried: true } : {}) }, 'plan: card rejected');
      return { card: d.card };
    }
    this.staleHeld.delete(sig.id);
    if (retry) this.o.log?.info({ card: d.card.id, signal: sig.id, minutesAfterClose: Math.round(age / 60_000) }, 'plan: card passed once the feeds were fresh');
    if (live) {
      // live: nothing executes without the owner (TTL cardTtlMs)
      await this.sendForApproval(d.card);
      return { card: d.card };
    }
    const tradeId = await this.execute(d.card, d.result.card, 'auto', 'auto_paper', d.card.createdAt);
    return { card: this.o.cards.get(d.card.id)!, tradeId };
  }

  /** signals whose card was rejected for a stale feed, by signal id; `retryStale` drafts them again */
  private readonly staleHeld = new Map<string, SignalLike>();

  /** signal ids held for a stale-feed retry (tests, health) */
  heldForStaleFeeds(): string[] {
    return [...this.staleHeld.keys()];
  }

  /**
   * Draft every held signal again (the server calls this each loop): a card rejected for a stale feed trades once the
   * feeds are fresh, inside the signal's age limit. Nothing is written while a feed is still stale.
   */
  async retryStale(): Promise<DeskOutcome[]> {
    const out: DeskOutcome[] = [];
    for (const sig of [...this.staleHeld.values()]) out.push(await this.onSignal(sig));
    return out;
  }

  /** /plan SYM: a card from the latest signal on the symbol (any scanned family, within its last bar), sent for approval. */
  async planSymbol(symbol: string, venue: string): Promise<DeskOutcome> {
    const id = (symbol.includes(':') ? symbol : `${venue}:${symbol.toUpperCase()}`) as InstrumentId;
    const now = this.o.clock.now();
    const recent = this.o.signals.signals({ from: now - 2 * 86_400_000, to: now, limit: 500 }).filter((s) => s.instrument === id);
    const sig = recent.find((s) => {
      const f = this.family(s.familyVersionId);
      return f && now - s.barCloseTime <= 2 * (TF_HOURS[s.tf] ?? 24) * 3_600_000;
    });
    if (!sig) return { card: null, skipped: `no recent signal on ${id}` };
    const d = this.draftCard({ id: sig.id, familyVersion: sig.familyVersionId, instrument: sig.instrument, side: sig.side, tf: sig.tf, barCloseTime: sig.barCloseTime }, 'owner');
    if ('skipped' in d) return { card: null, skipped: d.skipped };
    if (d.card.status === 'pending') await this.sendForApproval(d.card);
    return { card: d.card };
  }

  async sendForApproval(card: CardRow): Promise<void> {
    if (!this.o.notify) return;
    const image = await this.cardChart(card);
    await this.o.notify({
      html: cardHtml(card, this.instrument(card.instrument)), severity: 'high', audience: 'owner', key: `card:${card.id}`,
      buttons: [{ label: 'Approve', data: cardButtonData('a', card.id, card.nonce!) }, { label: 'Reject', data: cardButtonData('r', card.id, card.nonce!) }],
      ...(image ? { image } : {}),
    });
  }

  /**
   * The card's chart as PNG: its timeframe's last bars, the plan view's levels and its entry, stop and targets. A chart
   * that cannot be drawn never holds the card back: the card goes as text.
   */
  async cardChart(card: CardRow): Promise<Uint8Array | undefined> {
    const chart = this.o.chart;
    if (!chart) return undefined;
    try {
      const now = this.o.clock.now();
      const id = card.instrument as InstrumentId;
      const tf = (card.detail.tf as Tf | undefined) ?? '1d';
      const candles = this.o.sources.market.lastCandles(id, tf, chart.bars ?? CARD_CHART.bars, now, now);
      const spec = cardChartSpec(card, this.instrument(id), candles, chart.levels(id, now), { width: chart.width ?? CARD_CHART.width, height: chart.height ?? CARD_CHART.height });
      return await chart.renderer.render(spec);
    } catch (err) {
      this.o.log?.warn({ card: card.id, err: (err as Error).message }, 'plan: card chart failed; the card goes without it');
      return undefined;
    }
  }

  /**
   * The card message shows what happened and loses its buttons (open item 5): its outcome line first (an edit cut to
   * a caption keeps it), then the card. Keyed like `sendForApproval`; a card never sent (a web ticket) changes nothing.
   * An edit that fails is logged and never fails the decision.
   */
  private async showOutcome(card: CardRow, outcome: string): Promise<void> {
    if (!this.o.edit) return;
    try {
      await this.o.edit(`card:${card.id}`, { html: `${outcome}\n${cardHtml(card, this.instrument(card.instrument), { resolved: true })}` });
    } catch (err) {
      this.o.log?.warn({ card: card.id, err: (err as Error).message }, 'plan: card edit failed');
    }
  }

  /** Approve: TTL, drift and a fresh risk check, then the broker. The card message then shows the outcome. */
  async approve(cardId: string, nonce: string, channel: ApprovalChannel): Promise<{ ok: boolean; message: string; tradeId?: string }> {
    const before = this.o.cards.get(cardId);
    const r = await this.approveCard(cardId, nonce, channel);
    const after = this.o.cards.get(cardId);
    // only a tap that settled the card edits it (an unknown nonce or a second tap changes nothing)
    if (before?.status === 'pending' && before.nonce === nonce && after && after.status !== 'pending') {
      const outcome = after.status === 'executed' ? `<b>APPROVED</b> on ${channel} · ${escapeHtml(r.message)}`
        : after.status === 'refused' ? `<b>REFUSED</b> on ${channel} · ${escapeHtml(r.message.replace(/^Refused: /, ''))}`
          : `<b>APPROVED</b> on ${channel} · ${escapeHtml(r.message)}`;
      await this.showOutcome(after, outcome);
    }
    return r;
  }

  private async approveCard(cardId: string, nonce: string, channel: ApprovalChannel): Promise<{ ok: boolean; message: string; tradeId?: string }> {
    const now = this.o.clock.now();
    const card = this.o.cards.get(cardId);
    if (!card || card.nonce !== nonce) return { ok: false, message: 'Unknown card.' };
    if (card.status !== 'pending') return { ok: false, message: `Card is already ${card.status}.` };
    const latency = now - card.createdAt;
    const refuse = (reason: string, detail: Record<string, unknown> = {}) => {
      if (this.o.cards.settle(cardId, 'refused', { detail: { refusedReason: reason, ...detail } })) {
        this.o.cards.addApproval({ cardId, decision: 'approve', channel, decidedAt: now, latencyMs: latency, refusedReason: reason });
      }
      return { ok: false, message: `Refused: ${reason}` };
    };
    const { config } = this.o.sources.trading.riskConfig();
    if (now > card.expiresAt) return refuse(`TTL passed (${Math.round(latency / 1000)} s > ${config.cardTtlMs / 1000} s)`);
    const inst = this.instrument(card.instrument);
    if (!inst) return refuse('instrument unknown');
    const mid = this.o.sources.mark(inst.id)?.price;
    if (!mid) return refuse('no mark price');
    const entry = card.entryPrice;
    const dist = Math.abs(Number(entry) - Number(card.stopPrice));
    const driftR = Math.abs(mid.toNumber() - Number(entry)) / dist;
    if (driftR > config.maxDriftR) return refuse(`price moved ${driftR.toFixed(2)} R from the planned entry (max ${config.maxDriftR} R)`, { driftR });
    if (!this.o.broker) return refuse(`no ${this.brokerKind} broker in this process`);
    // re-run the risk check on fresh data: today's entry, the card's stop and targets
    const fam = card.familyVersionId ? this.family(card.familyVersionId) : undefined;
    const ver = card.familyVersionId ? this.o.signals.version(card.familyVersionId) : undefined;
    // a radar Watch ticket keeps its cap through the fresh check (the size placed is the fresh card's)
    const origin = typeof card.detail.origin === 'string' ? card.detail.origin : undefined;
    const cap = radarCap({ origin, fromSignal: typeof card.detail.fromSignal === 'string' ? card.detail.fromSignal : undefined } as Ticket);
    const fresh = checkDraft(this.riskInput({
      instrument: inst, side: card.side, entry: mid, stop: D(card.stopPrice), targets: card.targetPrices.map((t) => D(t)),
      family: fam && ver ? { id: fam.id, versionId: fam.version, status: ver.status, volMultiplier: VOL_MULTIPLIER_FAMILIES.has(fam.id) } : null,
      broker: this.brokerKind, draftedBy: card.draftedBy === 'rule' ? 'rule' : 'owner', medianHoldHours: fam ? this.hold(fam) : 240,
      ...(cap ? { riskCap: cap } : {}),
    }, inst, now));
    if (fresh.verdict !== 'ok') return refuse(`fresh risk check: ${fresh.rejections.map((r) => r.code).join(', ')}`, { rejections: fresh.rejections });
    const tradeId = await this.execute(card, fresh.card, channel, 'approve', now);
    const after = this.o.cards.get(cardId)!;
    return { ok: after.status === 'executed', message: after.status === 'executed' ? `Executed on ${this.brokerKind}: trade ${tradeId} (${after.detail.tradeState ?? ''}).` : `Not executed: ${after.status}`, tradeId };
  }

  async decline(cardId: string, nonce: string, channel: ApprovalChannel): Promise<{ ok: boolean; message: string }> {
    const now = this.o.clock.now();
    const card = this.o.cards.get(cardId);
    if (!card || card.nonce !== nonce) return { ok: false, message: 'Unknown card.' };
    if (!this.o.cards.settle(cardId, 'declined')) return { ok: false, message: `Card is already ${card.status}.` };
    this.o.cards.addApproval({ cardId, decision: 'reject', channel, decidedAt: now, latencyMs: now - card.createdAt });
    await this.showOutcome(this.o.cards.get(cardId)!, `<b>REJECTED</b> on ${channel} · nothing traded.`);
    return { ok: true, message: 'Card rejected.' };
  }

  /**
   * Pending cards past their TTL become expired (one approvals row each); their messages show it and lose their
   * buttons in the background (`edits` resolves when those edits are done).
   */
  expire(): number {
    const now = this.o.clock.now();
    let n = 0;
    const edits: Array<Promise<void>> = [];
    for (const c of this.o.cards.expiredPending(now)) {
      if (this.o.cards.settle(c.id, 'expired')) {
        this.o.cards.addApproval({ cardId: c.id, decision: 'expired', channel: 'auto', decidedAt: now, latencyMs: null });
        edits.push(this.showOutcome(this.o.cards.get(c.id)!, `<b>EXPIRED</b> · not approved within ${Math.round((c.expiresAt - c.createdAt) / 60_000)} min; nothing traded.`));
        n++;
      }
    }
    this.pendingEdits = Promise.all([this.pendingEdits, ...edits]).then(() => undefined);
    return n;
  }

  private pendingEdits: Promise<void> = Promise.resolve();
  /** Resolves when the card edits started by `expire` are done (tests, shutdown). */
  edits(): Promise<void> {
    return this.pendingEdits;
  }

  private async execute(card: CardRow, plan: PlanCard, channel: ApprovalChannel, decision: 'approve' | 'auto_paper', decidedAt: number): Promise<string> {
    const broker = this.o.broker!;
    const tradeId = await broker.openTrade({
      symbol: card.instrument, venue: card.venue, side: card.side, entryPrice: plan.entry, stopPrice: plan.stop, targetPrices: plan.targets,
      qty: plan.qty, riskAmount: plan.riskAmount, entryType: 'market', midAtDecision: plan.entry, leverage: plan.leverage ?? 1, margin: 'isolated',
      cardId: card.id, ...(card.familyVersionId ? { familyVersionId: card.familyVersionId } : {}),
    });
    await broker.idle();
    const t = this.o.sources.store.trade(tradeId);
    this.o.cards.settle(card.id, 'executed', { tradeId, detail: { tradeState: t?.state ?? 'unknown', executedQty: plan.qty.toFixed(), executedEntry: plan.entry.toFixed() } });
    this.o.cards.addApproval({ cardId: card.id, decision, channel, decidedAt, latencyMs: decidedAt - card.createdAt });
    this.o.log?.info({ card: card.id, trade: tradeId, state: t?.state, instrument: card.instrument, side: card.side }, 'plan: card executed');
    return tradeId;
  }
}
