import { beforeAll, describe, expect, it } from 'vitest';
import { buildLevels } from '@alpha/analysis';
import { D, TF_MS, type Candle, type InstrumentId, type OiRow } from '@alpha/core';
import type { Snapshot } from '@alpha/snapshot';
import { evaluateFamily, oiSpike, registerFamilies, validateFamily, type ClosedBars, type HistoryStore, type SignalDraft } from '../src/index.ts';
import { familyHistory, fullRepo, instOf, signalRepo } from './helpers.ts';

const H = TF_MS['1h'];
const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });

/** A hand-made ClosedBars: 25 hourly closes moving `pxChgPct` over 24 h, OI per hour from `oi(hoursAgo)`. */
function fake(o: { pxChgPct: number; oi: (hoursAgo: number) => number | null; ageMs?: number }): { snap: (funding: string | null) => Snapshot; closed: ClosedBars } {
  const t = 1_800_000_000_000 - 1;
  const inst = 'x:AUSDT' as InstrumentId;
  const bars: Candle[] = Array.from({ length: 25 }, (_, i) => {
    const close = D(100).mul(1 + (o.pxChgPct / 100) * (i / 24));
    return { instrument: inst, tf: '1h', openTime: t - (24 - i) * H - H + 1, closeTime: t - (24 - i) * H, open: close, high: close, low: close, close, volume: D(1), quoteVolume: D(1) };
  });
  const closed: ClosedBars = {
    instrument: inst, tf: '1h', t,
    candles: (_tf, n) => bars.slice(-n),
    frames: () => [{ instrument: inst, tf: '1h', closeTime: t, version: 'analysis@1.0.0', values: { atr14: 1.5 }, structure: 'unknown', warm: true }],
    events: () => [],
    patterns: () => [],
    breadth: () => null,
    openInterest: (at): OiRow | undefined => {
      const ago = Math.round((t - Math.min(at, t)) / H);
      const v = o.oi(ago);
      return v === null ? undefined : { instrument: inst, ts: t - ago * H - (o.ageMs ?? 60_000), oiContracts: D(v), oiUsd: D(v) };
    },
  };
  const snap = (funding: string | null) => ({ ...(funding === null ? {} : { deriv: { funding8h: D(funding) } }) }) as unknown as Snapshot;
  return { snap, closed };
}
// OI up 30% in the last hour (a fresh surge): 1.3M now, 1M before
const surge = (ago: number): number | null => (ago === 0 ? 1_300_000 : 1_000_000);

describe('oi_spike regimes (hand-made inputs)', () => {
  const ev = (px: number, funding: string | null, oi: (ago: number) => number | null = surge, ageMs?: number) => {
    const f = fake({ pxChgPct: px, oi, ...(ageMs !== undefined ? { ageMs } : {}) });
    return oiSpike.evaluate(f.snap(funding), f.closed);
  };
  it('crowded long trap → short; short squeeze fuel → long; spot-led build → long', () => {
    expect(ev(12, '0.0006')).toMatchObject({ side: 'short', reason: 'oi_spike_crowded_long_trap', features: { oiChg24hPct: 30, oiChg12hPct: 30, funding8h: 0.0006 } });
    expect(ev(-3, '-0.0002')).toMatchObject({ side: 'long', reason: 'oi_spike_short_squeeze_fuel' });
    expect(ev(4, '0.0001')).toMatchObject({ side: 'long', reason: 'oi_spike_spot_led_build' });
  });
  it('stealth and mixed cases are not signals', () => {
    expect(ev(1, '0.0003')).toBeNull(); // price up a little, funding elevated: not spot-led, not crowded
    expect(ev(-1, '0.0002')).toBeNull(); // price down but funding positive: no squeeze fuel
    expect(ev(12, '0.0003')).toBeNull(); // big move, funding not crowded yet
  });
  it('needs a fresh surge, recent samples and stored funding', () => {
    expect(ev(4, '0.0001', (ago) => (ago <= 1 ? 1_300_000 : 1_000_000))).toBeNull(); // already a spike an hour ago
    expect(ev(4, '0.0001', (ago) => (ago === 0 ? 1_140_000 : 1_000_000))).toBeNull(); // +14%: below both thresholds
    expect(ev(4, '0.0001', (ago) => (ago === 0 ? 1_160_000 : ago >= 12 ? 1_000_000 : 1_100_000))).toMatchObject({ features: { oiChg12hPct: 16 } }); // 12h rule
    expect(ev(4, '0.0001', surge, 31 * 60_000)).toBeNull(); // samples older than 30 min
    expect(ev(4, null)).toBeNull();
    expect(ev(4, '0.0001', (ago) => (ago === 24 ? null : surge(ago)))).toBeNull();
  });
});

describe('oi_spike@1.0.0', () => {
  let h: HistoryStore;
  const signals = new Map<number, SignalDraft>();
  beforeAll(async () => {
    h = await familyHistory(oiSpike); // ETH 1h Sep-Nov 2026 with synthetic OI surges every 36 h and cycling funding
    const repo = fullRepo(h, 'perp_all@binance-usdm');
    for (const c of h.candles.filter((x) => x.tf === '1h')) {
      const o = evaluateFamily(oiSpike, { market: repo, levels: buildLevels, risk }, instOf(h), '1h', c.closeTime, c.closeTime + 15_000);
      if (o.kind === 'skip') throw new Error(`skip ${o.reason} ${o.detail ?? ''}`);
      if (o.kind === 'signal') signals.set(c.closeTime, o.signal.draft);
    }
  }, 600_000);

  it('is a valid frozen definition in research on perp_all', () => {
    expect(validateFamily(oiSpike)).toEqual([]);
    expect(oiSpike).toMatchObject({ universe: 'perp_all', timeframes: ['1h'], exitTemplate: { stop: { atrMult: 2 }, atrKey: 'atr14', targets: [{ r: 2 }] } });
    const repo = signalRepo();
    expect(registerFamilies(repo, [oiSpike], 1)).toEqual([{ version: 'oi_spike@1.0.0', created: true, nTrials: 1 }]);
    expect(repo.version('oi_spike@1.0.0')?.status).toBe('research');
  });

  it('signals once per surge, at the hour the surge crosses 15% in 12 h, on the stored OI and funding', () => {
    const all = [...signals.values()];
    expect(all.length).toBe(17);
    expect(all.filter((d) => d.reason === 'oi_spike_short_squeeze_fuel').length).toBe(8);
    expect(all.filter((d) => d.reason === 'oi_spike_spot_led_build').length).toBe(9);
    // surges start every 36 bars from bar 30 and reach +15% three bars in: every signal is on such a bar
    const first = h.candles[0]!.closeTime;
    for (const t of signals.keys()) expect(((t - first) / H - 33) % 36).toBe(0);
  });

  it('hand-checked: 6 Oct 2026 20:00-21:00, short squeeze fuel', () => {
    // OI 1.15M vs 1.0M twelve hours earlier (+15%), ETH down 0.72% over 24 h, last funding -0.03% → long
    const d = signals.get(Date.parse('2026-10-06T22:00:00Z') - 1)!;
    expect(d).toMatchObject({ side: 'long', reason: 'oi_spike_short_squeeze_fuel', features: { oiChg12hPct: 15, funding8h: -0.0003 } });
    expect(d.features!.priceChg24hPct).toBeCloseTo(-0.7222, 4);
  });
});
