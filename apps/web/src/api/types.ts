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
  /** when lastError happened; absent from older servers */
  lastErrorAt?: number | null;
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
  /** The bar forming now, from the venue (live reads only); null when the venue gave none. */
  forming?: Candle | null;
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
  origin?: string;
  /** the hypothesis: which template the guardian checks, and why in the owner's words */
  setup?: TicketSetup;
  because?: string;
}

export type TicketSetup = 'event' | 'breakout' | 'pullback' | 'reversal';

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
  /** the trade's hypothesis (guardian thesis.ts): what it bets on, when it is working, which candle proves it wrong */
  thesis?: TradeThesis | null;
}

export interface ThesisCheck {
  id: 'origin_lost' | 'not_working' | 'swing_broken' | 'gave_back' | 'trend_turned' | 'radar_late';
  severity: 'hard' | 'soft';
  /** shadow: recorded and shown, never sets the status (its replay did not beat holding) */
  mode: 'alert' | 'shadow';
  rule: string;
  fired: boolean;
  firstAt: number | null;
  text: string | null;
}

export interface TradeThesis {
  version: string;
  template: string;
  setup: 'event' | 'breakout' | 'pullback' | 'reversal' | 'trend' | 'squeeze';
  tf: '1h' | '4h' | '1d';
  because: string;
  working: { minMfeR: number; byBars: number; byTime: number; reachedAt: number | null };
  origin: number | null;
  status: 'open' | 'working' | 'at_risk' | 'invalidated';
  action: 'hold' | 'tighten' | 'close';
  tightenTo: number | null;
  reasons: string[];
  checks: ThesisCheck[];
  bestR: number | null;
  nowR: number | null;
  barsHeld: number;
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

// ---- inbox, commands and journal (what Telegram shows, on the web) ----

/** one message the desk sent the owner; html is Telegram's subset (b, i, u, s, code, pre, a) */
export interface InboxMessage {
  id: number;
  ts: number;
  severity: 'urgent' | 'high' | 'info';
  key: string | null;
  replyTo: string | null;
  audience: string;
  html: string;
  hasImage: boolean;
  buttons: Array<{ label: string; data: string }>;
  answeredAt: number | null;
  answerHtml: string | null;
}

export interface CommandInfo { name: string; description: string }

export interface PnlSummary {
  days: number | null;
  trades: number;
  netUsd: number;
  grossUsd: number;
  feesUsd: number;
  slippageUsd: number;
  fundingUsd: number;
  netR: number;
  grossR: number;
  delayCostR: number;
  followed: number;
  judged: number;
  meanMaeR: number | null;
  meanMfeR: number | null;
  byFamily: Array<{ family: string; trades: number; netR: number; netUsd: number }>;
}

export interface JournalTrade {
  id: string;
  instrument: string;
  side: 'long' | 'short';
  source: string;
  openedAt: number | null;
  closedAt: number | null;
  qty: number | null;
  entry: number | null;
  exit: number | null;
  riskAmount: number;
  exitReason: string | null;
  netR: number | null;
  grossR: number | null;
  netUsd: number | null;
  feesUsd: number;
  slippageUsd: number;
  fundingUsd: number;
  maeR: number | null;
  mfeR: number | null;
  delayCostR: number | null;
  followedPlan: boolean | null;
}

export interface JournalResponse {
  summary: PnlSummary;
  bySource: Array<{ source: string; trades: number; netR: number; netUsd: number; wins: number }>;
  trades: JournalTrade[];
}

// ---- attention radar (/api/radar): trading data only; a suggestion comes only from a paper or promoted family ----
export type RadarStatus =
  | { kind: 'candidate'; familyVersion: string; familyStatus: string; signalId: string }
  | { kind: 'blocked'; reason: string; until?: number; longsOnly: boolean }
  | { kind: 'watch' };

export interface RadarRow {
  instrument: string;
  closeTime: number;
  rank: number | null;
  label: string | null;
  labelName: string | null;
  event: { id: string; closeTime: number; tf: string; trigger: string } | null;
  rvol: number | null;
  rvolTod: number | null;
  tradesX: number | null;
  avgTradeX: number | null;
  takerShare: number | null;
  oiChgPct24h: number | null;
  funding8h: number | null;
  runBars: number | null;
  runChgPct: number | null;
  moveAtr: number | null;
  chgPct: number | null;
  mcapUsd: number | null;
  vol24hUsd: number | null;
  turnover: number | null;
  costBps: number | null;
  spreadBps: number | null;
  depth2Usd: number | null;
  shortable: boolean;
  status: RadarStatus;
  potential?: RadarPotential;
}

export type PotentialTier = 'early' | 'building' | 'neutral' | 'late' | 'avoid';

/** Long potential (server packages/radar/src/potential.ts): a points table, every point with its reason. Untested. */
export interface RadarPotential {
  version: string;
  score: number;
  tier: PotentialTier;
  reasons: Array<{ pts: number; text: string }>;
}

export interface RadarResponse {
  enabled: boolean;
  featuresVersion: string;
  labelsVersion: string;
  potentialVersion?: string;
  now: number;
  band: { enterLo: number; enterHi: number };
  watchRiskCapPct: number;
  venues: Array<{ venue: string; band: number; closeTime: number | null; rows: RadarRow[] }>;
}

export interface RadarPastEvent {
  id: string;
  tf: string;
  closeTime: number;
  label: string;
  labelName: string;
  trigger: string;
  facts: Record<string, number | string | boolean | null>;
  after1dPct: number | null;
  after3dPct: number | null;
}

export interface RadarCoin {
  instrument: string;
  known: boolean;
  closeTime?: number | null;
  frame?: { closeTime: number; finalAt: number; features: Record<string, number | null> } | null;
  inBand?: boolean;
  status?: RadarStatus;
  protection?: {
    chase: { label: string; eventId: string; until: number } | null;
    unshortable: { eventId: string; until: number } | null;
    depth2PctUsd: number | null;
    depth2MaxShare: number;
    squeezeFunding8h: number;
    shortStopMin: string | null;
  } | null;
  oiStopScale?: number;
  origin?: string;
  events?: RadarPastEvent[];
}
