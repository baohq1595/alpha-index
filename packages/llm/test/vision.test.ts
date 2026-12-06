import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { D, ManualClock, createLogger, parseModelMap, type Level, type LlmProvider, type LlmRequest, type LlmResponse } from '@alpha/core';
import { LlmRepo, TradingRepo, openDb } from '@alpha/db';
import type { Rendered, Snapshot } from '@alpha/snapshot';
import { checkChart, createLlm, readChart, visionSpec, type ChartReading, type VisionIn } from '../src/index.ts';

const RAW = JSON.parse(readFileSync(join(import.meta.dirname, '../../../config/llm.models.json'), 'utf8'));
const NOW = Date.UTC(2026, 11, 6, 9);
const lvl = (id: string, kind: Level['kind'], price: string, tf = '4h'): Level => ({ id, kind, price: D(price), distPct: 0, distAtr: 0, tf, touches: 1 });
const LEVELS = [lvl('L1111111111', 'res', '102000'), lvl('L2222222222', 'sup', '98000', '1h'), lvl('L3333333333', 'pdh', '100800', '1d')];
const snap = (atr1h: number | null = 0.6) => ({
  instrument: 'binance-usdm:BTCUSDT', canonical: 'BTC', pxRef: D('100000'), t: NOW,
  levels: { items: LEVELS }, structure: { recent: [] },
  mtf: { rows: [{ tf: '1h', atrPct: atr1h }, { tf: '4h', atrPct: 1.4 }] },
}) as unknown as Snapshot;
const VIEW: Rendered = { text: '## SNAPSHOT binance-usdm:BTCUSDT perp | render_v=8\npx_ref=100000\nlevels: L111111 res +2.00% (4h) | L222222 sup -2.00% (1h)', hash: 'vh1', renderVersion: 8, view: 'plan' };
const IMG = { mime: 'image/png' as const, data: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) };
const input = (over: Partial<VisionIn> = {}): VisionIn => ({ id: 'up_1', snapshot: snap(), view: VIEW, image: IMG, ...over });
const reading = (over: Partial<ChartReading> = {}): ChartReading => ({
  symbol_seen: 'BTCUSDT', timeframe_seen: '4h', last_price: '100050',
  lines: [
    { price: '102100', what: 'resistance', ref: 'L111111', note: 'upper line' },
    { price: '98050', what: 'support', ref: null, note: 'lower line' },
    { price: '95000', what: 'stop', ref: null, note: 'red line' },
  ],
  notes: 'Price sits between the two lines.', ...over,
});
const res = (v: unknown, over: Partial<LlmResponse> = {}): LlmResponse => ({ text: typeof v === 'string' ? v : JSON.stringify(v), toolCalls: [], finish: 'stop', usage: { input: 1500, cachedInput: 0, output: 200, reasoning: 0 }, raw: {}, ...over });

let trading: TradingRepo;
let llmRepo: LlmRepo;
beforeEach(() => {
  const db = openDb(':memory:', 'trading');
  trading = new TradingRepo(db);
  trading.seedDefaults(NOW);
  llmRepo = new LlmRepo(db);
});
function setup(answers: LlmResponse[], o: { providers?: boolean; dailyCalls?: number } = {}) {
  const calls: LlmRequest[] = [];
  const p: LlmProvider = {
    id: 'gemini', supports: { tools: false, jsonSchema: 'native', images: true, explicitCache: false, reasoningControl: true },
    async call(req) { calls.push(req); return answers.shift()!; },
  };
  const raw = structuredClone(RAW);
  if (o.dailyCalls !== undefined) raw.budgets.charts.dailyCalls = o.dailyCalls;
  const llm = createLlm({
    map: parseModelMap(raw, 2), providers: o.providers === false ? new Map() : new Map([['gemini', p]]), repo: llmRepo,
    price: (pr, m, t) => trading.llmPrice(pr, m, t), clock: new ManualClock(NOW), log: createLogger({ level: 'fatal' }), globalDailyCapUsd: 2, timeoutMs: 1000,
  });
  return { llm, calls };
}

