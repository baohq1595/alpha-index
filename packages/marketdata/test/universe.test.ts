import { describe, expect, it } from 'vitest';
import { D, DAY_MS, type Candle, type InstrumentId } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { buildPerpAll, buildPerpCore, medianDecimal, perpCoreUniverse, rankPerps, weeklyTimes } from '../src/index.ts';
import { id, perp, VENUE } from './fake-venue.ts';

const START = Date.UTC(2025, 0, 6); // Monday
const daily = (instrument: InstrumentId, day: number, qv: number): Candle => ({
  instrument, tf: '1d', openTime: START + day * DAY_MS, closeTime: START + (day + 1) * DAY_MS - 1,
  open: D(1), high: D(1), low: D(1), close: D(1), volume: D(1), quoteVolume: D(qv),
});

/**
 * 34 USDT perps P00..P33 with volume rank = index (P33 biggest), plus:
 * DEAD: huge volume, delisted on day 40; NEWB: huge volume, listed on day 50;
 * a USDC-settled perp and a spot pair that are never eligible.
 */
function world() {
  const repo = new MarketRepo(openDb(':memory:', 'market'));
  repo.upsertVenue(VENUE, 'fake', {}, 0);
  const syms = Array.from({ length: 34 }, (_, k) => `P${String(k).padStart(2, '0')}USDT`);
  repo.upsertInstruments([
    ...syms.map((s) => perp(s)),
    perp('DEADUSDT', { status: 'delisted' }),
    perp('NEWBUSDT', { onboardAt: START + 50 * DAY_MS }),
    perp('BTCUSDC', { quote: 'USDC', settle: 'USDC' }),
    { ...perp('ETHUSDT'), id: id('SPOTETHUSDT'), venueSymbol: 'SPOTETHUSDT', market: 'spot' as const },
  ], 0);
  const bars: Candle[] = [];
  for (let d = 0; d < 120; d++) {
    syms.forEach((s, k) => bars.push(daily(id(s), d, 1000 * (k + 1) + (d % 3))));
    if (d < 40) bars.push(daily(id('DEADUSDT'), d, 1e9));
    if (d >= 50) bars.push(daily(id('NEWBUSDT'), d, 1e9));
    bars.push(daily(id('BTCUSDC'), d, 1e10), daily(id('SPOTETHUSDT'), d, 1e10));
  }
  repo.insertCandles(bars, 0);
  return { repo, syms };
}

describe('perp_core universe', () => {
  it('takes the top 30 USDT perps by 30-day median quote volume, point-in-time', () => {
    const { repo, syms } = world();
    const t = START + 35 * DAY_MS;
    const ranked = rankPerps(repo, VENUE, t);
    expect(ranked[0]!.instrument).toBe(id('DEADUSDT')); // still trading at t
    expect(ranked.some((r) => r.instrument === id('NEWBUSDT'))).toBe(false); // not listed yet
    expect(ranked.some((r) => r.instrument === id('BTCUSDC') || r.instrument === id('SPOTETHUSDT'))).toBe(false);
    const core = buildPerpCore(repo, VENUE, t);
    expect(core).toHaveLength(30);
    expect(core.map((r) => r.instrument)).toEqual([id('DEADUSDT'), ...syms.slice(5).reverse().map(id)]);
    expect(core[1]!.medianQuoteVolume.eq(34_001)).toBe(true);
    expect(repo.universeAt(perpCoreUniverse(VENUE), t)).toHaveLength(30);
  });

  it('weekly recomputes drop delisted symbols, add new listings once they have enough history, and keep history', () => {
    const { repo } = world();
    const weeks = weeklyTimes(START + 30 * DAY_MS, START + 119 * DAY_MS);
    for (const t of weeks) buildPerpCore(repo, VENUE, t);
    const u = perpCoreUniverse(VENUE);
    const at = (day: number) => repo.universeAt(u, START + day * DAY_MS);
    expect(at(35)).toContain(id('DEADUSDT'));
    expect(at(49)).not.toContain(id('DEADUSDT')); // no bar within 2 days of t
    expect(at(63)).not.toContain(id('NEWBUSDT')); // 13 days of history < 20
    expect(at(77)).toContain(id('NEWBUSDT'));
    for (const t of weeks) expect(repo.universeAt(u, t)).toHaveLength(30);
  });

  it('perp_all is every trading perp of the venue', () => {
    const { repo } = world();
    const all = buildPerpAll(repo, VENUE, START);
    expect(all).toHaveLength(34 + 2); // P00..P33, NEWB, BTCUSDC; DEAD is delisted, spot is not a perp
  });

  it('median and weekly helpers', () => {
    expect(medianDecimal([D(3), D(1), D(2)]).eq(2)).toBe(true);
    expect(medianDecimal([D(4), D(1), D(2), D(3)]).eq('2.5')).toBe(true);
    const w = weeklyTimes(START + 1, START + 21 * DAY_MS);
    expect(w).toEqual([START + 7 * DAY_MS, START + 14 * DAY_MS, START + 21 * DAY_MS]);
    for (const t of w) expect(new Date(t).getUTCDay()).toBe(1);
  });
});
