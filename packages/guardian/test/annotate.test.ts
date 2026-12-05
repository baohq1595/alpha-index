import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { D, ManualClock, createLogger, parseModelMap, type InstrumentId, type LlmProvider, type LlmRequest, type OutboundMessage, type StructureEvent } from '@alpha/core';
import { GuardianRepo, LlmRepo, MarketRepo, openDb } from '@alpha/db';
import { BrokerStore, PaperExecution, TradeBroker } from '@alpha/broker';
import { createLlm } from '@alpha/llm';
import type { Snapshot } from '@alpha/snapshot';
import { book, capabilities, FakeVenueData, instrument, T0, tradingRepo, VENUE } from '../../broker/test/helpers.ts';
import { Guardian, GuardianAnnotator, type TickResult } from '../src/index.ts';

const H = 3_600_000;
const AV = '1.0.0';
const SYMS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
const insts = SYMS.map((sym) => ({ ...instrument({ id: `v1:${sym}`, venueSymbol: sym, canonical: sym.replace('USDT', ''), base: sym.replace('USDT', '') }), onboardAt: T0 - 400 * 24 * H }));
const MAP = parseModelMap(JSON.parse(readFileSync(join(import.meta.dirname, '../../../config/llm.models.json'), 'utf8')), 2);

/** A provider that gives a note for every SETUP it is shown, citing its event and quoting its price. */
function provider(over?: (tradeIds: string[]) => string) {
  const calls: LlmRequest[] = [];
  const p: LlmProvider = {
    id: 'gemini',
    supports: { tools: false, jsonSchema: 'native', images: false, explicitCache: false, reasoningControl: true },
    async call(req) {
      calls.push(req);
      const blocks = String(req.messages[0]!.content).split('### SETUP ').slice(1);
      const setups = blocks.map((b) => ({ tradeId: /tradeId=(\S+)/.exec(b)![1]!, ev: /\b(E\d)\b/.exec(b)![1]! }));
      const ids = setups.map((x) => x.tradeId);
      const text = over?.(ids) ?? JSON.stringify({ notes: setups.map(({ tradeId, ev }) => ({ tradeId, cites: [ev], reason: `The 1h broke down at 98.5 (${ev}); the trade is weaker.` })) });
      return { text, toolCalls: [], finish: 'stop', usage: { input: 2000, cachedInput: 0, output: 120, reasoning: 0 }, raw: {} };
    },
  };
  return { p, calls };
}

async function setup(answer?: (tradeIds: string[]) => string) {
  const clock = new ManualClock(T0);
  const trading = tradingRepo();
  trading.seedDefaults(T0);
  const market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue(VENUE, 'test', {}, 0);
  market.upsertInstruments(insts, 0);
  market.putAnalysisVersion(AV, {}, {}, 0);
  const data = new FakeVenueData(insts);
  for (const i of insts) data.set(book(i.id as InstrumentId, [['99.9', '5'], ['99.8', '5']], [['100.1', '5'], ['100.2', '5']]));
  const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: insts, fees: trading, clock, books: data });
  const store = new BrokerStore(trading.db);
  const broker = new TradeBroker({ mode: 'paper', execution: paper, store, clock, instruments: insts, sleep: async (ms) => clock.advance(ms) });
  const trades: string[] = [];
  for (const sym of SYMS) {
    trades.push(await broker.openTrade({
      symbol: sym, venue: VENUE, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
      qty: D('0.1'), riskAmount: D('0.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2,
    }));
  }
  const sent: OutboundMessage[] = [];
  const events = new GuardianRepo(trading.db);
  const g = new Guardian({
    market, trading, events, store, broker, families: [], clock, analysisVersion: AV,
    mark: () => ({ price: D('99'), ts: clock.now() }), staleFeeds: () => [], notify: async (m) => void sent.push(m),
  });
  const { p, calls } = provider(answer);
  const llm = createLlm({
    map: MAP, providers: new Map([['gemini', p]]), repo: new LlmRepo(trading.db), price: (pr, m, t) => trading.llmPrice(pr, m, t),
    clock, log: createLogger({ level: 'fatal' }), globalDailyCapUsd: 2, timeoutMs: 1000,
  });
  // the view a trade is annotated from: a snapshot per instrument that knows its event En, and its triage text
  const evs: StructureEvent[] = insts.map((i, k) => ({ id: `E${k + 1}`, instrument: i.id as InstrumentId, tf: '1h', kind: 'bos_down', drawnAt: T0 + H, finalAt: T0 + H, price: D('98.5') }));
  const view = (tr: { symbol: string }) => {
    const k = SYMS.indexOf(tr.symbol);
    const position = { id: 'p', side: 'long', entry: D('100'), stopLevelId: 'atr', targetLevelIds: [] };
    const snap = { instrument: insts[k]!.id, pxRef: D('99'), tickSize: D('0.1'), levels: { items: [] }, structure: { recent: [evs[k]!] }, position } as unknown as Snapshot;
    const triage = `## SNAPSHOT v1:${tr.symbol} perp | render_v=7 | as_of=2026-12-01T02:00:00Z | age_s=3\npx_ref=99\nstructure: E${k + 1} bos_down 1h -0.51% (1 bar ago)`;
    return { snapshot: snap, triage, stopPrice: D('95'), initialStop: D('95') };
  };
  const annotator = new GuardianAnnotator({ llm, events, store, view, notify: async (m) => void sent.push(m) });
  return { clock, market, g, annotator, events, sent, calls, trades, evs, trading };
}

