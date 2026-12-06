// Server API contract (WP-10). Prices are decimal strings; times are UTC epoch ms.

export type Timeframe = '15m' | '1h' | '4h' | '1d';
export const TIMEFRAMES: readonly Timeframe[] = ['15m', '1h', '4h', '1d'];

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface FeedHealth {
  venue: string;
  connected: boolean;
  lastEventAgeMs: number | null;
  stale: string[];
}

export interface JobHealth {
  job: string;
  lastOkAt: number | null;
  lastError: string | null;
}

export interface Health {
  ok: boolean;
  mode: 'paper' | 'live';
  tradingState: 'ACTIVE' | 'REDUCING' | 'HALTED';
  now: number;
  feeds: FeedHealth[];
  jobs: JobHealth[];
  analysis: { healthy: boolean };
}

export interface UniverseResponse {
  universes: Array<{ name: string; members: Array<{ instrument: string; validFrom: number }> }>;
}

export interface Candle {
  t: number; // open time
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
}

export interface CandlesResponse {
  instrument: string;
  tf: Timeframe;
  candles: Candle[];
}

export interface Level {
  id: string;
  kind: string;
  price: string;
  distPct: number;
  tf: string;
  touches: number;
}

export interface StructureEvent {
  id: string;
  kind: string;
  tf: Timeframe;
  drawnAt: number; // close time of the bar the event is drawn at
  finalAt: number;
  price: string;
}

/** What the rendered view printed: the chart draws exactly these levels and events. */
export interface Overlay {
  levels: Level[];
  events: StructureEvent[];
}

export interface SnapshotResponse {
  snapshot: {
    instrument: string;
    t: number;
    pxRef: string;
    levels: { asOf: number; stale: boolean; items: Level[] };
    [block: string]: unknown;
  };
  rendered: string;
  hash: string;
  renderVersion: number;
  overlay: Overlay;
  /** full level/event id -> the short ref the rendered text prints (render 7) */
  refs?: Record<string, string>;
}

// /stream event payloads
export type PriceEvent = Array<{ instrument: string; price: string; ts: number }>;
export interface StatusEvent {
  venue: string;
  connected: boolean;
  ts: number;
}
export interface HelloEvent {
  now: number;
}

// Edge ledger (WP-18)
export interface GateCheck {
  name: 'ci_low' | 'placebo' | 'alpha' | 'dsr' | 'costs_2x' | 'sample_size';
  value: number | null;
  threshold: number;
  pass: boolean;
}

export interface FamilyStats {
  familyVersionId: string;
  asOfDay: number;
  n: number;
  meanR: number | null;
  medianR: number | null;
  winRate: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  placeboPctile: number | null;
  betaAlphaAnn: number | null;
  dsr: number | null;
  meanR2xCost: number | null;
  gatePass: boolean;
  killFlag: 'kill' | 'pause' | 'half' | null;
  detail: { gate?: { pass: boolean; checks: GateCheck[]; nRequired: number }; kill?: { flag: string | null; reasons: string[] } };
}

export type FamilyStatus = 'research' | 'paper' | 'live_half' | 'live' | 'paused' | 'killed';

export interface LedgerFamily {
  version: string;
  family: string;
  status: FamilyStatus;
  universe: string;
  nTrials: number;
  statusChangedAt: number;
  stats: FamilyStats | null;
}

export interface LedgerResponse {
  families: LedgerFamily[];
}

/** One recorded Binance testnet run (WP-32); written by tools/testnet-nightly/run.sh. */
export interface TestnetRun {
  date: string;
  ts: string;
  green: boolean;
  exit: number;
  passed: number;
  failed: number;
  panicMs: number | null;
  secs: number;
  commit: string;
  log: string;
}

export interface TestnetStatus {
  running: { startedAt: number; log: string | null } | null;
  runs: TestnetRun[];
  streak: number;
  needed: number;
}
