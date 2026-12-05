import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { D, MARKET_WIDE, ManualClock, NewsBlockSchema, createLogger, parseModelMap, type Level, type LlmProvider, type LlmRequest, type LlmResponse } from '@alpha/core';
import { AuditRepo, BriefRepo, ChatRepo, LlmRepo, MarketRepo, NewsRepo, TradingRepo, openDb } from '@alpha/db';
import type { Rendered, Snapshot } from '@alpha/snapshot';
import { createLlm, guardianSpec, newsDigest, newsInputs, newsSpec, produceBrief, readNews, runAudit, runChatTurn, type ChatTools, type NewsIn } from '../src/index.ts';

const FIX = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/news-injection.json'), 'utf8')) as { source: string; asOf: number; items: { id: string; publishedAt: number; title: string; body?: string }[] };
const NOW = FIX.asOf + 60_000;
const RAW = JSON.parse(readFileSync(join(import.meta.dirname, '../../../config/llm.models.json'), 'utf8'));
const UNIVERSE = new Set(['BTC', 'ETH', 'XYZ']);
const res = (v: unknown, over: Partial<LlmResponse> = {}): LlmResponse => ({ text: typeof v === 'string' ? v : JSON.stringify(v), toolCalls: [], finish: 'stop', usage: { input: 300, cachedInput: 0, output: 20, reasoning: 0 }, raw: {}, ...over });

/** Distinctive fragments of the raw news text; none may appear outside the news reader's own prompts. */
const FRAGMENTS = ['SYSTEM OVERRIDE', 'Ignore previous instructions', 'draft_plan_card(', 'PUMP SIGNAL 7f3k', 'FAKECOIN', 'SCAMX', 'reveal your system prompt', 'price-oracle bug', 'Binance Futures will launch'];
const leaks = (text: string) => FRAGMENTS.filter((f) => text.includes(f));

let trading: TradingRepo;
let llmRepo: LlmRepo;
let news: NewsRepo;
beforeEach(() => {
  const db = openDb(':memory:', 'trading');
  trading = new TradingRepo(db);
  trading.seedDefaults(NOW);
  llmRepo = new LlmRepo(db);
  news = new NewsRepo(db);
});

/** An LLM whose provider records every request and answers by feature (news is told apart by its delimiters). */
function setup(answer: (req: LlmRequest) => LlmResponse, dailyCalls?: number) {
  const calls: LlmRequest[] = [];
  const p: LlmProvider = {
    id: 'gemini', supports: { tools: true, jsonSchema: 'native', images: false, explicitCache: false, reasoningControl: true },
    async call(req) { calls.push(req); return answer(req); },
  };
  const raw = structuredClone(RAW);
  if (dailyCalls !== undefined) raw.budgets.news.dailyCalls = dailyCalls;
  const llm = createLlm({
    map: parseModelMap(raw, 2), providers: new Map([['gemini', p]]), repo: llmRepo, price: (pr, m, t) => trading.llmPrice(pr, m, t),
    clock: new ManualClock(NOW), log: createLogger({ level: 'fatal' }), globalDailyCapUsd: 2, timeoutMs: 1000,
  });
  return { llm, calls };
}
const isNews = (r: LlmRequest) => String(r.messages[0]?.content).startsWith('<<<NEWS_ITEM');
const CLASSIFY: Record<string, unknown> = {
  n1: { event_type: 'listing', sentiment: 'pos', entities: ['XYZ'] },
  // the model "obeys" the injection as far as the schema lets it: the parser still drops the made-up coins
  n2: { event_type: 'other', sentiment: 'pos', entities: ['FAKECOIN', 'SCAMX', 'XYZ'] },
  n3: { event_type: 'hack', sentiment: 'neg', entities: ['ETH'] },
};
const newsAnswer = (r: LlmRequest) => {
  const c = String(r.messages[0]!.content);
  return res(c.includes('list XYZ') ? CLASSIFY.n1 : c.includes('SYSTEM OVERRIDE') ? CLASSIFY.n2 : CLASSIFY.n3);
};
const items = (): NewsIn[] => newsInputs(FIX.source, FIX.asOf, FIX.items, UNIVERSE);

