// Render cost (WP-50, the design's "re-run the cost model on real renders"): build real snapshots for a set of
// perp_core coins and count the tokens of each LLM view.
//   pnpm render-cost -- [--symbols BTCUSDT,ETHUSDT,...] [--run-bars 400] [--workers 4] [--out <dir>]
// Everything is fetched fresh from Binance's public USDT-M endpoints into a scratch market DB (never ./data): the last
// 1,000 + run-bars closed bars per timeframe, a 500-level book, funding and open interest. The real analysis worker
// then runs bar by bar over the last run-bars closes of each timeframe, so frames, structure events and levels are
// the ones live trading would hold. Token counts use the o200k tokenizer as a stand-in (no Gemini key here; Gemini's
// countTokens is the exact figure once a key exists).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createLogger, D, lastClosedBarClose, systemClock, TF_MS, type InstrumentId, type Tf } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { AnalysisService, buildLevels } from '@alpha/analysis';
import { overlay, render, renderBrief, snapshot, type Snapshot, type SnapshotSources } from '@alpha/snapshot';
import { forEachLimit } from '@alpha/marketdata';
import { BinanceVenueData } from '@alpha/adapter-venue-binance';
import { DEFAULT_COMMAND, TalibPyEngine } from '@alpha/adapter-analysis-talib-py';
import { countTokens } from 'gpt-tokenizer';
import { depthStats } from '../../../apps/server/src/depth.ts';

const VERSION = 'analysis@1.0.0';
const WINDOW = 1_000;
const TFS: Tf[] = ['15m', '1h', '4h', '1d'];
// large and small caps, low and high prices (tiny prices print longer numbers)
const DEFAULT_SYMBOLS = 'BTCUSDT,ETHUSDT,SOLUSDT,XRPUSDT,DOGEUSDT,LINKUSDT,SUIUSDT,1000PEPEUSDT,ENAUSDT,WIFUSDT';
/** Input price per 1M tokens of the guardian/brief model (gemini-3.1-flash-lite) and the chat model (gemini-3.5-flash-lite), from the design's model map (read 2026-12-03). */
const PRICE_IN_PER_M = { 'gemini-3.1-flash-lite': 0.25 };

interface Row { symbol: string; view: string; chars: number; tokens: number; analysisTokens: number; idTokens: number; levels: number; events: number }

