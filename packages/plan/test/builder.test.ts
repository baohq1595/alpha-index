import { describe, expect, it } from 'vitest';
import { D, type Instrument, type InstrumentId, type Level } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import type { ExitTemplate, SignalFamily } from '@alpha/signals';
import { buildDraft, LEVEL_STOP_BUFFER_ATR } from '../src/builder.ts';

const V = 'analysis@1.0.0';
const ID = 'v1:XYZUSDT' as InstrumentId;
const T = Date.UTC(2026, 0, 10) - 1; // a 1d close
const INST: Instrument = {
  id: ID, venue: 'v1', venueSymbol: 'XYZUSDT', market: 'perp', canonical: 'XYZ', base: 'XYZ', quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 20, onboardAt: 0,
};

function market(atr14 = 1): MarketRepo {
  const m = new MarketRepo(openDb(':memory:', 'market'));
  m.upsertVenue('v1', 'test', {}, 0);
  m.upsertInstruments([INST], 0);
  m.putAnalysisVersion(V, {}, {}, 0);
  m.putFrame({ instrument: ID, tf: '1d', closeTime: T, version: V, values: { atr14, atr20: 2 }, structure: 'up', warm: true }, T);
  return m;
}

const fam = (exitTemplate: ExitTemplate) => ({ id: 'lv', version: 'lv@1.0.0', analysisVersion: V, timeframes: ['1d'], exitTemplate }) as unknown as SignalFamily<unknown>;
const lv = (id: string, kind: Level['kind'], price: string): Level => ({ id, kind, price: D(price), distPct: 0, distAtr: 0, tf: '1d', touches: 1 });

// entry 100 (mark 100.04 floored to the tick); ATR14 = 1, so the stop buffer is 0.1
const LEVELS = [
  lv('Lnear', 'swing_l', '99.9'), // its stop (99.8) is 0.2 away: nearer than the 0.3 minimum, skipped
  lv('Lsup', 'sup', '98'),
  lv('Lplan', 'stop', '99.5'), // plan-layer kinds never anchor an exit
  lv('Lres1', 'res', '101'), // 1 away: under 1R (2.1), skipped as a target
  lv('Lres2', 'res', '103.05'),
  lv('Lpdh', 'pdh', '105'),
];

const build = (tpl: ExitTemplate, o: { side?: 'long' | 'short'; levels?: Level[] | null; mid?: string } = {}) =>
  buildDraft({
    market: market(), instrument: INST, family: fam(tpl), status: 'paper', side: o.side ?? 'long', signalAt: T, tf: '1d',
    mid: D(o.mid ?? '100.04'), broker: 'paper', draftedBy: 'rule', medianHoldHours: 24, minStopDist: D('0.3'),
    ...(o.levels === null ? {} : { levels: o.levels ?? LEVELS }),
  });

describe('buildDraft: level exits', () => {
  it('stops beyond the nearest level far enough from the entry, and keeps its id on the card', () => {
    const b = build({ stop: 'level', targets: [{ r: 2 }] });
    if ('error' in b) throw new Error(b.detail);
    expect(b.draft.entry.toFixed()).toBe('100');
    expect(LEVEL_STOP_BUFFER_ATR).toBe(0.1);
    expect(b.draft.stop.toFixed()).toBe('97.9'); // 98 − 0.1 × ATR
    expect(b.refs.stop).toBe('level:Lsup');
    expect(b.draft.targets.map((t) => t.toFixed())).toEqual(['104.2']); // 100 + 2 × 2.1
  });

  it('targets the nearest levels at least 1R out, rounded a tick toward the entry, in template order', () => {
    const b = build({ stop: 'level', targets: ['level', 'level'] });
    if ('error' in b) throw new Error(b.detail);
    expect(b.draft.targets.map((t) => t.toFixed())).toEqual(['103', '105']);
    expect(b.refs.targets).toEqual(['level:Lres2', 'level:Lpdh']);
    const mixed = build({ stop: { atrMult: 2 }, targets: [{ r: 1 }, 'level'] }); // ATR14 stop: 100 − 2 = 98, R = 2
    if ('error' in mixed) throw new Error(mixed.detail);
    expect(mixed.refs).toMatchObject({ stop: `atr:atr14x2@${T}`, targets: ['r:1', 'level:Lres2'] });
    expect(mixed.draft.targets.map((t) => t.toFixed())).toEqual(['102', '103']);
  });

  it('mirrors for shorts: the stop above the nearest resistance, targets below', () => {
    const b = build({ stop: 'level', targets: ['level'] }, { side: 'short', levels: [lv('Lr', 'res', '102'), lv('Ls1', 'sup', '99'), lv('Ls2', 'val', '96.95')] });
    if ('error' in b) throw new Error(b.detail);
    expect(b.draft.stop.toFixed()).toBe('102.1');
    expect(b.refs.stop).toBe('level:Lr');
    // R = 2.1: 99 is under 1R, 96.95 rounds a tick toward the entry (up) to 97
    expect(b.draft.targets.map((t) => t.toFixed())).toEqual(['97']);
    expect(b.refs.targets).toEqual(['level:Ls2']);
  });

  it('refuses with NO_LEVEL when no level qualifies or no levels were given', () => {
    expect(build({ stop: 'level', targets: [] }, { levels: [lv('Lres', 'res', '105')] })).toMatchObject({ error: 'NO_LEVEL' });
    expect(build({ stop: 'level', targets: ['level', 'level', 'level'] })).toMatchObject({ error: 'NO_LEVEL', detail: expect.stringMatching(/3 level target\(s\) wanted, 2/) });
    expect(build({ stop: 'level', targets: [] }, { levels: null })).toMatchObject({ error: 'NO_LEVEL', detail: expect.stringMatching(/needs levels/) });
  });

  it('leaves ATR templates as they were (trend: 3 × ATR20 stop, no target)', () => {
    const b = build({ stop: { atrMult: 3 }, atrKey: 'atr20', targets: [] }, { levels: null });
    if ('error' in b) throw new Error(b.detail);
    expect(b.draft.stop.toFixed()).toBe('94');
    expect(b.refs).toEqual({ entry: 'mark', stop: `atr:atr20x3@${T}`, targets: [] });
  });
});
