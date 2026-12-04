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

export interface AnalysisEngine {
  readonly id: string;
  compute(req: AnalysisRequest): Promise<AnalysisResult>;
  versions(): Promise<Record<string, string>>;
  close(): Promise<void>;
}
