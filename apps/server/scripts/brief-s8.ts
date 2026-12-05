// Spike S8 (WP-27): does a real brief prompt reach Gemini's 4,096-token implicit-cache minimum, and does the cache hit?
// Builds the brief from DATA_DIR/market.db (read-only) for every perp_core instrument with data, as the server would.
//   pnpm exec tsx apps/server/scripts/brief-s8.ts                 dry run: size only, no LLM call
//   GEMINI_BACKEND=vertex pnpm exec tsx apps/server/scripts/brief-s8.ts --call 2
//                                                                 the same brief N times in a row (cost printed first)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createLogger, loadConfig, systemClock, type InstrumentId } from '@alpha/core';
import { MarketRepo, TradingRepo, openDb, openDbReadOnly } from '@alpha/db';
import { perpCoreUniverse } from '@alpha/marketdata';
import { briefSpec, produceBrief } from '@alpha/llm';
import { BriefRepo } from '@alpha/db';
import { renderBrief, snapshot, type Snapshot } from '@alpha/snapshot';
import { buildLlm } from '../src/llm.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig({ ...process.env, NOTIFIERS: '' });
const market = new MarketRepo(openDbReadOnly(join(cfg.DATA_DIR, 'market.db'), 'market'));
const venue = cfg.VENUES.find((v) => v.endsWith('usdm')) ?? cfg.VENUES[0]!;
const now = systemClock.now();
const watch = market.universeAt(perpCoreUniverse(venue), now) as InstrumentId[];
const risk = { state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const };
const snaps: Snapshot[] = [];
for (const i of watch) {
  try {
    snaps.push(snapshot({ market, analysisVersion: cfg.ANALYSIS_VERSION, levels: () => [], risk: () => risk }, i, now));
  } catch {
    // no data for this instrument
  }
}
const rendered = renderBrief({ t: now, risk, openTrades: 0, snapshots: snaps });
const prompt = briefSpec.prompt({ id: 'x', slot: 'adhoc', rendered });
const chars = prompt.system.length + rendered.text.length;
console.log(JSON.stringify({ venue, watch: watch.length, withData: snaps.length, briefLines: rendered.text.split('\n').length, promptChars: chars, estTokens: Math.round(chars / 1.9) }));

const n = Number(process.argv[process.argv.indexOf('--call') + 1] ?? 0);
if (process.argv.includes('--call') && n > 0) {
  const trading = new TradingRepo(openDb(':memory:', 'trading'));
  trading.seedDefaults(now);
  const price = trading.llmPrice('gemini', 'gemini-3.1-flash-lite', now)!;
  console.log(`up to ${n} calls on gemini-3.1-flash-lite, about ${Math.round(chars / 1.9)} input + 1,200 output tokens each: at most $${((n * (chars / 1.9) * price.input + n * 1200 * price.output) / 1e6).toFixed(4)}`);
  const llm = buildLlm(cfg, { trading, clock: systemClock, log: createLogger({ level: 'warn', name: 's8' }) });
  for (let k = 1; k <= n; k++) {
    const row = await produceBrief({ llm, repo: new BriefRepo(trading.db), slot: 'adhoc', rendered, t: now + k, now, title: 's8' });
    const call = trading.db.prepare('SELECT input_tokens, cached_input_tokens, output_tokens, reasoning_tokens, cost_usd, latency_ms, outcome FROM llm_calls ORDER BY rowid DESC LIMIT 1').get();
    console.log(`call ${k}`, row.source, JSON.stringify(call));
    if (k === 1) console.log(row.text);
  }
}
