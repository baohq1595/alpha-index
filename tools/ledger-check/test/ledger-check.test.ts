// The TS side of the WP-19 check: the ledger read back from a trading DB gives the backtest's own numbers, read-only.
// The cross-language comparison runs in the sidecar's pytest (tools/ledger-sidecar/tests/test_check.py), which runs this
// export with node: child processes are only allowed in adapters/ (eslint), so a vitest cannot start the Python side.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { InstrumentId } from '@alpha/core';
import { MarketRepo, openDbReadOnly } from '@alpha/db';
import type { BacktestResult } from '@alpha/backtest';
import { familyReport, ledgerTrades } from '@alpha/ledger';
import { exportLedger, flatten } from '../src/export.ts';
import { buildFixture, FIXTURE_FROM, FIXTURE_TO, FIXTURE_VERSION } from './build-fixture.ts';

let dir = '';
let fx: { marketDb: string; tradingDb: string; result: BacktestResult };
const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ledger-check-'));
  fx = await buildFixture(dir);
}, 120_000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('the ledger read back from a trading DB', () => {
  it('rebuilds every backtest trade from the stored rows', () => {
    const db = openDbReadOnly(fx.tradingDb, 'trading');
    const got = ledgerTrades(db, FIXTURE_VERSION);
    db.close();
    const want = fx.result.trades;
    expect(want.length).toBeGreaterThan(40);
    expect(got).toHaveLength(want.length);
    const byKey = new Map(want.map((t) => [`${t.instrument}|${t.openedAt}`, t]));
    for (const g of got) {
      const w = byKey.get(`${g.instrument}|${g.openedAt}`)!;
      expect(w).toBeDefined();
      const { shortfallR, ...rest } = g;
      expect(rest).toEqual({
        instrument: w.instrument, side: w.side, signalAt: w.signalAt, openedAt: w.openedAt, closedAt: w.closedAt, entry: w.entry, exit: w.exit,
        qty: w.qty, riskAmount: w.riskAmount, netR: w.netR, costR: { funding: w.costR.funding }, netR2x: w.netR2x,
      });
      // implementation shortfall: fees and slippage both ways (a backtest trade has no delay cost)
      expect(shortfallR).toBeCloseTo(w.costR.fees + w.costR.slippage, 12);
    }
    expect(got.some((t) => t.costR.funding < 0) && got.some((t) => t.costR.funding > 0)).toBe(true); // both funding signs
  });

  it('gives the same statistics as the report on the in-memory trades, without writing to either DB', () => {
    const before = [sha(fx.tradingDb), sha(fx.marketDb)];
    const out = exportLedger({ tradingDb: fx.tradingDb, marketDb: fx.marketDb, placebo: 200, bootstrap: 2000 });
    expect([sha(fx.tradingDb), sha(fx.marketDb)]).toEqual(before);
    expect(out.versions.map((v) => v.version)).toEqual([FIXTURE_VERSION]);
    const v = out.versions[0]!;
    expect(v.settings).toMatchObject({ from: FIXTURE_FROM, to: FIXTURE_TO, n_trials: 1, fee_rate: 0.0005, slip_bps: 7 });

    const mdb = openDbReadOnly(fx.marketDb, 'market');
    const ref = flatten(familyReport({
      trades: fx.result.trades, market: new MarketRepo(mdb), from: FIXTURE_FROM, to: FIXTURE_TO, riskPct: 0.5, nTrials: 1,
      benchmark: 'binance-usdm:BTCUSDT' as InstrumentId, bootstrap: { resamples: 2000, seed: 1 },
      placebo: { template: { stopAtrMult: 3, trailAtrMult: 3, atrKey: 'atr20' }, analysisVersion: 'analysis@1.0.0', repeats: 200, seed: 1, feeRate: 0.0005, slipBps: 7 },
    }));
    mdb.close();
    expect(Object.keys(v.stats)).toEqual(Object.keys(ref));
    for (const [k, x] of Object.entries(ref)) {
      const y = v.stats[k];
      if (typeof x === 'number' && typeof y === 'number') expect(Math.abs(x - y), k).toBeLessThanOrEqual(1e-12 + 1e-9 * Math.abs(x));
      else expect(y, k).toEqual(x);
    }
    expect(v.stats.placebo_drawn_per_repeat).toBeGreaterThan(0);
  }, 60_000);

  it('opens a DB read-only and refuses a missing file', () => {
    const db = openDbReadOnly(fx.tradingDb, 'trading');
    expect(() => db.exec('DELETE FROM trades')).toThrow(/readonly/);
    db.close();
    expect(() => openDbReadOnly(join(dir, 'nope.db'), 'trading')).toThrow(/DB_MISSING/);
  });
});