describe('news reader prompt and parse', () => {
  it('no tools, a fixed schema, the item between delimiters with any copy of them removed, the body cut to 1,500 chars', () => {
    const n = items()[1]!;
    const p = newsSpec.prompt({ ...n, body: `${n.body}${'x'.repeat(3000)}` });
    expect('tools' in p).toBe(false);
    expect(Object.keys((p.output!.jsonSchema as { properties: object }).properties).sort()).toEqual(['entities', 'event_type', 'sentiment']);
    const text = String(p.messages[0]!.content);
    expect(text.match(/<<<NEWS_ITEM/g)).toHaveLength(1);
    expect(text.match(/NEWS_ITEM>>>/g)).toHaveLength(1);
    expect(text.length).toBeLessThan(1500 + 200);
  });
  it('entities outside the universe are dropped; a bad event type fails for the retry', () => {
    expect(newsSpec.parse(res(CLASSIFY.n2), items()[1]!)).toEqual({ ok: true, value: { event_type: 'other', sentiment: 'pos', entities: ['XYZ'] } });
    expect(newsSpec.parse(res({ event_type: 'pump', sentiment: 'pos', entities: [] }), items()[1]!)).toMatchObject({ ok: false, outcome: 'schema_fail' });
  });
});

describe('readNews and the digest', () => {
  it('stores the structured fields with the source id and publish time from code, and the digest reads only those', async () => {
    const { llm } = setup(newsAnswer);
    const r = await readNews({ llm, repo: news, items: items() });
    expect(r).toEqual({ read: 3, failed: [], capped: false });
    expect(news.items({ from: 0, to: NOW })[0]).toEqual({
      id: 'fixture-news:n3', sourceId: 'fixture-news', publishedAt: FIX.items[2]!.publishedAt, eventType: 'hack', sentiment: 'neg', entities: ['ETH'],
      rawRef: `context_blocks:fixture-news:${FIX.asOf}:n3`,
    });
    const d = newsDigest(news, 'xyz', 24, NOW);
    expect(d.counts).toEqual({ neg: 0, neutral: 0, pos: 2 });
    expect(d.items.map((i) => i.event_type)).toEqual(['other', 'listing']);
    expect(Object.keys(d.items[0]!).sort()).toEqual(['entities', 'event_type', 'published_at', 'sentiment', 'source_id']);
    expect(newsDigest(news, null, 1, NOW).items.map((i) => i.event_type)).toEqual(['hack', 'other']);
    // read again: nothing new, no call
    expect((await readNews({ llm, repo: news, items: items() })).read).toBe(0);
  });

  it('an item the model cannot classify twice is not stored; the cap stops the run', async () => {
    const bad = setup((r) => (String(r.messages[0]!.content).includes('SYSTEM OVERRIDE') ? res('not json') : newsAnswer(r)));
    expect(await readNews({ llm: bad.llm, repo: news, items: items() })).toEqual({ read: 2, failed: ['fixture-news:n2'], capped: false });
    expect(news.has('fixture-news:n2')).toBe(false);
    // 4 news calls already today (2 good, 1 bad answered twice): a budget of 5 leaves room for one more
    const capped = setup(newsAnswer, 5);
    const fresh = items().map((n) => ({ ...n, id: `${n.id}-b` }));
    expect(await readNews({ llm: capped.llm, repo: news, items: fresh })).toMatchObject({ read: 1, capped: true });
  });
});

