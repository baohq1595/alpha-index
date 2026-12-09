// Setup guardian (WP-17, F7). Every 5 minutes (and after fills) rules check each open trade and emit typed events into
// guardian_events. Each event fires once (its key: a structure event id, a funding settlement, a stop price...).
// Protective actions run first and are rule-driven: a delisting notice closes the trade at market. Nothing here waits
// on an LLM (R2 annotates events afterwards). Alerts respect a 30-minute cooldown per symbol, except stop, invalidation
// and delisting events, which always go out.
import { D, type Clock, type Decimal, type InstrumentId, type Logger, type OutboundMessage, type Severity, type StructureEvent, type Tf } from '@alpha/core';
import type { GuardianKind, GuardianRepo, MarketRepo, TradingRepo } from '@alpha/db';
import { TERMINAL_ORDER_STATES, type BrokerStore, type TradeBroker, type TradeRow } from '@alpha/broker';
import type { SignalFamily } from '@alpha/signals';
import { eventFacts } from '@alpha/snapshot';
import { tradeInstrument } from '@alpha/plan';
import { escapeHtml } from '@alpha/notify';
import { evalThesis, lookbackHours, px, toBar, type Thesis } from './thesis.ts';
import { cardBecause, thesisTemplate } from './thesis-templates.ts';

const MIN = 60_000;
const DAY = 86_400_000;

export interface GuardianConfig {
  /** stop_near when the mark is within this share of the initial risk distance from the stop */
  stopNearR: number;
  /** funding_extreme when one settlement is at least this rate against the position (0.001 = 0.1% per interval) */
  fundingExtreme: number;
  /** vol_anomaly when a closed bar has volume ≥ volXAvg × its 20-bar average and a move ≥ moveAtr × ATR% */
  volXAvg: number;
  moveAtr: number;
  /** timeframe whose closed bars the vol_anomaly rule reads */
  volTf: Tf;
  /** unlock_near when a team or investor unlock of at least unlockPct% of supply is within unlockDays */
  unlockDays: number;
  unlockPct: number;
  /** alerts per symbol at most once in this window, except the kinds in ALWAYS_ALERT */
  cooldownMs: number;
}

export const DEFAULT_GUARDIAN_CONFIG: GuardianConfig = {
  stopNearR: 0.25, fundingExtreme: 0.001, volXAvg: 3, moveAtr: 2, volTf: '1h', unlockDays: 7, unlockPct: 1, cooldownMs: 30 * MIN,
};

/** Stop and invalidation events (and delistings) bypass the per-symbol cooldown (F7). */
export const ALWAYS_ALERT: ReadonlySet<GuardianKind> = new Set(['stop_near', 'invalidation_hit', 'invalidation_near', 'delist_notice', 'fading']);

const SEVERITY: Record<GuardianKind, Severity> = {
  delist_notice: 'urgent', stop_near: 'high', invalidation_hit: 'high', invalidation_near: 'info', target_touched: 'info',
  funding_flip: 'info', funding_extreme: 'high', vol_anomaly: 'info', unlock_near: 'high', risk_state: 'high', stale_feed: 'high', fading: 'high',
};
const RANK: Record<Severity, number> = { info: 0, high: 1, urgent: 2 };

export interface GuardianOptions {
  market: MarketRepo;
  trading: TradingRepo;
  events: GuardianRepo;
  store: BrokerStore;
  broker: TradeBroker;
  families: readonly SignalFamily<unknown>[];
  clock: Clock;
  mark: (i: InstrumentId) => { price: Decimal; ts: number } | undefined;
  staleFeeds: (i: InstrumentId) => string[];
  /** a plan card's detail (the trade's hypothesis: the owner's setup and words, or the chat model's thesis) */
  card?: (cardId: string) => { detail: Record<string, unknown> } | undefined;
  /** the radar's long-potential tier for a coin on its list (the thesis counts late and avoid against a long) */
  radarTier?: (i: InstrumentId) => { tier: string; reason: string | null } | null;
  /** the venue holds the stop (live); on the paper venue the desk checks it on fresh prices. Default true. */
  stopsOnVenue?: boolean;
  notify: (m: OutboundMessage) => Promise<unknown>;
  /** analysis version for trades without a family (owner trades) */
  analysisVersion: string;
  config?: Partial<GuardianConfig>;
  log?: Logger;
}

