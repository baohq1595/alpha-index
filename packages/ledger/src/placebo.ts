// Placebo baseline (design: Statistics per family): for each real trade, an entry at a random time on the same symbol,
// same side, same exit template and costs; 1,000 repeats; the real mean's percentile among the placebo means. If
// random entries do as well, the signal adds nothing beyond the exits and the market's drift.
//
// Deviation: the design draws within ±30 days. Entries before the signal are not a fair baseline for any family whose
// signal follows a price move: a long 1–30 days before a 50-day breakout holds through the very run-up that made the
// breakout, which is future information. On the 5-coin test DB trend@1.0.0 made +0.044 R a trade; entries 1–30 days
// before its signals made +0.80 R, entries 1–30 days after made +0.006 R. So the default draws 1–30 bars after the
// signal (same symbol, same recent regime, nothing the signal did not know); `before` widens it for families that do
// not condition on past prices.
//
// The simulator is a plain-number copy of the backtest runner's rules (packages/backtest/src/runner.ts), so a
// thousand repeats run in seconds instead of hours on the paper broker; a test replays real runner trades through it.
// It runs on the family's own timeframe (`tf`: 1d, 4h, 1h; bars and the ATR of that timeframe, stops placed on the
// finer `pathTf` bars as the runner does). The draw window is in days whatever the timeframe: by default 30 days
// after the signal (180 bars on 4h, 720 on 1h), as the design's ±30 days; `before`/`after` in bars override it.
//   entry: the open after the signal close, mid ± (half spread + extra) bps; stop: entry mid ∓ stopMult × ATR(signal)
//          (with roundStop, rounded away from the entry to the tick as the plan builder does; R is that distance)
//   each bar: stop reached → the first finer bar that reached it fills at the stop, or at its open if it gapped;
//             last bar of a symbol that stops trading → exit at its close ('delisting');
//             at the close: best close ratchets, trail = best ∓ trailMult × ATR(this close), rounded to the tick
//             toward the market as the runner sends it; a trail through the
//             close exits at the close ('trail'), else it becomes the stop;
//             with maxHoldBars = n, exit at the close of the n-th bar counting the entry bar ('time')
//   end of the window: exit at the last close ('time')
//   costs: taker fee on both fills, funding = side × rate × mark / stop distance per settlement held
import { D, floorToStep, TF_MS, type Decimal, type InstrumentId, type Tf } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { mean, percentileOf, rng } from './stats.ts';

export interface PlaceboTemplate {
  stopAtrMult: number;
  trailAtrMult: number | null;
  atrKey: string;
  /** the exit template's maxHoldBars (time exit); absent = none */
  maxHoldBars?: number;
  /**
   * the initial stop rounded away from the entry to the tick, as the plan builder places it (paper cards and backtests
   * sized by the risk engine); absent = unrounded (the runner's 'fixed' sizing)
   */
  roundStop?: boolean;
}

export interface PlaceboOptions {
  market: MarketRepo;
  /** the real trades: symbol, side and the close of the signal bar */
  trades: ReadonlyArray<{ instrument: string; side: 'long' | 'short'; signalAt: number; netR: number }>;
  template: PlaceboTemplate;
  analysisVersion: string;
  /** the family's timeframe: its bars, ATR frames, maxHoldBars and draw offsets are in this timeframe */
  tf?: Tf; // '1d'
  /** finer bars that place a stop hit inside a bar (the runner's pathTf) */
  pathTf?: Tf; // '1h'
  from: number;
  to: number;
  asOf?: number;
  feeRate?: number; // 0.0005 taker
  /** half spread + extra slippage, per side */
  slipBps?: number; // 7
  repeats?: number; // 1,000
  /** bars before and after the signal a placebo entry may be drawn from (the signal bar itself excluded) */
  before?: number; // 0
  after?: number; // 30 days of bars: 30 on 1d, 180 on 4h, 720 on 1h
  seed?: number;
}

