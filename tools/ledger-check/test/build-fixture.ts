// Test fixture for the WP-19 ledger check: a market.db and a trading.db (backtest.db) from a trend@1.0.0 backtest on the
// committed BTC/ETH daily bars (tools/ta-fixtures), frames from the causal FakeEngine, with funding paid on BTC
// (+0.01% every 8 h) and received on ETH longs (−0.005%), so both signs of the funding cost reach the 2× cost rule.
// Deterministic: the same files give the same statistics on every build.
// `--tf 4h`: a 4h trend (trend4h, test family) on BTC Sep-Nov 2026 1h bars resampled to 4h (the 1h bars kept as the stop
// path) and the ETH Mar-Nov 2025 4h recording, so the check covers the placebo on a non-daily timeframe.
//   node --import tsx tools/ledger-check/test/build-fixture.ts <empty dir> [--tf 4h]
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { D, TF_MS, type InstrumentId } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { runBacktest, type BacktestResult } from '@alpha/backtest';
import { storeHistory, trend } from '@alpha/signals';
import { instrumentFor } from '../../../packages/analysis/test/helpers.ts';
import { analysedHistory, fixtureBars, loadBars, trend4hFamily, VERSION } from '../../../packages/signals/test/helpers.ts';
import { capabilities } from '../../../packages/broker/test/helpers.ts';

export const FIXTURE_FROM = Date.UTC(2021, 2, 1);
export const FIXTURE_TO = Date.UTC(2025, 9, 31, 23, 59, 59, 999);
export const FIXTURE_VERSION = trend.version;
export const FIXTURE_4H = { from: Date.UTC(2025, 2, 1), to: Date.UTC(2026, 10, 30, 23, 59, 59, 999), family: trend4hFamily() };

export async function buildFixture(dir: string, tf: '1d' | '4h' = '1d'): Promise<{ marketDb: string; tradingDb: string; result: BacktestResult }> {
  const marketDb = join(dir, 'market.db');
  const tradingDb = join(dir, 'trading.db');
  if (existsSync(marketDb) || existsSync(tradingDb)) throw new Error(`${dir} already holds a fixture`);
  mkdirSync(dir, { recursive: true });
  const hist = await Promise.all(tf === '1d'
    ? [analysedHistory(loadBars('BTCUSDT', '1d'), ['1d']), analysedHistory(loadBars('ETHUSDT', '1d'), ['1d'])]
    : [analysedHistory(loadBars('BTCUSDT', '1h'), ['4h']), analysedHistory(fixtureBars('ETHUSDT', '4h'), ['4h'])]);
  const win = tf === '1d' ? { from: FIXTURE_FROM, to: FIXTURE_TO, family: trend } : FIXTURE_4H;
  const ids = hist.map((h) => h.candles[0]!.instrument);
  const market = new MarketRepo(openDb(marketDb, 'market'));
  for (const id of ids) {
    const inst = instrumentFor(id);
    market.upsertVenue(inst.venue, 'test', {}, 0);
    market.upsertInstruments([inst], 0);
  }
  for (const h of hist) storeHistory(market, h, VERSION);
  market.setUniverse('perp_core@binance-usdm', ids, 0);
  const rate: Record<string, string> = { BTCUSDT: '0.0001', ETHUSDT: '-0.00005' };
  for (const id of ids) {
    const rows = [];
    const first = Math.min(...hist.map((h) => h.candles[0]!.openTime));
    for (let t = Math.floor(first / TF_MS['1d']) * TF_MS['1d']; t <= win.to + TF_MS['1d']; t += 8 * TF_MS['1h']) {
      rows.push({ instrument: id as InstrumentId, fundingTime: t, rate: D(rate[id.split(':')[1]!]!), intervalH: 8 });
    }
    market.insertFunding(rows, 0);
  }
  const trading = openDb(tradingDb, 'trading');
  const bt = await runBacktest({
    market, trading, family: win.family, venue: 'binance-usdm', capabilities: capabilities(), from: win.from, to: win.to,
    asOf: Number.MAX_SAFE_INTEGER - 1, sizing: 'fixed', // the fixture predates risk-engine sizing; its numbers stay put
  });
  trading.close();
  market.db.close();
  return { marketDb, tradingDb, result: bt };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dir = process.argv[2];
  const tf = process.argv[3] === '--tf' ? process.argv[4] : '1d';
  if (!dir || (tf !== '1d' && tf !== '4h')) {
    console.error('usage: node --import tsx tools/ledger-check/test/build-fixture.ts <empty dir> [--tf 4h]');
    process.exit(2);
  }
  buildFixture(resolve(dir), tf).then(
    (r) => console.log(JSON.stringify({ marketDb: r.marketDb, tradingDb: r.tradingDb, trades: r.result.trades.length })),
    (err: unknown) => {
      console.error((err as Error).stack ?? err);
      process.exit(1);
    },
  );
}