export interface FiredEvent { id: string; tradeId: string; symbol: string; kind: GuardianKind; key: string; text: string; detail: Record<string, unknown> }
/** One alert sent: its notifier key (an annotation replies to it) and the events in it. */
export interface SentAlert { symbol: string; key: string; eventIds: string[] }
export interface TickResult { fired: FiredEvent[]; actions: Array<{ tradeId: string; action: 'close'; reason: 'delisting' }>; alerts: number; heldByCooldown: number; sent: SentAlert[] }

interface Draft { kind: GuardianKind; key: string; text: string; detail?: Record<string, unknown>; protect?: 'close' }

const TF_ORDER: Tf[] = ['15m', '1h', '4h', '1d'];
const BEARISH_BREAK = new Set(['bos_down', 'choch_down']);
const BULLISH_BREAK = new Set(['bos_up', 'choch_up']);
const day = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + 'Z';
const pct = (x: number, dp = 3) => `${(x * 100).toFixed(dp)}%`;

export class Guardian {
  readonly cfg: GuardianConfig;
  constructor(private readonly o: GuardianOptions) {
    this.cfg = { ...DEFAULT_GUARDIAN_CONFIG, ...o.config };
  }

  private readonly thesisCache = new Map<string, { at: number; thesis: Thesis | null }>();

  /**
   * The trade's hypothesis (thesis.ts): its template (family, or the owner's setup on the card), replayed on the 1h
   * bars since entry. Null without an entry fill or bars. Kept a minute: the web reads it on every desk poll.
   */
  thesis(tr: TradeRow, now: number): Thesis | null {
    const hit = this.thesisCache.get(tr.id);
    if (hit && now - hit.at < 60_000) return hit.thesis;
    const i = tradeInstrument(tr);
    const en = this.o.store.fills(tr.id).filter((f) => f.role === 'en');
    const qty = en.reduce((a, f) => a + f.qty.toNumber(), 0);
    const entry = entryPrice(this.o.store, tr)?.toNumber();
    const detail = tr.cardId ? this.o.card?.(tr.cardId)?.detail : undefined;
    const template = thesisTemplate(tr.familyVersionId, detail);
    let thesis: Thesis | null = null;
    if (tr.openedAt && entry && qty > 0) {
      const hours = Math.min(24 * 200, Math.ceil((now - tr.openedAt) / 3_600_000) + lookbackHours(template));
      const bars1h = this.o.market.lastCandles(i, '1h', hours, now).map(toBar);
      const sl = this.o.store.orders(tr.id).filter((x) => x.role === 'sl' && !TERMINAL_ORDER_STATES.includes(x.state)).at(-1);
      if (bars1h.length) {
        thesis = evalThesis({
          template, side: tr.side, entry, rUnit: tr.riskAmount.toNumber() / qty, openedAt: tr.openedAt, now, bars1h,
          price: this.o.mark(i)?.price.toNumber() ?? null, stop: sl?.triggerPrice?.toNumber() ?? null,
          because: cardBecause(detail), radar: this.o.radarTier?.(i) ?? null,
        });
      }
    }
    this.thesisCache.set(tr.id, { at: now, thesis });
    return thesis;
  }

  /** One pass over every open trade of the broker's venue (a desk per venue, R5). Protective actions first, then alerts. */
  async tick(): Promise<TickResult> {
    const now = this.o.clock.now();
    const fired: FiredEvent[] = [];
    const actions: TickResult['actions'] = [];
    for (const tr of this.o.store.activeTrades(this.o.broker.venue)) {
      if (tr.state !== 'open' || !tr.openedAt) continue;
      for (const d of this.rules(tr, now)) {
        if (this.o.events.has(tr.id, d.kind, d.key)) continue;
        const detail = { ...d.detail, text: d.text };
        const id = this.o.events.insert(tr.id, d.kind, d.key, detail, now);
        fired.push({ id, tradeId: tr.id, symbol: tr.symbol, kind: d.kind, key: d.key, text: d.text, detail });
        if (d.protect === 'close' && !actions.some((a) => a.tradeId === tr.id)) {
          // protective: rule-driven, before any alert or annotation
          await this.o.broker.closeTrade(tr.id, 'delisting');
          actions.push({ tradeId: tr.id, action: 'close', reason: 'delisting' });
        }
      }
    }
    if (actions.length) await this.o.broker.idle();
    const { alerts, held, sent } = await this.alert(fired, now);
    if (fired.length) this.o.log?.info({ fired: fired.length, actions: actions.length, alerts, held }, 'guardian tick');
    return { fired, actions, alerts, heldByCooldown: held, sent };
  }

