// What the risk engine needs, read from the stores at decision time (design: Risk engine; the engine itself is pure).
import { D, TF_MS, ZERO, instrumentId, splitInstrumentId, type Decimal, type Instrument, type InstrumentId, type Level } from '@alpha/core';
import type { MarketRepo, TradingRepo } from '@alpha/db';
import { backtestExtraBps, type BrokerStore, type Universe } from '@alpha/broker';
import type { AttentionRisk, LeverageBracket, OpenPosition, RiskAccount, RiskMarket } from '@alpha/risk';
import { eventFacts } from '@alpha/snapshot';

const DAY = TF_MS['1d'];
export const DEPTH_MAX_AGE_MS = 5 * 60_000;

export interface ContextSources {
  market: MarketRepo;
  trading: TradingRepo;
  store: BrokerStore;
  /** latest mark price and its time */
  mark(i: InstrumentId): { price: Decimal; ts: number } | undefined;
  /** stale feeds among the ones a card depends on (mark, book) */
  staleFeeds(i: InstrumentId, now: number): string[];
  /** Binance Alpha tokens (the venue multiplier); none until R4 */
  isAlpha?(i: InstrumentId): boolean;
  /**
   * Leverage brackets. The live adapter reads them from the venue in R3; until then a nominal single bracket at the
   * instrument's max leverage and 1% maintenance margin (paper only, deliberately harsher than BTC's 0.4%).
   */
  brackets?(i: Instrument): LeverageBracket[];
  /** the snapshot's levels at t (nearest first), for level stops and targets */
  levels?(i: InstrumentId, t: number): Level[];
  /** BTC on the venue, for beta */
  benchmark?(venue: string): InstrumentId;
  /**
   * Live perps (R3): the account mode the venue reports (one-way, multi-assets) with the desk's isolated margin. Its
   * presence marks a live account: trades in this store are live entries for the daily turnover cap.
   */
  accountMode?(): { margin: 'isolated' | 'cross'; positionMode: 'one_way' | 'hedge'; multiAssets: boolean } | null;
  /** WP-46: how far past its trigger the venue may fill a stop, % (the venue capability; Hyperliquid 10). Paper uses it too */
  stopFillGapPct?(i: Instrument): number;
  /** WP-46: venues that gate live on their own ledger row (Hyperliquid): did the family's row there pass; undefined = no such rule */
  venueGate?(familyVersionId: string, venue: string): boolean | undefined;
  /** attention radar protection facts for the instrument at t (null: not a radar coin); every draft reads them */
  attention?(i: Instrument, t: number): AttentionRisk | null;
  /** live: why new entries are refused for clock skew against the venue (null: the clock is fine) */
  clockSkew?(): string | null;
}

export const nominalBrackets = (i: Instrument): LeverageBracket[] => [{ notionalCap: Number.MAX_SAFE_INTEGER, maxLeverage: i.maxLeverage, mmr: 0.01 }];

/** daily close-to-close log returns over the last `days` closes at or before t */
function dailyReturns(m: MarketRepo, i: InstrumentId, t: number, days: number): Map<number, number> {
  const closes = m.lastCandles(i, '1d', days + 1, t, Number.MAX_SAFE_INTEGER);
  const out = new Map<number, number>();
  for (let k = 1; k < closes.length; k++) {
    const a = closes[k - 1]!.close.toNumber();
    const b = closes[k]!.close.toNumber();
    if (a > 0 && b > 0) out.set(closes[k]!.closeTime, Math.log(b / a));
  }
  return out;
}

/** 90-day realised volatility, annualised (365 days), in %; null with fewer than 60 returns */
export function realisedVolPct(m: MarketRepo, i: InstrumentId, t: number): number | null {
  const r = [...dailyReturns(m, i, t, 90).values()];
  if (r.length < 60) return null;
  const mu = r.reduce((s, x) => s + x, 0) / r.length;
  const v = r.reduce((s, x) => s + (x - mu) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v * 365) * 100;
}

/** 60-day daily beta to the benchmark on common days; null with fewer than 40 of them */
export function beta60d(m: MarketRepo, i: InstrumentId, bench: InstrumentId, t: number): number | null {
  if (i === bench) return 1;
  const a = dailyReturns(m, i, t, 60);
  const b = dailyReturns(m, bench, t, 60);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [k, y] of a) {
    const x = b.get(k);
    if (x !== undefined) { xs.push(x); ys.push(y); }
  }
  if (xs.length < 40) return null;
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, x) => s + x, 0) / ys.length;
  let sxx = 0;
  let sxy = 0;
  for (let k = 0; k < xs.length; k++) { sxx += (xs[k]! - mx) ** 2; sxy += (xs[k]! - mx) * (ys[k]! - my); }
  return sxx > 0 ? sxy / sxx : null;
}