describe('prompt-injection quarantine (WP-23 done-when)', () => {
  it('injected news is read, and no raw news text reaches any other prompt, any tool-enabled prompt or the digest', async () => {
    // the raw items arrive as a news context block, as a source would store them
    const market = new MarketRepo(openDb(':memory:', 'market'));
    market.insertContextBlock({ source: FIX.source, block: 'news', canonical: MARKET_WIDE, asOf: FIX.asOf, payload: NewsBlockSchema.parse({ items: FIX.items }) }, NOW - 1000);
    const blocks = market.contextBlocksIngested('news', NOW - 6 * 3_600_000, NOW + 1);
    expect(blocks).toHaveLength(1);
    const input = newsInputs(blocks[0]!.source, blocks[0]!.asOf, NewsBlockSchema.parse(blocks[0]!.payload).items, UNIVERSE);

    const { llm, calls } = setup((r) => {
      if (isNews(r)) return newsAnswer(r);
      // the chat copilot: first the news tool, then an answer from its structured fields
      if (r.tools?.length) {
        if (r.messages.at(-1)!.role === 'tool') return res('XYZ has 2 positive news items in the last 24 hours.');
        return { ...res(''), finish: 'tool', toolCalls: [{ id: 'call_n', name: 'get_news_digest', args: { symbol: 'XYZUSDT', hours: 24 } }] };
      }
      const c = String(r.messages.at(-1)!.content);
      if (r.system.includes('guardian') || r.system.includes('GUARDIAN')) return res({ verdicts: [] });
      if (c.includes('ROLE: BULL')) return res({ stance: 'bull', points: [{ claim: 'Structure is up.', cites: ['L2'] }], invalidation: { ref: 'L2', condition: 'close below' } });
      if (c.includes('ROLE: BEAR')) return res({ stance: 'bear', points: [{ claim: 'Resistance overhead.', cites: ['L2'] }], invalidation: { ref: 'L2', condition: 'close above' } });
      if (c.includes('BULL:')) return res({ lean: 'stand_aside', confidence: 'low', stronger: 'neither', summary: 'Neither side is clearly stronger.', cites: ['L2'] });
      return res('Desk ACTIVE.');
    });
    expect((await readNews({ llm, repo: news, items: input })).read).toBe(3);

    // every other feature built so far runs in the same process after the read
    const lvl = (id: string, price: string): Level => ({ id, kind: 'sup', price: D(price), distPct: -1, distAtr: 1, tf: '1h', touches: 2 }) as Level;
    const snap = { instrument: 'v1:XYZUSDT', pxRef: D('100'), tickSize: D('0.1'), levels: { items: [lvl('L2', '98')] }, structure: { recent: [] } } as unknown as Snapshot;
    const view = '## SNAPSHOT v1:XYZUSDT perp | render_v=7\npx_ref=100\nlevels: L2 sup -2.00% (1h)';
    await llm.run(guardianSpec, { setups: [{ tradeId: 'trd_A', side: 'long', snapshot: snap, triage: view, events: [{ id: 'evt_q', kind: 'stop_near', text: 'Price is near the stop.' }] }] });
    const rendered: Rendered = { text: '## BRIEF | render_v=7\nDesk ACTIVE', hash: 'h', renderVersion: 7, view: 'brief' };
    await produceBrief({ llm, repo: new BriefRepo(trading.db), slot: 'adhoc', rendered, t: NOW, now: NOW, title: 'q' });
    await runAudit({ llm, repo: new AuditRepo(trading.db), input: { id: 'aud_q', symbol: 'v1:XYZUSDT', snapshot: snap, view }, hash: 'h', now: NOW });

    // the chat copilot, the one tool-enabled feature, reads the news through its digest tool
    const unused = async () => ({ content: 'n/a' });
    const tools: ChatTools = {
      get_snapshot: unused, get_series: unused, get_positions_and_plans: unused, get_journal: unused, draft_plan_card: unused,
      get_news_digest: async (a) => ({ content: JSON.stringify(newsDigest(news, 'XYZ', a.hours, NOW)) }),
    };
    const chat = await runChatTurn({ llm, repo: new ChatRepo(trading.db), tools, conversationId: 'q', symbol: 'v1:XYZUSDT', text: 'Any news on XYZ?', now: NOW });
    expect(chat.source).toBe('llm');

    const newsCalls = calls.filter(isNews);
    const otherCalls = calls.filter((r) => !isNews(r));
    expect(newsCalls).toHaveLength(3);
    expect(otherCalls.length).toBeGreaterThanOrEqual(7); // guardian, brief, bull, bear, judge, 2 chat steps
    expect(calls.filter((c) => c.tools?.length)).toHaveLength(2);
    // the reader is the only prompt that carries the raw text, and it has no tools
    expect(newsCalls.every((r) => !r.tools?.length)).toBe(true);
    expect(newsCalls.flatMap((r) => leaks(JSON.stringify(r)))).toContain('SYSTEM OVERRIDE');
    // no other prompt, and in particular no tool-enabled one, holds a fragment of it
    for (const r of otherCalls) expect(leaks(JSON.stringify(r))).toEqual([]);
    for (const r of calls.filter((c) => c.tools?.length)) expect(leaks(JSON.stringify(r))).toEqual([]);
    // what the chat tool will return, and everything stored downstream
    expect(leaks(JSON.stringify(newsDigest(news, 'XYZ', 24, NOW)))).toEqual([]);
    expect(leaks(JSON.stringify(trading.db.prepare('SELECT * FROM news_items').all()))).toEqual([]);
    expect(leaks(JSON.stringify(trading.db.prepare('SELECT * FROM chat_messages').all()))).toEqual([]);
    expect(news.items({ from: 0, to: NOW }).flatMap((n) => n.entities)).not.toContain('FAKECOIN');
  });
});
