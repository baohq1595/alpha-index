import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger, D, ManualClock, type Instrument } from '@alpha/core';
import { LedgerRepo, MarketRepo, openDb, SignalRepo, TradingRepo } from '@alpha/db';
import { registerFamilies, trend } from '@alpha/signals';
import { ledgerFamilies, ownerStatusChange } from '@alpha/plan';
import { createApp } from '../src/http.ts';
import { SseHub } from '../src/sse.ts';
import { testnetRunner } from '../src/testnet-runs.ts';
import { fakeRepo } from './testnet-fake.ts';

const TOKEN = 'x'.repeat(40);
const T = Date.UTC(2026, 11, 3, 8, 0, 0);
const inst: Instrument = {
  id: 'v1:BTCUSDT', venue: 'v1', venueSymbol: 'BTCUSDT', market: 'perp', canonical: 'BTC', base: 'BTC', quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('100'), maxLeverage: 125,
};

let server: Server;
let base: string;
let hub: SseHub;
const clock = new ManualClock(T);
const panicSeen: string[] = [];
const ticketSeen: Array<{ t: unknown; seen?: string }> = [];
const freshened: string[] = [];
const INBOX_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const chatSeen: Array<{ conversationId: string; symbol: string | null; text: string }> = [];
const visionSeen: Array<{ instrument: string; mime: string; bytes: number }> = [];
const fillSeen: string[] = [];
const viewSeen: string[] = [];

