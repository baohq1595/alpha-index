// No-future check (design: Market analysis, Tests): replaying history bar by bar must give the same frames and the
// same events, with the same finalAt, as the live path, where each bar is computed as soon as it arrives and no later
// bar exists yet. An engine that reads anything after t passes live (there is nothing to read) and differs in replay.
import { ManualClock, type AnalysisEngine, type Candle } from '@alpha/core';
import { frameHash, type MarketRepo } from '@alpha/db';
import { AnalysisService, backfillAnalysis } from './service.ts';

export interface NoFutureCheckOptions {
  /** a fresh market DB with the instrument registered; called once per path */
  openRepo: () => MarketRepo;
  engine: AnalysisEngine;
  /** closed bars of one instrument and timeframe, oldest first; bars after the last step must exist (that is the bait) */
  bars: Candle[];
  /** index of the first bar computed bar by bar; bars before it are history */
  from: number;
  steps: number;
  version?: string;
  window?: number;
}

export interface NoFutureReport {
  equal: boolean;
  frames: number;
  liveEvents: number;
  replayEvents: number;
  diffs: string[];
}

const INGEST_LAG_MS = 10_000; // the candle sync writes a bar 10 s after its close

export async function checkReplayEqualsLive(o: NoFutureCheckOptions): Promise<NoFutureReport> {
  const { bars, from, steps } = o;
  if (from < 1 || from + steps > bars.length) throw new Error('need history before `from` and `steps` bars after it');
  const inst = bars[0]!.instrument;
  const tf = bars[0]!.tf;
  const closes = bars.slice(from, from + steps).map((b) => b.closeTime);

  // live: history, then one bar at a time, computed as soon as it is stored
  const live = o.openRepo();
  const lclock = new ManualClock(bars[from - 1]!.closeTime + INGEST_LAG_MS);
  live.insertCandles(bars.slice(0, from), lclock.now());
  const lsvc = new AnalysisService({ repo: live, engine: o.engine, clock: lclock, version: o.version, window: o.window });
  for (let k = from; k < from + steps; k++) {
    const t = bars[k]!.closeTime;
    lclock.set(t + INGEST_LAG_MS);
    live.insertCandles([bars[k]!], lclock.now());
    await lsvc.onBarClose(inst, tf, t);
  }

  // replay: the whole history is stored first (later bars included), then backfill over the same closes
  const replay = o.openRepo();
  const rclock = new ManualClock(bars.at(-1)!.closeTime + INGEST_LAG_MS);
  replay.insertCandles(bars, rclock.now());
  const rsvc = new AnalysisService({ repo: replay, engine: o.engine, clock: rclock, version: o.version, window: o.window });
  await backfillAnalysis(rsvc, replay, inst, tf, closes[0]!, closes.at(-1)!);

  const version = lsvc.version;
  const diffs: string[] = [];
  for (const t of closes) {
    const a = live.frameAt(inst, tf, version, t);
    const b = replay.frameAt(inst, tf, version, t);
    if (!a || !b || a.closeTime !== t || b.closeTime !== t) diffs.push(`frame @${t}: missing`);
    else if (frameHash(a.values, a.structure) !== frameHash(b.values, b.structure) || a.warm !== b.warm) diffs.push(`frame @${t}: differs`);
  }
  const key = (e: { kind: string; drawnAt: number; finalAt: number; price: { toString(): string } }) =>
    `${e.kind}|${e.drawnAt}|${e.finalAt}|${e.price.toString()}`;
  const all = (r: MarketRepo) => new Map(r.eventsAsOf(inst, tf, version, Number.MAX_SAFE_INTEGER, 1_000_000).map((e) => [e.id, key(e)]));
  const le = all(live);
  const re = all(replay);
  for (const [id, k] of le) if (re.get(id) !== k) diffs.push(`event ${id}: live ${k} / replay ${re.get(id) ?? 'missing'}`);
  for (const [id, k] of re) if (!le.has(id)) diffs.push(`event ${id}: replay only ${k}`);
  return { equal: diffs.length === 0, frames: closes.length, liveEvents: le.size, replayEvents: re.size, diffs };
}
