// One audit (WP-26) through the whole LLM pipeline on the configured backend: bull and bear, then the judge, on the
// golden plan view. In-memory DB; 3 calls, the worst case is printed first (about $0.01):
//   GEMINI_BACKEND=vertex pnpm exec tsx apps/server/scripts/audit-smoke.ts
import { existsSync, readFileSync } from 'node:fs';
import { D, createLogger, loadConfig, splitModelRef, systemClock, type Level, type StructureEvent } from '@alpha/core';
import { AuditRepo, TradingRepo, openDb } from '@alpha/db';
import { argueSpec, judgeSpec, runAudit, worstCaseCost } from '@alpha/llm';
import type { Snapshot } from '@alpha/snapshot';
import { buildLlm, loadModelMap } from '../src/llm.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig({ ...process.env, NOTIFIERS: '' });
const trading = new TradingRepo(openDb(':memory:', 'trading'));
const now = systemClock.now();
trading.seedDefaults(now);
const llm = buildLlm(cfg, { trading, clock: systemClock, log: createLogger({ level: 'warn', name: 'audit-smoke' }) });

// the golden plan view: px_ref 0.0012345; L2 sup -1.90%, L1 res +2.40%, L3 res +5.31%; E9 -1.90%, E7 -1.17%, E3 +5.31%
const view = readFileSync('packages/snapshot/test/golden/plan.txt', 'utf8');
const lvl = (id: string, kind: string, price: string) => ({ id, kind, price: D(price), distPct: 0, distAtr: 0, tf: '1h', touches: 1 }) as unknown as Level;
const ev = (id: string, kind: string, price: string) => ({ id, instrument: 'v1:XYZUSDT', tf: '1h', kind, drawnAt: 0, finalAt: 0, price: D(price) }) as unknown as StructureEvent;
const snapshot = {
  instrument: 'v1:XYZUSDT', pxRef: D('0.0012345'), tickSize: D('0.0000001'),
  levels: { items: [lvl('L2', 'sup', '0.0012110'), lvl('L1', 'res', '0.0012641'), lvl('L3', 'res', '0.0013001')] },
  structure: { recent: [ev('E9', 'sweep_low', '0.0012110'), ev('E7', 'bos_up', '0.0012201'), ev('E3', 'choch_down', '0.0013001')] },
} as unknown as Snapshot;
const input = { id: `aud_smoke_${now}`, symbol: 'v1:XYZUSDT', snapshot, view };

const map = loadModelMap(cfg, trading, now);
const worst = (feature: 'audit_argue' | 'audit_judge', chars: number) => {
  const f = map.features[feature]!;
  const { provider, model } = splitModelRef(f.primary);
  return worstCaseCost(chars, f.maxOutputTokens, trading.llmPrice(provider, model, now)!);
};
const arg = argueSpec('bull').prompt(input);
const argChars = arg.system.length + String(arg.messages[0]!.content).length;
const judgeChars = judgeSpec.prompt({ ...input, bull: {} as never, bear: {} as never }).system.length + view.length + 1500;
console.log(`worst case: 2 x $${worst('audit_argue', argChars).toFixed(5)} + $${worst('audit_judge', judgeChars).toFixed(5)} (one retry each at most doubles it)`);

const t0 = Date.now();
const r = await runAudit({ llm, repo: new AuditRepo(trading.db), input, hash: 'smoke', now });
console.log(r.row.status, `${Date.now() - t0}ms`);
console.log(r.html);
console.log(trading.db.prepare('SELECT feature, model, outcome, input_tokens, output_tokens, reasoning_tokens, cost_usd, latency_ms FROM llm_calls ORDER BY rowid').all());
