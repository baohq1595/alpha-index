// Risk engine inputs and outputs (design: Risk engine). Everything the check needs arrives as data, so the check is a
// pure function: the caller (the plan builder, WP-16) gathers the snapshot, account and config.
import type { Decimal, Instrument, Side } from '@alpha/core';
import type { RiskConfig, TradingState } from '@alpha/db';

/** Every way a draft can be refused. Codes are stable: cards, logs and the web show them. */
export const REJECT_CODES = [
  'STATE_HALTED', // trading state HALTED: nothing new
  'STATE_REDUCING', // trading state REDUCING: no new entries
  'FAMILY_STATUS', // the family's status does not permit this broker
  'FAMILY_VENUE_GATE', // live on a venue whose own ledger row has not passed the promotion gate (Hyperliquid, R5)
  'EVENT_LISTING_AGE', // long on a symbol listed < 30 days ago (or of unknown age)
  'EVENT_DELIST_NOTICE', // a delisting notice is out
  'EVENT_UNLOCK', // long with a team/investor unlock > 1% of supply within 30 days
  'STALE_FEED', // a block the card depends on is stale
  'POSITION_OPEN', // a position on this instrument is already open (one per symbol, as in the backtest)
  'MAX_OPEN_TRADES', // the desk already holds config.maxOpenTrades positions
  'STOP_WRONG_SIDE', // stop not on the loss side of the entry
  'STOP_TOO_CLOSE', // stop distance < 3 ticks or < 0.3%
  'TOO_MANY_TARGETS', // more targets than the broker places (tp1, tp2)
  'VOL_UNKNOWN', // the volatility multiplier applies but there is no 90-day realised vol
  'CROWDING_BRAKE', // new long while funding and OI change are both in their top 1% (multiplier 0)
  'COST_TOO_HIGH', // expected cost in R above the cap
  'SIZE_ZERO', // the size floors to zero
  'SIZE_BELOW_MIN_NOTIONAL', // notional under the venue minimum
  'LIQ_NO_BOOK', // no depth figure for the book
  'LIQ_BOOK_SHARE', // notional above 10% of the depth within ±1% of mid
  'RISK_HEAT_CAP', // beta-weighted same-direction heat above the cap
  'LEV_NO_BRACKET', // no leverage bracket covers the notional
  'LEV_CAP', // the margin needs more leverage than the cap allows
  'LEV_LIQ_TOO_CLOSE', // at the leverage the margin needs, liquidation sits inside 2x the stop distance
  'LOSS_LIMIT_DAILY', // realised + open loss today at the limit
  'LOSS_LIMIT_WEEKLY', // realised + open loss this ISO week at the limit
  'TURNOVER_CAP', // too many new live entries today
  'ACCOUNT_MODE', // live perps need isolated margin, one-way mode, multi-assets off
  'CLOCK_SKEW', // live: the local clock is more than 500 ms off the venue's server time (or not measured yet)
  'ATTN_CHASE', // new long within 24 h of a Blow-off or Pump-risk radar label (owner decision: hard block, no override)
  'ATTN_UNSHORTABLE', // new long on a coin that cannot be shorted (spot-only, Alpha) within 24 h of a radar event
  'ATTN_DEPTH_CAP', // notional above 5% of the ±2% book depth on a radar coin
  'ATTN_SQUEEZE', // new short while funding is already at or below -0.10%/8h on a radar coin
  'ATTN_SHORT_STOP', // short stop below the recent spike high + 0.5 ATR
  'SPOT_LONG_ONLY', // a short on a spot instrument: spot buys coins and sells them, it never borrows (WP-34)
  'SPOT_CASH', // spot pays the notional in full: more than the free cash (no leverage on spot)
] as const;
export type RejectCode = (typeof REJECT_CODES)[number];

/** the broker places at most two targets (tp1, tp2); a draft with more is rejected at draft time, never at execution */
export const MAX_TARGETS = 2;

export type FamilyStatus = 'research' | 'paper' | 'live_half' | 'live' | 'paused' | 'killed';

export interface RiskDraft {
  instrument: Instrument;
  side: Side;
  entry: Decimal;
  stop: Decimal;
  targets: Decimal[];
  /** the family behind the draft (null when the owner drafted it from scratch) */
  family: {
    id: string; versionId: string; status: FamilyStatus; volMultiplier: boolean;
    /** venues that need their own gate (Hyperliquid): the family's ledger row on this venue passed it; absent = no such rule */
    venueGatePass?: boolean;
  } | null;
  /** 'owner': the owner asked for this card (/plan) and approves it, so the family's status does not gate it */
  draftedBy?: 'rule' | 'owner';
  /** a cap on risk % for this draft (a manual ticket opened from a radar Watch row: 0.25), with the reason */
  riskCap?: { pct: number; reason: string };
  broker: 'paper' | 'live';
  /** the template's median hold, for expected funding */
  medianHoldHours: number;
}