/** latest funding rate scaled to 8 h; 0 when there is none */
export function fundingRate8h(m: MarketRepo, i: InstrumentId, t: number): number {
  const last = m.funding(i, t - 3 * DAY, t).at(-1);
  return last ? last.rate.toNumber() * (8 / last.intervalH) : 0;
}

/**
 * Crowding: the latest funding rate and the 24 h change in open interest both at or above the 99th percentile of the
 * last 30 days. False without 30 days of both (a new feed cannot brake).
 */
export function crowded(m: MarketRepo, i: InstrumentId, t: number): boolean {
  const fund = m.funding(i, t - 30 * DAY, t).map((f) => f.rate.toNumber() * (8 / f.intervalH));
  if (fund.length < 60) return false;
  const p99 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(0.99 * (xs.length - 1))]!;
  if (fund.at(-1)! < p99(fund)) return false;
  const oi = m.db.prepare('SELECT ts, oi_usd FROM open_interest WHERE instrument_id=? AND ts BETWEEN ? AND ? ORDER BY ts')
    .all(i, t - 31 * DAY, t) as Array<{ ts: number; oi_usd: string }>;
  if (oi.length < 2 || oi[0]!.ts > t - 30 * DAY) return false;
  // 24 h changes sampled at each row: the row ~24 h before (the latest at or before ts − 24 h)
  const changes: number[] = [];
  let j = 0;
  for (let k = 0; k < oi.length; k++) {
    while (j + 1 < k && oi[j + 1]!.ts <= oi[k]!.ts - DAY) j++;
    if (oi[k]!.ts - oi[j]!.ts < DAY * 0.9) continue;
    const a = Number(oi[j]!.oi_usd);
    if (a > 0) changes.push(Number(oi[k]!.oi_usd) / a - 1);
  }
  return changes.length >= 30 && changes.at(-1)! >= p99(changes);
}

export function marketContext(s: ContextSources, inst: Instrument, now: number): RiskMarket {
  const m = s.market;
  const venue = inst.venue;
  const bench = s.benchmark?.(venue) ?? (`${venue}:BTCUSDT` as InstrumentId);
  const mark = s.mark(inst.id);
  const depth = m.depthAt(inst.id, now);
  const ev = eventFacts(m, inst, now);
  const fee = s.trading.feeRate(venue, 'taker', now);
  const inPerpCore = m.universeAt(`perp_core@${venue}`, now).includes(inst.id);
  // the depth sample runs every minute; one older than DEPTH_MAX_AGE_MS no longer describes the book
  const depthStale = !depth ? ['depth sample (none yet)'] : now - depth.ts > DEPTH_MAX_AGE_MS ? [`depth sample (${Math.round((now - depth.ts) / 60_000)} min old)`] : [];
  const stale = [...s.staleFeeds(inst.id, now), ...(mark ? [] : ['mark (none yet)']), ...depthStale];
  return {
    t: now,
    mid: mark?.price ?? ZERO,
    inPerpCore,
    isAlpha: s.isAlpha?.(inst.id) ?? false,
    // the same facts the snapshot (and so the render and the card) shows
    listingAgeDays: ev.listingAgeDays,
    delistNotice: ev.delistNotice,
    unlockPct30d: ev.unlockPct30d,
    staleFeeds: stale,
    depth1Pct: depth ? { bids: D(depth.depth1PctUsd), asks: D(depth.depth1PctUsd) } : null,
    feeRate: fee ? fee.rate.toNumber() : 0.0005,
    // the backtest model until 200 real fills calibrate one: half the sampled spread + 5 bps (perp_core) or 25 bps
    slipBps: (depth ? depth.spreadBps / 2 : 2) + backtestExtraBps((inPerpCore ? 'perp_core' : 'perp_all') as Universe),
    fundingRate8h: inst.market === 'perp' ? fundingRate8h(m, inst.id, now) : 0,
    beta60d: beta60d(m, inst.id, bench, now),
    realisedVol90dPct: realisedVolPct(m, inst.id, now),
    crowded: inst.market === 'perp' ? crowded(m, inst.id, now) : false,
    brackets: (s.brackets ?? nominalBrackets)(inst),
    stopFillGapPct: s.stopFillGapPct?.(inst) ?? 0,
    attention: s.attention?.(inst, now) ?? null,
  };
}

