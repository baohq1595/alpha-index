// Backtest runner (WP-12): replays a family over stored history on the paper broker with a simulated clock.
// The signal path is the live one (SignalScanner → evaluateFamily → snapshot), the trade path is the live one
// (TradeBroker → PaperExecution), and only the market is simulated:
//   - books: one level at mid ± (half spread + backtest extra bps), so paper fills land exactly on the cost model's
//     backtest fill rule (costs.ts backtestFill); fees from the fee schedule; funding from stored settlements;
//   - entry: the next bar's open after the signal bar's close (t+1 rule);
//   - sizing (`sizing`, recorded in the result): 'risk' (default) builds the card the paper desk would build
//     (@alpha/plan buildDraft: tick-rounded ATR or level stop, r or level targets) and sizes it through the risk
//     engine (@alpha/risk checkDraft) with the paper desk's risk config, so the heat cap, one position per instrument,
//     the multipliers (volatility, drawdown, venue), the cost cap, loss limits and leverage apply; a refused card is
//     counted under `skipped` (first code) and `riskRejections` (every code). 'fixed' is the runner before Dec 2026:
//     riskPct of equity, no caps, the ATR stop unrounded (old reports stay comparable);
//   - stop: checked on the bar's range; when hit, the finer `pathTf` bars give the hour it was hit and whether the
//     price gapped through it (fill at that bar's open) or traded through it (fill at the stop);
//   - targets (reduce-only limits, at most two: tp1 half, tp2 the rest): filled at the target price when a finer bar
//     trades through it (high above a long's target); a stop and a target in the same finer bar: the stop first;
//   - trail: at each close, atrMult × ATR from the best close since entry; it only tightens;
//   - time: with exitTemplate.maxHoldBars = n, exit at the close of the n-th bar counting the entry bar;
//   - a symbol with no bars after a bar (delisted) is closed at that bar's close.
import {
  AppError, D, DAY_MS, ManualClock, TF_MS, floorToStep,
  type Book, type Decimal, type Instrument, type InstrumentId, type Level, type Side, type Tf, type VenueCapabilities, type VenueId,
} from '@alpha/core';
import { SignalRepo, TradingRepo, type Db, type MarketRepo, type RiskConfig } from '@alpha/db';
import {
  BrokerStore, PaperExecution, TERMINAL_ORDER_STATES, TradeBroker, backtestExtraBps, roundPriceForSide, type ExitReason, type TradeRow, type Universe,
} from '@alpha/broker';
import { registerFamilies, SignalScanner, type SignalFamily } from '@alpha/signals';
import { buildLevels } from '@alpha/analysis';
import { checkDraft, type RejectCode, type RiskAccount, type RiskMarket } from '@alpha/risk';
import { beta60d, buildDraft, crowded, fundingRate8h, nominalBrackets, realisedVolPct } from '@alpha/plan';
import { eventFacts } from '@alpha/snapshot';

export interface BacktestOptions {
  market: MarketRepo;
  /** an empty trading database for this run (signals, trades, orders, fills, funding) */
  trading: Db;
  family: SignalFamily<unknown>;
  venue: VenueId;
  capabilities: VenueCapabilities;
  /** first and last bar close to evaluate (UTC ms) */
  from: number;
  to: number;
  /** ingestion horizon for reads: rows ingested after it are invisible (default: now). Backfilled rows were ingested today. */
  asOf?: number;
  /** starting equity (default: the risk config's startingEquityUsd, 10,000) */
  equity?: number;
  /** 'risk' (default): cards sized by the risk engine; 'fixed': riskPct of equity, no caps (the runner before Dec 2026) */
  sizing?: Sizing;
  /** 'fixed' sizing only: risk per trade in % of equity (default 0.5) */
  riskPct?: number;
  /** 'risk' sizing: the risk config (default: the trading DB's latest, i.e. the seeded DEFAULT_RISK_CONFIG) and its version */
  riskConfig?: { version: number; config: RiskConfig };
  halfSpreadBps?: number; // 2
  /** bars used to place a stop hit inside the decision bar (default '1h') */
  pathTf?: Tf;
  onProgress?: (p: { t: number; open: number; closed: number; equity: number }) => void;
}

export type Sizing = 'risk' | 'fixed';

