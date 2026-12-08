// Attention radar settings (docs/plans/attention-radar.md). The label rules are frozen per ATTENTION_VERSION: a change
// to a threshold below is a new version. The protection settings (chase window, caps) are config the owner may change.

/** worker feature set (apps/analysis-worker attention.py) */
export const RADAR_FEATURES_VERSION = 'radar@1.0.0';
/** event trigger, floors and label rules in this file */
export const ATTENTION_VERSION = 'attention@1.0.0';

export const ATTENTION_LABELS = ['blow_off', 'breakout', 'flush', 'quiet_build', 'new_listing', 'pump_risk', 'unusual_volume'] as const;
export type AttentionLabel = (typeof ATTENTION_LABELS)[number];

export const LABEL_NAMES: Record<AttentionLabel, string> = {
  blow_off: 'Blow-off', breakout: 'Breakout on volume', flush: 'Flush', quiet_build: 'Quiet build',
  new_listing: 'New listing', pump_risk: 'Pump risk', unusual_volume: 'Unusual volume',
};

export const RADAR_CONFIG = {
  band: {
    /**
     * enter at >= enterLo and < enterHi; a member leaves below leaveLo or above leaveHi. Owner decision 8 Dec 2026: only
     * coins between $10M and $1B, no hysteresis margin (was $5M-$100M, leave below $4M or above $120M).
     */
    enterLo: 10e6, enterHi: 1e9, leaveLo: 10e6, leaveHi: 1e9,
    /** a market cap older than this is not used */
    capMaxAgeMs: 3 * 86_400_000,
  },
  floors: {
    vol24hUsd: 1e6,
    spreadMaxBps: 30,
    depth2PctMinUsd: 20e3,
    perpOiMinUsd: 1e6,
    /** a depth sample older than this does not count for the floors and the cost estimate */
    depthMaxAgeMs: 6 * 3_600_000,
    /**
     * a quiet member's book is sampled again once its sample is older than this, at most this share of the band per
     * close, oldest first (the book weighs 10): each book renews about every 3 h and the weight is spread over the hours
     */
    depthRefreshMs: 2 * 3_600_000,
    depthRefreshShare: 1 / 3,
    /** a member that fires gets a fresh book when its sample is older than this, so the event's facts are current */
    eventDepthMaxAgeMs: 10 * 60_000,
  },
  trigger: { rvolTod1h: 4, rvol1d: 3 },
  labels: {
    blowOff: { moveAtr: 3, takerShare: 0.6, funding8h: 0.0005, upperWick: 0.4 },
    breakout: { rvol: 4, tradesX: 2 },
    flush: { oiChgPct: -8 },
    quietBuild: { oiChgPct: 15, moveAtrAbs: 1 },
    newListing: { maxAgeDays: 30, turnoverQuantile: 0.8 },
    pumpRisk: { avgTradeX: 3, tradesXBelow: 1.5, unshortableRvol: 4 },
  },
  /** the list shows the band's top N by RVOL even without an event */
  topN: 20,
  /** cost estimate for the list: a round trip of this notional, fees plus spread plus book impact */
  costRefNotionalUsd: 1_000,
  protection: {
    /** ATTN_CHASE: no new long within this window after one of these labels (owner decision 7 Dec: hard block) */
    chaseWindowMs: 24 * 3_600_000,
    chaseLabels: ['blow_off', 'pump_risk'] as AttentionLabel[],
    /** no long on a coin that cannot be shorted (spot-only, Alpha) within this window after any event */
    unshortableWindowMs: 24 * 3_600_000,
    /** notional at most this share of the +-2% book depth */
    depth2MaxShare: 0.05,
    /** squeeze guard: no new short when funding per 8 h is at or below this (shorts paying hard) */
    squeezeFunding8h: -0.001,
    /** squeeze guard: a short's stop sits at least this many ATR above the spike high of a recent event */
    shortStopAtrAboveHigh: 0.5,
    /** OI-build stop scaling bounds (suggested on the ticket; family exit templates use it from AR-9) */
    oiStopScale: { min: 1, max: 1.3, fullAtOiChgPct: 30 },
    /** risk cap for a manual ticket opened from a Watch row (owner decision 7 Dec: 0.25%) */
    watchRiskCapPct: 0.25,
  },
  stablecoins: ['USDT', 'USDC', 'FDUSD', 'TUSD', 'USDP', 'DAI', 'BUSD', 'USDE', 'USD1', 'RLUSD', 'PYUSD', 'XUSD', 'EUR', 'EURI', 'AEUR', 'BFUSD', 'USDS', 'U'],
} as const;

export type RadarConfig = typeof RADAR_CONFIG;

/** `small_cap@<venue>` */
export const smallCapUniverse = (venue: string) => `small_cap@${venue}`;