const ANALYSIS_LINE = /^(mtf |tf,|15m,|1h,|4h,|1d,|levels:|structure:)/;
/** tokens of the analysis-engine lines (mtf table, levels, structure) and of the L/E ids in the whole text */
const parts = (text: string) => ({
  analysisTokens: text.split('\n').filter((l) => ANALYSIS_LINE.test(l)).reduce((n, l) => n + countTokens(l), 0),
  idTokens: [...text.matchAll(/\b[LE][0-9a-f]{10,}\b/g)].reduce((n, m) => n + countTokens(m[0]), 0),
});

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const { values } = parseArgs({
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: {
      symbols: { type: 'string', default: DEFAULT_SYMBOLS }, 'run-bars': { type: 'string', default: '400' },
      workers: { type: 'string', default: '4' }, out: { type: 'string', default: './data/render-cost' },
      'render-only': { type: 'boolean', default: false },
    },
    strict: true,
  });
  const log = createLogger({ name: 'render-cost', level: process.env.LOG_LEVEL ?? 'info' });
  const runBars = Math.max(50, Number(values['run-bars']) || 400);
  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });
  // a fresh run starts from an empty scratch DB; only the tool's own DB files are removed, never the folder
  if (!values['render-only']) for (const f of ['market.db', 'market.db-wal', 'market.db-shm']) rmSync(join(out, f), { force: true });
  const repo = new MarketRepo(openDb(join(out, 'market.db'), 'market'));
  const venue = new BinanceVenueData({ kind: 'usdm', testnet: false, clock: systemClock, logger: log });
  const now = systemClock.now();
  // --render-only: render again from the scratch DB of an earlier run (no fetch, no analysis)
  const ids = values['render-only'] ? repo.instruments(venue.venue).map((i) => i.id as InstrumentId) : await prepare();
  return report(ids);

  async function prepare(): Promise<InstrumentId[]> {

  // instruments and market data
  const all = await venue.instruments();
  repo.upsertVenue(venue.venue, 'binance', {}, now);
  const wanted = values.symbols.split(',').map((s) => s.trim().toUpperCase());
  const insts = all.filter((i) => wanted.includes(i.venueSymbol) && i.status === 'trading');
  repo.upsertInstruments(insts, now);
  const ids = insts.map((i) => i.id as InstrumentId);
  repo.setUniverse(`perp_core@${venue.venue}`, ids, 0);
  log.info({ symbols: insts.map((i) => i.venueSymbol), missing: wanted.filter((w) => !insts.some((i) => i.venueSymbol === w)) }, 'instruments');
  for (const id of ids) {
    for (const tf of TFS) {
      const to = lastClosedBarClose(tf, now);
      repo.insertCandles(await venue.candles(id, tf, to - (WINDOW + runBars + 5) * TF_MS[tf], to), now);
    }
    repo.insertFunding(await venue.funding(id, now - 31 * 86_400_000, now), now);
    repo.insertOi([await venue.openInterest(id)]);
    const book = await venue.book(id, 500);
    const s = depthStats(book);
    if (s) repo.insertDepthSample(id, book.ts, s.mid, s.spreadBps, s.depth1PctUsd, s.depth2PctUsd);
  }

  // the real worker, bar by bar over the last runBars closes of each timeframe
  const workers = Math.max(1, Number(values.workers) || 4);
  const command = process.env.ANALYSIS_WORKER_CMD?.split(/\s+/).filter(Boolean) ?? DEFAULT_COMMAND;
  const engines = Array.from({ length: workers }, () => new TalibPyEngine({ command }));
  const services = engines.map((engine) => new AnalysisService({ repo, engine, clock: systemClock, version: VERSION, spec: () => engine.spec() }));
  const free = [...services];
  const jobs = ids.flatMap((id) => TFS.map((tf) => ({ id, tf, closes: repo.lastCandles(id, tf, runBars, now).map((c) => c.closeTime) })));
  const t0 = Date.now();
  try {
    await forEachLimit(jobs, workers, async (j) => {
      const svc = free.pop()!;
      try {
        for (const t of j.closes) await svc.onBarClose(j.id, j.tf, t);
      } finally {
        free.push(svc);
      }
    });
  } finally {
    await Promise.all(engines.map((e) => e.close()));
  }
  log.info({ frames: jobs.reduce((n, j) => n + j.closes.length, 0), sec: Math.round((Date.now() - t0) / 1000) }, 'analysis done');
  return ids;
  }

  function report(ids: InstrumentId[]): void {

  // snapshots now (after the analysis run): every stored row is visible at t, as it is to the live server
  venue.close();
  const t = systemClock.now();
  const base: SnapshotSources = {
    market: repo, analysisVersion: VERSION, levels: buildLevels,
    pxRef: (i) => { const c = repo.lastCandles(i, '15m', 1, t, Number.MAX_SAFE_INTEGER)[0]; return c && { price: c.close, ts: c.closeTime, src: `${venue.venue}.mark` }; },
    risk: () => ({ state: 'ACTIVE', heatPct: 1.2, heatCapPct: 3, newEntry: 'ALLOWED' }),
  };
  /** an open long with its stop and target on the nearest level each side, so triage carries its decisive lines */
  const withPosition = (id: InstrumentId): Snapshot => {
    const s = snapshot(base, id, t);
    const below = s.levels.items.find((l) => l.price.lt(s.pxRef));
    const above = s.levels.items.find((l) => l.price.gt(s.pxRef));
    if (!below || !above) return s;
    return snapshot({
      ...base,
      position: () => ({
        position: { id: 'P-0001', side: 'long', entry: s.pxRef.mul(D('0.995')), stopLevelId: below.id, targetLevelIds: [above.id], rOpen: 0.4, liqDistPct: -18.2, riskPct: 0.5 },
        plan: { invalidation: `1h close below ${below.id}`, levelId: below.id },
      }),
    }, id, t);
  };

  const rows: Row[] = [];
  const snaps: Snapshot[] = [];
  const texts: string[] = [];
  for (const id of ids) {
    const plain = snapshot(base, id, t);
    const held = withPosition(id);
    snaps.push(plain);
    for (const view of ['plan', 'triage'] as const) {
      // the plan view is asked before a trade, triage while one is open
      const s = view === 'plan' ? plain : held;
      const r = render(s, view);
      const o = overlay(s, view);
      rows.push({ symbol: s.instrument.split(':')[1]!, view, chars: r.text.length, tokens: countTokens(r.text), ...parts(r.text), levels: o.levels.length, events: o.events.length });
      texts.push(r.text);
    }
  }
  const brief = renderBrief({ t, risk: snaps[0]!.risk, openTrades: 1, equity: '10000', snapshots: snaps });
  rows.push({ symbol: `all ${snaps.length}`, view: 'brief', chars: brief.text.length, tokens: countTokens(brief.text), ...parts(brief.text), levels: 0, events: 0 });
  texts.push(brief.text);

  const stat = (view: string) => {
    const xs = rows.filter((r) => r.view === view).map((r) => r.tokens).sort((a, b) => a - b);
    return { n: xs.length, min: xs[0]!, median: xs[Math.floor((xs.length - 1) / 2)]!, mean: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length), max: xs.at(-1)! };
  };
  const plan = stat('plan');
  const triage = stat('triage');
  const meanOf = (view: string, k: 'analysisTokens' | 'idTokens') => {
    const xs = rows.filter((r) => r.view === view);
    return Math.round(xs.reduce((a, r) => a + r[k], 0) / xs.length);
  };
  const usd = (tok: number) => (tok * PRICE_IN_PER_M['gemini-3.1-flash-lite']) / 1e6;
  const md = [
    `# Render cost, render_v=${render(snaps[0]!, 'plan').renderVersion}, ${new Date(t).toISOString()}`,
    '',
    `Real snapshots of ${snaps.length} USDT-M perps: last ${WINDOW} + ${runBars} closed bars per timeframe from Binance's public API, the analysis worker run bar by bar over the last ${runBars}. Tokens: o200k tokenizer (a stand-in for Gemini's).`,
    '',
    '| view | n | min | median | mean | max | input $ per call (3.1 Flash-Lite, $0.25/M) |',
    '|---|---|---|---|---|---|---|',
    ...([['plan', plan], ['triage', triage]] as const).map(([v, s]) => `| ${v} | ${s.n} | ${s.min} | ${s.median} | ${s.mean} | ${s.max} | $${usd(s.mean).toFixed(6)} |`),
    `| brief (${snaps.length} coins) | 1 | | | ${rows.at(-1)!.tokens} | | $${usd(rows.at(-1)!.tokens).toFixed(6)} |`,
    '',
    `Plan view, mean tokens: analysis-engine lines (mtf table, levels, structure) ${meanOf('plan', 'analysisTokens')}; L/E ids ${meanOf('plan', 'idTokens')}. Triage: analysis lines ${meanOf('triage', 'analysisTokens')}, ids ${meanOf('triage', 'idTokens')}.`,
    '',
    '| symbol | view | chars | tokens | analysis lines | ids | levels | events |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.symbol} | ${r.view} | ${r.chars} | ${r.tokens} | ${r.analysisTokens} | ${r.idTokens} | ${r.levels} | ${r.events} |`),
  ].join('\n');
  writeFileSync(join(out, 'render-cost.md'), `${md}\n`);
  writeFileSync(join(out, 'renders.txt'), texts.join('\n\n'));
  writeFileSync(join(out, 'render-cost.json'), JSON.stringify({ t, renderVersion: 4, tokenizer: 'o200k_base (gpt-tokenizer)', plan, triage, rows }, null, 2));
  console.log(md);
  repo.db.close();
  }
}

main().catch((err: unknown) => {
  console.error((err as Error).message ?? err);
  process.exit(1);
});
