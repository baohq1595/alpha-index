import { describe, expect, it } from 'vitest';
import { D, type Candle, type InstrumentId } from '@alpha/core';
import { dailyTrend, longPotential, offHigh24hPct, type DailyTrend, type PotentialInput } from '../src/index.ts';

const UP: DailyTrend = { up: true, down: false, breakdown: false, ret7dPct: 8, ret30dPct: 25, offHigh30dPct: -4 };
const DOWN: DailyTrend = { up: false, down: true, breakdown: true, ret7dPct: -20, ret30dPct: -35, offHigh30dPct: -45 };

/** an early, broad, uncrowded move: 2h in, +4%, many traders, buyers ahead, OI up, flat funding, cheap */
const early = (o: Partial<PotentialInput> = {}, f: Record<string, unknown> = {}): PotentialInput => ({
  features: {
    move_atr: 1.2, chg_pct: 2.1, run_bars: 2, run_chg_pct: 4, run_off_high_pct: -0.5, trades_x: 2.6, avg_trade_x: 1.1,
    taker_share: 0.58, oi_chg_24h_pct: 12, funding_8h: 0.0001, upper_wick: 0.1, donchian: 1, cost_bps: 12, rvol_tod: 3.5,
    listing_age_days: 400, ...f,
  },
  label: null, blockedReason: null, shortable: true, daily: UP, ...o,
});

describe('long potential', () => {
  it('an early, broad, uncrowded move in a daily uptrend is early, and every point has a reason', () => {
    const p = longPotential(early());
    expect(p.tier).toBe('early');
    expect(p.score).toBeGreaterThanOrEqual(40);
    expect(p.reasons.reduce((a, r) => a + r.pts, 0)).toBe(p.score);
    expect(p.reasons.map((r) => r.text)).toEqual(expect.arrayContaining(['Daily uptrend: over a rising 20-day average', 'Early: 2h into the move, +4%']));
    expect(p.version).toBe('potential@1.1.0');
  });

  it('a strong pop inside a daily downtrend is at most building: a bounce, not an early long', () => {
    const p = longPotential(early({ label: 'breakout', daily: { ...DOWN, breakdown: false } }));
    expect(p.score).toBeGreaterThanOrEqual(40);
    expect(p.tier).toBe('building');
  });

  it('a quiet build scores above the same coin with no label', () => {
    expect(longPotential(early({ label: 'quiet_build' })).score).toBeGreaterThan(longPotential(early()).score);
  });

  it('rug and flush signs are avoid, whatever else looks good', () => {
    expect(longPotential(early({ label: 'flush' })).tier).toBe('avoid');
    expect(longPotential(early({ label: 'pump_risk' })).tier).toBe('avoid');
    expect(longPotential(early({}, { move_atr: -2.5, chg_pct: -9, oi_chg_24h_pct: -12 })).tier).toBe('avoid'); // sharp drop, positions closing
    expect(longPotential(early({ blockedReason: 'chase block after Blow-off' })).tier).toBe('avoid');
  });

  it('a late, stretched, crowded move ranks low: off its high, +40% already, hot funding, upper wick', () => {
    const late = longPotential(early({ label: 'blow_off' }, {
      run_bars: 14, run_chg_pct: 40, run_off_high_pct: -12, move_atr: 3.4, funding_8h: 0.0007, upper_wick: 0.5, taker_share: 0.75, oi_chg_24h_pct: 80,
    }));
    expect(late.score).toBeLessThanOrEqual(-40);
    expect(late.tier).toBe('avoid');
    expect(late.reasons[0]!.pts).toBeLessThan(0); // the biggest effect leads
  });

  it('a broken daily trend or a 30-day pump pulls an otherwise early move down', () => {
    const base = longPotential(early()).score;
    expect(longPotential(early({ daily: DOWN })).score).toBeLessThan(base - 40);
    expect(longPotential(early({ daily: { ...UP, ret30dPct: 200 } })).score).toBeLessThan(base - 25);
  });

  it('a coin that cannot be shorted, or a new listing, loses points; no daily history scores the daily part as zero', () => {
    const base = longPotential(early()).score;
    expect(longPotential(early({ shortable: false })).score).toBe(base - 10);
    expect(longPotential(early({}, { listing_age_days: 10 })).score).toBe(base - 30);
    const none = longPotential(early({ daily: null }));
    expect(none.reasons.map((r) => r.text)).toContain('No daily trend yet (under 21 daily bars)');
    expect(none.score).toBe(base - 12 - 5);
  });
});

