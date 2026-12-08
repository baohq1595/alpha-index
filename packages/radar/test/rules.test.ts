import { describe, expect, it } from 'vitest';
import type { AttentionFeatures } from '@alpha/core';
import { excludedAsset, floorFailures, label, nextBand, oiStopScale, quantile, roundTripCostBps, trigger, type RadarFacts } from '../src/index.ts';

const F0: AttentionFeatures = {
  rvol: 1, rvol_tod: 1, trades_x: 1, avg_trade_x: 1, taker_share: 0.5, move_atr: 0.2, chg_pct: 0.1, donchian: 0,
  upper_wick: 0.1, lower_wick: 0.1, qv: 100_000, qv_24h: 5_000_000, trades: 1000, atr: 0.5,
  run_bars: 0, run_start_open: null, run_chg_pct: null, run_off_high_pct: null,
};
export const facts = (o: Partial<RadarFacts> = {}, f: Partial<AttentionFeatures> = {}): RadarFacts => ({
  instrument: 'binance-usdm:XYZUSDT', canonical: 'XYZ', tf: '1h', closeTime: 0, features: { ...F0, ...f }, shortable: true, isAlpha: false,
  mcapUsd: 40e6, oiChgPct24h: 2, oiUsd: 3e6, funding8h: 0.0001, liqLong1hUsd: null, listingAgeDays: 400, delistNotice: false,
  spreadBps: 5, depth2PctUsd: 80_000, feeRate: 0.0005, high: 10, ...o,
});

describe('band', () => {
  it('holds only coins from 10M up to 1B: enters at [10M, 1B), and a member leaves once it is outside', () => {
    const caps = new Map<string, number | null>([['a', 9.9e6], ['b', 10e6], ['c', 999e6], ['d', 1e9], ['e', 1.1e9], ['f', 50e6], ['g', null]]);
    expect(nextBand(new Set(), caps)).toEqual(['b', 'c', 'f']);
    // no margin: a fell under 10M and e rose over 1B, so both leave; g has no cap today
    expect(nextBand(new Set(['a', 'e', 'f', 'g']), caps)).toEqual(['b', 'c', 'f']);
  });
  it('never holds stablecoins or leveraged tokens', () => {
    expect(['USDC', 'FDUSD', 'BTCUP', 'ETHDOWN'].map((a) => excludedAsset(a))).toEqual([true, true, true, true]);
    expect(['PEPE', 'JUP', 'UP'].map((a) => excludedAsset(a))).toEqual([false, false, false]);
  });
});

describe('floors and trigger', () => {
  it('lists every floor a coin fails', () => {
    expect(floorFailures(facts())).toEqual([]);
    const f = floorFailures(facts({ spreadBps: 40, depth2PctUsd: 10_000, oiUsd: 500_000, delistNotice: true }, { qv_24h: 900_000 }));
    expect(f).toHaveLength(5);
    expect(f[0]).toContain('24h volume $900,000');
    // spot: no OI floor
    expect(floorFailures(facts({ shortable: false, oiUsd: null }))).toEqual([]);
  });
  it('fires at same-hour RVOL 4 on 1h and RVOL 3 on 1d', () => {
    expect(trigger(facts({}, { rvol_tod: 3.99, rvol: 9 }))).toBeNull();
    expect(trigger(facts({}, { rvol_tod: 4 }))).toBe('rvol_tod_1h');
    expect(trigger(facts({ tf: '1d' }, { rvol: 3, rvol_tod: null }))).toBe('rvol_1d');
    expect(trigger(facts({}, { rvol_tod: null }))).toBeNull();
  });
});

describe('labels (attention@1.0.0)', () => {
  const spike = { rvol_tod: 6, rvol: 6 };
  it('pump risk: big prints without more traders, or a spike on a coin nobody can short', () => {
    expect(label(facts({}, { ...spike, avg_trade_x: 3.5, trades_x: 1.2 }), false)).toBe('pump_risk');
    expect(label(facts({ shortable: false, oiChgPct24h: null }, { ...spike, trades_x: 5 }), false)).toBe('pump_risk');
  });
  it('flush: coin OI down 8%+ and price down', () => {
    expect(label(facts({ oiChgPct24h: -9 }, { ...spike, chg_pct: -4, trades_x: 3 }), false)).toBe('flush');
    expect(label(facts({ oiChgPct24h: -9, liqLong1hUsd: 0 }, { ...spike, chg_pct: -4, trades_x: 3 }), false)).toBe('unusual_volume');
    expect(label(facts({ oiChgPct24h: -9, liqLong1hUsd: 40_000 }, { ...spike, chg_pct: -4, trades_x: 3 }), false)).toBe('flush');
  });
  it('blow-off needs a big up move, buyers, OI up and funding or a wick', () => {
    const base = { ...spike, move_atr: 3.5, taker_share: 0.65, trades_x: 3 };
    expect(label(facts({ oiChgPct24h: 10, funding8h: 0.0006 }, base), false)).toBe('blow_off');
    expect(label(facts({ oiChgPct24h: 10, funding8h: 0.0001 }, { ...base, upper_wick: 0.5 }), false)).toBe('blow_off');
    expect(label(facts({ oiChgPct24h: 10, funding8h: 0.0001 }, { ...base, upper_wick: 0.1 }), false)).toBe('unusual_volume');
  });
  it('breakout on volume, quiet build, new listing, else unusual volume', () => {
    expect(label(facts({ oiChgPct24h: 5 }, { ...spike, donchian: 1, trades_x: 2.5, move_atr: 2 }), false)).toBe('breakout');
    expect(label(facts({ oiChgPct24h: 20 }, { ...spike, move_atr: 0.5, trades_x: 1.6 }), false)).toBe('quiet_build');
    expect(label(facts({ listingAgeDays: 10 }, { ...spike, trades_x: 1.6 }), true)).toBe('new_listing');
    expect(label(facts({ listingAgeDays: 10 }, { ...spike, trades_x: 1.6 }), false)).toBe('unusual_volume');
  });
});

describe('numbers', () => {
  it('cost: fees both ways + spread + impact both ways over a linear ±2% book', () => {
    // 2 x 5 bp + 6 bp + 2 x (1,000 / 50,000 x 100 bp) = 20 bp
    expect(roundTripCostBps({ feeRate: 0.0005, spreadBps: 6, depth2PctUsd: 100_000 })).toBeCloseTo(20, 12);
    expect(roundTripCostBps({ feeRate: 0.0005, spreadBps: null, depth2PctUsd: 100_000 })).toBeNull();
  });
  it('OI stop scale goes from 1.0 to 1.3 at +30% OI', () => {
    expect([null, -5, 0, 15, 30, 90].map((x) => oiStopScale(x))).toEqual([1, 1, 1, 1.15, 1.3, 1.3]);
  });
  it('quantile is nearest-rank', () => {
    expect(quantile([5, 1, 3, 2, 4], 0.8)).toBe(4);
    expect(quantile([], 0.8)).toBeNull();
  });
});