describe('GuardianAnnotator (WP-24)', () => {
  it('a tick with 3 fired setups makes one call; verdicts are stored and the reply threads under the alert', async () => {
    const s = await setup();
    s.clock.advance(2 * H);
    s.market.appendEvents(s.evs, AV);
    const tick = await s.g.tick();
    expect(tick.fired).toHaveLength(3);
    expect(tick.sent).toHaveLength(3); // one alert per symbol, all sent before the LLM is asked
    const alerts = [...s.sent];

    const r = await s.annotator.annotate(tick);
    expect(r).toEqual({ setups: 3, source: 'llm', verdicts: 3, replies: 3 });
    expect(s.calls).toHaveLength(1);
    expect(String(s.calls[0]!.messages[0]!.content).match(/### SETUP/g)).toHaveLength(3);
    const replies = s.sent.slice(3);
    expect(replies.map((m) => m.replyTo)).toEqual(alerts.map((a) => a.key));
    // the verdict is the rule's, not the model's: a 1h break against a long is an invalidation hit
    expect(tick.fired.map((f) => f.kind)).toContain('invalidation_hit');
    for (const m of replies) expect(m.html).toMatch(/<b>INVALIDATED<\/b>/);
    expect(replies[0]!.html).toContain('E1 98.5'); // the price is rendered by code from the cited ref
    // the R facts are code: entry 100, first stop 95 (1 R = 5), mark 99
    expect(replies[0]!.html).toContain('<code>-0.20 R open · stop 0.80 R away · -1.00 R locked</code>');
    expect(String(s.calls[0]!.messages[0]!.content)).toContain('verdict=INVALIDATED');
    for (const f of tick.fired) expect(s.events.verdictOf(f.id)).toMatchObject({ verdict: 'INVALIDATED' });
  });

  it('the same picture again is a memo hit: no call, same verdicts', async () => {
    const s = await setup();
    s.clock.advance(2 * H);
    s.market.appendEvents(s.evs, AV);
    const first = await s.g.tick();
    await s.annotator.annotate(first);
    // the same events fire again on new guardian_events rows (a new tick with the same view, later)
    s.clock.advance(5 * 60_000);
    const again: TickResult = {
      ...first,
      fired: first.fired.map((f) => ({ ...f, id: s.events.insert(f.tradeId, f.kind, `${f.key}:again`, f.detail, s.clock.now()) })),
      sent: [],
    };
    const r = await s.annotator.annotate(again);
    expect(r.source).toBe('memo');
    expect(s.calls).toHaveLength(1);
    for (const f of again.fired) expect(s.events.verdictOf(f.id)).toMatchObject({ verdict: 'INVALIDATED' });
  });

  it('a held alert gets its verdict stored but no reply', async () => {
    const s = await setup();
    s.clock.advance(2 * H);
    s.market.appendEvents(s.evs, AV);
    const tick = await s.g.tick();
    const r = await s.annotator.annotate({ ...tick, sent: [] });
    expect(r.replies).toBe(0);
    expect(s.sent).toHaveLength(3);
    expect(s.events.verdictOf(tick.fired[0]!.id)).toBeDefined();
  });

  it('an answer that breaks the rules twice leaves the rule alert alone; the rule verdict is still stored', async () => {
    const s = await setup((ids) => JSON.stringify({ notes: ids.map((tradeId) => ({ tradeId, cites: ['E1'], reason: 'Add to the position size here.' })) }));
    s.clock.advance(2 * H);
    s.market.appendEvents(s.evs, AV);
    const tick = await s.g.tick();
    const r = await s.annotator.annotate(tick);
    expect(r).toMatchObject({ source: 'template', replies: 0 });
    expect(s.calls).toHaveLength(2); // one retry with the rule named
    expect(String(s.calls[1]!.messages.at(-1)!.content)).toMatch(/never mention position size/);
    expect(s.sent).toHaveLength(3);
    expect(s.events.verdictOf(tick.fired[0]!.id)).toMatchObject({ verdict: 'INVALIDATED', llmCallId: null });
  });
});