describe('checkChart (WP-36)', () => {
  it('a price within tolerance of a level matches it; one with no level near is flagged; tolerance is max(0.3%, 0.25 x 1h ATR%)', () => {
    const c = checkChart(reading(), snap());
    expect(c.tolerancePct).toBe(0.3);
    expect(c.lines.map((l) => [l.price, l.status, l.nearest?.ref])).toEqual([
      ['102100', 'match', 'L111111'], ['98050', 'match', 'L222222'], ['95000', 'no_level', 'L222222'],
    ]);
    expect(c.lines[0]!.nearest).toMatchObject({ id: 'L1111111111', kind: 'res', price: '102000', diffPct: 0.1 });
    expect(c.lines[2]!.nearest!.diffPct).toBe(-3.06);
    expect(c.lastPrice).toEqual({ price: '100050', pxRef: '100000', diffPct: 0.05, ok: true });
    expect(c.flagged).toBe(1);
    expect(checkChart(reading(), snap(4)).tolerancePct).toBe(1);
  });
  it('a named ref that is not within tolerance is flagged even when another level matches', () => {
    const c = checkChart(reading({ lines: [{ price: '100700', what: 'resistance', ref: 'L111111', note: '' }] }), snap());
    expect(c.lines[0]).toMatchObject({ status: 'wrong_ref', citedRef: 'L111111', nearest: { ref: 'L333333' } });
    expect(c.flagged).toBe(1);
    // an unknown ref is wrong too
    expect(checkChart(reading({ lines: [{ price: '102000', what: 'other', ref: 'Labcdef', note: '' }] }), snap()).lines[0]!.status).toBe('wrong_ref');
  });
  it('a far last price and another symbol are flagged', () => {
    const c = checkChart(reading({ lines: [], last_price: '91000', symbol_seen: 'ETH/USDT' }), snap());
    expect(c.lastPrice).toMatchObject({ diffPct: -9, ok: false });
    expect(c.otherSymbol).toBe('ETH/USDT');
    expect(c.flagged).toBe(2);
    expect(checkChart(reading({ lines: [], last_price: null, symbol_seen: null }), snap()).flagged).toBe(0);
  });
});

describe('readChart', () => {
  it('sends the plan view and the image at high resolution, asks for the schema, reports every flag with code-rendered level prices', async () => {
    const { llm, calls } = setup([res(reading())]);
    const r = await readChart({ llm, input: input() });
    expect(calls).toHaveLength(1);
    const m = calls[0]!.messages[0]!;
    expect(m.role === 'user' && m.image).toEqual(IMG);
    expect(String(m.content)).toContain(VIEW.text);
    expect(calls[0]).toMatchObject({ mediaResolution: 'high', reasoning: 'minimal', model: 'gemini-3.5-flash-lite' });
    expect(calls[0]!.output).toBeDefined();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.text).toContain('resistance 102100: matches L111111 res 4h 102000 (+0.10%)');
    expect(r.text).toContain('FLAG stop 95000: no desk level within 0.3%; nearest is L222222 sup 1h 98000 (-3.06%)');
    expect(r.text).toContain('1 flagged.');
  });
  it('a bad answer is retried once; two bad answers decline with the template; no provider declines without a call', async () => {
    const bad = res({ ...reading(), lines: [{ price: '1,000', what: 'support', ref: null, note: '' }] });
    const a = setup([bad, res(reading())]);
    expect((await readChart({ llm: a.llm, input: input() })).ok).toBe(true);
    expect(a.calls).toHaveLength(2);
    const b = setup([bad, bad]);
    // another image, so the memo from the first read does not answer it
    const img2 = { mime: 'image/png' as const, data: new Uint8Array([9, 9, 9]) };
    expect(await readChart({ llm: b.llm, input: input({ id: 'up_2', image: img2 }) })).toEqual({ ok: false, reason: 'failed', text: 'Image declined: the model could not read it.' });
    const c = setup([], { providers: false });
    expect(await readChart({ llm: c.llm, input: input({ id: 'up_3' }) })).toMatchObject({ ok: false, reason: 'disabled' });
    expect(c.calls).toHaveLength(0);
  });
  it('the same image on the same view is a memo hit (no second call); the charts budget caps the feature', async () => {
    const { llm, calls } = setup([res(reading())]);
    await readChart({ llm, input: input() });
    expect(await readChart({ llm, input: input({ id: 'up_9' }) })).toMatchObject({ ok: true, source: 'memo' });
    expect(calls).toHaveLength(1);
    // the charts budget allows 1 call a day here, and the first read used it
    const capped = setup([res(reading())], { dailyCalls: 1 });
    const img2 = { mime: 'image/png' as const, data: new Uint8Array([9, 9, 9]) };
    expect(await readChart({ llm: capped.llm, input: input({ id: 'up_4', image: img2 }) })).toMatchObject({ ok: false, reason: 'cap', text: expect.stringContaining('limit is reached') });
  });
  it('the key carries the view hash and render version', () => {
    expect(visionSpec.key(input())).toMatchObject({ eventId: 'up_1', renderVersion: 8, snapshotHash: 'vh1', symbol: 'binance-usdm:BTCUSDT' });
  });
});
