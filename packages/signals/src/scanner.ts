// Signal scan job (design: Processes; "each bar close + 15 s: every active family evaluates closed bars; writes signals").
import { splitInstrumentId, type Clock, type InstrumentId, type Tf, type VenueId } from '@alpha/core';
import type { FamilyStatus, SignalRepo } from '@alpha/db';
import { evaluateFamily, type EvalSources, type SkipReason } from './evaluate.ts';
import { SCANNED_STATUSES, type Signal, type SignalFamily } from './types.ts';

export interface ScanLogger {
  warn(obj: object, msg?: string): void;
}

export interface SignalScannerOptions {
  sources: EvalSources;
  signals: SignalRepo;
  /** every family the code knows; only versions registered with a scanned status run */
  families: readonly SignalFamily<unknown>[];
  /** venues whose `<universe>@<venue>` membership is scanned */
  venues: readonly VenueId[];
  clock: Clock;
  /** statuses to scan; default paper, live_half, live (a backtest passes 'research' too) */
  statuses?: readonly FamilyStatus[];
  logger?: ScanLogger;
}

export interface ScanReport {
  tf: Tf;
  t: number;
  families: string[];
  evaluated: number;
  signals: Signal[];
  /** signals written for the first time (a re-run of the same bar writes none) */
  inserted: number;
  skipped: Partial<Record<SkipReason, number>>;
}

export class SignalScanner {
  constructor(private readonly o: SignalScannerOptions) {}

  /** Families that run on a `tf` close: a scanned status and `tf` among their timeframes. */
  active(tf: Tf): SignalFamily<unknown>[] {
    const statuses = this.o.statuses ?? SCANNED_STATUSES;
    const live = new Set(this.o.signals.versions(statuses).map((v) => v.id));
    return this.o.families.filter((f) => live.has(f.version) && f.timeframes.includes(tf));
  }

  /** Evaluate every active family on every member of its universe at the close `t` of a `tf` bar. */
  scan(tf: Tf, t: number): ScanReport {
    const now = this.o.clock.now();
    const fams = this.active(tf);
    const report: ScanReport = { tf, t, families: fams.map((f) => f.version), evaluated: 0, signals: [], inserted: 0, skipped: {} };
    for (const f of fams) {
      for (const instrument of this.members(f, t)) {
        const out = evaluateFamily(f, this.o.sources, instrument, tf, t, now);
        report.evaluated++;
        if (out.kind === 'skip') {
          report.skipped[out.reason] = (report.skipped[out.reason] ?? 0) + 1;
          if (out.reason === 'error' || out.reason === 'bad_draft') this.o.logger?.warn({ family: f.version, instrument, tf, t, reason: out.reason, detail: out.detail }, 'signal scan skipped');
          continue;
        }
        if (out.kind === 'none') continue;
        const s = out.signal;
        report.signals.push(s);
        const added = this.o.signals.insertSignal({
          id: s.id, familyVersionId: s.familyVersion, instrument: s.instrument, venue: splitInstrumentId(s.instrument).venue,
          side: s.side, tf, barCloseTime: t, snapshotHash: s.snapshotHash, payload: { ...s.draft, exitTemplate: f.exitTemplate }, createdAt: now,
        });
        if (added) report.inserted++;
      }
    }
    return report;
  }

  private members(f: SignalFamily<unknown>, t: number): InstrumentId[] {
    const out = new Set<InstrumentId>();
    for (const venue of this.o.venues) for (const i of this.o.sources.market.universeAt(`${f.universe}@${venue}`, t)) out.add(i);
    return [...out].sort();
  }
}
