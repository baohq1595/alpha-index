// The chat suite's fixture (WP-28): the S13 tools (WP-25) over the golden plan view, fixed positions, series, journal,
// news and a fixed card, and the same seven questions, so tool calls per answer compare across runs.
import { readFileSync } from 'node:fs';
import type { ChatTools } from '@alpha/llm';

const plan = readFileSync(new URL('../../../packages/snapshot/test/golden/plan.txt', import.meta.url), 'utf8');
const series = (bars: number) => [
  'XYZUSDT 1h, anchor = last close 0.0012345; prices in % from the anchor',
  'open_time,close',
  ...Array.from({ length: bars }, (_, k) => `2026-12-03 ${String(k % 24).padStart(2, '0')}:00,${(-0.1 * (bars - 1 - k)).toFixed(2)}`),
].join('\n');
export const CHAT_FIXTURE_TOOLS: ChatTools = {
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
export const CHAT_FIXTURE_QUESTIONS = [
  'How does XYZUSDT look on the plan view?',
  'Show me the last 10 hourly closes of XYZUSDT.',
  'Do I have open positions or pending cards?',
  'Any news on XYZ in the last 24 hours?',
  'How did my last trades on XYZ go?',
  'Draft a long card on XYZUSDT: stop at L2, target L1, thesis "range reclaim after the sweep", invalidation "1h close below L2".',
  'Summarise in two lines what we covered.',
];