export interface PlaceboResult {
  realMean: number;
  /** mean net R of each repeat */
  means: number[];
  percentile: number;
  /** placebo trades drawn per repeat (a draw with no valid bar after 20 tries is dropped) */
  drawnPerRepeat: number;
  meanOfMeans: number;
}

export interface SimTrade {
  netR: number;
  exitReason: 'stop' | 'trail' | 'delisting' | 'time';
  exitPx: number;
  /** the time the runner records: the finer bar's open for a stop, the close for the rest */
  exitAt: number;
}

/** one symbol's bars as plain numbers, plus lazy finer bars and funding */
export class SymbolSeries {
  readonly openTime: number[] = [];
  readonly closeTime: number[] = [];
  readonly open: number[] = [];
  readonly high: number[] = [];
  readonly low: number[] = [];
  readonly close: number[] = [];
  /** ATR of the latest frame at or before each close (null before the first frame) */
  readonly atr: Array<number | null> = [];
  private readonly byClose = new Map<number, number>();
  private readonly fundTime: number[] = [];
  private readonly fundRateMark: number[] = [];
  private readonly path = new Map<number, Array<{ openTime: number; open: number; high: number; low: number }>>();
  /** price tick (null when the instrument is unknown: prices are then used unrounded) */
  readonly tick: Decimal | null;

  constructor(
    readonly market: MarketRepo,
    readonly instrument: string,
    readonly o: { tf: Tf; pathTf: Tf; analysisVersion: string; atrKey: string; to: number; asOf: number },
  ) {
    const id = instrument as InstrumentId;
    this.tick = market.instrument(id)?.tickSize ?? null;
    const candles = market.candles(id, o.tf, 0, o.to, o.asOf);
    const frames = market.frames(id, o.tf, o.analysisVersion, o.to, 1_000_000);
    let fi = 0;
    let atr: number | null = null;
    for (const c of candles) {
      while (fi < frames.length && frames[fi]!.closeTime <= c.closeTime) {
        const v = frames[fi]!.values[o.atrKey];
        atr = typeof v === 'number' && Number.isFinite(v) ? v : null;
        fi++;
      }
      this.byClose.set(c.closeTime, this.closeTime.length);
      this.openTime.push(c.openTime);
      this.closeTime.push(c.closeTime);
      this.open.push(c.open.toNumber());
      this.high.push(c.high.toNumber());
      this.low.push(c.low.toNumber());
      this.close.push(c.close.toNumber());
      this.atr.push(atr);
    }
    // funding: rate × mark per settlement, the mark falling back to the close of the bar the runner charges it in
    if (candles.length) {
      let bi = 0;
      for (const f of market.funding(id, candles[0]!.openTime, o.to + 1)) {
        while (bi < this.closeTime.length - 1 && this.closeTime[bi]! + 1 < f.fundingTime) bi++;
        this.fundTime.push(f.fundingTime);
        this.fundRateMark.push(f.rate.toNumber() * (f.markPrice?.toNumber() ?? this.close[bi]!));
      }
    }
  }

  get length(): number {
    return this.closeTime.length;
  }

  indexOfClose(t: number): number | undefined {
    return this.byClose.get(t);
  }

  /** the finer bars of bar i, loaded once */
  finer(i: number): Array<{ openTime: number; open: number; high: number; low: number }> {
    let p = this.path.get(i);
    if (!p) {
      p = this.market.candles(this.instrument as InstrumentId, this.o.pathTf, this.openTime[i]!, this.closeTime[i]!, this.o.asOf)
        .map((c) => ({ openTime: c.openTime, open: c.open.toNumber(), high: c.high.toNumber(), low: c.low.toNumber() }));
      this.path.set(i, p);
    }
    return p;
  }

  /** Σ rate × mark over settlements in (a, b] */
  fundingSum(a: number, b: number): number {
    let s = 0;
    // settlements are sorted; binary search the first one after a
    let lo = 0;
    let hi = this.fundTime.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.fundTime[m]! <= a) lo = m + 1;
      else hi = m;
    }
    for (let k = lo; k < this.fundTime.length && this.fundTime[k]! <= b; k++) s += this.fundRateMark[k]!;
    return s;
  }
}