describe('long potential 1.1.0 (replay of the first radar hours)', () => {
  it('no frame this hour: no score from old event facts, unless a block makes it avoid', () => {
    expect(longPotential(early({ label: 'breakout', fresh: false }))).toEqual({
      version: 'potential@1.1.0', score: 0, tier: 'neutral', reasons: [{ pts: 0, text: 'No radar data this hour: scored again when it is back' }],
    });
    expect(longPotential(early({ fresh: false, blockedReason: 'delisting' })).tier).toBe('avoid');
  });

  it('the breakout bonus lasts 2 hours after the breakout bar', () => {
    const at = (h: number) => longPotential(early({ label: 'breakout', eventAgeH: h }));
    expect(at(0).score - at(3).score).toBe(10); // +20 breakout gives way to +10 for closing above the 20-bar high
    expect(at(2).reasons.map((r) => r.text)).toContain('Breakout on volume with broad participation');
    expect(at(3).reasons.map((r) => r.text)).not.toContain('Breakout on volume with broad participation');
  });

  it('a pop that faded: 8% under the 24h high after the run is -20, 15% is -30; not during a run or without attention', () => {
    const after = (off: number, o: Partial<PotentialInput> = {}) =>
      longPotential(early({ label: 'unusual_volume', offHigh24hPct: off, ...o }, { run_bars: 0, run_chg_pct: null, run_off_high_pct: null }));
    const base = after(-2).score;
    expect(after(-9).score - base).toBe(-20);
    expect(after(-16).score - base).toBe(-30);
    expect(after(-16).reasons.map((r) => r.text)).toContain('Faded -16% from its 24h high after the pop');
    expect(after(-16, { label: null }).reasons.some((r) => r.text.startsWith('Faded'))).toBe(false);
    expect(longPotential(early({ label: 'unusual_volume', offHigh24hPct: -16 })).reasons.some((r) => r.text.startsWith('Faded'))).toBe(false);
  });

  it('24h high: last close against the highest high of the bars', () => {
    const bar = (high: number, close: number) => ({ high: D(high), close: D(close) }) as unknown as Candle;
    expect(offHigh24hPct([bar(110, 105), bar(108, 99)])).toBeCloseTo(-10);
    expect(offHigh24hPct([])).toBeNull();
  });
});

describe('daily trend', () => {
  const I = 'binance-usdm:XYZUSDT' as InstrumentId;
  const bars = (closes: number[]): Candle[] => closes.map((c, k) => ({
    instrument: I, tf: '1d', openTime: k * 86_400_000, closeTime: (k + 1) * 86_400_000 - 1,
    open: D(c), high: D(c * 1.02), low: D(c * 0.98), close: D(c), volume: D(1), quoteVolume: D(c),
  }));

  it('needs 21 bars', () => {
    expect(dailyTrend(bars(Array(20).fill(1)))).toBeNull();
  });

  it('a steady rise is an uptrend near its high; a slide under the 20-day low is a breakdown', () => {
    const up = dailyTrend(bars(Array.from({ length: 40 }, (_, k) => 1 + k * 0.01)))!;
    expect([up.up, up.down, up.breakdown]).toEqual([true, false, false]);
    expect(up.ret30dPct!).toBeCloseTo((1.39 / 1.09 - 1) * 100, 6);
    expect(up.offHigh30dPct!).toBeCloseTo((1.39 / (1.39 * 1.02) - 1) * 100, 6);
    const down = dailyTrend(bars([...Array(30).fill(2), 1.9, 1.8, 1.7, 1.6, 1.5]))!;
    expect([down.up, down.down, down.breakdown]).toEqual([false, true, true]);
  });
});
