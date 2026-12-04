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
