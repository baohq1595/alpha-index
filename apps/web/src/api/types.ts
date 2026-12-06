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
/** Candle patterns on the last closed bar of a timeframe (WP-51): TA-Lib CDL* names the plan view prints. */
export interface CandleRow {
  tf: string;
  closeTime: number;
  names: string[];
}

export interface Overlay {
  levels: Level[];
  events: StructureEvent[];
  /** absent from servers before WP-51 */
  candles?: CandleRow[];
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
  /** a venue id, or '*' for every venue together */
  venue: string;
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
  /** the same statistics on each venue's trades alone (R5: the gate is read per venue) */
  venues: FamilyStats[];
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

// ---- trade ticket (manual paper trades) ----

/** a price on the ticket: typed, or one of the snapshot's levels */
export type TicketPrice = { price: string } | { levelId: string };

export interface TicketBody {
  instrument: string;
  side: 'long' | 'short';
  stop: TicketPrice;
  targets: TicketPrice[];
  fromSignal?: string;
}

export interface TicketQuote {
  verdict: 'ok' | 'rejected' | 'invalid';
  error?: string;
  instrument: string;
  side: 'long' | 'short';
  entry?: string;
  stop?: string;
  targets?: string[];
  rr?: number[];
  stopDistPct?: number | null;
  qty?: string | null;
  notional?: string | null;
  leverage?: number | null;
  riskPct?: number | null;
  riskAmount?: string | null;
  expCostR?: number | null;
  liqDistPct?: number | null;
  heatPct?: number | null;
  multipliers?: Array<{ name: string; value: number }>;
  rejections?: Array<{ code: string; detail: string }>;
  equity?: number;
  maxDriftR?: number;
}

export interface PlaceResult { ok: boolean; message: string; cardId?: string; tradeId?: string; codes?: string[] }

export interface OpenTrade {
  id: string;
  instrument: string;
  side: 'long' | 'short';
  state: string;
  qty: number;
  entry: number | null;
  mark: number | null;
  stop: number | null;
  targets: number[];
  riskAmount: number;
  rNow: number | null;
  pnlNow: number | null;
  openedAt: number | null;
  source: string;
}

export interface DeskSummary {
  venue: string;
  mode: 'paper' | 'live';
  equity: number;
  heatPct: number;
  lossTodayR: number;
  trades: OpenTrade[];
}

export interface SignalItem {
  id: string;
  familyVersion: string;
  status: string | null;
  side: 'long' | 'short';
  tf: string;
  barCloseTime: number;
  /** the family's own card for this signal, if one was drafted */
  card: string | null;
}

export type Suggestion = { side: 'long' | 'short'; instrument: string; familyVersion: string; stop: TicketPrice; targets: TicketPrice[] } | { error: string };