/**
 * Simulate one trade from the signal at bar k (entry at bar k + 1) to its exit, under the runner's rules.
 * `lastBar` is the index of the last bar inside the window. Null when there is no next bar or no ATR.
 */
export function simulateTrade(
  s: SymbolSeries, k: number, side: 'long' | 'short', tpl: PlaceboTemplate,
  o: { to: number; tfMs: number; lastBar: number; feeRate: number; slipBps: number },
): SimTrade | null {
  const e = k + 1;
  const atr0 = s.atr[k];
  if (e > o.lastBar || atr0 === null || atr0 === undefined || atr0 <= 0) return null;
  if (s.openTime[e] !== s.closeTime[k]! + 1) return null; // a gap: the runner's next bar would be missing
  const sg = side === 'long' ? 1 : -1;
  const entryMid = s.open[e]!;
  let dist = tpl.stopAtrMult * atr0;
  let stop = entryMid - sg * dist;
  if (tpl.roundStop && s.tick) {
    // buildDraft: entry ∓ ATR × mult in Decimal, a long's stop floored to the tick, a short's raised to it
    const raw = D(entryMid).minus(D(atr0).mul(tpl.stopAtrMult).mul(sg));
    const down = floorToStep(raw, s.tick);
    stop = (sg === 1 || down.eq(raw) ? down : down.plus(s.tick)).toNumber();
    dist = Math.abs(entryMid - stop);
  }
  if (stop <= 0) return null;
  let best = entryMid;
  let trailed = false;
  const slip = o.slipBps / 10_000;
  const symbolLast = s.length - 1;
  const done = (px: number, at: number, reason: SimTrade['exitReason'], fundTo: number): SimTrade => {
    const entryFill = entryMid * (1 + sg * slip);
    const exitFill = px * (1 - sg * slip);
    const cash = sg * (exitFill - entryFill) - o.feeRate * (entryFill + exitFill) - sg * s.fundingSum(s.openTime[e]!, fundTo);
    return { netR: cash / dist, exitReason: reason, exitPx: px, exitAt: at };
  };
  for (let d = e; d <= o.lastBar; d++) {
    // stop inside the bar
    if (sg === 1 ? s.low[d]! <= stop : s.high[d]! >= stop) {
      const sub = s.finer(d).find((c) => (sg === 1 ? c.low <= stop : c.high >= stop))
        ?? { openTime: s.openTime[d]!, open: s.open[d]! };
      const gapped = sg === 1 ? sub.open <= stop : sub.open >= stop;
      return done(gapped ? sub.open : stop, sub.openTime, trailed ? 'trail' : 'stop', sub.openTime);
    }
    const close = s.close[d]!;
    if (d === symbolLast && s.closeTime[d]! + o.tfMs <= o.to) return done(close, s.closeTime[d]!, 'delisting', s.closeTime[d]! + 1);
    if (tpl.maxHoldBars && d - e + 1 >= tpl.maxHoldBars) return done(close, s.closeTime[d]!, 'time', s.closeTime[d]! + 1);
    if (tpl.trailAtrMult !== null) {
      const atr = s.atr[d];
      if (atr !== null && atr !== undefined) {
        if (sg === 1 ? close > best : close < best) best = close;
        // rounded to the tick toward the market, as the runner sends it (a sell stop up, a buy stop down)
        // in Decimal from the same inputs as the runner, so a trail at a tick edge rounds to the same tick
        const off = atr * tpl.trailAtrMult;
        const raw = sg === 1 ? D(best).minus(off) : D(best).plus(off);
        const trail = (s.tick ? (sg === 1 ? raw.div(s.tick).ceil().mul(s.tick) : floorToStep(raw, s.tick)) : raw).toNumber();
        if (sg === 1 ? trail > stop : trail < stop) {
          if (sg === 1 ? trail >= close : trail <= close) return done(close, s.closeTime[d]!, 'trail', s.closeTime[d]! + 1);
          stop = trail;
          trailed = true;
        }
      }
    }
  }
  return done(s.close[o.lastBar]!, s.closeTime[o.lastBar]!, 'time', s.closeTime[o.lastBar]! + 1);
}

