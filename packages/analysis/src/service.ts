// AnalysisService: one closed bar in, one frame and the new structure events out (design: Market analysis, Engine).
// Reads ports only; the engine adapter is injected.
import {
  type AnalysisEngine, type AnalysisFrame, type AnalysisResult, type Clock, type InstrumentId, type StructureEvent, type Tf,
} from '@alpha/core';
import type { MarketRepo } from '@alpha/db';

export const ANALYSIS_VERSION = 'analysis@1.0.0';
/** L: closed bars per request, part of the analysis version. */
export const ANALYSIS_WINDOW = 1000;

export interface WarnLogger {
  warn(obj: object, msg?: string): void;
}

export interface AnalysisServiceOptions {
  repo: MarketRepo;
  engine: AnalysisEngine;
  clock: Clock;
  version?: string;
  window?: number;
  /** the frozen parameter spec stored in analysis_versions.spec_json (the adapter may provide it). */
  spec?: () => Promise<unknown>;
  logger?: WarnLogger;
}

export interface BarCloseOutcome {
  frame: AnalysisFrame;
  frameHash: string;
  /** the same bar was computed before and gave a different frame: determinism broken (logged). */
  mismatch: boolean;
  /** events stored for the first time by this call (append-only: earlier ones keep their first finalAt). */
  added: number;
  events: StructureEvent[];
  patterns: string[];
  bars: number;
}

export class AnalysisError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AnalysisError';
  }
}

export class AnalysisService {
  readonly version: string;
  readonly window: number;
  private ready: Promise<void> | null = null;

  constructor(private readonly o: AnalysisServiceOptions) {
    this.version = o.version ?? ANALYSIS_VERSION;
    this.window = o.window ?? ANALYSIS_WINDOW;
  }

  /** Store analysis_versions with the engine's library versions (once; the row is insert-only). */
  init(): Promise<void> {
    this.ready ??= (async () => {
      const versions = await this.o.engine.versions();
      const spec = this.o.spec ? await this.o.spec() : { version: this.version, window: this.window };
      this.o.repo.putAnalysisVersion(this.version, spec, { adapter: this.o.engine.id, ...versions }, this.o.clock.now());
    })();
    this.ready.catch(() => (this.ready = null));
    return this.ready;
  }

  /**
   * Compute the frame for the last closed bar with closeTime <= t from the last L bars, store it and append the
   * new events. Returns null when there is no bar yet. Backfill calls the same method bar by bar.
   */
  async onBarClose(instrument: InstrumentId, tf: Tf, t: number): Promise<BarCloseOutcome | null> {
    await this.init();
    const { repo, engine, clock } = this.o;
    // closed bars up to t, as known now (point-in-time on ingestion)
    const bars = repo.lastCandles(instrument, tf, this.window, t, clock.now());
    if (bars.length === 0) return null;
    const last = bars.at(-1)!.closeTime;
    const r: AnalysisResult = await engine.compute({ instrument, tf, version: this.version, bars });
    this.checkTiming(r, instrument, tf, last);
    const { hash, mismatch } = repo.putFrame(r.frame, clock.now(), r.patterns);
    if (mismatch) {
      this.o.logger?.warn({ instrument, tf, closeTime: last, version: this.version, hash }, 'analysis frame differs from the stored frame for the same bar');
    }
    const added = repo.appendEvents(r.events, this.version);
    return { frame: r.frame, frameHash: hash, mismatch, added, events: r.events, patterns: r.patterns, bars: bars.length };
  }

  /** D15 guard: nothing may be final after the last bar the engine was given. */
  private checkTiming(r: AnalysisResult, instrument: InstrumentId, tf: Tf, last: number): void {
    const f = r.frame;
    if (f.instrument !== instrument || f.tf !== tf || f.closeTime !== last || f.version !== this.version) {
      throw new AnalysisError(`engine frame does not describe ${instrument} ${tf} @${last} ${this.version}`);
    }
    for (const e of r.events) {
      if (e.finalAt > last || e.drawnAt > e.finalAt || e.instrument !== instrument || e.tf !== tf) {
        throw new AnalysisError(`engine event ${e.id} breaks the timing rule (drawnAt ${e.drawnAt}, finalAt ${e.finalAt}, last bar ${last})`);
      }
    }
  }
}

export interface BackfillProgress {
  done: number;
  total: number;
  t: number;
}

/**
 * Replay stored history bar by bar through the same onBarClose path that live trading uses, so a backtest and
 * live see identical frames and events. Bars with closeTime in [fromClose, toClose].
 */
export async function backfillAnalysis(
  svc: AnalysisService, repo: MarketRepo, instrument: InstrumentId, tf: Tf, fromClose: number, toClose: number,
  onProgress?: (p: BackfillProgress) => void,
): Promise<{ frames: number; added: number; mismatches: number }> {
  const closes = repo.candles(instrument, tf, fromClose, toClose).map((c) => c.closeTime);
  let added = 0;
  let mismatches = 0;
  for (let i = 0; i < closes.length; i++) {
    // an engine that answers at once (a test double) resolves as microtasks only: wait one macrotask now and then so
    // a long backfill never holds the event loop (vitest's worker RPC times out after 60 s of that)
    if (i % 50 === 49) await new Promise<void>((r) => setImmediate(r));
    const out = await svc.onBarClose(instrument, tf, closes[i]!);
    if (out) {
      added += out.added;
      if (out.mismatch) mismatches++;
    }
    onProgress?.({ done: i + 1, total: closes.length, t: closes[i]! });
  }
  return { frames: closes.length, added, mismatches };
}
