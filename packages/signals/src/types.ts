// Signal family contract (design: Signal families and edge ledger; F5).
import type { AnalysisFrame, Candle, InstrumentId, OiRow, Side, StructureEvent, Tf } from '@alpha/core';
import type { FamilyStatus } from '@alpha/db';
import type { Snapshot } from '@alpha/snapshot';

export type Universe = 'perp_core' | 'perp_all' | 'spot_watch' | 'alpha_watch';

/** How the plan builder (WP-16) turns a signal into stop, targets and a time stop, from levels or ATR. */
export interface ExitTemplate {
  stop: 'level' | { atrMult: number };
  /** frame key of the ATR that atrMult stops and the trail use (default 'atr14') */
  atrKey?: string;
  targets: Array<'level' | { r: number }>;
  /** trailing stop: atrMult × the family's ATR (at each close) from the best close since entry */
  trail?: { atrMult: number };
  maxHoldBars?: number;
}

/**
 * Everything a family may read besides the snapshot. Every accessor is clamped at the decision time `t` (the close of
 * the bar being evaluated): candles with closeTime <= t, frames with closeTime <= t, events with finalAt <= t.
 */
export interface ClosedBars {
  readonly instrument: InstrumentId;
  /** the timeframe whose close triggered this evaluation */
  readonly tf: Tf;
  /** decision time: the close time of the bar being evaluated */
  readonly t: number;
  /** the last n closed bars, oldest first */
  candles(tf: Tf, n: number): Candle[];
  /** the last n analysis frames of the family's pinned analysis version, oldest first */
  frames(tf: Tf, n: number): AnalysisFrame[];
  /** structure events known at t (finalAt <= t), newest first */
  events(tf: Tf, n?: number): StructureEvent[];
  /** the stored open-interest sample with the latest ts <= min(at, t); the caller checks how old it is */
  openInterest(at: number): OiRow | undefined;
  /**
   * TA-Lib candlestick patterns (WP-51) of the last n closed bars, newest first, filtered to the names the family
   * version lists in `patterns`. A family that lists none always gets empty lists: patterns are chart and LLM
   * context, never a signal input unless a frozen version says so. `patterns` is null for a bar whose frame was
   * stored before patterns were kept.
   */
  patterns(tf: Tf, n: number): Array<{ closeTime: number; patterns: string[] | null }>;
  /**
   * Market breadth at t: among the members of `universe` on this instrument's venue at t that have a stored `tf` frame
   * closing at t, the share whose frame value `key` is above zero (a missing value counts as not above). Null when
   * fewer than `minMembers` of them have the value. A count over stored engine values; nothing is computed from bars.
   */
  breadth(universe: Universe, tf: Tf, key: string, minMembers: number): number | null;
}

export interface SignalDraft {
  side: Side;
  /** short machine-readable reason, e.g. 'donchian50_break' */
  reason: string;
  /** level and event IDs the signal rests on, so cards and the LLM can cite them */
  levelIds?: string[];
  eventIds?: string[];
  /** the engine values the decision used, copied for the journal (never recomputed) */
  features?: Record<string, number | null>;
}

/**
 * A frozen, versioned rule set. Any change to `params`, `timeframes`, `universe`, `exitTemplate` or
 * `analysisVersion` must come with a new `version`; registering a changed definition under an old version fails.
 */
export interface SignalFamily<P = Record<string, unknown>> {
  /** 'trend', 'htf_candle', 'dow', ... */
  id: string;
  /** '<id>@<major>.<minor>.<patch>', e.g. 'trend@1.0.0' */
  version: string;
  description: string;
  universe: Universe;
  /** bars it evaluates on close */
  timeframes: Tf[];
  /** the analysis version it was tested on; it reads frames and events of this version only */
  analysisVersion: string;
  params: P;
  exitTemplate: ExitTemplate;
  /**
   * TA-Lib CDL* names this version may read through `closed.patterns` (WP-51), e.g. ['CDLENGULFING']. Part of the
   * frozen definition. Omitted: the family reads no patterns.
   */
  patterns?: readonly string[];
  /**
   * Variants tried while designing this version before it was frozen (default 1). Registering the version adds this
   * many to the family's n_trials, since every variant looked at counts against the deflated Sharpe. Not part of the
   * frozen definition: it changes no signal.
   */
  designTrials?: number;
  /** pure: reads only the snapshot and `closed`; runs at bar close; the earliest fill is the next bar (t+1 rule) */
  evaluate(s: Snapshot, closed: ClosedBars): SignalDraft | null;
}

export interface Signal {
  id: string;
  familyVersion: string;
  instrument: InstrumentId;
  side: Side;
  tf: Tf;
  barCloseTime: number;
  snapshotHash: string;
  draft: SignalDraft;
}

/** statuses whose families are scanned live; `research` is backtest only */
export const SCANNED_STATUSES: readonly FamilyStatus[] = ['paper', 'live_half', 'live'];
