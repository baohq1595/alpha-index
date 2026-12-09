import { describe, expect, it } from 'vitest';
import { cardBecause, evalThesis, FAMILY_THESES, OWNER_SETUPS, resample, thesisTemplate, type Bar, type ThesisTemplate } from '../src/index.ts';

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 1); // a day boundary
/** 1h bars from closes (high/low a hair around the close unless given) starting at T0 */
const bars = (closes: number[], o: { lows?: Record<number, number>; start?: number } = {}): Bar[] => closes.map((c, k) => ({
  openTime: (o.start ?? T0) + k * H, closeTime: (o.start ?? T0) + (k + 1) * H - 1, open: c, high: c + 0.01, low: o.lows?.[k] ?? c - 0.01, close: c,
}));
const tpl = (x: Partial<ThesisTemplate>): ThesisTemplate => ({
  id: 't', setup: 'event', tf: '1h', because: 'test', working: { minMfeR: 1, byBars: 6 }, budget: 'hard', origin: { bars: 3, trigger: 'close' }, ...x,
});
// entry at the open of bar 30 at 100, 1 R = 2
const base = { side: 'long' as const, entry: 100, rUnit: 2, openedAt: T0 + 30 * H };

describe('thesis: building blocks', () => {
  it('resample keeps complete UTC-aligned bars only', () => {
    const b = resample(bars(Array.from({ length: 10 }, (_, k) => 100 + k)), '4h');
    expect(b.map((x) => x.close)).toEqual([103, 107]); // hours 8-9 are an incomplete third bar
    expect(b[0]).toMatchObject({ openTime: T0, closeTime: T0 + 4 * H - 1, open: 100, high: 103.01, low: 99.99 });
  });

  it('picks the template: family, the owner setup on the card, else by the card timeframe', () => {
    expect(thesisTemplate('trend@1.1.0', null).id).toBe('trend');
    expect(thesisTemplate(null, { setup: 'pullback' }).id).toBe('setup:pullback');
    expect(thesisTemplate(null, { tf: '4h' }).id).toBe('setup:breakout');
    expect(thesisTemplate(null, {}).id).toBe('setup:event');
    expect(cardBecause({ because: '  ACT news run  ' })).toBe('ACT news run');
    expect(cardBecause({ thesis: 'chat thesis' })).toBe('chat thesis');
    expect(cardBecause({})).toBeNull();
  });

  it('every family check is shadow (the replay found none beat holding); the event setup alerts', () => {
    for (const t of Object.values(FAMILY_THESES)) expect(Object.values(t.modes ?? {}).every((m) => m === 'shadow')).toBe(true);
    expect(OWNER_SETUPS.event.hard).toEqual(['gave_back', 'trend_turned']);
  });
});

describe('thesis: checks', () => {
  it('origin_lost: a close under the low of the 3 bars before entry, once and for good', () => {
    const closes = [...Array.from({ length: 27 }, () => 100), 99.5, 99, 99.8, 100.5, 101, 98.5, 100.4, 100.6];
    const th = evalThesis({ ...base, template: tpl({ budget: null }), now: T0 + closes.length * H, bars1h: bars(closes) });
    const c = th.checks.find((x) => x.id === 'origin_lost')!;
    expect(th.origin).toBeCloseTo(98.99); // lows of bars 27-29
    expect(c.fired).toBe(true);
    expect(c.firstAt).toBe(T0 + 33 * H - 1);
    expect(th.status).toBe('invalidated'); // price is back above the base, the thesis stays broken
    expect(th.reasons[0]).toBe('1h closed at 98.5, below the base 98.99');
  });

  it('not_working: the time budget passes without +1R; reaching it in time disarms it', () => {
    const flat = [...Array.from({ length: 30 }, () => 100), 100.5, 101, 100.8, 101.2, 100.9, 101.1, 101];
    const slow = evalThesis({ ...base, template: tpl({ origin: null }), now: T0 + flat.length * H, bars1h: bars(flat) });
    expect(slow.checks.find((x) => x.id === 'not_working')).toMatchObject({ fired: true, firstAt: T0 + 36 * H - 1 });
    expect(slow.status).toBe('invalidated');
    const fast = evalThesis({ ...base, template: tpl({ origin: null }), now: T0 + 37 * H, bars1h: bars([...flat.slice(0, 31), 102.5, 102.3, 102.6, 102.4, 102.7, 102.8]) });
    expect(fast.working.reachedAt).toBe(T0 + 32 * H - 1);
    expect(fast.checks.find((x) => x.id === 'not_working')!.fired).toBe(false);
    expect(fast.status).toBe('working');
  });

  it('swing_broken: a close under the last higher low since entry, with the stop to tighten to', () => {
    const closes = [...Array.from({ length: 30 }, () => 100), 101, 102, 101.5, 101.2, 101.6, 102.4, 103, 101.1];
    const th = evalThesis({ ...base, template: tpl({ origin: null, budget: null, modes: { gave_back: 'shadow', trend_turned: 'shadow' } }), now: T0 + closes.length * H, bars1h: bars(closes), stop: 96, price: 101.5 });
    expect(th.checks.find((x) => x.id === 'swing_broken')).toMatchObject({ fired: true, text: '1h closed at 101.1, below the swing low 101.19' });
    expect(th.status).toBe('at_risk');
    expect(th.action).toBe('tighten');
    expect(th.tightenTo).toBeCloseTo(101.19);
  });

  it('shadow checks fire and show but leave the status alone', () => {
    const closes = [...Array.from({ length: 27 }, () => 100), 99.5, 99, 99.8, 100.5, 101, 98.5];
    const th = evalThesis({ ...base, template: tpl({ modes: { origin_lost: 'shadow', gave_back: 'shadow' }, budget: null }), now: T0 + closes.length * H, bars1h: bars(closes) });
    expect(th.checks.find((x) => x.id === 'origin_lost')).toMatchObject({ fired: true, mode: 'shadow' });
    expect(th.status).toBe('open');
  });

  it('no lookahead: a check fires at the same bar whether later bars exist or not', () => {
    const closes = [...Array.from({ length: 30 }, () => 100), 101, 103, 102, 100.9, 100.2, 99.5, 102, 104];
    const t = tpl({ origin: null, budget: null });
    const full = evalThesis({ ...base, template: t, now: T0 + closes.length * H, bars1h: bars(closes) });
    const cut = evalThesis({ ...base, template: t, now: T0 + 36 * H, bars1h: bars(closes) });
    const gb = (x: typeof full) => x.checks.find((c) => c.id === 'gave_back')!.firstAt;
    expect(gb(cut)).not.toBeNull();
    expect(gb(full)).toBe(gb(cut));
  });

  it('radar late or avoid counts against longs only', () => {
    const closes = Array.from({ length: 32 }, () => 100);
    const long = evalThesis({ ...base, template: tpl({ origin: null, budget: null }), now: T0 + 32 * H, bars1h: bars(closes), radar: { tier: 'late', reason: 'Faded 12% from its 24h high' } });
    expect(long.checks.find((x) => x.id === 'radar_late')).toMatchObject({ fired: true, text: 'radar: late (Faded 12% from its 24h high)' });
    const short = evalThesis({ ...base, side: 'short', template: tpl({ origin: null, budget: null }), now: T0 + 32 * H, bars1h: bars(closes), radar: { tier: 'late', reason: null } });
    expect(short.checks.find((x) => x.id === 'radar_late')!.fired).toBe(false);
  });
});