  /** One alert per symbol per tick; held back by the cooldown unless an always-alert kind is in it. */
  private async alert(fired: FiredEvent[], now: number): Promise<{ alerts: number; held: number; sent: SentAlert[] }> {
    const bySymbol = new Map<string, FiredEvent[]>();
    for (const f of fired) bySymbol.set(f.symbol, [...(bySymbol.get(f.symbol) ?? []), f]);
    let alerts = 0;
    let held = 0;
    const sent: SentAlert[] = [];
    for (const [symbol, evs] of bySymbol) {
      const last = this.o.events.lastNotifiedAt(symbol);
      const cooling = last !== null && now - last < this.cfg.cooldownMs;
      const send = cooling ? evs.filter((e) => ALWAYS_ALERT.has(e.kind)) : evs;
      held += evs.length - send.length;
      if (!send.length) continue;
      const severity = send.map((e) => SEVERITY[e.kind]).reduce((a, b) => (RANK[b] > RANK[a] ? b : a));
      const tr = this.o.store.trade(send[0]!.tradeId);
      const head = `<b>Guardian · ${escapeHtml(symbol)}${tr ? ` ${tr.side}` : ''}</b>`;
      const html = [head, ...send.map((e) => `• ${e.text}`)].join('\n');
      // mark first: a slow or failing notifier never blocks the next tick or re-sends the same events
      this.o.events.markNotified(send.map((e) => e.id));
      alerts++;
      const key = `guardian:${send.map((e) => e.id).join(',')}`;
      sent.push({ symbol, key, eventIds: send.map((e) => e.id) });
      try {
        await this.o.notify({ html, severity, key, audience: 'owner' });
      } catch (err) {
        this.o.log?.warn({ err: (err as Error).message, symbol }, 'guardian: alert failed');
      }
    }
    return { alerts, held, sent };
  }