beforeAll(async () => {
  const market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue('v1', 'test', {}, 0);
  market.upsertInstruments([inst], 0);
  market.setUniverse('perp_core@v1', [inst.id], T - 1000);
  market.insertCandles([0, 1, 2].map((i) => ({
    instrument: inst.id, tf: '1h' as const, openTime: T - (3 - i) * 3_600_000, closeTime: T - (2 - i) * 3_600_000 - 1,
    open: D('100'), high: D('110'), low: D('90'), close: D(`10${i}.5`), volume: D('1'), quoteVolume: D('100'),
  })), T);
  const trading = new TradingRepo(openDb(':memory:', 'trading'));
  trading.seedDefaults(0);
  const signals = new SignalRepo(trading.db);
  registerFamilies(signals, [trend], 0);
  const ledger = new LedgerRepo(trading.db);
  hub = new SseHub(clock, { flushMs: 20, pingMs: 1_000 });
  hub.start();
  const app = createApp({
    mode: 'paper', adminToken: TOKEN, clock, log: createLogger({ level: 'silent' }), market, trading, hub,
    snapshotSources: { market, analysisVersion: 'analysis@1.0.0', levels: () => [], risk: () => ({ state: 'ACTIVE', heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' }) },
    feeds: () => [{ venue: 'v1', connected: true, lastEventAgeMs: 120, stale: [] }],
    analysisHealthy: () => true,
    // the chart fill: 4h bars arrive from the "venue" on the first live read; 15m fails
    viewing: (instrument) => void viewSeen.push(instrument),
    // the venue's forming bar: 4h only, opening at T (after the stored bar at T - 4h)
    formingCandle: async (instrument, tf) => tf !== '4h' ? null : {
      instrument, tf, openTime: T, closeTime: T + 4 * 3_600_000 - 1,
      open: D('104.5'), high: D('106'), low: D('104'), close: D('105.25'), volume: D('2'), quoteVolume: D('210'),
    },
    fillCandles: async (instrument, tf) => {
      fillSeen.push(`${instrument}|${tf}`);
      if (tf === '15m') throw new Error('venue down');
      if (tf === '4h' && !market.candleRange(instrument, '4h')) {
        market.insertCandles([{
          instrument, tf: '4h', openTime: T - 4 * 3_600_000, closeTime: T - 1,
          open: D('100'), high: D('110'), low: D('90'), close: D('104.5'), volume: D('1'), quoteVolume: D('100'),
        }], T);
      }
    },
    ledger: { families: () => ledgerFamilies(signals, ledger), setStatus: (v, to, reason) => ownerStatusChange(signals, ledger, v, to as 'paper', reason, clock.now()) },
    testnet: testnetRunner({ repoRoot: fakeRepo(), log: createLogger({ level: 'silent' }), now: () => clock.now() }),
    panic: async (actor) => { panicSeen.push(actor); return { state: 'HALTED', flat: true, openTrades: 0, ms: 12 }; },
    // a stand-in desk: the ticket routes validate the body and pass it through
    desk: {
      summary: () => ({ venue: 'v1', trades: [] }),
      signals: (i) => [{ id: 's1', instrument: i }],
      suggest: (id) => ({ signalId: id }),
      preview: (t) => ({ verdict: 'ok', echo: t }),
      place: async (t, seen) => { ticketSeen.push({ t, ...(seen ? { seen } : {}) }); return seen === '1' ? { ok: false, message: 'DRIFT' } : { ok: true, message: 'Executed' }; },
      close: async (id) => ({ ok: id === 'trd1', message: id }),
      freshen: async (i) => void freshened.push(i),
    },
    radar: { list: () => ({ enabled: true, venues: [] }), coin: (i) => ({ instrument: i, known: true }) },
    inbox: {
      list: (limit, before) => [{ id: 2, limit, before: before ?? null }],
      image: (id) => (id === 2 ? INBOX_PNG : undefined),
      press: async (id, data) => ({ ok: id === 2, html: `pressed ${data}` }),
    },
    commands: {
      list: () => [{ name: 'pnl', description: 'net PnL' }],
      run: async (text) => (text.startsWith('/plan') ? null : { html: `<b>ran</b> ${text}` }),
    },
    journal: (days) => ({ days }),
    // a stand-in chart reader: records what reached it
    vision: { read: async (instrument, image) => { visionSeen.push({ instrument, mime: image.mime, bytes: image.data.length }); return { ok: true, text: 'Nothing flagged.' }; } },
    // a stand-in chat turn: one tool event, one answer
    chat: {
      async turn(req, send) {
        chatSeen.push(req);
        send('tool', { type: 'tool', name: 'get_snapshot', args: { symbol: 'BTCUSDT', view: 'plan' } });
        send('answer', { type: 'answer', text: `echo: ${req.text}`, source: 'llm' });
      },
      history: (id) => (id === 'c1' ? [{ role: 'user', content: 'hi', ts: T }, { role: 'assistant', content: 'hello', ts: T }] : []),
    },
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { hub.stop(); server.close(); });

type Json = any;
const get = async (path: string, token = TOKEN) => {
  const r = await fetch(base + path, { headers: { authorization: `Bearer ${token}` } });
  return { status: r.status, json: (): Promise<Json> => r.json() as Promise<Json> };
};

describe('internal API', () => {
  it('rejects requests without the admin token', async () => {
    expect((await fetch(`${base}/api/health`)).status).toBe(401);
    const r = await get('/api/health', 'wrong-token');
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ code: 'UNAUTHORIZED', message: 'missing or invalid bearer token' });
    expect((await fetch(`${base}/stream`)).status).toBe(401);
  });

  it('GET /api/health', async () => {
    const b = await (await get('/api/health')).json();
    expect(b).toMatchObject({ ok: true, mode: 'paper', tradingState: 'ACTIVE', now: T, analysis: { healthy: true } });
    expect(b.feeds[0].venue).toBe('v1');
  });

  it('GET /api/universe', async () => {
    const b = await (await get('/api/universe')).json();
    expect(b.universes).toEqual([{ name: 'perp_core@v1', members: [{ instrument: 'v1:BTCUSDT', validFrom: T - 1000 }] }]);
  });

  it('GET /api/candles returns decimal strings', async () => {
    const b = await (await get(`/api/candles/${encodeURIComponent(inst.id)}?tf=1h`)).json();
    expect(b.candles.map((c: { c: string }) => c.c)).toEqual(['100.5', '101.5', '102.5']);
    expect((await get(`/api/candles/${encodeURIComponent(inst.id)}?tf=2h`)).status).toBe(400);
    expect((await get(`/api/candles/${encodeURIComponent('v1:NOPE')}?tf=1h`)).status).toBe(404);
  });

  it('GET /api/candles fills missing bars before a live read, never for a history read, and survives a failed fill', async () => {
    const id = encodeURIComponent(inst.id);
    fillSeen.length = 0;
    viewSeen.length = 0;
    // the web chart sends `to` = now: that is a live read
    const live = await (await get(`/api/candles/${id}?tf=4h&from=${T - 500 * 4 * 3_600_000}&to=${T}`)).json();
    expect(live.candles.map((c: { c: string }) => c.c)).toEqual(['104.5']);
    expect(live.forming).toEqual({ t: T, o: '104.5', h: '106', l: '104', c: '105.25', v: '2' }); // the bar forming now
    expect(fillSeen).toEqual([`${inst.id}|4h`]);
    expect(viewSeen).toEqual([inst.id]); // and its price streams while the chart shows it
    await get(`/api/candles/${id}?tf=4h`);
    expect(fillSeen).toEqual([`${inst.id}|4h`, `${inst.id}|4h`]); // no `to`: live too
    expect((await (await get(`/api/candles/${id}?tf=4h&to=${T - 5 * 3_600_000}`)).json()).forming).toBeNull();
    expect(fillSeen).toHaveLength(2); // `to` more than one bar back is history: no fill, no view
    expect(viewSeen).toHaveLength(2);
    const r = await get(`/api/candles/${id}?tf=15m`);
    expect(r.status).toBe(200); // the fill failed: the chart gets what is stored
    expect((await r.json()).candles).toEqual([]);
  });

  it('GET /api/snapshot renders the plan view', async () => {
    const b = await (await get(`/api/snapshot/${encodeURIComponent(inst.id)}?view=plan`)).json();
    expect(b.rendered).toMatch(/^## SNAPSHOT v1:BTCUSDT perp \| render_v=11/);
    expect(b.overlay).toEqual({ levels: [], events: [], candles: [] });
    expect(b.refs).toEqual({});
    expect(b.snapshot.pxRef).toBe('102.5');
    expect(b.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('unknown API paths return a JSON 404', async () => {
    const r = await get('/api/nope');
    expect(r.status).toBe(404);
    expect((await r.json()).code).toBe('NOT_FOUND');
  });

  it('/stream sends hello, then batched prices', async () => {
    const ctrl = new AbortController();
    const r = await fetch(`${base}/stream`, { headers: { authorization: `Bearer ${TOKEN}` }, signal: ctrl.signal });
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    const reader = r.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const until = async (re: RegExp) => { while (!re.test(buf)) buf += dec.decode((await reader.read()).value); };
    await until(/event: hello/);
    hub.price({ instrument: 'v1:BTCUSDT', price: '1', ts: T });
    hub.price({ instrument: 'v1:BTCUSDT', price: '2', ts: T + 1 });
    await until(/event: price\ndata: .*\n\n/);
    expect(buf).toContain('data: [{"instrument":"v1:BTCUSDT","price":"2","ts":1');
    ctrl.abort();
  });
});

describe('risk config API', () => {
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  it('GET shows the version in force; POST stores a validated new version with the reason; a bad change is 400 and stores nothing', async () => {
    const before = await (await get('/api/risk/config')).json();
    expect(before).toMatchObject({ version: 1, config: { heatCapPct: 3, maxOpenTrades: null }, meta: { changedBy: 'seed' } });
    const r = await post('/api/risk/config', { change: { heatCapPct: 100, maxOpenTrades: 10 }, reason: 'paper test' });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, version: 2, config: { heatCapPct: 100, maxOpenTrades: 10, baseRiskPct: 0.5 } });
    expect((await post('/api/risk/config', { change: { maxRiskPct: 2 }, reason: 'x' })).status).toBe(400); // the 1% hard cap
    expect((await post('/api/risk/config', { change: { typo: 1 }, reason: 'x' })).status).toBe(400);
    expect((await post('/api/risk/config', { change: { heatCapPct: 50 } })).status).toBe(400); // no reason
    expect((await post('/api/risk/config', { change: {}, reason: 'x' })).status).toBe(400);
    expect(await (await get('/api/risk/config')).json()).toMatchObject({ version: 2, config: { heatCapPct: 100, maxOpenTrades: 10 }, meta: { changedBy: 'owner' } });
  });
});

describe('ledger API (WP-18)', () => {
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  it('GET /api/ledger/families lists versions with status, trials and stats', async () => {
    const b = await (await get('/api/ledger/families')).json();
    expect(b.families).toEqual([expect.objectContaining({ version: 'trend@1.0.0', family: 'trend', status: 'research', nTrials: 1, stats: null })]);
  });
  it('POST status: an allowed owner move works; live without a passed gate is refused with 409; a bad body is 400', async () => {
    expect((await post('/api/ledger/families/trend@1.0.0/status', { to: 'paper', reason: 'start paper' })).status).toBe(200);
    const r = await post('/api/ledger/families/trend@1.0.0/status', { to: 'live_half', reason: 'go' });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ code: 'GATE_FAILED' });
    const bad = await post('/api/ledger/families/trend@1.0.0/status', { to: 'killed', reason: 'x' });
    expect(bad.status).toBe(409);
    expect(await bad.json()).toMatchObject({ code: 'FAMILY_TRANSITION' });
    expect((await post('/api/ledger/families/trend@1.0.0/status', { to: 'paper' })).status).toBe(400);
    expect((await (await get('/api/ledger/families')).json()).families[0].status).toBe('paper');
  });
});

describe('chat (WP-25)', () => {
  const chat = (body: unknown, token = TOKEN) => fetch(`${base}/api/chat`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });

  it('streams the turn as server-sent events: start with the conversation id, the events, done', async () => {
    const r = await chat({ conversationId: 'c1', symbol: 'v1:BTCUSDT', text: '  how is BTC?  ' });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toMatch(/text\/event-stream/);
    const events = (await r.text()).trim().split('\n\n').map((b) => ({ event: /^event: (.*)$/m.exec(b)![1], data: JSON.parse(/^data: (.*)$/m.exec(b)![1]!) }));
    expect(events.map((e) => e.event)).toEqual(['start', 'tool', 'answer', 'done']);
    expect(events[0]!.data).toEqual({ conversationId: 'c1' });
    expect(events[2]!.data.text).toBe('echo: how is BTC?');
    expect(chatSeen.at(-1)).toEqual({ conversationId: 'c1', symbol: 'v1:BTCUSDT', text: 'how is BTC?' });
  });

  it('needs the token and a question; a bad conversation id gets a new one; history reads back', async () => {
    expect((await chat({ text: 'x' }, 'wrong')).status).toBe(401);
    expect((await chat({ text: '   ' })).status).toBe(400);
    const r = await chat({ conversationId: '../etc', text: 'hi' });
    expect(/"conversationId":"(c[0-9a-z]+)"/.exec(await r.text())?.[1]).toMatch(/^c[0-9a-z]+$/);
    expect(await (await get('/api/chat/c1')).json()).toEqual({ conversationId: 'c1', messages: [{ role: 'user', content: 'hi', ts: T }, { role: 'assistant', content: 'hello', ts: T }] });
  });
});


describe('chart vision API (WP-36)', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const post = (body: Uint8Array, type = 'image/png', path = '/api/vision/v1%3ABTCUSDT', token = TOKEN) =>
    fetch(base + path, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': type }, body });
  it('an image body reaches the reader with the type taken from its bytes', async () => {
    const r = await post(PNG, 'image/jpeg');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, text: 'Nothing flagged.' });
    expect(visionSeen.at(-1)).toEqual({ instrument: 'v1:BTCUSDT', mime: 'image/png', bytes: 11 });
  });
  it('refuses a body that is not an image, an unknown instrument, a body over 4 MB and a missing token', async () => {
    const n = visionSeen.length;
    expect((await post(new Uint8Array([1, 2, 3]))).status).toBe(400);
    expect((await post(PNG, 'text/plain')).status).toBe(400);
    expect((await post(PNG, 'image/png', '/api/vision/v1%3AETHUSDT')).status).toBe(404);
    const big = new Uint8Array(4 * 1024 * 1024 + 10);
    big.set(PNG);
    expect((await post(big)).status).toBe(413);
    expect((await post(PNG, 'image/png', '/api/vision/v1%3ABTCUSDT', 'wrong')).status).toBe(401);
    expect(visionSeen.length).toBe(n);
  });
});

describe('panic API (WP-31)', () => {
  it('POST /api/panic needs the token and runs the desk panic as owner:api', async () => {
    expect((await fetch(`${base}/api/panic`, { method: 'POST' })).status).toBe(401);
    const r = await fetch(`${base}/api/panic`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ state: 'HALTED', flat: true, openTrades: 0, ms: 12 });
    expect(panicSeen).toEqual(['owner:api']);
  });
});

