// One family on one instrument at one bar close: the shared step of the live scan, backtests and the lookahead check.
import type { InstrumentId, Tf } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { canonicalJson, sha256, snapshot, snapshotHash, type SnapshotSources } from '@alpha/snapshot';
import type { ClosedBars, Signal, SignalDraft, SignalFamily } from './types.ts';

/** What evaluation reads besides the family: the snapshot sources minus the analysis version (the family pins it). */
export type EvalSources = Omit<SnapshotSources, 'analysisVersion'>;

/** Why a family did not evaluate a symbol this bar (design: Freshness; closed candles late → family skips the symbol). */
export type SkipReason = 'stale_candles' | 'analysis_stale' | 'bad_draft' | 'error';

export type EvalOutcome =
  | { kind: 'signal'; signal: Signal }
  | { kind: 'none' }
  | { kind: 'skip'; reason: SkipReason; detail?: string };

const DEFAULT_EVENTS = 50;

/**
 * Read access clamped at t. `asOf` is when the reader runs (bar close + scan lag live; the same offset in replays):
 * a candle row ingested after it is not visible, so a later correction of a bar cannot leak into an earlier decision.
 */
export function closedBars(
  market: MarketRepo, instrument: InstrumentId, tf: Tf, t: number, analysisVersion: string, asOf: number, allowedPatterns: readonly string[] = [],
): ClosedBars {
  const allowed = new Set(allowedPatterns);
  return {
    instrument, tf, t,
    candles: (btf, n) => market.lastCandles(instrument, btf, n, t, asOf),
    frames: (btf, n) => market.frames(instrument, btf, analysisVersion, t, n),
    events: (btf, n = DEFAULT_EVENTS) => market.eventsAsOf(instrument, btf, analysisVersion, t, n),
    openInterest: (at) => market.oiAt(instrument, Math.min(at, t)),
    patterns: (btf, n) => market.patternsAsOf(instrument, btf, analysisVersion, t, n)
      .map((r) => ({ closeTime: r.closeTime, patterns: r.patterns && r.patterns.filter((p) => allowed.has(p)) })),
    breadth: (universe, btf, key, minMembers) => {
      const venue = instrument.slice(0, instrument.indexOf(':'));
      let rows = 0, withValue = 0, above = 0;
      for (const m of market.universeAt(`${universe}@${venue}`, t)) {
        const fr = market.frameAt(m, btf, analysisVersion, t);
        if (!fr || fr.closeTime !== t) continue;
        rows++;
        const v = fr.values[key];
        if (typeof v === 'number' && Number.isFinite(v)) {
          withValue++;
          if (v > 0) above++;
        }
      }
      return withValue >= minMembers && rows > 0 ? above / rows : null;
    },
  };
}

export const signalId = (version: string, instrument: InstrumentId, tf: Tf, t: number): string =>
  'S' + sha256(`${version}|${instrument}|${tf}|${t}`).slice(0, 16);

function badDraft(d: SignalDraft): string | null {
  if (d.side !== 'long' && d.side !== 'short') return `side '${String(d.side)}'`;
  if (!d.reason) return 'empty reason';
  return null;
}

/**
 * Evaluate a family at the close `t` of a `tf` bar. Skips when that bar or its analysis frame is missing, so a family
 * never decides on a late feed. Errors are caught and reported as a skip; one family never stops the scan.
 */
export function evaluateFamily(
  f: SignalFamily<unknown>, src: EvalSources, instrument: InstrumentId, tf: Tf, t: number, asOf: number,
): EvalOutcome {
  try {
    const m = src.market;
    const last = m.lastCandles(instrument, tf, 1, t, asOf)[0];
    if (!last || last.closeTime !== t) return { kind: 'skip', reason: 'stale_candles' };
    const frame = m.frameAt(instrument, tf, f.analysisVersion, t);
    if (!frame || frame.closeTime !== t) return { kind: 'skip', reason: 'analysis_stale' };
    const snap = snapshot({ ...src, analysisVersion: f.analysisVersion }, instrument, t, asOf);
    const draft = f.evaluate(snap, closedBars(m, instrument, tf, t, f.analysisVersion, asOf, f.patterns));
    if (!draft) return { kind: 'none' };
    const bad = badDraft(draft);
    if (bad) return { kind: 'skip', reason: 'bad_draft', detail: bad };
    return {
      kind: 'signal',
      signal: { id: signalId(f.version, instrument, tf, t), familyVersion: f.version, instrument, side: draft.side, tf, barCloseTime: t, snapshotHash: snapshotHash(snap), draft },
    };
  } catch (err) {
    return { kind: 'skip', reason: 'error', detail: (err as Error).message };
  }
}

/** A stable text form of an outcome, for comparing two runs. */
export const outcomeKey = (o: EvalOutcome): string =>
  o.kind === 'signal' ? `signal ${canonicalJson({ side: o.signal.side, draft: o.signal.draft, snapshotHash: o.signal.snapshotHash })}`
    : o.kind === 'skip' ? `skip ${o.reason}` : 'none';
