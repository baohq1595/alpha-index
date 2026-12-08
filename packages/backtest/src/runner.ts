// Backtest runner (WP-12): replays a family over stored history on the paper broker with a simulated clock.
// The signal path is the live one (SignalScanner → evaluateFamily → snapshot), the trade path is the live one
// (TradeBroker → PaperExecution), and only the market is simulated:
//   - books: one level at mid ± (half spread + backtest extra bps), so paper fills land exactly on the cost model's
//     backtest fill rule (costs.ts backtestFill); fees from the fee schedule; funding from stored settlements;
//   - entry: the next bar's open after the signal bar's close (t+1 rule);
//   - stop: checked on the bar's range; when hit, the finer `pathTf` bars give the hour it was hit and whether the
//     price gapped through it (fill at that bar's open) or traded through it (fill at the stop);
//   - trail: at each close, atrMult × ATR from the best close since entry; it only tightens;
//   - time: with exitTemplate.maxHoldBars = n, exit at the close of the n-th bar counting the entry bar;
//   - a symbol with no bars after a bar (delisted) is closed at that bar's close.
import {
  AppError, D, ManualClock, TF_MS, floorToStep,
  type Book, type Decimal, type Instrument, type InstrumentId, type Side, type Tf, type VenueCapabilities, type VenueId,
} from '@alpha/core';
import { SignalRepo, TradingRepo, type Db, type MarketRepo } from '@alpha/db';
import { BrokerStore, PaperExecution, TradeBroker, backtestExtraBps, roundPriceForSide, type ExitReason, type TradeRow, type Universe } from '@alpha/broker';
import { registerFamilies, SignalScanner, type SignalFamily } from '@alpha/signals';
import { buildLevels } from '@alpha/analysis';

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
  equity?: number; // 10,000 quote
  riskPct?: number; // 0.5 (design: base risk)
  halfSpreadBps?: number; // 2
  /** bars used to place a stop hit inside the decision bar (default '1h') */
  pathTf?: Tf;
  onProgress?: (p: { t: number; open: number; closed: number; equity: number }) => void;
}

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
}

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
  if (typeof tpl.stop !== 'object') throw new AppError('BAD_INPUT', `${f.version}: level stops are not simulated yet`);
  if (tpl.targets.length) throw new AppError('BAD_INPUT', `${f.version}: targets are not simulated yet`);
  const atrKey = tpl.atrKey ?? 'atr14';
  const extraBps = backtestExtraBps(f.universe as Universe);
  const halfSpreadBps = o.halfSpreadBps ?? 2;
  const riskPct = o.riskPct ?? 0.5;
  const asOf = o.asOf ?? Date.now();
  const m = o.market;

  const trading = new TradingRepo(o.trading);
  trading.seedDefaults(o.from);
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
  // server's scanner does; families that trigger on a level (pattern_4h, confluence's rejection) need them.
  const scanner = new SignalScanner({
    sources: { market: m, levels: (input) => buildLevels(input), risk: () => ({ state: 'ACTIVE', heatPct: 0, heatCapPct: 100, newEntry: 'ALLOWED' }) },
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
  const meta = new Map<string, { instrument: InstrumentId; signalAt: number; initialStop: Decimal }>();
  let equity = o.equity ?? 10_000;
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
      const dist = D(pd.atr).mul(tpl.stop.atrMult);
      const stop = pd.side === 'long' ? entry.minus(dist) : entry.plus(dist);
      if (stop.lte(0)) { bump(skipped, 'stop_below_zero'); continue; }
      const qty = floorToStep(D(equity * riskPct / 100).div(dist), inst.stepSize);
      if (qty.lte(0) || qty.mul(entry).lt(inst.minNotional)) { bump(skipped, 'below_min_size'); continue; }
      at(barOpen);
      await marketAt(pd.instrument, entry);
      const tradeId = await broker.openTrade({
        symbol: pd.instrument, venue: o.venue, side: pd.side, entryPrice: entry, stopPrice: stop, targetPrices: [], qty,
        riskAmount: qty.mul(dist), entryType: 'market', midAtDecision: entry, familyVersionId: f.version,
      });
      await broker.idle();
      const t = store.trade(tradeId)!;
      if (t.state !== 'open') { bump(skipped, `entry_${t.state}`); continue; }
      open.set(pd.instrument, { tradeId, instrument: pd.instrument, side: pd.side, signalAt: pd.signalAt, stop, initialStop: stop, best: entry, trailed: false, entryBar: barOpen, fundedTo: barOpen });
      meta.set(tradeId, { instrument: pd.instrument, signalAt: pd.signalAt, initialStop: stop });
    }

    // 2. stops inside the bar, in time order
    const hits: Array<{ p: Position; t: number; px: Decimal }> = [];
    for (const p of open.values()) {
      const b = bar(p.instrument, barOpen);
      if (!b) continue;
      const long = p.side === 'long';
      if (long ? b.low.gt(p.stop) : b.high.lt(p.stop)) continue;
      // find the finer bar that reached the stop; fall back to the bar itself
      const path = m.candles(p.instrument, pathTf, barOpen, close, asOf);
      const sub = path.find((c) => (long ? c.low.lte(p.stop) : c.high.gte(p.stop))) ?? b;
      const gapped = long ? sub.open.lte(p.stop) : sub.open.gte(p.stop);
      hits.push({ p, t: sub.openTime, px: gapped ? sub.open : p.stop });
    }
    hits.sort((a, b) => a.t - b.t);
    for (const h of hits) {
      chargeFunding(h.p, h.t, h.px);
      at(h.t);
      await marketAt(h.p.instrument, h.px);
      await settle(h.p);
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
    const rep = scanner.scan(tf, close);
    nSignals += rep.signals.length;
    for (const s of rep.signals) {
      if (open.has(s.instrument) || pending.some((x) => x.instrument === s.instrument)) { bump(skipped, 'already_in_position'); continue; }
      const atr = num(m.frameAt(s.instrument, tf, f.analysisVersion, close)?.values[atrKey]);
      if (atr === null || atr <= 0) { bump(skipped, 'no_atr'); continue; }
      pending.push({ instrument: s.instrument, side: s.side, signalAt: close, atr });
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
  return { family: f.version, venue: o.venue, from: o.from, to: o.to, trades, signals: nSignals, skipped, equityStart: o.equity ?? 10_000, equityEnd: equity };
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function noBook(i: InstrumentId): never {
  throw new AppError('BACKTEST_STATE', `no simulated book for ${i}`);
}

function toTrade(t: TradeRow, m: { instrument: InstrumentId; signalAt: number; initialStop: Decimal }, store: BrokerStore): BacktestTrade {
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
    entry: t.avgEntry!.toNumber(), exit: t.avgExit!.toNumber(), qty: t.qty!.toNumber(), initialStop: m.initialStop.toNumber(), exitReason,
    riskAmount: risk.toNumber(), netPnl: t.netPnl!.toNumber(), grossR: t.grossR!, netR: t.netR!,
    costR: { fees: r(fees), slippage: r(slip), funding: r(funding), total: r(total) },
    netR2x: t.grossPnl!.minus(total2x).div(risk).toNumber(),
  };
}