describe('testnet API (WP-32)', () => {
  it('GET status, POST run (202, then 409 while running), GET the log by name; all need the token', async () => {
    expect((await fetch(`${base}/api/testnet`)).status).toBe(401);
    expect((await fetch(`${base}/api/testnet/run`, { method: 'POST' })).status).toBe(401);
    expect(await (await get('/api/testnet')).json()).toEqual({ running: null, runs: [], streak: 0, needed: 7 });
    const post = () => fetch(`${base}/api/testnet/run`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } });
    const first = await post();
    expect([first.status, await first.json()]).toEqual([202, { startedAt: T }]);
    const second = await post();
    expect([second.status, ((await second.json()) as Json).code]).toEqual([409, 'TESTNET_RUNNING']);
    let s: Json;
    for (let i = 0; i < 200; i++) {
      s = await (await get('/api/testnet')).json();
      if (!s.running && s.runs.length) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect([s.runs[0].green, s.streak]).toEqual([true, 1]);
    const log = await get(`/api/testnet/logs/${s.runs[0].log.split('/').pop()}`);
    expect([log.status, ((await log.json()) as Json).text]).toEqual([200, expect.stringContaining('5 passed')]);
    expect((await get('/api/testnet/logs/..%2F..%2F.env')).status).toBe(404);
  });
});

