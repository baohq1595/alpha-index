// One guardian-shaped call through the whole LLM pipeline on the configured backend, then the same input again to
// show the memo hit. In-memory DB, two tiny calls at most (well under a cent):
//   pnpm exec tsx apps/server/scripts/llm-smoke.ts
import { existsSync } from 'node:fs';
import { createLogger, loadConfig, systemClock } from '@alpha/core';
import { TradingRepo, openDb } from '@alpha/db';
import { GuardianOutput, guardianTemplate, jsonSchemaOf, parseJson, printedNumbers, type FeatureSpec } from '@alpha/llm';
import { buildLlm } from '../src/llm.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig({ ...process.env, NOTIFIERS: '' });
const trading = new TradingRepo(openDb(':memory:', 'trading'));
trading.seedDefaults(systemClock.now());
const llm = buildLlm(cfg, { trading, clock: systemClock, log: createLogger({ level: 'warn', name: 'llm-smoke' }) });

type V = GuardianOutput;
let n = 0;
const spec: FeatureSpec<string, V> = {
  feature: 'guardian',
  promptVersion: 'smoke-2',
  key: (view) => ({ symbol: 'BTCUSDT', eventId: `smoke-${Date.now()}-${n++}`, renderVersion: 7, memoInput: view }),
  prompt: (view) => ({
    system: 'You annotate a rule alert on open trades. Answer with the JSON schema only. Cite level and event refs as printed. Quote only numbers printed in the input.',
    messages: [{ role: 'user', content: view }],
    output: { jsonSchema: jsonSchemaOf(GuardianOutput) },
  }),
  // no snapshot here: the allowed numbers are the ones printed in the view
  parse: (r, view) => parseJson(r, GuardianOutput, { numbers: (v) => v.verdicts.map((x) => ({ text: x.reason, allowed: { printed: printedNumbers(view), prices: [] } })) }),
  template: (_v, why) => guardianTemplate(why),
};

const view = 'trade P-0412 BTCUSDT long, entry -0.15% from px_ref 96,950, stop L3f9a21 -1.08%, invalidation L8b22e0 +0.15%. Event E7c01d2: 4h close below L8b22e0.';
for (const i of [1, 2]) {
  const t0 = Date.now();
  const r = await llm.run(spec, view);
  console.log(`run ${i}`, r.source, `${Date.now() - t0}ms`, `$${r.costUsd.toFixed(6)}`, JSON.stringify(r.value));
}
console.log(trading.db.prepare('SELECT model, outcome, memo_hit, input_tokens, output_tokens, reasoning_tokens, cost_usd, latency_ms FROM llm_calls').all());
