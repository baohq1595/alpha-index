// Backtest one family over the stored history (WP-12).
//   pnpm backtest -- --family trend@1.0.0 [--venue binance-usdm] [--from 2021-01-01] [--to <date>] [--data-dir ./data]
//     [--sizing risk|fixed]
// Sizing (recorded in summary.json `sizing` and summary.md): 'risk' (default since Dec 2026) builds each card as the
// paper desk does and sizes it through the risk engine with the risk config of <data-dir>/paper.db (read-only; the
// default config when there is none): heat cap, one position per instrument, multipliers, cost cap, loss limits,
// leverage. 'fixed' is the old runner (--risk-pct of equity, no caps), so reports before Dec 2026 stay comparable.
// Needs the candle backfill and the analysis backfill of the family's timeframe. Writes a run folder under
// <data-dir>/backtests/: backtest.db (signals, trades, orders, fills, funding), trades.csv, summary.json, summary.md.
// The summary carries the family statistics and the promotion gate (WP-18). n_trials comes from <data-dir>/paper.db
// (the family registry) when it exists, else 1. V[SR] across trials (deflated Sharpe): this run's daily Sharpe and the
// latest backtest of every other version of the family in <data-dir>/backtests (floored at the estimator variance).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { InstrumentId, VenueCapabilities } from '@alpha/core';
import { DEFAULT_FEES, MarketRepo, openDb, openDbReadOnly, SignalRepo, TradingRepo } from '@alpha/db';
import { backtestExtraBps, type Universe } from '@alpha/broker';
import { runBacktest, summarize, type BacktestResult, type Sizing, type Summary } from '@alpha/backtest';
import { familyReport, type FamilyReport } from '@alpha/ledger';
import { ALL_FAMILIES, type SignalFamily } from '@alpha/signals';
import { binanceVenueCapabilities, VENUE_ID } from '@alpha/adapter-venue-binance';