export interface BacktestTrade {
  id: string;
  instrument: InstrumentId;
  side: Side;
  signalAt: number;
  openedAt: number;
  closedAt: number;
  entry: number;
  exit: number;
  /** filled size, in base units */
  qty: number;
  initialStop: number;
  /** the card's targets (empty: none) and, for a level stop, the level it sits beyond */
  targets: number[];
  stopLevel?: { id: string; price: number };
  /** risk % of equity the card was sized at, after the multipliers ('risk' sizing; 'fixed': riskPct) */
  riskPct: number;
  leverage: number | null;
  exitReason: ExitReason;
  riskAmount: number;
  netPnl: number;
  grossR: number;
  netR: number;
  /** each cost term in R: fees, slippage (in + out) and funding */
  costR: { fees: number; slippage: number; funding: number; total: number };
  /** net R with every adverse cost term doubled (the 2× cost run) */
  netR2x: number;
}

export interface BacktestResult {
  family: string;
  venue: VenueId;
  from: number;
  to: number;
  trades: BacktestTrade[];
  signals: number;
  skipped: Record<string, number>;
  /** 'risk' sizing: every code of every refused card, and the risk config version used */
  riskRejections: Partial<Record<RejectCode, number>>;
  sizing: Sizing;
  riskConfigVersion: number | null;
  equityStart: number;
  equityEnd: number;
}

interface Position {
  tradeId: string;
  instrument: InstrumentId;
  side: Side;
  signalAt: number;
  stop: Decimal;
  initialStop: Decimal;
  /** resting target prices, tp1 first (filled ones removed) */
  targets: Decimal[];
  riskAmount: Decimal;
  /** margin it holds: entry notional ÷ leverage */
  margin: Decimal;
  best: Decimal;
  trailed: boolean;
  /** open time of the entry bar */
  entryBar: number;
  /** funding settlements up to here are already charged */
  fundedTo: number;
}

interface Pending {
  instrument: InstrumentId;
  side: Side;
  signalAt: number;
  atr: number;
  /** the levels the family saw at its signal close (level stops and targets) */
  levels: Level[];
}

/** a stop or target reached inside a bar, in time order across positions */
interface BarEvent { p: Position; t: number; px: Decimal; kind: 'stop' | 'target' }

const TF_HOURS: Partial<Record<Tf, number>> = { '15m': 0.25, '1h': 1, '4h': 4, '1d': 24 };

const BIG = D('1e15');
/**
 * The run is CPU-bound and its awaits resolve as microtasks, which never let the event loop read I/O. Every
 * YIELD_EVERY closes it waits one macrotask, so a long run does not starve the process it runs in (a vitest worker's
 * RPC times out after 60 s of that; a CLI's log stream stalls).
 */
const YIELD_EVERY = 25;
const yieldToLoop = () => new Promise<void>((r) => setImmediate(r));
const bump = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);