/** a broker trade stores the venue symbol (or, from some callers, the full id); the desk works in instrument ids */
export const tradeInstrument = (t: { venue: string; symbol: string }): InstrumentId =>
  t.symbol.includes(':') ? (t.symbol as InstrumentId) : instrumentId(t.venue, t.symbol);

const isoWeekStart = (t: number) => {
  const d = new Date(Math.floor(t / DAY) * DAY);
  return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY;
};

/** The paper account from the trading DB: equity = starting equity + closed net PnL; open positions from active trades. */
export function accountContext(s: ContextSources, now: number, betaOf: (i: InstrumentId) => number | null): RiskAccount {
  const { config } = s.trading.riskConfig();
  const start = D(config.startingEquityUsd);
  const closed = s.store.db.prepare("SELECT net_pnl, net_r, closed_at FROM trades WHERE state='closed' AND net_pnl IS NOT NULL ORDER BY closed_at")
    .all() as Array<{ net_pnl: string; net_r: number | null; closed_at: number }>;
  let equity = start;
  let peak = start;
  for (const r of closed) {
    equity = equity.plus(D(r.net_pnl));
    if (equity.gt(peak)) peak = equity;
  }
  const day0 = Math.floor(now / DAY) * DAY;
  const week0 = isoWeekStart(now);
  const realised = (from: number) => closed.filter((r) => r.closed_at >= from).reduce((a, r) => a + (r.net_r ?? 0), 0);

  const active = s.store.activeTrades();
  let openLossR = 0;
  let margin = ZERO;
  const open: OpenPosition[] = active.map((t) => {
    const id = tradeInstrument(t);
    const mark = s.mark(id)?.price;
    // an active trade's quantity and entry come from its fills (the trades row gets qty and avg_entry only at close)
    const { qty, entry } = openPosition(s.store.fills(t.id));
    if (mark && entry && qty.gt(0) && t.riskAmount.gt(0)) {
      const pnl = (t.side === 'long' ? mark.minus(entry) : entry.minus(mark)).mul(qty);
      const r = pnl.div(t.riskAmount).toNumber();
      if (r < 0) openLossR += -r;
    }
    const lev = t.cardId ? (s.store.db.prepare('SELECT leverage FROM plan_cards WHERE id=?').get(t.cardId) as { leverage: number | null } | undefined)?.leverage : null;
    if (entry && qty.gt(0)) margin = margin.plus(qty.mul(entry).div(lev ?? 1));
    return { instrument: id, side: t.side, riskAmount: t.riskAmount, beta60d: betaOf(id) };
  });
  const loss = (r: number) => Math.max(0, -r + openLossR);
  return {
    equity, peakEquity: peak, availableMargin: equity.gt(margin) ? equity.minus(margin) : ZERO, state: s.trading.tradingState(), open,
    lossTodayR: loss(realised(day0)), lossWeekR: loss(realised(week0)),
    // live: every trade in this store that the desk opened today (a position adopted from outside is not an entry)
    newLiveEntriesToday: s.accountMode
      ? (s.store.db.prepare("SELECT COUNT(*) AS n FROM trades WHERE opened_at >= ? AND card_id IS NOT NULL").get(day0) as { n: number }).n
      : 0,
    mode: s.accountMode?.() ?? null,
    ...(s.clockSkew ? { clockSkew: s.clockSkew() } : {}),
  };
}

/** What an active trade holds now from its fills: entries less exits, at the entries' average price. */
function openPosition(fills: Array<{ role: string; qty: Decimal; price: Decimal }>): { qty: Decimal; entry: Decimal | null } {
  const en = fills.filter((f) => f.role === 'en');
  const inQty = en.reduce((a, f) => a.plus(f.qty), ZERO);
  if (inQty.isZero()) return { qty: ZERO, entry: null };
  const entry = en.reduce((a, f) => a.plus(f.qty.mul(f.price)), ZERO).div(inQty);
  const out = fills.filter((f) => f.role !== 'en').reduce((a, f) => a.plus(f.qty), ZERO);
  return { qty: inQty.minus(out), entry };
}

export const venueOf = (i: InstrumentId) => splitInstrumentId(i).venue;
