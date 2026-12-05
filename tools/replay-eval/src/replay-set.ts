// The guardian replay set (WP-28): the real guardian rules replayed over backtest trades on a simulated clock. Each run
// directory under DATA_DIR/backtests holds backtest.db, the paper broker's own store (trades, every stop order with its
// times, fills). At every 4h close while a trade was open, the rules run against market.db as of that moment and the
// store as it stood then; the events that are new for the trade form one item (as one guardian tick would send them).
// Each item gets a reference label from what the price did next (labels.ts).
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { D, type Candle, type InstrumentId, type Logger, type Tf } from '@alpha/core';
import { BrokerStore, type TradeRow } from '@alpha/broker';
import type { GuardianKind, GuardianRepo, MarketRepo, TradingRepo } from '@alpha/db';
import { Guardian } from '@alpha/guardian';
import { tradeInstrument } from '@alpha/plan';
import { ALL_FAMILIES } from '@alpha/signals';
import { AsOfStore } from './asof.ts';
import { LABELS_VERSION, labelEvent, type RefLabel } from './labels.ts';

export const SET_VERSION = `guardian-set@1+${LABELS_VERSION}`;
export const STEP_MS = 4 * 3_600_000;
/** kinds a historical replay cannot produce: feeds were never stale in a backtest */
const SKIP: ReadonlySet<GuardianKind> = new Set(['stale_feed']);

export interface ReplayEvent { kind: GuardianKind; key: string; text: string; detail: Record<string, unknown> }

export interface ReplayItem {
  id: string;
  run: string;
  tradeId: string;
  familyVersion: string | null;
  instrument: string;
  side: 'long' | 'short';
  /** the simulated tick (a 4h close) */
  t: number;
  /** the mark at t (last closed 1h bar) */
  mark: string;
  entry: string;
  initialStop: string;
  /** the stop working at t */
  stop: string;
  events: ReplayEvent[];
  label: RefLabel;
  eventR: number;
  exitR: number;
  peakR: number;
}

export interface SetStats {
  version: string;
  runs: string[];
  trades: number;
  items: number;
  events: number;
  byKind: Record<string, { events: number; items: number; labels: Record<RefLabel, number> }>;
  byLabel: Record<RefLabel, number>;
  skippedTrades: { reason: string; n: number }[];
  /** ticks with fresh events that could not become an item */
  skippedItems: { reason: string; n: number }[];
}

/**
 * market.db as a replay reads it. Backfilled rows were ingested after the bars they describe, so the ingestion horizon
 * is lifted to the end of time (the backtest runs did the same: their reads use asOf = the run time); decisions stay
 * point-in-time through each query's own time bound. instrument() is cached: it scans the whole instruments table.
 */
