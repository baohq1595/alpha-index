// Lookahead check (design: t+1 rule; Testing: "signals unchanged when future bars are removed").
// Two runs over the same bar closes:
//   live:   the store holds only what was known at each decision (candles, frames, events added as time passes);
//   replay: the whole history, later bars included, is stored first.
// A family that reads only through the snapshot and ClosedBars gives the same outcomes in both. One that reaches past
// t (a raw store read, a cached future value) sees nothing in the live run and something in the replay, and differs.
import type { AnalysisFrame, Candle, FundingRow, InstrumentId, Level, LsRow, OiRow, StructureEvent, Tf } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import type { LevelInput } from '@alpha/snapshot';
import { evaluateFamily, outcomeKey, type EvalSources } from './evaluate.ts';
import type { SignalFamily } from './types.ts';

/** the candle sync writes a bar 10 s after its close; the frame and new events are stored right after it */
export const INGEST_LAG_MS = 10_000;
/** the scan runs 15 s after the close */
export const SCAN_LAG_MS = 15_000;

export interface HistoryStore {
  candles: Candle[];
  /** frames of the family's analysis version */
  frames: AnalysisFrame[];
  /** events of the family's analysis version */
  events: StructureEvent[];
  /** open-interest samples (stored as they are sampled, at ts) */
  oi?: OiRow[];
  /** funding settlements (stored INGEST_LAG_MS after the settlement) */
  funding?: FundingRow[];
  /** long/short ratio samples (stored as they are published, at ts) */
  longShort?: LsRow[];
}

export interface LookaheadCheckOptions {
  family: SignalFamily<unknown>;
  /** a fresh market DB with the instruments registered; called once per run */
  openRepo: () => MarketRepo;
  history: HistoryStore;
  /** evaluate closes in [from, to] of each of the family's timeframes; the history must hold bars after `to` (the bait) */
  from: number;
  to: number;
  levels?: (input: LevelInput) => Level[];
}

export interface LookaheadReport {
  equal: boolean;
  steps: number;
  /** signals in the replay run */
  signals: number;
  diffs: string[];
}

interface Step { instrument: InstrumentId; tf: Tf; t: number }

const fixedSources = (market: MarketRepo, levels?: (i: LevelInput) => Level[]): EvalSources => ({
  market,
  levels: levels ?? (() => []),
  risk: () => ({ state: 'ACTIVE', heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' }),
});

function stepsOf(o: LookaheadCheckOptions): Step[] {
  const tfs = new Set(o.family.timeframes);
  return o.history.candles
    .filter((c) => tfs.has(c.tf) && c.closeTime >= o.from && c.closeTime <= o.to)
    .map((c) => ({ instrument: c.instrument, tf: c.tf, t: c.closeTime }))
    .sort((a, b) => a.t - b.t || a.instrument.localeCompare(b.instrument) || a.tf.localeCompare(b.tf));
}

/** frames reference analysis_versions; a test store may not have the row yet */
function ensureVersion(repo: MarketRepo, version: string): void {
  if (!repo.analysisVersion(version)) repo.putAnalysisVersion(version, { source: 'lookahead-check' }, {}, 0);
}

/** Store a whole history, each item stamped with the time it would have arrived. */
export function storeHistory(repo: MarketRepo, h: HistoryStore, version: string): void {
  ensureVersion(repo, version);
  for (const c of h.candles) repo.insertCandles([c], c.closeTime + INGEST_LAG_MS);
  for (const f of h.frames) repo.putFrame(f, f.closeTime + INGEST_LAG_MS);
  repo.appendEvents(h.events, version);
  if (h.oi?.length) repo.insertOi(h.oi);
  for (const r of h.funding ?? []) repo.insertFunding([r], r.fundingTime + INGEST_LAG_MS);
  if (h.longShort?.length) repo.insertLongShort(h.longShort);
}

/** steps evaluated between two macrotask waits: the check is CPU-bound and must not hold the event loop for long */
const YIELD_EVERY = 50;
const yieldToLoop = () => new Promise<void>((r) => setImmediate(r));

/**
 * Async only so it can wait one macrotask every YIELD_EVERY steps: a run over years of daily bars takes several seconds
 * of SQLite reads, and a vitest worker whose event loop is held for 60 s loses its RPC (`Timeout calling "onTaskUpdate"`).
 */
export async function checkNoLookahead(o: LookaheadCheckOptions): Promise<LookaheadReport> {
  const f = o.family;
  const steps = stepsOf(o);
  if (!steps.length) throw new Error('no bar closes of the family timeframes in [from, to]');
  const lastT = steps.at(-1)!.t;
  if (!o.history.candles.some((c) => c.closeTime > lastT)) throw new Error('the history needs bars after `to`, or the check proves nothing');
  const key = (s: Step) => `${s.instrument} ${s.tf} @${s.t}`;

  // replay: everything first
  const replay = o.openRepo();
  storeHistory(replay, o.history, f.analysisVersion);
  const rsrc = fixedSources(replay, o.levels);
  const rout = new Map<string, ReturnType<typeof evaluateFamily>>();
  for (const [k, s] of steps.entries()) {
    if (k % YIELD_EVERY === YIELD_EVERY - 1) await yieldToLoop();
    rout.set(key(s), evaluateFamily(f, rsrc, s.instrument, s.tf, s.t, s.t + SCAN_LAG_MS));
  }

  // live: items arrive in time order; each decision sees only what had arrived by its scan time
  const live = o.openRepo();
  ensureVersion(live, f.analysisVersion);
  const lsrc = fixedSources(live, o.levels);
  const items = [
    ...o.history.candles.map((c) => ({ at: c.closeTime + INGEST_LAG_MS, put: () => live.insertCandles([c], c.closeTime + INGEST_LAG_MS) })),
    ...o.history.frames.map((fr) => ({ at: fr.closeTime + INGEST_LAG_MS, put: () => live.putFrame(fr, fr.closeTime + INGEST_LAG_MS) })),
    ...o.history.events.map((e) => ({ at: e.finalAt + INGEST_LAG_MS, put: () => live.appendEvents([e], f.analysisVersion) })),
    ...(o.history.oi ?? []).map((r) => ({ at: r.ts, put: () => live.insertOi([r]) })),
    ...(o.history.funding ?? []).map((r) => ({ at: r.fundingTime + INGEST_LAG_MS, put: () => live.insertFunding([r], r.fundingTime + INGEST_LAG_MS) })),
    ...(o.history.longShort ?? []).map((r) => ({ at: r.ts, put: () => live.insertLongShort([r]) })),
  ].sort((a, b) => a.at - b.at);
  let next = 0;
  const diffs: string[] = [];
  let signals = 0;
  for (const [k, s] of steps.entries()) {
    if (k % YIELD_EVERY === YIELD_EVERY - 1) await yieldToLoop();
    const scanAt = s.t + SCAN_LAG_MS;
    while (next < items.length && items[next]!.at <= scanAt) items[next++]!.put();
    const a = outcomeKey(evaluateFamily(f, lsrc, s.instrument, s.tf, s.t, scanAt));
    const r = rout.get(key(s))!;
    if (r.kind === 'signal') signals++;
    const b = outcomeKey(r);
    if (a !== b) diffs.push(`${key(s)}: live ${a} / replay ${b}`);
  }
  return { equal: diffs.length === 0, steps: steps.length, signals, diffs };
}
