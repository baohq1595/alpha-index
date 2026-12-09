import { describe, expect, it } from 'vitest';
import { D, type Candle, type InstrumentId } from '@alpha/core';
import { fadeCheck, type FadeInput } from '../src/fade.ts';

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 1); // a 4h boundary
const I = 'binance-usdm:ETHUSDT' as InstrumentId;

/** 1h bars from closes; high/low 0.2% around the close */
function bars(closes: number[], start = T0): Candle[] {
  return closes.map((c, k) => ({
    instrument: I, tf: '1h', openTime: start + k * H, closeTime: start + (k + 1) * H - 1,
    open: D(c), high: D(c * 1.002), low: D(c * 0.998), close: D(c), volume: D(1), quoteVolume: D(c), trades: 1, takerBuyBase: D(0.5),
  }) as unknown as Candle);
}

/** 100 flat-ish bars before the entry, then the path after it */
function trade(after: number[], o: Partial<FadeInput> = {}): FadeInput {
  const before = Array.from({ length: 100 }, (_, k) => 100 + Math.sin(k / 3) * 0.3);
  const b = bars([...before, ...after]);
  const openedAt = b[99]!.closeTime;
  return { side: 'long', entry: 100, rUnit: 2, openedAt, now: b.at(-1)!.closeTime + 1, bars1h: b, ...o };
}

const texts = (f: ReturnType<typeof fadeCheck>) => f.reasons.map((r) => r.text);

describe('fade check', () => {
  it('a trade moving toward its target is ok', () => {
    const f = fadeCheck(trade([100.5, 101, 101.6, 102.2, 102.5, 103]));
    expect(f.status).toBe('ok');
    expect(f.nowR).toBeCloseTo(1.5);
    expect(f.version).toBe('fade@1.0.0');
  });

  it('a gain given back: best +2R, now +0.3R, under a falling 1h EMA', () => {
    const up = [101, 102, 103, 104, 104.4, 104];
    const down = [103, 102.4, 101.8, 101.2, 100.9, 100.6];
    const f = fadeCheck(trade([...up, ...down]));
    expect(f.bestR).toBeGreaterThan(2);
    expect(texts(f)[0]).toMatch(/^Gave back most of the gain: best \+2\.\dR, now \+0\.3R$/);
    expect(texts(f)).toContain('1h momentum turned: under a falling 20-EMA');
    expect(f.status).toBe('weakening');
  });

  it('a gain given back with the 4h trend turned and the radar late is fading', () => {
    const up = [101, 102, 103, 104, 104.4];
    const down = Array.from({ length: 40 }, (_, k) => 104 - k * 0.12);
    const f = fadeCheck(trade([...up, ...down], { radar: { tier: 'late', reason: 'Faded -13% from its 24h high after the pop' } }));
    expect(texts(f)).toEqual(expect.arrayContaining([
      '4h trend turned against the trade: under a falling 20-EMA',
      'Radar: late (Faded -13% from its 24h high after the pop)',
    ]));
    expect(f.status).toBe('fading');
    expect(f.score).toBe(f.reasons.reduce((a, r) => a + r.pts, 0));
  });

  it('going nowhere: 24h in under +0.5R is a point, 3 days is two', () => {
    const flat = (n: number) => Array.from({ length: n }, (_, k) => 100 + (k % 2 ? 0.2 : -0.2));
    expect(texts(fadeCheck(trade(flat(30))))).toContain('30h in and never past +0.2R');
    expect(fadeCheck(trade(flat(80))).reasons.find((r) => r.text.startsWith('3 days in'))?.pts).toBe(2);
  });

  it('a short is checked the other way round; the radar only counts against longs', () => {
    const f = fadeCheck(trade([99, 98, 97, 96, 95.8, 96.5, 97.5, 98.5, 99.4, 99.8], { side: 'short', radar: { tier: 'avoid', reason: null } }));
    expect(f.bestR).toBeGreaterThan(2);
    expect(texts(f)[0]).toMatch(/^Gave back most of the gain/);
    expect(texts(f).some((t) => t.startsWith('Radar'))).toBe(false);
  });

  it('once fading, it stays fading until the score drops two points', () => {
    const t = trade([101, 102, 103, 104, 104.4, 104, 103, 102.4, 101.8, 101.2, 100.9, 100.6]); // weakening: 3 points
    expect(fadeCheck(t).status).toBe('weakening');
    expect(fadeCheck({ ...t, prev: 'fading' }).status).toBe('fading');
    expect(fadeCheck({ ...t, prev: 'weakening' }).status).toBe('weakening');
  });

  it('the mark, when given, is the price now', () => {
    expect(fadeCheck(trade([101, 102], { price: 96 })).nowR).toBeCloseTo(-2);
  });
});