export async function runBacktest(o: BacktestOptions): Promise<BacktestResult> {
  const f = o.family;
  if (f.timeframes.length !== 1) throw new AppError('BAD_INPUT', `${f.version}: the runner handles one timeframe per family`);
  const tf = f.timeframes[0]!;
  const len = TF_MS[tf];
  const pathTf = o.pathTf ?? '1h';
  const tpl = f.exitTemplate;
  if (tpl.targets.length > 2) throw new AppError('BAD_INPUT', `${f.version}: the broker takes at most two targets`);
  const sizing: Sizing = o.sizing ?? 'risk';
  const usesLevels = tpl.stop === 'level' || tpl.targets.some((t) => t === 'level');
  const atrKey = tpl.atrKey ?? 'atr14';
  const extraBps = backtestExtraBps(f.universe as Universe);
  const halfSpreadBps = o.halfSpreadBps ?? 2;
  const riskPct = o.riskPct ?? 0.5;
  const asOf = o.asOf ?? Date.now();
  const m = o.market;

  const trading = new TradingRepo(o.trading);
  trading.seedDefaults(o.from);
  const rc = o.riskConfig ?? trading.riskConfig();
  const signals = new SignalRepo(o.trading);
  registerFamilies(signals, [f], o.from);

  // A symbol was tradable whenever it has bars: today's status (delisted) must not block its past trades, or the
  // backtest is back to survivors only. The end of its data closes the position (step 3).
  const instruments = m.instruments(o.venue).map((i): Instrument => ({ ...i, status: 'trading' }));
  const byId = new Map<InstrumentId, Instrument>(instruments.map((i) => [i.id, i]));
  const lastBar = new Map<InstrumentId, number>();
  const lastOpen = (i: InstrumentId): number => {
    let v = lastBar.get(i);
    if (v === undefined) lastBar.set(i, (v = m.candleRange(i, tf)?.last ?? -Infinity));
    return v;
  };
  const books = new Map<InstrumentId, Book>();
  const clock = new ManualClock(o.from - len);
  const paper = new PaperExecution({
    venue: o.venue, capabilities: o.capabilities, instruments, fees: trading, clock,
    books: { book: async (i) => books.get(i) ?? noBook(i) },
  });
  const store = new BrokerStore(o.trading);
  const broker = new TradeBroker({ mode: 'paper', execution: paper, store, clock, instruments, sleep: async (ms) => clock.advance(ms) });
  // reads see everything ingested by `asOf`; decisions are still clamped at each bar close by the scanner.
  // Levels come from the live builder on the scanner's point-in-time input (frames and events final by t), as the
  // server's scanner does; families that trigger on a level (pattern_4h, confluence's rejection) need them. The last
  // levels built for each instrument are kept: a level stop or target at the next open uses the ones the family saw.
  const seenLevels = new Map<InstrumentId, Level[]>();
  const scanner = new SignalScanner({
    sources: {
      market: m,
      levels: (input) => { const l = buildLevels(input); seenLevels.set(input.instrument, l); return l; },
      risk: () => ({ state: 'ACTIVE', heatPct: 0, heatCapPct: 100, newEntry: 'ALLOWED' }),
    },
    signals, families: [f], venues: [o.venue], clock: new ManualClock(asOf), statuses: ['research'], includeDelisted: true,
  });

  const at = (t: number) => clock.set(Math.max(clock.now(), t));
  const setBook = (i: InstrumentId, mid: Decimal) => {
    const d = mid.mul(halfSpreadBps + extraBps).div(10_000);
    const book: Book = { instrument: i, ts: clock.now(), bids: [[mid.minus(d), BIG]], asks: [[mid.plus(d), BIG]] };
    books.set(i, book);
    paper.onBook(book);
  };
  /** the simulated market at `px`: book, last trade and mark (paper checks new stops against them) */
  const marketAt = async (i: InstrumentId, px: Decimal) => {
    setBook(i, px);
    await paper.onTrade(i, px);
    await paper.onMarkPrice(i, px);
  };
  const bar = (i: InstrumentId, open: number, btf: Tf = tf) => m.candles(i, btf, open + TF_MS[btf] - 1, open + TF_MS[btf] - 1, asOf)[0];

  const open = new Map<InstrumentId, Position>();
  const pending: Pending[] = [];
  const skipped: Record<string, number> = {};
  const riskRejections: Partial<Record<RejectCode, number>> = {};
  const meta = new Map<string, { instrument: InstrumentId; signalAt: number; initialStop: Decimal; targets: Decimal[]; stopLevel?: { id: string; price: number }; riskPct: number; leverage: number | null }>();
  const equityStart = o.equity ?? (sizing === 'risk' ? Number(rc.config.startingEquityUsd) : 10_000);
  let equity = equityStart;
  let peakEquity = equity;
  /** closed trades' net R by close time, for the risk engine's daily and weekly loss limits */
  const closedR: Array<{ t: number; r: number }> = [];
  let nSignals = 0;

  const chargeFunding = (p: Position, upTo: number, mark: Decimal) => {
    if (upTo <= p.fundedTo) return;
    for (const r of m.funding(p.instrument, p.fundedTo + 1, upTo)) {
      at(r.fundingTime);
      paper.applyFunding(p.instrument, r.rate, r.markPrice ?? mark, r.fundingTime);
    }
    p.fundedTo = upTo;
  };
  const settle = async (p: Position) => {
    await broker.idle();
    open.delete(p.instrument);
    const t = store.trade(p.tradeId)!;
    if (t.state !== 'closed') throw new AppError('BACKTEST_STATE', `trade ${t.id} on ${p.instrument} is ${t.state} after its exit`);
    if (p.trailed && t.exitReason === 'stop') store.db.prepare("UPDATE trades SET exit_reason='trail' WHERE id=?").run(t.id);
    equity += t.netPnl!.toNumber();
    peakEquity = Math.max(peakEquity, equity);
    closedR.push({ t: t.closedAt!, r: t.netR ?? 0 });
  };

  // the risk engine's view of the simulated account and market at an entry (the paper desk's context.ts, from stored
  // history: no depth history, so the liquidity check sees an unlimited book, as the simulated book is)
  const betaCache = new Map<string, number | null>();
  const betaAt = (i: InstrumentId, t: number) => {
    const k = `${i}@${Math.floor(t / DAY_MS)}`;
    if (!betaCache.has(k)) betaCache.set(k, beta60d(m, i, `${o.venue}:BTCUSDT` as InstrumentId, t));
    return betaCache.get(k)!;
  };
  const firstBar = new Map<InstrumentId, number | undefined>();
  const riskMarket = (inst: Instrument, entry: Decimal, t: number): RiskMarket => {
    const ev = eventFacts(m, inst, t);
    // listing date: the venue's (onboard date or listing event) when stored, else the symbol's first stored bar
    if (!firstBar.has(inst.id)) firstBar.set(inst.id, m.candleRange(inst.id, '1d')?.first ?? m.candleRange(inst.id, tf)?.first);
    const first = firstBar.get(inst.id);
    const listingAgeDays = ev.listingAgeDays ?? (first !== undefined && first <= t ? (t - first) / DAY_MS : null);
    const inPerpCore = m.universeAt(`perp_core@${o.venue}`, t).includes(inst.id);
    const fee = trading.feeRate(o.venue, 'taker', t);
    return {
      t, mid: entry, inPerpCore, isAlpha: false, listingAgeDays, delistNotice: ev.delistNotice, unlockPct30d: ev.unlockPct30d,
      staleFeeds: [], depth1Pct: { bids: BIG, asks: BIG }, feeRate: fee ? fee.rate.toNumber() : 0.0005, slipBps: halfSpreadBps + extraBps,
      fundingRate8h: inst.market === 'perp' ? fundingRate8h(m, inst.id, t) : 0, beta60d: betaAt(inst.id, t),
      realisedVol90dPct: realisedVolPct(m, inst.id, t), crowded: inst.market === 'perp' ? crowded(m, inst.id, t) : false,
      brackets: nominalBrackets(inst), stopFillGapPct: 0, attention: null,
    };
  };
  const riskAccount = async (t: number): Promise<RiskAccount> => {
    const day0 = Math.floor(t / DAY_MS) * DAY_MS;
    const week0 = day0 - ((new Date(day0).getUTCDay() + 6) % 7) * DAY_MS;
    // open loss in R at each position's latest price (this bar's open), as accountContext marks open trades
    let openLossR = 0;
    let margin = D(0);
    for (const p of open.values()) {
      margin = margin.plus(p.margin);
      const px = bar(p.instrument, t)?.open;
      const ent = store.trade(p.tradeId);
      const fills = store.fills(p.tradeId).filter((x) => x.role === 'en');
      const q = fills.reduce((a, x) => a.plus(x.qty), D(0));
      if (!px || !ent || q.lte(0)) continue;
      const avg = fills.reduce((a, x) => a.plus(x.qty.mul(x.price)), D(0)).div(q);
      const r = (p.side === 'long' ? px.minus(avg) : avg.minus(px)).mul(q).div(p.riskAmount).toNumber();
      if (r < 0) openLossR += -r;
    }
    const realised = (from: number) => closedR.filter((x) => x.t >= from).reduce((a, x) => a + x.r, 0);
    const loss = (r: number) => Math.max(0, -r + openLossR);
    const eq = D(equity);
    return {
      equity: eq, peakEquity: D(peakEquity), availableMargin: eq.gt(margin) ? eq.minus(margin) : D(0), state: 'ACTIVE',
      open: [...open.values()].map((p) => ({ instrument: p.instrument, side: p.side, riskAmount: p.riskAmount, beta60d: betaAt(p.instrument, t) })),
      lossTodayR: loss(realised(day0)), lossWeekR: loss(realised(week0)), newLiveEntriesToday: 0, mode: null,
    };
  };

  const firstClose = Math.ceil((o.from + 1) / len) * len - 1;
  for (let close = firstClose, k = 1; close <= o.to; close += len, k++) {
    if (k % YIELD_EVERY === 0) await yieldToLoop();
    const barOpen = close - len + 1;

    // 1. entries for signals of the previous close, at this bar's open
    for (const pd of pending.splice(0)) {
      const b = bar(pd.instrument, barOpen);
      const inst = byId.get(pd.instrument);
      if (!b || !inst) { bump(skipped, 'no_next_bar'); continue; }
      const entry = b.open;
      // the card the paper desk would build at this price: stop (ATR or level) and targets (r or level)
      const pctDist = entry.mul(rc.config.minStopPct).div(100);
      const tickDist = inst.tickSize.mul(rc.config.minStopTicks);
      const built = buildDraft({
        market: m, instrument: inst, family: f, status: 'paper', side: pd.side, signalAt: pd.signalAt, tf, mid: entry, broker: 'paper', draftedBy: 'rule',
        medianHoldHours: 10 * (TF_HOURS[tf] ?? 24), minStopDist: pctDist.gt(tickDist) ? pctDist : tickDist, ...(usesLevels ? { levels: pd.levels } : {}),
      });
      if ('error' in built) { bump(skipped, `draft_${built.error.toLowerCase()}`); continue; }
      let stop = built.draft.stop;
      const targets = built.draft.targets;
      const stopRef = built.refs.stop;
      let qty: Decimal;
      let riskAmount: Decimal;
      let cardRiskPct = riskPct;
      let leverage: number | null = null;
      if (sizing === 'fixed') {
        // the runner before Dec 2026: an ATR stop unrounded, riskPct of equity, no caps
        if (typeof tpl.stop === 'object') {
          const dist = D(pd.atr).mul(tpl.stop.atrMult);
          stop = pd.side === 'long' ? entry.minus(dist) : entry.plus(dist);
          if (stop.lte(0)) { bump(skipped, 'stop_below_zero'); continue; }
        }
        const dist = entry.minus(stop).abs();
        qty = floorToStep(D(equity * riskPct / 100).div(dist), inst.stepSize);
        if (qty.lte(0) || qty.mul(entry).lt(inst.minNotional)) { bump(skipped, 'below_min_size'); continue; }
        riskAmount = qty.mul(dist);
      } else {
        const res = checkDraft({ draft: built.draft, market: riskMarket(inst, entry, barOpen), account: await riskAccount(barOpen), config: rc.config, configVersion: rc.version });
        if (res.verdict === 'rejected') {
          bump(skipped, `risk_${res.rejections[0]?.code ?? 'rejected'}`);
          for (const r of res.rejections) riskRejections[r.code] = (riskRejections[r.code] ?? 0) + 1;
          continue;
        }
        ({ qty, riskAmount, leverage } = res.card);
        cardRiskPct = res.card.riskPct;
      }
      at(barOpen);
      await marketAt(pd.instrument, entry);
      const tradeId = await broker.openTrade({
        symbol: pd.instrument, venue: o.venue, side: pd.side, entryPrice: entry, stopPrice: stop, targetPrices: targets, qty,
        riskAmount, entryType: 'market', midAtDecision: entry, familyVersionId: f.version, ...(leverage ? { leverage } : {}),
      });
      await broker.idle();
      const t = store.trade(tradeId)!;
      if (t.state !== 'open') { bump(skipped, `entry_${t.state}`); continue; }
      // the targets as the broker placed them (tick-rounded; a tp1 that floors to no size is not placed)
      const resting = store.orders(tradeId).filter((x) => (x.role === 'tp1' || x.role === 'tp2') && !TERMINAL_ORDER_STATES.includes(x.state) && x.price)
        .sort((a, c) => a.role.localeCompare(c.role)).map((x) => x.price!);
      const lev = leverage ?? 1;
      open.set(pd.instrument, {
        tradeId, instrument: pd.instrument, side: pd.side, signalAt: pd.signalAt, stop, initialStop: stop, targets: [...resting], riskAmount,
        margin: qty.mul(entry).div(lev), best: entry, trailed: false, entryBar: barOpen, fundedTo: barOpen,
      });
      const lvl = stopRef.startsWith('level:') ? pd.levels.find((l) => `level:${l.id}` === stopRef) : undefined;
      meta.set(tradeId, {
        instrument: pd.instrument, signalAt: pd.signalAt, initialStop: stop, targets: resting, riskPct: cardRiskPct, leverage,
        ...(lvl ? { stopLevel: { id: lvl.id, price: lvl.price.toNumber() } } : {}),
      });
    }

    // 2. stops and targets inside the bar, in time order across positions
    const events: BarEvent[] = [];
    for (const p of open.values()) {
      const b = bar(p.instrument, barOpen);
      if (!b) continue;
      const long = p.side === 'long';
      const stopIn = long ? b.low.lte(p.stop) : b.high.gte(p.stop);
      const tgtIn = p.targets.length > 0 && (long ? b.high.gt(p.targets[0]!) : b.low.lt(p.targets[0]!));
      if (!stopIn && !tgtIn) continue;
      // walk the finer bars (or the bar itself): the stop first within one finer bar, then the targets in order
      const path = m.candles(p.instrument, pathTf, barOpen, close, asOf);
      const subs = path.length ? path : [b];
      const left = [...p.targets];
      let done = false;
      const stopAt = (sub: { openTime: number; open: Decimal }) => {
        const gapped = long ? sub.open.lte(p.stop) : sub.open.gte(p.stop);
        events.push({ p, t: sub.openTime, px: gapped ? sub.open : p.stop, kind: 'stop' });
        done = true;
      };
      for (const sub of subs) {
        if (long ? sub.low.lte(p.stop) : sub.high.gte(p.stop)) { stopAt(sub); break; }
        while (left.length && (long ? sub.high.gt(left[0]!) : sub.low.lt(left[0]!))) events.push({ p, t: sub.openTime, px: left.shift()!, kind: 'target' });
        if (!left.length && p.targets.length) { done = true; break; } // every target filled: the trade is flat
      }
      if (stopIn && !done) stopAt(b); // the finer bars miss the stop the bar shows: the bar itself, as before
    }
    events.sort((a, b) => a.t - b.t);
    for (const e of events) {
      if (!open.has(e.p.instrument)) continue;
      chargeFunding(e.p, e.t, e.px);
      at(e.t);
      if (e.kind === 'stop') {
        await marketAt(e.p.instrument, e.px);
        await settle(e.p);
        continue;
      }
      // a print one tick through the target fills the resting limit at its price (maker)
      const tick = byId.get(e.p.instrument)!.tickSize;
      await marketAt(e.p.instrument, e.p.side === 'long' ? e.px.plus(tick) : e.px.minus(tick));
      await broker.idle();
      e.p.targets.shift();
      if (store.trade(e.p.tradeId)!.state === 'closed') await settle(e.p);
    }

    // 3. at the close: funding, delistings, trail
    for (const p of [...open.values()]) {
      const b = bar(p.instrument, barOpen);
      if (!b) continue;
      chargeFunding(p, close + 1, b.close); // the settlement at the next bar's open belongs to this holding period
      if (lastOpen(p.instrument) <= barOpen && close + len <= o.to) { // no bar after this one: it stopped trading
        at(close);
        setBook(p.instrument, b.close);
        await broker.closeTrade(p.tradeId, 'delisting');
        await settle(p);
        continue;
      }
      if (tpl.maxHoldBars && (close + 1 - p.entryBar) / len >= tpl.maxHoldBars) {
        at(close);
        await marketAt(p.instrument, b.close);
        await broker.closeTrade(p.tradeId, 'time');
        await settle(p);
        continue;
      }
      if (!tpl.trail) continue;
      const atr = num(m.frameAt(p.instrument, tf, f.analysisVersion, close)?.values[atrKey]);
      if (atr === null) continue;
      const long = p.side === 'long';
      if (long ? b.close.gt(p.best) : b.close.lt(p.best)) p.best = b.close;
      // the stop price the broker will send: rounded to the tick toward the market, as the venue would get it
      const tick = byId.get(p.instrument)!.tickSize;
      const trail = roundPriceForSide(long ? 'sell' : 'buy', long ? p.best.minus(atr * tpl.trail.atrMult) : p.best.plus(atr * tpl.trail.atrMult), tick);
      if (long ? trail.gt(p.stop) : trail.lt(p.stop)) {
        at(close);
        await marketAt(p.instrument, b.close); // above the current stop: the intrabar check found no hit
        if (long ? trail.gte(b.close) : trail.lte(b.close)) {
          // the trail is already through the close: the venue would refuse that stop, so exit at the close
          await broker.closeTrade(p.tradeId, 'trail');
          await settle(p);
          continue;
        }
        await broker.moveStop(p.tradeId, trail);
        await broker.idle();
        p.stop = trail;
        p.trailed = true;
      }
    }

    // 4. signals at this close: entries at the next open, one position per symbol
    at(close);
    seenLevels.clear();
    const rep = scanner.scan(tf, close);
    nSignals += rep.signals.length;
    for (const s of rep.signals) {
      if (open.has(s.instrument) || pending.some((x) => x.instrument === s.instrument)) { bump(skipped, 'already_in_position'); continue; }
      const atr = num(m.frameAt(s.instrument, tf, f.analysisVersion, close)?.values[atrKey]);
      if (atr === null || atr <= 0) { bump(skipped, 'no_atr'); continue; }
      pending.push({ instrument: s.instrument, side: s.side, signalAt: close, atr, levels: seenLevels.get(s.instrument) ?? [] });
    }
    o.onProgress?.({ t: close, open: open.size, closed: meta.size - open.size, equity });
  }

  // end of the window: close what is still open at the last close
  const lastClose = firstClose + Math.floor((o.to - firstClose) / len) * len;
  for (const p of [...open.values()]) {
    const b = m.lastCandles(p.instrument, tf, 1, lastClose, asOf)[0]!;
    at(lastClose);
    setBook(p.instrument, b.close);
    await broker.closeTrade(p.tradeId, 'time');
    await settle(p);
  }
  broker.close();

  const trades = [...meta.keys()].map((id) => toTrade(store.trade(id)!, meta.get(id)!, store)).sort((a, b) => a.openedAt - b.openedAt);
  return {
    family: f.version, venue: o.venue, from: o.from, to: o.to, trades, signals: nSignals, skipped, riskRejections, sizing,
    riskConfigVersion: sizing === 'risk' ? rc.version : null, equityStart, equityEnd: equity,
  };
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function noBook(i: InstrumentId): never {
  throw new AppError('BACKTEST_STATE', `no simulated book for ${i}`);
}

type TradeMeta = { instrument: InstrumentId; signalAt: number; initialStop: Decimal; targets: Decimal[]; stopLevel?: { id: string; price: number }; riskPct: number; leverage: number | null };

function toTrade(t: TradeRow, m: TradeMeta, store: BrokerStore): BacktestTrade {
  const risk = t.riskAmount;
  const r = (v: Decimal | null) => (v ? v.div(risk).toNumber() : 0);
  const fees = t.feeEntry!.plus(t.feeExit!);
  const slip = t.slipEntry!.plus(t.slipExit!);
  const funding = t.fundingTotal!;
  // 2× costs: adverse terms doubled, a term that paid us stays at 1× (costs.ts scaleCosts)
  const x2 = (v: Decimal) => (v.gt(0) ? v.mul(2) : v);
  const total = fees.plus(slip).plus(funding);
  const total2x = x2(t.feeEntry!).plus(x2(t.feeExit!)).plus(x2(t.slipEntry!)).plus(x2(t.slipExit!)).plus(x2(funding));
  const exitReason = (store.db.prepare('SELECT exit_reason FROM trades WHERE id=?').get(t.id) as { exit_reason: ExitReason }).exit_reason;
  return {
    id: t.id, instrument: m.instrument, side: t.side, signalAt: m.signalAt, openedAt: t.openedAt!, closedAt: t.closedAt!,
    entry: t.avgEntry!.toNumber(), exit: t.avgExit!.toNumber(), qty: t.qty!.toNumber(), initialStop: m.initialStop.toNumber(),
    targets: m.targets.map((x) => x.toNumber()), ...(m.stopLevel ? { stopLevel: m.stopLevel } : {}), riskPct: m.riskPct, leverage: m.leverage, exitReason,
    riskAmount: risk.toNumber(), netPnl: t.netPnl!.toNumber(), grossR: t.grossR!, netR: t.netR!,
    costR: { fees: r(fees), slippage: r(slip), funding: r(funding), total: r(total) },
    netR2x: t.grossPnl!.minus(total2x).div(risk).toNumber(),
  };
}