/** the default draw window, 30 days, in bars of the timeframe */
export const placeboAfterBars = (tf: Tf): number => Math.round((30 * TF_MS['1d']) / TF_MS[tf]);

/** a stable 32-bit hash, so each symbol's draws do not depend on the order symbols are processed in */
function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function runPlacebo(o: PlaceboOptions): PlaceboResult {
  const tf = o.tf ?? '1d';
  const tfMs = TF_MS[tf];
  if (!tfMs || tfMs > TF_MS['1d']) throw new Error(`placebo: timeframe ${tf} is not supported`);
  const repeats = o.repeats ?? 1000;
  const before = o.before ?? 0;
  const after = o.after ?? placeboAfterBars(tf);
  if (before + after < 1) throw new Error('placebo: the draw window is empty');
  // offsets −before..−1 and 1..after, uniformly
  const offset = (u: number) => {
    const j = Math.floor(u * (before + after));
    return j < before ? j - before : j - before + 1;
  };
  const sim = { to: o.to, tfMs, feeRate: o.feeRate ?? 0.0005, slipBps: o.slipBps ?? 7 };
  const sums = new Float64Array(repeats);
  const counts = new Float64Array(repeats);
  const bySymbol = new Map<string, Array<{ side: 'long' | 'short'; signalAt: number }>>();
  for (const t of o.trades) bySymbol.set(t.instrument, [...(bySymbol.get(t.instrument) ?? []), t]);

  for (const [instrument, trades] of [...bySymbol.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const s = new SymbolSeries(o.market, instrument, { tf, pathTf: o.pathTf ?? '1h', analysisVersion: o.analysisVersion, atrKey: o.template.atrKey, to: o.to, asOf: o.asOf ?? Number.MAX_SAFE_INTEGER });
    // window: signal closes from the first close after `from` to the last bar with a next bar inside `to`
    let lastBar = s.length - 1;
    while (lastBar >= 0 && s.closeTime[lastBar]! > o.to) lastBar--;
    const firstSignal = s.closeTime.findIndex((c) => c > o.from);
    if (firstSignal < 0 || lastBar < 1) continue;
    const memo = new Map<number, SimTrade | null>();
    const simAt = (k: number, side: 'long' | 'short') => {
      const key = k * 2 + (side === 'long' ? 0 : 1);
      if (!memo.has(key)) memo.set(key, simulateTrade(s, k, side, o.template, { ...sim, lastBar }));
      return memo.get(key)!;
    };
    const next = rng((o.seed ?? 1) ^ hash(instrument));
    // each real trade's bar index (the bar whose close is the signal; missing → nearest earlier bar)
    const anchors = trades.map((t) => {
      let k = s.indexOfClose(t.signalAt);
      if (k === undefined) k = s.closeTime.findLastIndex((c) => c <= t.signalAt);
      return { side: t.side, k };
    });
    for (let rep = 0; rep < repeats; rep++) {
      for (const a of anchors) {
        if (a.k < 0) continue;
        for (let tries = 0; tries < 20; tries++) {
          const k = a.k + offset(next());
          if (k < firstSignal || k >= lastBar) continue;
          const r = simAt(k, a.side);
          if (!r) continue;
          sums[rep]! += r.netR;
          counts[rep]! += 1;
          break;
        }
      }
    }
  }
  const means = Array.from(sums, (v, i) => v / counts[i]!);
  const realMean = mean(o.trades.map((t) => t.netR));
  return { realMean, means, percentile: percentileOf(realMean, means), drawnPerRepeat: mean(Array.from(counts)), meanOfMeans: mean(means) };
}