  /** Every rule for one open trade; each returns drafts with a once-key. */
  rules(tr: TradeRow, now: number): Draft[] {
    const i = tradeInstrument(tr);
    const inst = this.o.market.instrument(i);
    const long = tr.side === 'long';
    const fam = tr.familyVersionId ? this.o.families.find((f) => f.version === tr.familyVersionId) : undefined;
    const tf: Tf = fam?.timeframes[0] ?? '1h';
    const av = fam?.analysisVersion ?? this.o.analysisVersion;
    const mark = this.o.mark(i);
    const orders = this.o.store.orders(tr.id);
    const out: Draft[] = [];

    // stop_near: within stopNearR of the initial risk distance from the working stop (once per stop price)
    const sl = orders.filter((x) => x.role === 'sl' && !TERMINAL_ORDER_STATES.includes(x.state)).at(-1);
    const firstSl = orders.find((x) => x.role === 'sl');
    const entry = entryPrice(this.o.store, tr);
    if (mark && sl?.triggerPrice && firstSl?.triggerPrice && entry) {
      const risk = entry.minus(firstSl.triggerPrice).abs();
      const room = long ? mark.price.minus(sl.triggerPrice) : sl.triggerPrice.minus(mark.price);
      if (risk.gt(0) && room.gt(0) && room.lte(risk.mul(this.cfg.stopNearR))) {
        const r = room.div(risk).toNumber();
        out.push({ kind: 'stop_near', key: `stop:${sl.triggerPrice.toFixed()}`, detail: { mark: mark.price.toFixed(), stop: sl.triggerPrice.toFixed(), roomR: r },
          text: `Price ${mark.price.toFixed()} is ${r.toFixed(2)} R from the stop ${sl.triggerPrice.toFixed()}.` });
      }
    }

    // target_touched: the mark reached a target, or a target order filled
    for (const tp of orders.filter((x) => (x.role === 'tp1' || x.role === 'tp2') && x.price)) {
      const hit = tp.state === 'filled' || (mark && (long ? mark.price.gte(tp.price!) : mark.price.lte(tp.price!)));
      if (hit) out.push({ kind: 'target_touched', key: `${tp.role}:${tp.price!.toFixed()}`, detail: { role: tp.role, price: tp.price!.toFixed() },
        text: `Target ${tp.role.toUpperCase()} ${tp.price!.toFixed()} ${tp.state === 'filled' ? 'filled' : 'touched'}.` });
    }

    // invalidation from structure_events, final by now and drawn after the entry:
    // hit = a break of structure or change of character against the trade on its timeframe or higher;
    // near = a sweep against it on those timeframes, or a break against it one timeframe lower
    const k = TF_ORDER.indexOf(tf);
    const against = long ? BEARISH_BREAK : BULLISH_BREAK;
    const sweep = long ? 'sweep_high' : 'sweep_low';
    for (const t of TF_ORDER.slice(Math.max(0, k - 1))) {
      const higher = TF_ORDER.indexOf(t) >= k;
      for (const e of this.o.market.eventsAsOf(i, t, av, now)) {
        if (e.drawnAt <= tr.openedAt!) continue;
        const what = describe(e);
        if (higher && against.has(e.kind)) out.push({ kind: 'invalidation_hit', key: e.id, detail: { eventId: e.id, eventKind: e.kind, tf: e.tf, price: e.price.toFixed() }, text: `Invalidation: ${what}.` });
        else if ((higher && e.kind === sweep) || (!higher && against.has(e.kind))) out.push({ kind: 'invalidation_near', key: e.id, detail: { eventId: e.id, eventKind: e.kind, tf: e.tf, price: e.price.toFixed() }, text: `Warning: ${what}.` });
      }
    }

    // funding: a flip against the trade, or one extreme settlement against it (since the entry)
    const fund = this.o.market.funding(i, tr.openedAt!, now);
    const lastF = fund.at(-1);
    if (lastF) {
      const rate = lastF.rate.toNumber();
      const pays = long ? rate > 0 : rate < 0;
      const prev = this.o.market.funding(i, lastF.fundingTime - 2 * DAY, lastF.fundingTime - 1).at(-1);
      if (pays && prev && Math.sign(prev.rate.toNumber()) !== Math.sign(rate)) {
        out.push({ kind: 'funding_flip', key: `flip:${lastF.fundingTime}`, detail: { rate: lastF.rate.toFixed(), prev: prev.rate.toFixed(), at: lastF.fundingTime },
          text: `Funding flipped to ${pct(rate)}: the trade now pays it.` });
      }
      if (pays && Math.abs(rate) >= this.cfg.fundingExtreme) {
        out.push({ kind: 'funding_extreme', key: `fx:${lastF.fundingTime}`, detail: { rate: lastF.rate.toFixed(), at: lastF.fundingTime },
          text: `Funding ${pct(rate)} per settlement against the trade.` });
      }
    }

    // vol_anomaly: the last closed bar after entry had outsized volume and move (stored engine values only)
    const fr = this.o.market.frameAt(i, this.cfg.volTf, av, now);
    if (fr && fr.closeTime > tr.openedAt!) {
      const vx = fr.values.volXAvg;
      const chg = fr.values.chgPct;
      const atrPct = fr.values.atrPct;
      if (typeof vx === 'number' && typeof chg === 'number' && typeof atrPct === 'number' && vx >= this.cfg.volXAvg && atrPct > 0 && Math.abs(chg) >= this.cfg.moveAtr * atrPct) {
        out.push({ kind: 'vol_anomaly', key: `vol:${this.cfg.volTf}:${fr.closeTime}`, detail: { tf: this.cfg.volTf, closeTime: fr.closeTime, volXAvg: vx, chgPct: chg, atrPct },
          text: `${this.cfg.volTf} bar moved ${chg >= 0 ? '+' : ''}${chg.toFixed(2)}% on ${vx.toFixed(1)}× its usual volume (${(Math.abs(chg) / atrPct).toFixed(1)}× ATR).` });
      }
    }

    // delisting notice: close the trade (protective, F4) and alert urgently
    if (inst) {
      const ev = eventFacts(this.o.market, inst, now);
      if (ev.delistNotice) {
        out.push({ kind: 'delist_notice', key: `delist:${ev.delistAt ?? 0}`, protect: 'close', detail: { delistAt: ev.delistAt ?? null },
          text: `<b>Delisting notice</b>${ev.delistAt ? ` (delists ${day(ev.delistAt)})` : ''}: closing the trade at market.` });
      }
      // unlock_near: a team or investor unlock above the threshold soon, on a long
      if (long) {
        const soon = this.o.market.unlocks(inst.canonical, now, now + this.cfg.unlockDays * DAY).filter((u) => (u.kind === 'team' || u.kind === 'investor') && u.pctSupply >= this.cfg.unlockPct);
        for (const u of soon) out.push({ kind: 'unlock_near', key: `unlock:${u.unlockAt}:${u.kind}`, detail: { at: u.unlockAt, pctSupply: u.pctSupply, unlockKind: u.kind },
          text: `${u.kind} unlock of ${u.pctSupply}% of supply on ${day(u.unlockAt)}.` });
      }
    }

    // risk_state: a trading-state change since the trade opened
    const sc = this.o.events.lastStateChange();
    if (sc && sc.ts > tr.openedAt!) out.push({ kind: 'risk_state', key: `state:${sc.id}`, detail: { from: sc.from, to: sc.to, reason: sc.reason },
      text: `Trading state ${sc.from} → ${sc.to} (${escapeHtml(sc.reason)}).` });

    // the hypothesis (thesis.ts): a check in alert mode that fired, once per check per trade. Hard: the thesis is wrong,
    // close (kind invalidation_hit, like a structure break). Soft: at risk, tighten (kind fading).
    const th = this.thesis(tr, now);
    for (const c of th?.checks ?? []) {
      if (!c.fired || c.mode !== 'alert') continue;
      const detail = { check: c.id, rule: c.rule, firstAt: c.firstAt, template: th!.template, version: th!.version, bestR: th!.bestR, nowR: th!.nowR };
      if (c.severity === 'hard') out.push({ kind: 'invalidation_hit', key: `thesis:${c.id}`, detail,
        text: `<b>Hypothesis broken: consider closing.</b> ${escapeHtml(c.text ?? c.rule)}. Rule: ${escapeHtml(c.rule)}.` });
      else out.push({ kind: 'fading', key: `thesis:${c.id}`, detail: { ...detail, tightenTo: th!.tightenTo },
        text: `<b>Hypothesis at risk${th!.tightenTo !== null ? `: tighten the stop to ${px(th!.tightenTo)}` : ''}.</b> ${escapeHtml(c.text ?? c.rule)}.` });
    }

    // stale_feed: once per staleness episode (keyed by the last mark time)
    const stale = this.o.staleFeeds(i);
    if (stale.length) out.push({ kind: 'stale_feed', key: `stale:${mark?.ts ?? 'none'}`, detail: { feeds: stale, markTs: mark?.ts ?? null },
      text: `Stale data: ${stale.join(', ')}. ${this.o.stopsOnVenue === false ? 'The paper stop is checked only on fresh prices, so it waits for the data' : "The stop still works on the venue's side"}; new entries on this coin are blocked.` });
    return out;
  }
}

/** the entry fills' VWAP (open trades carry no avg_entry until they close) */
function entryPrice(store: BrokerStore, tr: TradeRow): Decimal | null {
  if (tr.avgEntry) return tr.avgEntry;
  const en = store.fills(tr.id).filter((f) => f.role === 'en');
  const qty = en.reduce((a, f) => a.plus(f.qty), D(0));
  return qty.gt(0) ? en.reduce((a, f) => a.plus(f.price.mul(f.qty)), D(0)).div(qty) : null;
}

const EVENT_WORDS: Record<string, string> = {
  bos_down: 'broke down', bos_up: 'broke up', choch_down: 'turned down', choch_up: 'turned up', sweep_high: 'swept a high and closed back below', sweep_low: 'swept a low and closed back above',
};
const describe = (e: StructureEvent) => `${e.tf} structure ${EVENT_WORDS[e.kind] ?? e.kind} at ${e.price.toFixed()} [${e.id}]`;

