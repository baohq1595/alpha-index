import { beforeAll, describe, expect, it } from 'vitest';
import { ManualClock, TF_MS } from '@alpha/core';
import { changeFamilyStatus, registerFamilies, SCAN_LAG_MS, SignalScanner, type HistoryStore, type SignalFamily } from '../src/index.ts';
import { analysedHistory, breakoutFamily, fullRepo, instOf, loadBars, signalRepo } from './helpers.ts';

let h: HistoryStore;
beforeAll(async () => {
  h = await analysedHistory(loadBars('ETHUSDT').slice(0, 260), ['1h']);
});

function setup(families: SignalFamily<unknown>[]) {
  const market = fullRepo(h);
  const signals = signalRepo();
  registerFamilies(signals, families, 0);
  const clock = new ManualClock(0);
  const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });
  const scanner = new SignalScanner({ sources: { market, levels: () => [], risk }, signals, families, venues: ['binance-usdm'], clock });
  const closes = h.candles.filter((c) => c.tf === '1h').map((c) => c.closeTime).slice(40);
  const scanAll = () => closes.map((t) => { clock.set(Math.max(clock.now(), t + SCAN_LAG_MS)); return scanner.scan('1h', t); });
  return { market, signals, scanner, clock, closes, scanAll };
}

describe('signal scan', () => {
  it('runs only families with a scanned status', () => {
    const { scanner, signals } = setup([breakoutFamily()]);
    expect(scanner.active('1h')).toEqual([]);
    changeFamilyStatus(signals, 'breakout@1.0.0', 'paper', 'owner', 'test', 1);
    expect(scanner.active('1h').map((f) => f.version)).toEqual(['breakout@1.0.0']);
    expect(scanner.active('4h')).toEqual([]);
  });

  it('writes each signal once, with its timeframe, snapshot hash and exit template', () => {
    const s = setup([breakoutFamily()]);
    changeFamilyStatus(s.signals, 'breakout@1.0.0', 'paper', 'owner', 'test', 1);
    const reports = s.scanAll();
    const total = reports.reduce((n, r) => n + r.inserted, 0);
    expect(total).toBeGreaterThan(3);
    expect(reports.every((r) => r.evaluated === 1 && Object.keys(r.skipped).length === 0)).toBe(true);
    const rows = s.signals.signals({ familyVersionId: 'breakout@1.0.0' });
    expect(rows).toHaveLength(total);
    const row = rows[0]!;
    expect(row.tf).toBe('1h');
    expect(row.instrument).toBe(instOf(h));
    expect(row.venue).toBe('binance-usdm');
    expect(row.snapshotHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.payload).toMatchObject({ reason: expect.stringMatching(/swing_(high|low)_break/), exitTemplate: { stop: { atrMult: 2 } } });
    // a re-run of the same bars writes nothing new
    expect(s.scanner.scan('1h', s.closes.at(-1)!).inserted).toBe(0);
    for (const t of s.closes) expect(s.scanner.scan('1h', t).inserted).toBe(0);
  });

  it('skips a symbol whose bar or analysis frame is missing, and survives a family that throws', () => {
    const late = { ...breakoutFamily('breakout@2.0.0'), analysisVersion: 'analysis@9.9.9' };
    const boom: SignalFamily<unknown> = { ...breakoutFamily('boom@1.0.0'), id: 'boom', evaluate: () => { throw new Error('bug'); } };
    const s = setup([breakoutFamily(), late, boom]);
    for (const v of ['breakout@1.0.0', 'breakout@2.0.0', 'boom@1.0.0']) changeFamilyStatus(s.signals, v, 'paper', 'owner', 'test', 1);
    const t = s.closes[10]!;
    s.clock.set(t + SCAN_LAG_MS);
    const r = s.scanner.scan('1h', t);
    expect(r.skipped).toEqual({ analysis_stale: 1, error: 1 });
    const future = s.closes.at(-1)! + TF_MS['1h'];
    s.clock.set(future + SCAN_LAG_MS);
    expect(s.scanner.scan('1h', future).skipped).toEqual({ stale_candles: 3 });
  });

  it('does not see a bar ingested after the scan time', () => {
    const s = setup([breakoutFamily()]);
    changeFamilyStatus(s.signals, 'breakout@1.0.0', 'paper', 'owner', 'test', 1);
    const t = s.closes[5]!;
    s.clock.set(t + 1_000); // before the candle sync wrote the bar (close + 10 s)
    expect(s.scanner.scan('1h', t).skipped).toEqual({ stale_candles: 1 });
  });

  it('scans only pairs still trading, unless a backtest includes delisted ones', () => {
    const s = setup([breakoutFamily()]);
    changeFamilyStatus(s.signals, 'breakout@1.0.0', 'paper', 'owner', 'test', 1);
    const inst = s.market.instrument(instOf(h))!;
    s.market.upsertInstruments([{ ...inst, status: 'delisted' }], 2);
    const t = s.closes[10]!;
    s.clock.set(t + SCAN_LAG_MS);
    expect(s.scanner.scan('1h', t).evaluated).toBe(0);
    const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });
    const backtest = new SignalScanner({ sources: { market: s.market, levels: () => [], risk }, signals: s.signals, families: [breakoutFamily()],
      venues: ['binance-usdm'], clock: s.clock, includeDelisted: true });
    expect(backtest.scan('1h', t).evaluated).toBe(1);
  });
});
