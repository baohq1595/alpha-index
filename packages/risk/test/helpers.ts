import { D, type Instrument, type InstrumentId } from '@alpha/core';
import { DEFAULT_RISK_CONFIG } from '@alpha/db';
import type { RiskAccount, RiskDraft, RiskInput, RiskMarket } from '../src/index.ts';

export const BTC: Instrument = {
  id: 'binance-usdm:BTCUSDT' as InstrumentId, venue: 'binance-usdm', venueSymbol: 'BTCUSDT', market: 'perp', canonical: 'BTC',
  base: 'BTC', quote: 'USDT', settle: 'USDT', status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 125,
};
export const ALT: Instrument = {
  ...BTC, id: 'binance-usdm:SOLUSDT' as InstrumentId, venueSymbol: 'SOLUSDT', canonical: 'SOL', base: 'SOL', tickSize: D('0.01'), stepSize: D('1'), maxLeverage: 50,
};
/** a spot market (WP-34): long only, no leverage */
export const SPOT_BTC: Instrument = {
  ...BTC, id: 'binance-spot:BTCUSDT' as InstrumentId, venue: 'binance-spot', market: 'spot', stepSize: D('0.00001'), maxLeverage: 1,
};

export const draft = (over: Partial<RiskDraft> = {}): RiskDraft => ({
  instrument: BTC, side: 'long', entry: D(100_000), stop: D(97_000), targets: [],
  family: { id: 'trend', versionId: 'trend@1.0.0', status: 'paper', volMultiplier: false }, broker: 'paper', medianHoldHours: 72, ...over,
});

export const market = (over: Partial<RiskMarket> = {}): RiskMarket => ({
  t: Date.UTC(2026, 11, 1), mid: D(100_000), inPerpCore: true, isAlpha: false, listingAgeDays: 2000, delistNotice: false, unlockPct30d: null,
  staleFeeds: [], depth1Pct: { bids: D(5_000_000), asks: D(5_000_000) }, feeRate: 0.0005, slipBps: 7, fundingRate8h: 0.0001,
  beta60d: 1, realisedVol90dPct: 50, crowded: false,
  brackets: [{ notionalCap: 50_000, maxLeverage: 125, mmr: 0.004 }, { notionalCap: 10_000_000, maxLeverage: 50, mmr: 0.01 }], stopFillGapPct: 0, ...over,
});

export const account = (over: Partial<RiskAccount> = {}): RiskAccount => ({
  equity: D(10_000), peakEquity: D(10_000), availableMargin: D(10_000), state: 'ACTIVE', open: [], lossTodayR: 0, lossWeekR: 0,
  newLiveEntriesToday: 0, mode: { margin: 'isolated', positionMode: 'one_way', multiAssets: false }, ...over,
});

export const input = (o: { draft?: Partial<RiskDraft>; market?: Partial<RiskMarket>; account?: Partial<RiskAccount>; config?: Partial<typeof DEFAULT_RISK_CONFIG> } = {}): RiskInput => ({
  draft: draft(o.draft), market: market(o.market), account: account(o.account), config: { ...DEFAULT_RISK_CONFIG, ...o.config }, configVersion: 1,
});