const CAPABILITIES: Record<string, VenueCapabilities> = { [VENUE_ID.usdm]: binanceVenueCapabilities.usdm };
const USAGE = 'usage: pnpm backtest -- --family trend@1.0.0 [--venue binance-usdm] [--from 2021-01-01] [--to 2026-12-01] [--data-dir ./data] [--sizing risk|fixed]';
const day = (s: string) => Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const { values } = parseArgs({
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: {
      family: { type: 'string' }, venue: { type: 'string', default: VENUE_ID.usdm }, from: { type: 'string', default: '2021-01-01' },
      to: { type: 'string' }, 'data-dir': { type: 'string', default: './data' }, 'risk-pct': { type: 'string', default: '0.5' },
      placebo: { type: 'string', default: '1000' }, bootstrap: { type: 'string', default: '10000' }, sizing: { type: 'string', default: 'risk' },
    },
    strict: true,
  });
  const family = ALL_FAMILIES.find((f) => f.version === values.family);
  if (!family) throw new Error(`unknown family ${values.family ?? '(none)'}; known: ${ALL_FAMILIES.map((f) => f.version).join(', ')}\n${USAGE}`);
  const sizing = values.sizing as Sizing;
  if (sizing !== 'risk' && sizing !== 'fixed') throw new Error(`--sizing ${values.sizing}: risk or fixed\n${USAGE}`);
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
  // the paper desk's risk config (read-only); without a paper.db the runner seeds the default
  const paperDb = join(dataDir, 'paper.db');
  const riskConfig = sizing === 'risk' && existsSync(paperDb) ? (() => {
    const db = openDbReadOnly(paperDb, 'trading');
    try { return new TradingRepo(db).riskConfig(); } finally { db.close(); }
  })() : undefined;
  // daily returns are R × risk %: the fixed risk, or the config's base risk (multipliers lower single trades)
  const riskPct = sizing === 'fixed' ? Number(values['risk-pct']) : (riskConfig?.config.baseRiskPct ?? 0.5);
  const res = await runBacktest({
    market, trading, family, venue: values.venue, capabilities: caps, from, to, riskPct, sizing, ...(riskConfig ? { riskConfig } : {}),
    onProgress: (p) => {
      if (Date.now() - lastLog < 10_000) return;
      lastLog = Date.now();
      console.log(`${iso(p.t)}  open ${p.open}  closed ${p.closed}  equity ${p.equity.toFixed(0)}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    },
  });
  const secs = (Date.now() - t0) / 1000;
  const s = summarize(res);
  const t1 = Date.now();
  const stats = statsFor(res, family, market, { dataDir, riskPct, placebo: Number(values.placebo), bootstrap: Number(values.bootstrap) });
  const statsSecs = (Date.now() - t1) / 1000;
  writeFileSync(join(runDir, 'summary.json'), JSON.stringify({ ...s, stats, family: res.family, venue: res.venue, from: iso(from), to: iso(to), sizing: res.sizing, riskConfigVersion: res.riskConfigVersion, riskConfigSource: riskConfig ? 'paper.db' : sizing === 'risk' ? 'default' : null, riskRejections: res.riskRejections, runSeconds: secs, statsSeconds: statsSecs }, null, 2));
  writeFileSync(join(runDir, 'trades.csv'), tradesCsv(res));
  const md = summaryMd(res, s, secs) + statsMd(stats, statsSecs, family.timeframes[0]!);
  writeFileSync(join(runDir, 'summary.md'), md);
  console.log(`\n${md}\nrun folder: ${runDir}`);
  trading.close();
  market.db.close();
}

/** the WP-18 statistics: the placebo replays the family's own exit template at the runner's costs */
function statsFor(res: BacktestResult, family: SignalFamily<unknown>, market: MarketRepo, o: { dataDir: string; riskPct: number; placebo: number; bootstrap: number }): FamilyReport {
  const tpl = family.exitTemplate;
  const paperDb = join(o.dataDir, 'paper.db');
  const nTrials = existsSync(paperDb) ? new SignalRepo(openDb(paperDb, 'trading')).nTrials(family.id) : 1;
  const taker = DEFAULT_FEES.find((f) => f.venue === res.venue && f.liquidity === 'taker');
  const others = ALL_FAMILIES.filter((f) => f.id === family.id && f.version !== family.version)
    .map((f) => latestBacktestSharpe(o.dataDir, f.version)).filter((x): x is number => x !== undefined);
  return familyReport({
    trades: res.trades, market, from: res.from, to: res.to, riskPct: o.riskPct, nTrials,
    benchmark: `${res.venue}:BTCUSDT` as InstrumentId,
    // on the family's own timeframe (bars, ATR, maxHoldBars), stops placed on 1h bars as the runner does; the simulator
    // has no levels and no targets, so a level stop or a target leaves the placebo out (its gate check fails)
    ...(typeof tpl.stop === 'object' && !tpl.targets.length ? {
      placebo: {
        template: {
          stopAtrMult: tpl.stop.atrMult, trailAtrMult: tpl.trail?.atrMult ?? null, atrKey: tpl.atrKey ?? 'atr14',
          ...(tpl.maxHoldBars ? { maxHoldBars: tpl.maxHoldBars } : {}), ...(res.sizing === 'risk' ? { roundStop: true } : {}),
        },
        analysisVersion: family.analysisVersion, tf: family.timeframes[0]!, repeats: o.placebo, seed: 1,
        feeRate: taker ? Number(taker.rate) : 0.0005, slipBps: 2 + backtestExtraBps(family.universe as Universe),
      },
    } : {}),
    bootstrap: { resamples: o.bootstrap, seed: 1 }, trialSharpes: { sharpes: others, includeOwn: true },
  });
}

/** the daily Sharpe in the latest finished backtest of a version (<data-dir>/backtests/<id>_<version>_*), if any */
function latestBacktestSharpe(dataDir: string, version: string): number | undefined {
  const dir = join(dataDir, 'backtests');
  if (!existsSync(dir)) return undefined;
  const runs = readdirSync(dir).filter((n) => n.startsWith(`${version.replace('@', '_')}_`) && existsSync(join(dir, n, 'summary.json'))).sort().reverse();
  for (const run of runs) {
    try {
      const sr = (JSON.parse(readFileSync(join(dir, run, 'summary.json'), 'utf8')) as { stats?: { daily?: { sharpe?: number } } }).stats?.daily?.sharpe;
      if (typeof sr === 'number' && Number.isFinite(sr)) return sr;
    } catch {
      // an unreadable run is skipped, as the server's backtest reference does
    }
  }
  return undefined;
}

function riskRange(r: BacktestResult): string {
  if (!r.trades.length) return 'n/a';
  const p = r.trades.map((t) => t.riskPct);
  return `${Math.min(...p).toFixed(2)}% to ${Math.max(...p).toFixed(2)}%`;
}

function tradesCsv(r: BacktestResult): string {
  const head = 'instrument,side,signal_at,opened_at,closed_at,entry,exit,qty,initial_stop,exit_reason,risk_amount,net_pnl,gross_r,net_r,net_r_2x,fee_r,slip_r,funding_r,targets,risk_pct,leverage';
  const rows = r.trades.map((t) => [
    t.instrument, t.side, new Date(t.signalAt).toISOString(), new Date(t.openedAt).toISOString(), new Date(t.closedAt).toISOString(),
    t.entry, t.exit, t.qty, t.initialStop, t.exitReason, t.riskAmount.toFixed(4), t.netPnl.toFixed(4), t.grossR.toFixed(4), t.netR.toFixed(4),
    t.netR2x.toFixed(4), t.costR.fees.toFixed(4), t.costR.slippage.toFixed(4), t.costR.funding.toFixed(4),
    t.targets.join(' '), t.riskPct.toFixed(4), t.leverage ?? '',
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
    r.sizing === 'risk'
      ? `- Sizing: risk engine (risk_config v${r.riskConfigVersion}), risk per trade ${riskRange(r)} of equity after multipliers; refused cards: ${Object.entries(r.riskRejections).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}.`
      : `- Sizing: fixed ${r.trades[0] ? r.trades[0].riskPct.toFixed(2) : '0.5'}% of equity, no caps (the runner before Dec 2026).`,
    `- Worst drawdown: ${s.maxDrawdownR} R. Equity ${s.equityStart} to ${s.equityEnd}.`,
    `- Exits: ${Object.entries(s.exitReasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
    `- Signals ${s.signals}; not taken: ${Object.entries(s.skipped).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}.`,
    `- Run time: ${secs.toFixed(0)} s.`,
    '',
    '| Year | Trades | Net R | Net R at 2x costs |',
    '|---|---:|---:|---:|',
    ...s.byYear.map((y) => `| ${y.year} | ${y.trades} | ${y.sumNetR} | ${y.sumNetR2x} |`),
  ];
  return lines.join('\n') + '\n';
}

function statsMd(r: FamilyReport, secs: number, tf: string): string {
  const f = (x: number | null | undefined, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? 'n/a' : x.toFixed(d));
  const pct = (x: number | null | undefined) => (x === null || x === undefined ? 'n/a' : `${(x * 100).toFixed(1)}%`);
  const d = r.describe;
  const lines = [
    '',
    '## Statistics (WP-18)',
    '',
    `- Net R per trade: mean ${f(d.mean)}, median ${f(d.median)}, 10%-trimmed ${f(d.trimmedMean10)}; win rate ${pct(d.winRate)}; top 5% of trades made ${pct(d.top5Share)} of the total.`,
    `- 95% CI of mean net R (block bootstrap on days, ${r.ci.resamples} resamples, ${r.ci.blocks} days): ${f(r.ci.lo)} to ${f(r.ci.hi)}.`,
    `- At 2x costs: mean ${f(r.costs2x.describe.mean)}, CI ${f(r.costs2x.ci.lo)} to ${f(r.costs2x.ci.hi)}.`,
    r.placebo
      ? `- Placebo (random entries on ${tf} bars 1–30 days after each signal, same symbol, side, exits and costs): real mean at the ${f(r.placebo.percentile, 1)}th percentile; placebo mean ${f(r.placebo.meanOfMeans)}.`
      : '- Placebo: not run (no trades, or a level stop or targets the simulator does not replay).',
    `- Daily returns on equity (${r.daily.days} days): Sharpe ${f(r.daily.sharpeAnnual, 2)} a year, skew ${f(r.daily.skew, 2)}, kurtosis ${f(r.daily.kurtosis, 1)}, compounded ${pct(r.daily.totalReturn)}.`,
    `- Deflated Sharpe: ${f(r.dsr.dsr)} with n_trials ${r.dsr.nTrials} (SR0 ${f(r.dsr.sr0, 4)} a day, variance from ${r.dsr.varianceSource}${r.dsr.trialSharpes ? `; ${r.dsr.trialSharpes} trial Sharpes, across-trial variance ${f(r.dsr.trialVariance, 6)}` : ''}).`,
    r.alpha
      ? `- Alpha vs BTC: ${pct(r.alpha.alphaAnnual)} a year (Newey–West t ${f(r.alpha.tAlpha, 2)}, ${r.alpha.lags} lags); beta ${f(r.alpha.beta)} (t ${f(r.alpha.tBeta, 2)}).`
      : '- Alpha vs BTC: n/a (no BTC closes in the window).',
    `- Stats run time: ${secs.toFixed(0)} s.`,
    '',
    `Promotion gate: ${r.gate.pass ? 'PASS' : 'FAIL'} (n required ${Number.isFinite(r.gate.nRequired) ? r.gate.nRequired : 'n/a: mean net R is not positive'}).`,
    '',
    '| Check | Value | Needs | Pass |',
    '|---|---:|---:|:---:|',
    ...r.gate.checks.map((c) => `| ${c.name} | ${f(c.value)} | ${c.name === 'sample_size' ? (Number.isFinite(c.threshold) ? c.threshold : 'n/a') : (c.name === 'ci_low' || c.name === 'alpha' || c.name === 'costs_2x' ? '> ' : '≥ ') + c.threshold} | ${c.pass ? 'yes' : 'no'} |`),
  ];
  return lines.join('\n') + '\n';
}

main().catch((err: unknown) => {
  console.error((err as Error).stack ?? err);
  process.exit(1);
});
