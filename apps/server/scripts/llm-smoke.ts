// The guardian annotation (WP-24) through the whole LLM pipeline on the configured backend, on the golden triage view,
// then the same picture again to show the memo hit. In-memory DB, one small call (about $0.0005):
//   GEMINI_BACKEND=vertex pnpm exec tsx apps/server/scripts/llm-smoke.ts   (the server itself runs with the LLM off unless .env sets a backend)
import { existsSync, readFileSync } from 'node:fs';
import { D, createLogger, loadConfig, systemClock, type Level, type StructureEvent } from '@alpha/core';
import { TradingRepo, openDb } from '@alpha/db';
import { guardianSpec, type GuardianBatch } from '@alpha/llm';
import type { Snapshot } from '@alpha/snapshot';
import { buildLlm } from '../src/llm.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig({ ...process.env, NOTIFIERS: '' });
const trading = new TradingRepo(openDb(':memory:', 'trading'));
trading.seedDefaults(systemClock.now());
const llm = buildLlm(cfg, { trading, clock: systemClock, log: createLogger({ level: 'warn', name: 'llm-smoke' }) });

// the golden triage view: px_ref 0.0012345, L1 res +2.40%, L2 sup -1.90% (the stop and invalidation), E9 and E7
const triage = readFileSync('packages/snapshot/test/golden/triage.txt', 'utf8');
const lvl = (id: string, kind: string, price: string) => ({ id, kind, price: D(price), distPct: 0, distAtr: 0, tf: '1h', touches: 1 }) as unknown as Level;
const ev = (id: string, kind: string, price: string) => ({ id, instrument: 'v1:XYZUSDT', tf: '1h', kind, drawnAt: 0, finalAt: 0, price: D(price) }) as unknown as StructureEvent;
const snapshot = {
  instrument: 'v1:XYZUSDT', pxRef: D('0.0012345'), tickSize: D('0.0000001'),
  levels: { items: [lvl('L1', 'res', '0.0012641'), lvl('L2', 'sup', '0.0012110')] },
  structure: { recent: [ev('E9', 'sweep_low', '0.0012110'), ev('E7', 'bos_up', '0.0012201')] },
} as unknown as Snapshot;
const batch = (eventRow: string): GuardianBatch => ({
  setups: [{
    tradeId: 'P-0412', side: 'long', snapshot, triage, invalidationLevelId: 'L2', stopPrice: D('0.0012110'),
    events: [{ id: eventRow, kind: 'invalidation_near', text: 'Warning: 15m structure swept a low and closed back above at 0.0012110 [E9].', structureId: 'E9', price: D('0.0012110') }],
  }],
});

for (const [i, row] of [[1, `evt_smoke_${Date.now()}_a`], [2, `evt_smoke_${Date.now()}_b`]] as const) {
  const t0 = Date.now();
  const r = await llm.run(guardianSpec, batch(row));
  console.log(`run ${i}`, r.source, r.reason ?? '', `${Date.now() - t0}ms`, `$${r.costUsd.toFixed(6)}`, JSON.stringify(r.value));
}
console.log(trading.db.prepare('SELECT model, outcome, memo_hit, input_tokens, output_tokens, reasoning_tokens, cost_usd, latency_ms FROM llm_calls').all());
