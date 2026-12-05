// Spike S13 (WP-25): thought signatures across a multi-turn tool chat on the configured backend. Seven turns on fixture
// tools (the golden plan view, fixed positions, series, news and a fixed card), so turn 7 also compacts turn 1.
// In-memory DB. The worst case is printed before any call:
//   GEMINI_BACKEND=vertex pnpm exec tsx apps/server/scripts/chat-s13.ts [--dry]
import { existsSync, readFileSync } from 'node:fs';
import { createLogger, loadConfig, splitModelRef, systemClock } from '@alpha/core';
import { ChatRepo, TradingRepo, openDb } from '@alpha/db';
import { CHAT_MAX_STEPS, runChatTurn, worstCaseCost, type ChatTools } from '@alpha/llm';
import { buildLlm, loadModelMap } from '../src/llm.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig({ ...process.env, NOTIFIERS: '' });
const trading = new TradingRepo(openDb(':memory:', 'trading'));
const now = systemClock.now();
trading.seedDefaults(now);
const plan = readFileSync('packages/snapshot/test/golden/plan.txt', 'utf8');
const series = (bars: number) => [
  'XYZUSDT 1h, anchor = last close 0.0012345; prices in % from the anchor',
  'open_time,close',
  ...Array.from({ length: bars }, (_, k) => `2026-12-03 ${String(k % 24).padStart(2, '0')}:00,${(-0.1 * (bars - 1 - k)).toFixed(2)}`),
].join('\n');
const tools: ChatTools = {
  get_snapshot: async () => ({ content: plan }),
  get_series: async ({ bars }) => ({ content: series(bars) }),
  get_positions_and_plans: async () => ({ content: 'Open trades: 1 · heat 1.8% · loss today 0.00 R · this week 0.00 R\nXYZUSDT LONG 81000 @ 0.0012209 · now 0.0012345 (+0.60 R) · stop 0.001211 (0.60 R away)\n\nPending cards: 0' }),
  get_journal: async () => ({ content: 'closed,symbol,side,net_r,exit,followed_plan,family\n2026-11-30 14:00,XYZUSDT,long,-1.04,stop,yes,trend@1.0.0\n2026-11-21 09:00,XYZUSDT,long,2.31,target,yes,trend@1.0.0' }),
  get_news_digest: async () => ({ content: '{"symbol":"XYZ","hours":24,"counts":{"neg":0,"neutral":0,"pos":1},"items":[{"published_at":"2026-12-03T07:00:00.000Z","event_type":"listing","sentiment":"pos","entities":["XYZ"],"source_id":"fixture-news"}]}' }),
  draft_plan_card: async () => ({
    content: 'card pln_fixture: rejected by the risk engine: POSITION_OPEN\nlong XYZUSDT entry 0.0012345 (market) stop 0.001211 targets 0.0012641\nsize n/a risk n/a% = n/a leverage n/a x expected cost n/a R',
    html: '<b>LONG XYZUSDT</b> · chat · paper\n<b>Rejected:</b> POSITION_OPEN',
  }),
};
const QUESTIONS = [
  'How does XYZUSDT look on the plan view?',
  'Show me the last 10 hourly closes of XYZUSDT.',
  'Do I have open positions or pending cards?',
  'Any news on XYZ in the last 24 hours?',
  'How did my last trades on XYZ go?',
  'Draft a long card on XYZUSDT: stop at L2, target L1, thesis "range reclaim after the sweep", invalidation "1h close below L2".',
  'Summarise in two lines what we covered.',
];

const map = loadModelMap(cfg, trading, now);
const f = map.features.chat!;
const { provider, model } = splitModelRef(f.primary);
const price = trading.llmPrice(provider, model, now)!;
// worst case: every step at the full output cap with a 30k-character prompt, CHAT_MAX_STEPS steps a turn, plus compaction
const worst = worstCaseCost(30_000, f.maxOutputTokens, price).toNumber() * (CHAT_MAX_STEPS * QUESTIONS.length + 1);
console.log(`price ${JSON.stringify(price)}; worst case ${QUESTIONS.length} turns x ${CHAT_MAX_STEPS} steps + compaction on ${model}: $${worst.toFixed(3)}`);
if (process.argv.includes('--dry')) process.exit(0);

const llm = buildLlm(cfg, { trading, clock: systemClock, log: createLogger({ level: 'warn', name: 's13' }) });
const repo = new ChatRepo(trading.db);
// a hard stop for a smoke run: no turn starts unless the spend so far plus a worst-case turn stays under $0.10
const STOP_USD = 0.1;
const turnWorst = worstCaseCost(30_000, f.maxOutputTokens, price).toNumber() * CHAT_MAX_STEPS;
const spent = () => (trading.db.prepare('SELECT COALESCE(SUM(cost_usd), 0) s FROM llm_calls').get() as { s: number }).s;
for (const [k, q] of QUESTIONS.entries()) {
  if (spent() + turnWorst > STOP_USD) {
    console.log(`stopped before turn ${k + 1}: $${spent().toFixed(4)} spent + $${turnWorst.toFixed(4)} worst case > $${STOP_USD}`);
    break;
  }
  const t0 = Date.now();
  const r = await runChatTurn({
    llm, repo, tools, conversationId: 's13', symbol: 'v1:XYZUSDT', text: q, now: systemClock.now(),
    onEvent: (e) => { if (e.type === 'tool') console.log(`  tool ${e.name} ${JSON.stringify(e.args)}`); },
  });
  console.log(`turn ${k + 1} [${r.source}] ${Date.now() - t0}ms $${r.costUsd.toFixed(5)} cards=${r.cards.length}\n  ${r.text.replace(/\n/g, '\n  ')}`);
}
const rows = trading.db.prepare('SELECT idempotency_key, model, outcome, input_tokens, cached_input_tokens, output_tokens, reasoning_tokens, cost_usd FROM llm_calls ORDER BY rowid').all() as Array<Record<string, unknown>>;
console.table(rows.map((r) => ({ ...r, idempotency_key: String(r.idempotency_key).replace(/^chat:[^:]+:msg_\w{20}/, 'chat:…') })));
const sigs = trading.db.prepare("SELECT count(*) n, sum(provider_state_json IS NOT NULL) with_state FROM chat_messages WHERE tool_name = 'tool_calls'").get();
console.log('tool-call steps with provider state:', sigs);
console.log('notes:', repo.notes('v1:XYZUSDT'), '| compacted rows:', trading.db.prepare('SELECT count(*) n FROM chat_messages WHERE compacted=1').get());
console.log('total $', rows.reduce((a, r) => a + Number(r.cost_usd), 0).toFixed(5));
