import type { AnalysisFrame, Block, Decimal, InstrumentId, Level, Market, OnchainBlock, SentimentBlock, Side, StructureEvent, Tf, VenueId } from '@alpha/core';

export type { Block };
export const MTF_TFS = ['15m', '1h', '4h', '1d'] as const satisfies readonly Tf[];
export type MtfTf = (typeof MTF_TFS)[number];
export type TradingStateName = 'ACTIVE' | 'REDUCING' | 'HALTED';

/** One row per timeframe, every field from the AnalysisFrame of the last closed bar (null until warm). */
export interface MtfRow {
  tf: MtfTf;
  chgPct: number | null;
  rsi14: number | null;
  ema20DistAtr: number | null;
  ema50SlopePct: number | null;
  adx14: number | null;
  atrPct: number | null;
  atrPctile180: number | null;
  bbWidthPctile: number | null;
  donchPos20: number | null;
  volXAvg: number | null;
  structure: AnalysisFrame['structure'];
  warm: boolean;
  closeTime: number;
}

/** Event risk (WP-15, F4): listing age, delisting notice, token unlocks. The risk engine and the cards read the same facts. */
export interface EventFacts {
  /** days since the listing (fractional), null when the listing date is unknown */
  listingAgeDays: number | null;
  delistNotice: boolean;
  /** the scheduled delisting time, when the notice carries one */
  delistAt?: number;
  /** team + investor unlocks in the next 30 days, % of supply; null when no unlock schedule is stored for the coin */
  unlockPct30d: number | null;
  /** the next unlock of any kind in the next 30 days */
  nextUnlock?: { at: number; pctSupply: number; kind: 'team' | 'investor' | 'other' };
}

export interface RiskView {
  state: TradingStateName;
  heatPct: number;
  heatCapPct: number;
  newEntry: 'ALLOWED' | { blocked: string[] };
}

export interface PositionView {
  id: string;
  side: Side;
  entry: Decimal;
  stopLevelId: string;
  targetLevelIds: string[];
  rOpen: number;
  liqDistPct: number | null;
  riskPct: number;
}

export interface PlanView {
  invalidation: string;
  levelId: string;
}

/** Candle patterns on the last closed bar of each timeframe (WP-51): TA-Lib CDL* names in the version's shown list. */
export interface CandleRow {
  tf: MtfTf;
  closeTime: number;
  names: string[];
}

/** A radar event as the snapshot shows it (docs/plans/attention-radar.md): what happened, never a direction call. */
export interface AttentionBlock {
  eventId: string;
  label: string;
  tf: string;
  closeTime: number;
  rvol: number | null;
  tradesX: number | null;
  takerShare: number | null;
  oiChg24hPct: number | null;
  funding8h: number | null;
  moveAtr: number | null;
  mcapUsd: number | null;
}

export interface Snapshot {
  instrument: InstrumentId;
  venue: VenueId;
  market: Market;
  canonical: string;
  t: number;
  tickSize: Decimal;
  stepSize: Decimal;
  pxRef: Decimal;
  pxRefAt: number;
  src: string;
  analysisVersion: string;
  mtf: Block<{ rows: MtfRow[] }>;
  levels: Block<{ items: Level[] }>;
  structure: Block<{ recent: StructureEvent[] }>;
  /** absent when no frame of the last closed bars has stored patterns (frames computed before WP-51) */
  candles?: Block<{ rows: CandleRow[] }>;
  deriv?: Block<{ funding8h: Decimal; fundingPctile30d: number; oiChg24hPct: number | null; basisPct: number | null }>;
  /**
   * Crowd positioning (retail_ls@1.0.0): the venue's global long/short account ratio, as the mean over the UTC day of t
   * of each hour's last sample, and its z-score against the 90 days ending that day (sample standard deviation; null
   * unless all 90 days have samples). `globalLsZ90dPrev` is the same z-score for the day before (retail_ls@1.1.0 reads
   * the crowd before the day's break). Absent when the day of t has no sample.
   */
  positioning?: Block<{ day: number; hours: number; globalLs: number; globalLsZ90d: number | null; globalLsZ90dPrev: number | null }>;
  /**
   * `depth…Capped` (present only when true): the sampled book did not reach that band, so the value is a lower bound
   * and views print it as "≥" (open item 13).
   */
  liquidity: Block<{ spreadBps: number; depth1PctUsd: Decimal; depth2PctUsd: Decimal; depth1PctCapped?: true; depth2PctCapped?: true }>;
  events: Block<EventFacts>;
  /** market-wide sentiment from the configured context sources (WP-39); absent when no source has a block at t */
  sentiment?: Block<SentimentBlock>;
  /** the coin's holder concentration and liquidity on its chain (WP-37); absent for coins with no known contract */
  onchain?: Block<OnchainBlock>;
  /** the latest attention radar event on the coin in the last 24 h (trading data only); absent when none */
  attention?: Block<AttentionBlock>;
  risk: RiskView;
  position?: PositionView;
  plan?: PlanView;
}

export type View = 'plan' | 'triage' | 'brief';