export function replayMarket(m: MarketRepo): MarketRepo {
  const inst = new Map<string, ReturnType<MarketRepo['instrument']>>();
  return new Proxy(m, {
    get(target, p) {
      if (p === 'instrument') return (id: InstrumentId) => (inst.has(id) ? inst.get(id) : (inst.set(id, target.instrument(id)), inst.get(id)));
      if (p === 'lastCandles') return (i: InstrumentId, tf: Tf, n: number, t: number) => target.lastCandles(i, tf, n, t, Number.MAX_SAFE_INTEGER);
      const v = Reflect.get(target, p) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

const zeroLabels = (): Record<RefLabel, number> => ({ HOLD: 0, TIGHTEN: 0, TAKE_PARTIAL: 0, INVALIDATED: 0 });

/** risk_state_log as of t (the backtest's own; empty when no state change happened) */
function stateLog(db: DatabaseSync, t: () => number): GuardianRepo {
  return {
    lastStateChange: () => {
      const r = db.prepare('SELECT id, from_state, to_state, reason, ts FROM risk_state_log WHERE ts<=? ORDER BY id DESC LIMIT 1').get(t()) as Record<string, unknown> | undefined;
      return r ? { id: Number(r.id), from: String(r.from_state), to: String(r.to_state), reason: String(r.reason), ts: Number(r.ts) } : null;
    },
  } as unknown as GuardianRepo;
}

export function buildGuardianSet(o: {
  market: MarketRepo;
  /** run directories (each holds backtest.db), or an open store with its run name (tests) */
  runs: ReadonlyArray<string | { name: string; db: DatabaseSync }>;
  analysisVersion: string;
  limitTrades?: number;
  log?: Logger;
  onItem?: (item: ReplayItem) => void;
}): SetStats {
  const nameOf = (r: string | { name: string }) => (typeof r === 'string' ? r.split('/').at(-1)! : r.name);
  const stats: SetStats = { version: SET_VERSION, runs: o.runs.map(nameOf), trades: 0, items: 0, events: 0, byKind: {}, byLabel: zeroLabels(), skippedTrades: [], skippedItems: [] };
  const count = (list: { reason: string; n: number }[], reason: string) => {
    const s = list.find((x) => x.reason === reason);
    if (s) s.n++;
    else list.push({ reason, n: 1 });
  };
  const skip = (reason: string) => count(stats.skippedTrades, reason);
  const skipItem = (reason: string) => count(stats.skippedItems, reason);
  const market = replayMarket(o.market);
  for (const r of o.runs) {
    const run = nameOf(r);
    const db = typeof r === 'string' ? new DatabaseSync(join(r, 'backtest.db'), { readOnly: true }) : r.db;
    const store = new BrokerStore(db);
    const asof = new AsOfStore(store);
    let now = 0;
    // the open trade's 1h bars, loaded once per trade: the mark at t is the last bar closed by t
    let bars: Candle[] = [];
    const markAt = (t: number) => {
      const c = bars[lastClosedBy(bars, t)];
      return c ? { price: c.close, ts: c.closeTime } : undefined;
    };
    const guardian = new Guardian({
      market, trading: undefined as unknown as TradingRepo, events: stateLog(db, () => now), store: asof.asBrokerStore(),
      broker: undefined as never, families: ALL_FAMILIES, clock: { now: () => now }, mark: () => markAt(now), staleFeeds: () => [],
      notify: async () => undefined, analysisVersion: o.analysisVersion,
    });
    const trades = store.closedTrades(0, Number.MAX_SAFE_INTEGER).slice(0, o.limitTrades ?? Infinity);
    for (const tr of trades) {
      stats.trades++;
      const i = tradeInstrument(tr);
      const sl = asof.at(Number.MAX_SAFE_INTEGER).orders(tr.id).filter((x) => x.role === 'sl' && x.triggerPrice).sort((a, b) => a.createdAt - b.createdAt);
      if (!tr.openedAt || !tr.closedAt || !tr.avgEntry || !tr.avgExit || !tr.exitReason) { skip('incomplete trade row'); continue; }
      if (!sl.length) { skip('no stop order'); continue; }
      const entry = tr.avgEntry;
      const initialStop = sl[0]!.triggerPrice!;
      if (entry.eq(initialStop)) { skip('stop at entry'); continue; }
      const open: TradeRow = asof.trade(tr);
      bars = market.candles(i, '1h', tr.openedAt - 2 * 3_600_000, tr.closedAt + 3_600_000);
      const seen = new Set<string>();
      for (let t = Math.ceil(tr.openedAt / STEP_MS) * STEP_MS; t < tr.closedAt; t += STEP_MS) {
        now = t;
        asof.at(t);
        const fresh = guardian.rules(open, t).filter((d) => !SKIP.has(d.kind) && !seen.has(`${d.kind}|${d.key}`));
        if (!fresh.length) continue;
        for (const d of fresh) seen.add(`${d.kind}|${d.key}`);
        const mark = markAt(t);
        if (!mark) { skipItem('no mark at t'); continue; }
        const path = bars.slice(lastClosedBy(bars, t) + 1).map((c) => ({ high: c.high.toNumber(), low: c.low.toNumber() }));
        const working = asof.orders(tr.id).filter((x) => x.role === 'sl' && x.state === 'working' && x.triggerPrice).at(-1)?.triggerPrice ?? initialStop;
        const lab = labelEvent({
          side: tr.side, entry: entry.toNumber(), initialStop: initialStop.toNumber(), eventStop: working.toNumber(),
          eventPrice: mark.price.toNumber(), exitPrice: tr.avgExit.toNumber(), path,
        });
        const item: ReplayItem = {
          id: `${run}:${tr.id}:${t}`, run, tradeId: tr.id, familyVersion: tr.familyVersionId, instrument: i, side: tr.side, t,
          mark: mark.price.toFixed(), entry: entry.toFixed(), initialStop: initialStop.toFixed(), stop: D(working).toFixed(),
          events: fresh.map((d) => ({ kind: d.kind, key: d.key, text: d.text, detail: d.detail ?? {} })),
          label: lab.label, eventR: round(lab.eventR), exitR: round(lab.exitR), peakR: round(lab.peakR),
        };
        if (!path.length) { skipItem('no bars after t'); continue; }
        stats.items++;
        stats.byLabel[item.label]++;
        for (const k of new Set(item.events.map((e) => e.kind))) {
          const b = (stats.byKind[k] ??= { events: 0, items: 0, labels: zeroLabels() });
          b.items++;
          b.labels[item.label]++;
        }
        for (const e of item.events) {
          stats.byKind[e.kind]!.events++;
          stats.events++;
        }
        o.onItem?.(item);
      }
      asof.forget(tr.id);
      if (stats.trades % 250 === 0) o.log?.info({ run, trades: stats.trades, items: stats.items }, 'replay set: progress');
    }
    if (typeof r === 'string') db.close();
  }
  return stats;
}

/** index of the last bar with closeTime <= t (-1 when none); bars are oldest first */
export function lastClosedBy(bars: readonly Candle[], t: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.closeTime <= t) { at = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return at;
}

const round = (x: number) => Math.round(x * 1000) / 1000;
