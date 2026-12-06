// The plan desk (F6): a signal becomes a stored plan card through the plan builder and the risk engine. A paper family's
// card executes at once on the paper broker (samples accumulate without the owner). A card the owner asks for (/plan)
// goes to Telegram with Approve / Reject; on Approve the risk check runs again on fresh data and the card is refused if
// its TTL has passed or the price moved more than maxDriftR × the stop distance from the planned entry. Every decision
// is written to `approvals` with its latency. A live desk (R3, mode 'live') trades live families and never executes without Approve.
import { randomBytes } from 'node:crypto';
import { D, floorToStep, newId, ZERO, type Clock, type Instrument, type InstrumentId, type Logger, type OutboundMessage, type Tf } from '@alpha/core';
import type { ApprovalChannel, CardRepo, CardRow, SignalRepo } from '@alpha/db';
import type { TradeBroker } from '@alpha/broker';
import { checkDraft, type PlanCard, type Rejection, type RiskInput } from '@alpha/risk';
import type { SignalFamily } from '@alpha/signals';
import { buildDraft, roundAway, roundToward, VOL_MULTIPLIER_FAMILIES } from './builder.ts';
import { accountContext, beta60d, marketContext, type ContextSources } from './context.ts';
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
  /** draws the chart a sent card carries; without it cards go as text only */
  chart?: DeskChart;
  /** median hold per family version in hours (expected funding); default 10 bars of the family's timeframe */
  medianHoldHours?: Record<string, number>;
  log?: Logger;
}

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
    return {
      draft, market: marketContext(s, inst, now), configVersion: version, config,
      account: accountContext(s, now, (i) => beta60d(s.market, i, bench, now)),
    };
  }

  /** Build, check and store a card for a signal; returns the stored card (or why none was stored). */
  private draftCard(sig: SignalLike, draftedBy: 'rule' | 'owner'): { card: CardRow; result: ReturnType<typeof checkDraft> } | { skipped: string } {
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
    if (!this.o.cards.insert(row)) return { skipped: `a card for signal ${sig.id} already exists` };
    return { card: this.o.cards.get(row.id)!, result };
  }

  /**
   * A card asked for in chat (WP-25): a market entry, the stop at one of the snapshot's levels (rounded a tick away
   * from the entry, no ATR buffer) and 1 to 3 level targets (rounded toward the entry). No family: the owner approves
   * it, so the risk engine checks it as an owner card, and it carries the thesis and invalidation in its detail. An
   * accepted card goes to the owner with Approve / Reject like a /plan card; nothing here executes.
   */
  async draftFromLevels(d: { instrument: InstrumentId; side: 'long' | 'short'; stopLevelId: string; targetLevelIds: readonly string[]; thesis: string; invalidation: string }): Promise<DeskOutcome> {
    const now = this.o.clock.now();
    const inst = this.instrument(d.instrument);
    if (!inst) return { card: null, skipped: `UNKNOWN_INSTRUMENT: ${d.instrument}` };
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

  /** A new signal: on paper, paper families get a card that executes at once; live, live families get a card for Approve. */
  async onSignal(sig: SignalLike): Promise<DeskOutcome> {
    const existing = this.o.cards.bySignal(sig.id);
    if (existing) return { card: existing, skipped: 'card already drafted for this signal' };
    const ver = this.o.signals.version(sig.familyVersion);
    const live = this.o.mode === 'live';
    const wanted = live ? ver?.status === 'live' || ver?.status === 'live_half' : ver?.status === 'paper';
    if (!wanted) return { card: null, skipped: `${sig.familyVersion} is ${ver?.status ?? 'unknown'}: not traded by the ${live ? 'live' : 'paper'} desk` };
    if (!this.o.broker) return { card: null, skipped: `no ${this.brokerKind} broker in this process` };
    const d = this.draftCard(sig, 'rule');
    if ('skipped' in d) {
      this.o.log?.info({ signal: sig.id, reason: d.skipped }, 'plan: no card');
      return { card: null, skipped: d.skipped };
    }
    if (d.result.verdict !== 'ok') {
      this.o.log?.info({ card: d.card.id, codes: d.card.rejectCodes }, 'plan: card rejected');
      return { card: d.card };
    }
    if (live) {
      // live: nothing executes without the owner (TTL cardTtlMs)
      await this.sendForApproval(d.card);
      return { card: d.card };
    }
    const tradeId = await this.execute(d.card, d.result.card, 'auto', 'auto_paper', d.card.createdAt);
    return { card: this.o.cards.get(d.card.id)!, tradeId };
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

  /** Approve: TTL, drift and a fresh risk check, then the paper broker. */
  async approve(cardId: string, nonce: string, channel: ApprovalChannel): Promise<{ ok: boolean; message: string; tradeId?: string }> {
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
    const fresh = checkDraft(this.riskInput({
      instrument: inst, side: card.side, entry: mid, stop: D(card.stopPrice), targets: card.targetPrices.map((t) => D(t)),
      family: fam && ver ? { id: fam.id, versionId: fam.version, status: ver.status, volMultiplier: VOL_MULTIPLIER_FAMILIES.has(fam.id) } : null,
      broker: this.brokerKind, draftedBy: card.draftedBy === 'rule' ? 'rule' : 'owner', medianHoldHours: fam ? this.hold(fam) : 240,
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
    return { ok: true, message: 'Card rejected.' };
  }

  /** Pending cards past their TTL become expired (one approvals row each). */
  expire(): number {
    const now = this.o.clock.now();
    let n = 0;
    for (const c of this.o.cards.expiredPending(now)) {
      if (this.o.cards.settle(c.id, 'expired')) {
        this.o.cards.addApproval({ cardId: c.id, decision: 'expired', channel: 'auto', decidedAt: now, latencyMs: null });
        n++;
      }
    }
    return n;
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
