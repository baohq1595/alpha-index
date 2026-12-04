// Backtest one family over the stored history (WP-12).
//   pnpm backtest -- --family trend@1.0.0 [--venue binance-usdm] [--from 2021-01-01] [--to <date>] [--data-dir ./data]
// Needs the candle backfill and the analysis backfill of the family's timeframe. Writes a run folder under
// <data-dir>/backtests/: backtest.db (signals, trades, orders, fills, funding), trades.csv, summary.json, summary.md.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { VenueCapabilities } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { runBacktest, summarize, type BacktestResult, type Summary } from '@alpha/backtest';
import { ALL_FAMILIES } from '@alpha/signals';
import { binanceVenueCapabilities, VENUE_ID } from '@alpha/adapter-venue-binance';

const CAPABILITIES: Record<string, VenueCapabilities> = { [VENUE_ID.usdm]: binanceVenueCapabilities.usdm };
const USAGE = 'usage: pnpm backtest -- --family trend@1.0.0 [--venue binance-usdm] [--from 2021-01-01] [--to 2026-12-01] [--data-dir ./data]';
const day = (s: string) => Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const { values } = parseArgs({
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: {
      family: { type: 'string' }, venue: { type: 'string', default: VENUE_ID.usdm }, from: { type: 'string', default: '2021-01-01' },
      to: { type: 'string' }, 'data-dir': { type: 'string', default: './data' }, 'risk-pct': { type: 'string', default: '0.5' },
    },
    strict: true,
  });
  const family = ALL_FAMILIES.find((f) => f.version === values.family);
  if (!family) throw new Error(`unknown family ${values.family ?? '(none)'}; known: ${ALL_FAMILIES.map((f) => f.version).join(', ')}\n${USAGE}`);
  const caps = CAPABILITIES[values.venue];
  if (!caps) throw new Error(`no capabilities for venue ${values.venue}`);
  const from = day(values.from);
  // default end: the last full day
  const to = values.to ? day(values.to) - 1 : Math.floor(Date.now() / 86_400_000) * 86_400_000 - 1;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) throw new Error(`bad window ${values.from} .. ${values.to ?? 'now'}`);

  const dataDir = resolve(values['data-dir']);
  const market = new MarketRepo(openDb(join(dataDir, 'market.db'), 'market'));
  const runDir = join(dataDir, 'backtests', `${family.version.replace('@', '_')}_${iso(from)}_${iso(to)}_${new Date().toISOString().replace(/[:.]/g, '').slice(0, 17)}`);
  // every run starts from an empty trading database
  if (existsSync(join(runDir, 'backtest.db'))) throw new Error(`${runDir} already holds a run`);
  mkdirSync(runDir, { recursive: true });
  const trading = openDb(join(runDir, 'backtest.db'), 'trading');

  const t0 = Date.now();
  let lastLog = 0;
  const res = await runBacktest({
    market, trading, family, venue: values.venue, capabilities: caps, from, to, riskPct: Number(values['risk-pct']),
    onProgress: (p) => {
      if (Date.now() - lastLog < 10_000) return;
      lastLog = Date.now();
      console.log(`${iso(p.t)}  open ${p.open}  closed ${p.closed}  equity ${p.equity.toFixed(0)}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    },
  });
  const secs = (Date.now() - t0) / 1000;
  const s = summarize(res);
  writeFileSync(join(runDir, 'summary.json'), JSON.stringify({ ...s, family: res.family, venue: res.venue, from: iso(from), to: iso(to), runSeconds: secs }, null, 2));
  writeFileSync(join(runDir, 'trades.csv'), tradesCsv(res));
  const md = summaryMd(res, s, secs);
  writeFileSync(join(runDir, 'summary.md'), md);
  console.log(`\n${md}\nrun folder: ${runDir}`);
  trading.close();
  market.db.close();
}

function tradesCsv(r: BacktestResult): string {
  const head = 'instrument,side,signal_at,opened_at,closed_at,entry,exit,initial_stop,exit_reason,risk_amount,net_pnl,gross_r,net_r,net_r_2x,fee_r,slip_r,funding_r';
  const rows = r.trades.map((t) => [
    t.instrument, t.side, new Date(t.signalAt).toISOString(), new Date(t.openedAt).toISOString(), new Date(t.closedAt).toISOString(),
    t.entry, t.exit, t.initialStop, t.exitReason, t.riskAmount.toFixed(4), t.netPnl.toFixed(4), t.grossR.toFixed(4), t.netR.toFixed(4),
    t.netR2x.toFixed(4), t.costR.fees.toFixed(4), t.costR.slippage.toFixed(4), t.costR.funding.toFixed(4),
  ].join(','));
  return [head, ...rows].join('\n') + '\n';
}

function summaryMd(r: BacktestResult, s: Summary, secs: number): string {
  const lines = [
    `# ${r.family} backtest, ${r.venue}, ${iso(r.from)} to ${iso(r.to)}`,
    '',
    `- Trades: ${s.trades} (${s.longs} long, ${s.shorts} short); win rate ${(s.winRate * 100).toFixed(1)}%; average hold ${s.avgHoldDays} days.`,
    `- Net R: total ${s.sumNetR}, per trade ${s.avgNetR}. Gross R ${s.sumGrossR}.`,
    `- At 2x costs: total ${s.sumNetR2x} R.`,
    `- Cost per trade in R: fees ${s.avgCostR.fees}, slippage ${s.avgCostR.slippage}, funding ${s.avgCostR.funding}, total ${s.avgCostR.total}.`,
    `- Worst drawdown: ${s.maxDrawdownR} R. Equity ${s.equityStart} to ${s.equityEnd} at ${r.trades[0] ? (r.trades[0].riskAmount / s.equityStart * 100).toFixed(2) : '0.5'}% risk per trade.`,
    `- Exits: ${Object.entries(s.exitReasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
    `- Signals ${s.signals}; not taken: ${Object.entries(s.skipped).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}.`,
    `- Run time: ${secs.toFixed(0)} s.`,
    '',
    '| Year | Trades | Net R | Net R at 2x costs |',
    '|---|---:|---:|---:|',
    ...s.byYear.map((y) => `| ${y.year} | ${y.trades} | ${y.sumNetR} | ${y.sumNetR2x} |`),
    '',
    'Not yet here (WP-18): bootstrap CI, placebo percentile, deflated Sharpe, beta-adjusted alpha vs BTC.',
  ];
  return lines.join('\n') + '\n';
}

main().catch((err: unknown) => {
  console.error((err as Error).stack ?? err);
  process.exit(1);
});