describe('trade ticket API', () => {
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const ok = { instrument: 'v1:BTCUSDT', side: 'long', stop: { price: '95.5' }, targets: [{ levelId: 'L0123456789' }, { price: '120' }] };

  it('validates the ticket body before the desk sees it', async () => {
    const r = await post('/api/ticket/preview', ok);
    expect(r.status).toBe(200);
    expect(((await r.json()) as Json).echo).toEqual(ok);
    for (const bad of [
      { ...ok, side: 'up' }, { ...ok, instrument: 'BTC' }, { ...ok, stop: { price: '-1' } }, { ...ok, stop: { price: '1e5' } },
      { ...ok, targets: [] }, { ...ok, targets: [ok.stop, ok.stop, ok.stop] }, { ...ok, stop: { levelId: 'X1' } },
    ]) expect((await post('/api/ticket/preview', bad)).status).toBe(400);
  });

  it('a radar origin passes through; a malformed one is refused; the book is refreshed before preview and place', async () => {
    const r = await post('/api/ticket/preview', { ...ok, origin: 'radar:att_0123456789ab' });
    expect(((await r.json()) as Json).echo).toEqual({ ...ok, origin: 'radar:att_0123456789ab' });
    expect((await post('/api/ticket/preview', { ...ok, origin: 'radar:v1:XYZUSDT' })).status).toBe(200);
    for (const origin of ['radar:', 'manual', 'radar:att_xyz', 7]) expect((await post('/api/ticket/preview', { ...ok, origin })).status).toBe(400);
    expect(freshened.at(-1)).toBe('v1:BTCUSDT');
  });

  it('the hypothesis on a ticket: a known setup and up to 300 characters of why', async () => {
    const r = await post('/api/ticket/preview', { ...ok, setup: 'event', because: '  ACT news run  ' });
    expect(((await r.json()) as Json).echo).toEqual({ ...ok, setup: 'event', because: 'ACT news run' });
    for (const bad of [{ setup: 'moon' }, { setup: 3 }, { because: 'x'.repeat(301) }, { because: 7 }]) expect((await post('/api/ticket/preview', { ...ok, ...bad })).status).toBe(400);
  });

  it('serves the radar list and one coin', async () => {
    const get = (p: string) => fetch(base + p, { headers: { authorization: `Bearer ${TOKEN}` } });
    expect(await (await get('/api/radar')).json()).toEqual({ enabled: true, venues: [] });
    expect(await (await get('/api/radar/v1%3AXYZUSDT')).json()).toEqual({ instrument: 'v1:XYZUSDT', known: true });
    expect((await fetch(base + '/api/radar')).status).toBe(401);
  });

  it('place answers 200 when executed and 409 when refused; seenEntry passes through', async () => {
    expect((await post('/api/ticket', { ...ok, seenEntry: '100.1', fromSignal: 's1' })).status).toBe(200);
    expect(ticketSeen.at(-1)).toEqual({ t: { ...ok, fromSignal: 's1' }, seen: '100.1' });
    const r = await post('/api/ticket', { ...ok, seenEntry: '1' });
    expect(r.status).toBe(409);
    expect((await post('/api/ticket', { ...ok, seenEntry: 1 })).status).toBe(400);
  });

  it('desk summary, signals, suggestion and close', async () => {
    expect(await (await get('/api/desk')).json()).toEqual({ venue: 'v1', trades: [] });
    expect((await (await get(`/api/signals/${encodeURIComponent('v1:BTCUSDT')}`)).json()).signals).toEqual([{ id: 's1', instrument: 'v1:BTCUSDT' }]);
    expect(await (await get('/api/ticket/suggest/s1')).json()).toEqual({ signalId: 's1' });
    expect((await post('/api/trades/trd1/close', {})).status).toBe(200);
    expect((await post('/api/trades/trd2/close', {})).status).toBe(409);
    expect((await fetch(`${base}/api/ticket`, { method: 'POST' })).status).toBe(401);
  });
});

