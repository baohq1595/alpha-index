// One guardian-shaped call through the whole LLM pipeline on the configured backend, then the same input again to
// show the memo hit. In-memory DB, two tiny calls at most (well under a cent):
//   pnpm exec tsx apps/server/scripts/llm-smoke.ts
import { existsSync } from 'node:fs';
import { createLogger, loadConfig, systemClock } from '@alpha/core';
import { TradingRepo, openDb } from '@alpha/db';
import type { FeatureSpec } from '@alpha/llm';
import { buildLlm } from '../src/llm.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig({ ...process.env, NOTIFIERS: '' });
const trading = new TradingRepo(openDb(':memory:', 'trading'));
trading.seedDefaults(systemClock.now());
const llm = buildLlm(cfg, { trading, clock: systemClock, log: createLogger({ level: 'warn', name: 'llm-smoke' }) });

const schema = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['HOLD', 'TIGHTEN', 'TAKE_PARTIAL', 'INVALIDATED'] },
    cites: { type: 'array', items: { type: 'string' } },
    reason: { type: 'string' },
  },
  required: ['verdict', 'cites', 'reason'],
};
type V = { verdict: string; cites: string[]; reason: string };
let n = 0;
const spec: FeatureSpec<string, V> = {
  feature: 'guardian',
  promptVersion: 'smoke-1',
  key: (view) => ({ symbol: 'BTCUSDT', eventId: `smoke-${Date.now()}-${n++}`, renderVersion: 7, memoInput: view }),
  prompt: (view) => ({
    system: 'You annotate a rule alert on an open long. Answer with the JSON schema only. Cite level refs as printed.',
    messages: [{ role: 'user', content: view }],
    output: { jsonSchema: schema },
  }),
  parse: (r) => {
    try {
      const v = JSON.parse(r.text) as V;
      return typeof v.verdict === 'string' ? { ok: true, value: v } : { ok: false, outcome: 'schema_fail', error: 'no verdict' };
    } catch {
      return { ok: false, outcome: 'schema_fail', error: 'not JSON' };
    }
  },
  template: (_v, why) => ({ verdict: 'HOLD', cites: [], reason: `template (${why})` }),
};

const view = 'BTCUSDT long, entry 96,800, stop L3f9a21 at 95,900. Event E7c01d2: 4h close below L8b22e0 (97,100), now 96,950.';
for (const i of [1, 2]) {
  const t0 = Date.now();
  const r = await llm.run(spec, view);
  console.log(`run ${i}`, r.source, `${Date.now() - t0}ms`, `$${r.costUsd.toFixed(6)}`, JSON.stringify(r.value));
}
console.log(trading.db.prepare('SELECT model, outcome, memo_hit, input_tokens, output_tokens, reasoning_tokens, cost_usd, latency_ms FROM llm_calls').all());