/** one leverage bracket of the venue (Binance leverage brackets): applies up to `notionalCap` */
export interface LeverageBracket {
  notionalCap: number;
  maxLeverage: number;
  /** maintenance margin rate, a fraction */
  mmr: number;
}

export interface RiskMarket {
  t: number;
  mid: Decimal;
  /** member of perp_core now (else the venue multiplier applies) */
  inPerpCore: boolean;
  /** Binance Alpha token (venue multiplier) */
  isAlpha: boolean;
  /** days since listing on this venue; null = unknown (treated as too new for longs) */
  listingAgeDays: number | null;
  delistNotice: boolean;
  /** largest team/investor unlock within 30 days, % of supply; null = none known */
  unlockPct30d: number | null;
  /** stale feeds among the blocks this card depends on (already filtered by the caller) */
  staleFeeds: string[];
  /** quote-currency depth within 1% of mid, per side of the book; null = unknown */
  depth1Pct: { bids: Decimal; asks: Decimal } | null;
  /** taker fee rate and estimated slippage per side for this order */
  feeRate: number;
  slipBps: number;
  /** current funding rate per 8 h (signed, positive = longs pay); 0 for spot */
  fundingRate8h: number;
  /** 60-day daily beta to BTC; null = unknown */
  beta60d: number | null;
  /** 90-day realised volatility, annualised, in %; null = unknown */
  realisedVol90dPct: number | null;
  /** funding and OI change both in their top 1% over 30 days */
  crowded: boolean;
  /** perps: the venue's leverage brackets for the symbol, ascending by notionalCap */
  brackets: LeverageBracket[];
  /** how far past its trigger a stop may fill, % of the trigger (Hyperliquid market triggers: 10); 0 = no gap */
  stopFillGapPct: number;
  /** attention radar facts for this coin (null or absent: not a radar coin, no radar rule applies) */
  attention?: AttentionRisk | null;
}

/** The radar's protection facts (docs/plans/attention-radar.md section 4), gathered by the caller. */
export interface AttentionRisk {
  /** ATTN_CHASE in force: the label behind it and when it ends */
  chase: { label: string; eventId: string; until: number } | null;
  /** a radar event on a coin that cannot be shorted, and when the long block ends */
  unshortable: { eventId: string; until: number } | null;
  /** quote depth within ±2% of mid (both sides), USD; null = unknown */
  depth2PctUsd: number | null;
  depth2MaxShare: number;
  /** no new short at or below this funding per 8 h */
  squeezeFunding8h: number;
  /** a short's stop must be at or above this (recent spike high + 0.5 ATR); null = no recent spike */
  shortStopMin: Decimal | null;
}

export interface OpenPosition {
  instrument: string;
  side: Side;
  riskAmount: Decimal;
  beta60d: number | null;
}

export interface RiskAccount {
  equity: Decimal;
  peakEquity: Decimal;
  /** margin free for a new isolated position (perps) */
  availableMargin: Decimal;
  state: TradingState;
  open: OpenPosition[];
  /** realised + open loss in R this UTC day and ISO week (positive = loss) */
  lossTodayR: number;
  lossWeekR: number;
  /** new live entries today (UTC) */
  newLiveEntriesToday: number;
  /** live perps account mode; null when unknown or not applicable (paper, spot) */
  mode: { margin: 'isolated' | 'cross'; positionMode: 'one_way' | 'hedge'; multiAssets: boolean } | null;
  /** live: why new entries are refused for clock skew against the venue (null or absent: the clock is fine) */
  clockSkew?: string | null;
}

export interface Multiplier {
  name: 'venue' | 'family' | 'drawdown' | 'volatility' | 'crowding' | 'stop_gap' | 'radar_cap';
  value: number;
}

export interface PlanCard {
  instrument: Instrument;
  side: Side;
  entry: Decimal;
  stop: Decimal;
  targets: Decimal[];
  qty: Decimal;
  notional: Decimal;
  /** risk % of equity after multipliers (before flooring the size) */
  riskPct: number;
  /** qty × |entry − stop|: what the stop loses before costs */
  riskAmount: Decimal;
  /** qty × (|entry − stop| + the venue's stop-fill gap): what a stop filled at the venue's worst loses; = riskAmount without a gap */
  worstLossAmount: Decimal;
  multipliers: Multiplier[];
  stopDistPct: number;
  expCostR: number;
  /** perps: chosen leverage and the liquidation distance estimate (1/L − mmr) in % */
  leverage: number | null;
  liqDistPct: number | null;
  /** beta-weighted same-direction heat including this card, % of equity */
  heatPct: number;
  riskConfigVersion: number;
}

export interface Rejection {
  code: RejectCode;
  detail: string;
}

export type RiskResult =
  | { verdict: 'ok'; card: PlanCard }
  | { verdict: 'rejected'; rejections: Rejection[]; /** what was computed before the failures, for the card */ partial: Partial<PlanCard> };

export interface RiskInput {
  draft: RiskDraft;
  market: RiskMarket;
  account: RiskAccount;
  config: RiskConfig;
  configVersion: number;
}