describe('inbox, commands and journal API (what Telegram shows, on the web)', () => {
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });

  it('lists messages with paging, serves card images, presses buttons', async () => {
    expect((await fetch(`${base}/api/inbox`)).status).toBe(401);
    expect(await (await get('/api/inbox?limit=500&before=9')).json()).toEqual({ messages: [{ id: 2, limit: 200, before: 9 }] });
    const img = await fetch(`${base}/api/inbox/2/image`, { headers: { authorization: `Bearer ${TOKEN}` } });
    expect([img.status, img.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect((await get('/api/inbox/3/image')).status).toBe(404);
    expect((await get('/api/inbox/x/image')).status).toBe(400);
    const r = await post('/api/inbox/2/press', { data: 'a:crd1:abc' });
    expect([r.status, await r.json()]).toEqual([200, { ok: true, html: 'pressed a:crd1:abc' }]);
    expect((await post('/api/inbox/3/press', { data: 'a:x:y' })).status).toBe(409);
    expect((await post('/api/inbox/2/press', { data: '' })).status).toBe(400);
  });

  it('runs commands as the owner; a command that answers through the inbox returns null', async () => {
    expect(await (await get('/api/commands')).json()).toEqual({ commands: [{ name: 'pnl', description: 'net PnL' }] });
    expect(await (await post('/api/command', { text: '/pnl 30d' })).json()).toEqual({ html: '<b>ran</b> /pnl 30d' });
    expect(await (await post('/api/command', { text: '/plan BTCUSDT' })).json()).toEqual({ html: null });
    expect((await post('/api/command', { text: '' })).status).toBe(400);
    expect((await post('/api/command', { text: 'x'.repeat(501) })).status).toBe(400);
  });

  it('journal window: days or all', async () => {
    expect(await (await get('/api/journal')).json()).toEqual({ days: 7 });
    expect(await (await get('/api/journal?days=all')).json()).toEqual({ days: null });
    expect((await get('/api/journal?days=0')).status).toBe(400);
  });
});
