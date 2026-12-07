import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D, type Bar } from '@alpha/core';
import { attentionBarToWire, attentionFromWire, TalibPyEngine, WorkerError } from '../src/index.ts';
import { loadBars } from './helpers.ts';

const VERSION = 'radar@1.0.0';
// the BTC fixture with a made-up trade count and taker flow; the last bar gets 6x volume and 6x trades
const base = loadBars('BTCUSDT').slice(-600);
const bars: Bar[] = base.map((b, i) => {
  const spike = i === base.length - 1 ? 6 : 1;
  const qv = D(1_000_000).mul(spike);
  return { ...b, quoteVolume: qv, takerBuyQuote: qv.mul('0.7'), trades: 1000 * spike };
});

describe('analysis-talib-py radar features', () => {
  let e: TalibPyEngine;
  beforeAll(() => {
    e = new TalibPyEngine();
  });
  afterAll(() => e.close());

  it('computes radar@1.0.0 at the last closed bar', async () => {
    const r = await e.attention({ instrument: bars[0]!.instrument, tf: '1h', version: VERSION, bars });
    expect(r.closeTime).toBe(bars.at(-1)!.closeTime);
    expect(r.features.rvol).toBe(6);
    expect(r.features.rvol_tod).toBe(6);
    expect(r.features.trades_x).toBe(6);
    expect(r.features.avg_trade_x).toBe(1);
    expect(r.features.taker_share).toBe(0.7);
    expect(r.features.move_atr).not.toBeNull();
  });

  it('a wrong version is a worker error, not a default', async () => {
    await expect(e.attention({ instrument: bars[0]!.instrument, tf: '1h', version: 'radar@0.0.1', bars })).rejects.toThrow(/computes radar@1.0.0/);
  });
});

describe('radar wire format', () => {
  it('sends trades and taker flow only when the bar has them', () => {
    const w = attentionBarToWire(bars[0]!);
    expect(w.trades).toBe(1000);
    expect(w.takerBuyQuote).toBe('700000');
    expect(attentionBarToWire(base[0]!)).not.toHaveProperty('trades');
  });

  it('rejects a malformed answer and a close that is not the last bar', () => {
    const req = { instrument: bars[0]!.instrument, tf: '1h' as const, version: VERSION, bars };
    expect(() => attentionFromWire({ version: VERSION, closeTime: 1, features: {} }, req)).toThrow(WorkerError);
    const features = Object.fromEntries(['rvol', 'rvol_tod', 'trades_x', 'avg_trade_x', 'taker_share', 'move_atr', 'chg_pct', 'donchian', 'upper_wick', 'lower_wick', 'qv', 'qv_24h', 'trades', 'atr'].map((k) => [k, null]));
    expect(() => attentionFromWire({ version: VERSION, closeTime: 1, features }, req)).toThrow(/last bar/);
    expect(attentionFromWire({ version: VERSION, closeTime: bars.at(-1)!.closeTime, features }, req).features.rvol).toBeNull();
    expect(() => attentionFromWire({ version: VERSION, closeTime: bars.at(-1)!.closeTime, features: { ...features, rvol: 'x' } }, req)).toThrow(/rvol/);
  });
});
