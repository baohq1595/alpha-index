import type { Decimal } from '../decimal.ts';
import type { Bar, InstrumentId, Tf } from './types.ts';

export const STRUCTURE_KINDS = [
  'swing_high', 'swing_low', 'bos_up', 'bos_down', 'choch_up', 'choch_down',
  'fvg_up', 'fvg_down', 'fvg_filled', 'sweep_high', 'sweep_low',
] as const;
export type StructureKind = (typeof STRUCTURE_KINDS)[number];

export interface StructureEvent {
  id: string; // 'E' + stable hash(instrument, tf, kind, drawnAt)
  instrument: InstrumentId;
  tf: Tf;
  kind: StructureKind;
  drawnAt: number; // where the chart draws it
  finalAt: number; // the first bar close at which the worker reported it; consumers filter on this
  price: Decimal;
  top?: Decimal;
  bottom?: Decimal;
  levelId?: string;
}

export interface AnalysisFrame {
  instrument: InstrumentId;
  tf: Tf;
  closeTime: number;
  version: string;
  values: Record<string, number | null>;
  structure: 'up' | 'down' | 'range' | 'unknown';
  warm: boolean;
}

export interface AnalysisRequest {
  instrument: InstrumentId;
  tf: Tf;
  version: string; // 'analysis@1.0.0'
  bars: Bar[]; // the last L closed bars, all with closeTime <= t
}

export interface AnalysisResult {
  frame: AnalysisFrame;
  events: StructureEvent[];
  patterns: string[];
}

/** Attention features at the last closed bar (radar, docs/plans/attention-radar.md section 2). */
export const ATTENTION_FEATURE_KEYS = [
  'rvol', 'rvol_tod', 'trades_x', 'avg_trade_x', 'taker_share', 'move_atr', 'chg_pct', 'donchian',
  'upper_wick', 'lower_wick', 'qv', 'qv_24h', 'trades', 'atr',
  'run_bars', 'run_start_open', 'run_chg_pct', 'run_off_high_pct',
] as const;
export type AttentionFeatureKey = (typeof ATTENTION_FEATURE_KEYS)[number];
export type AttentionFeatures = Record<AttentionFeatureKey, number | null>;

export interface AttentionRequest {
  instrument: InstrumentId;
  tf: '1h' | '1d';
  version: string; // 'radar@1.0.0'
  bars: Bar[]; // the last closed bars to t, with quoteVolume, takerBuyQuote and trades where the venue gives them
}

export interface AttentionResult {
  version: string;
  closeTime: number;
  features: AttentionFeatures;
}

export interface AnalysisEngine {
  readonly id: string;
  compute(req: AnalysisRequest): Promise<AnalysisResult>;
  /** Radar features (an engine without them leaves this out; the radar then does not run). */
  attention?(req: AttentionRequest): Promise<AttentionResult>;
  versions(): Promise<Record<string, string>>;
  /** The frozen parameter spec of the analysis version, stored once in analysis_versions.spec_json. */
  spec(): Promise<unknown>;
  close(): Promise<void>;
}

export const LEVEL_KINDS = [
  'sup', 'res', 'swing_h', 'swing_l', 'pdh', 'pdl', 'pwh', 'pwl', 'sess_open',
  'poc', 'vah', 'val', 'fvg', 'entry', 'stop', 'target',
] as const;
export type LevelKind = (typeof LEVEL_KINDS)[number];

/** A price level the snapshot, plan cards and the LLM refer to by id ('L' + stable hash of instrument, kind, tf, price bucket). */
export interface Level {
  id: string;
  kind: LevelKind;
  price: Decimal;
  distPct: number; // signed % from the reference price, + = above
  distAtr: number; // signed distance in ATR of the level's tf
  tf: string;
  touches: number;
  sourceEventId?: string;
}
