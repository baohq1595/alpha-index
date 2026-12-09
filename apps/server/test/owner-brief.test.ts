import { describe, expect, it } from 'vitest';
import { ownerBrief, stopRoomPct, type OwnerBriefIn } from '../src/owner-brief.ts';

const NOW = Date.UTC(2026, 11, 9, 0, 5);
const H = 3_600_000;

const base: OwnerBriefIn = {
  title: '9 Dec, 07:05 (am)', now: NOW,
  desk: { mode: 'paper', state: 'ACTIVE', equity: 9996.2, heatPct: 2.14, heatCapPct: 3, lossTodayR: 0 },
  closed: [{ symbol: 'PAXGUSDT', side: 'long', netR: -0.024, netUsd: -1.2, exitReason: 'owner' }],
  open: [
    { symbol: 'binance-usdm:MARSCOINUSDT', side: 'long', rNow: 0.29, mark: 0.04, stop: 0.031, openedAt: NOW - 20 * H },
    { symbol: 'binance-usdm:BCHUSDT', side: 'short', rNow: -0.36, mark: 187.19, stop: 221.85, openedAt: NOW - 72 * H },
    { symbol: 'binance-usdm:ETHUSDT', side: 'long', rNow: -0.18, mark: 1430.23, stop: 1162.39, openedAt: NOW - 50 * H },
  ],
  radar: [
    { symbol: 'binance-usdm:AKEUSDT', score: 52, tier: 'early', reason: 'volume 4x its usual hour', mcapUsd: 45e6, chgPct: 14.8 },
    { symbol: 'binance-usdm:MARSCOINUSDT', score: -45, tier: 'avoid', reason: 'flush: OI down 30%', mcapUsd: 120e6, chgPct: -12 },
  ],
  market: [{ symbol: 'BTCUSDT', price: '47362.6123913', chg1dPct: 2.1, chg4hPct: 2.8, trend: 'down 1d, down 4h', funding8hPct: 0 }],
  stale: [],
};

describe('ownerBrief', () => {
  it('desk, closed trades, open trades nearest the stop first, radar, market; no data line when nothing is stale', () => {
    expect(ownerBrief(base)).toBe([
      '<b>Brief · 9 Dec, 07:05 (am)</b> (paper)',
      'Equity $9,996.20 · heat 2.1% of 3% · loss today 0.00 R',
      '',
      '<b>Closed since the last brief</b>: 1, net −$1.20 (−0.02 R)',
      'PAXG long −0.02 R · you closed it',
      '',
      '<b>Open trades (3)</b>',
      'BCH short −0.36 R · stop 18.5% away · 3d',
      'ETH long −0.18 R · stop 18.7% away · 2d',
      'MARSCOIN long +0.29 R · stop 22.5% away · 20h · radar: <b>avoid</b> (flush: OI down 30%)',
      '',
      '<b>Radar, best long setups</b>',
      'AKE early (+52) · volume 4x its usual hour · +14.8% 24h · $45M',
      '',
      '<b>Market</b>',
      'BTC 47362.6 · +2.1% 1d, +2.8% 4h · trend down 1d, down 4h · funding +0.0000%',
    ].join('\n'));
  });

  it('flags a non-active state, an empty desk, an empty radar and stale feeds', () => {
    const text = ownerBrief({
      ...base, desk: { ...base.desk, state: 'REDUCING' }, closed: [], open: [], radar: [], market: [],
      stale: [{ symbol: 'binance-usdm:ETHUSDT', feed: 'mark' }, { symbol: 'binance-usdm:ETHUSDT', feed: 'book' }],
    });
    expect(text).toContain('loss today 0.00 R · <b>REDUCING</b>');
    expect(text).toContain('No trades closed since the last brief.');
    expect(text).toContain('<b>Open trades (0)</b>\nNone.');
    expect(text).toContain('Nothing early or building right now.');
    expect(text).not.toContain('<b>Market</b>');
    expect(text).toContain('Data: 2 feeds stale on ETH; new entries there are blocked.');
  });

  it('stop room: how far price must move against the trade; negative once through it', () => {
    expect(stopRoomPct({ side: 'long', mark: 100, stop: 95 })).toBeCloseTo(5);
    expect(stopRoomPct({ side: 'short', mark: 100, stop: 103 })).toBeCloseTo(3);
    expect(stopRoomPct({ side: 'long', mark: 94, stop: 95 })).toBeLessThan(0);
    expect(stopRoomPct({ side: 'long', mark: null, stop: 95 })).toBeNull();
    expect(ownerBrief({ ...base, open: [{ symbol: 'X', side: 'long', rNow: -1.1, mark: 94, stop: 95, openedAt: null }] })).toContain('X long −1.10 R · <b>through its stop</b>');
  });
});
