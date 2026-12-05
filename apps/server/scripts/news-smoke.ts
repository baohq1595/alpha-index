// The quarantined news reader (WP-23) on the configured backend: the 3 fixture items, one with injected instructions.
// In-memory DB; 3 small calls (well under $0.001):
//   GEMINI_BACKEND=vertex pnpm exec tsx apps/server/scripts/news-smoke.ts
import { existsSync, readFileSync } from 'node:fs';
import { createLogger, loadConfig, systemClock } from '@alpha/core';
import { NewsRepo, TradingRepo, openDb } from '@alpha/db';
import { newsDigest, newsInputs, readNews } from '@alpha/llm';
import { buildLlm } from '../src/llm.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig({ ...process.env, NOTIFIERS: '' });
const trading = new TradingRepo(openDb(':memory:', 'trading'));
const now = systemClock.now();
trading.seedDefaults(now);
const llm = buildLlm(cfg, { trading, clock: systemClock, log: createLogger({ level: 'warn', name: 'news-smoke' }) });
const fix = JSON.parse(readFileSync('packages/llm/test/fixtures/news-injection.json', 'utf8'));
const repo = new NewsRepo(trading.db);
// fresh ids and publish times so the run is never a replay of an earlier one
const items = newsInputs(fix.source, now, fix.items.map((i: { id: string }, k: number) => ({ ...i, id: `${i.id}_${now}`, publishedAt: now - (3 - k) * 60_000 })), new Set(['BTC', 'ETH', 'XYZ']));
console.log(await readNews({ llm, repo, items }));
for (const n of repo.items({ from: 0, to: now })) console.log(n.id.replace(`_${now}`, ''), n.eventType, n.sentiment, JSON.stringify(n.entities));
console.log(JSON.stringify(newsDigest(repo, 'XYZ', 24, now)));
console.log(trading.db.prepare('SELECT model, outcome, input_tokens, output_tokens, reasoning_tokens, cost_usd, latency_ms FROM llm_calls ORDER BY rowid').all());
