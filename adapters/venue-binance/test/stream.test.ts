import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import { ManualClock, type InstrumentId, type MarketEvent } from '@alpha/core';
import { BinanceVenueData, backoffDelay } from '../src/index.ts';
import { silent } from './fake-fetch.ts';

const FAST = { backoffBaseMs: 20, backoffMaxMs: 100, pingIntervalMs: 1_000, pongTimeoutMs: 500, messageGapMs: 0 };

interface Conn { ws: WebSocket; path: string; subs: string[][] }

/** A local stand-in for the venue's combined-stream endpoint on a random port. */
async function server(opts: { autoPong?: boolean } = {}) {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1', autoPong: opts.autoPong ?? true });
  await new Promise<void>((r) => wss.once('listening', () => r()));
  const conns: Conn[] = [];
  wss.on('connection', (ws, req) => {
    const c: Conn = { ws, path: req.url ?? '', subs: [] };
    conns.push(c);
    ws.on('message', (m) => {
      const msg = JSON.parse(m.toString()) as { method: string; params: string[]; id: number };
      if (msg.method === 'SUBSCRIBE') c.subs.push(msg.params);
      ws.send(JSON.stringify({ result: null, id: msg.id }));
    });
  });
  const port = (wss.address() as AddressInfo).port;
  return {
    wss, conns,
    url: (path: string) => `ws://127.0.0.1:${port}${path}`,
    live: () => conns.filter((c) => c.ws.readyState === c.ws.OPEN),
    close: () => new Promise<void>((r) => { for (const c of conns) c.ws.terminate(); wss.close(() => r()); }),
  };
}

async function until(cond: () => boolean, ms = 5_000): Promise<void> {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 5));
  }
}

const kline = (closed: boolean, t = 1_796_097_600_000) => ({
  stream: 'btcusdt@kline_1h',
  data: { e: 'kline', E: t + 1000, s: 'BTCUSDT', k: { t, T: t + 3_599_999, s: 'BTCUSDT', i: '1h', o: '1', c: '2', h: '3', l: '0.5', v: '10', q: '20', Q: '8', n: 42, x: closed } },
});

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

async function setup(opts: { autoPong?: boolean; tuning?: Partial<typeof FAST> } = {}) {
  const srv = await server(opts);
  const v = new BinanceVenueData({
    kind: 'usdm', clock: new ManualClock(1_796_100_000_000), logger: silent,
    wsUrls: { market: srv.url('/market/stream'), public: srv.url('/public/stream') },
    streamTuning: { ...FAST, ...opts.tuning },
  });
  cleanups.push(() => v.close(), () => srv.close());
  return { srv, v };
}

describe('market streams', () => {
  it('network cut: emits disconnected, reconnects with backoff and resubscribes', async () => {
    const { srv, v } = await setup();
    const events: MarketEvent[] = [];
    v.subscribe([{ kind: 'kline', instrument: 'binance-usdm:BTCUSDT' as InstrumentId, tf: '1h' }], (e) => events.push(e));

    await until(() => srv.live().length === 1 && srv.live()[0]!.subs.length === 1);
    expect(srv.live()[0]!.subs[0]).toEqual(['btcusdt@kline_1h']);
    expect(srv.live()[0]!.path).toBe('/market/stream');
    srv.live()[0]!.ws.send(JSON.stringify(kline(false)));
    await until(() => events.some((e) => e.kind === 'kline'));

    srv.live()[0]!.ws.terminate(); // the network drops
    await until(() => events.some((e) => e.kind === 'status' && !e.connected));
    await until(() => srv.live().length === 1 && srv.live()[0]!.subs.length === 1);
    expect(srv.live()[0]!.subs[0]).toEqual(['btcusdt@kline_1h']); // resubscribed after reconnect
    srv.live()[0]!.ws.send(JSON.stringify(kline(true)));
    await until(() => events.filter((e) => e.kind === 'kline').length === 2);

    const statuses = events.filter((e) => e.kind === 'status').map((e) => (e as { connected: boolean }).connected);
    expect(statuses).toEqual([true, false, true]);
    const k = events.filter((e) => e.kind === 'kline').at(-1) as Extract<MarketEvent, { kind: 'kline' }>;
    expect(k.closed).toBe(true);
    expect(k.candle).toMatchObject({ instrument: 'binance-usdm:BTCUSDT', tf: '1h', openTime: 1_796_097_600_000, closeTime: 1_796_101_199_999 });
    expect(k.candle.close.eq(2) && k.candle.takerBuyQuote!.eq(8)).toBe(true);
    expect(k.candle.trades).toBe(42);
  });

  it('keeps retrying while the venue is down, then recovers on the same address', async () => {
    const srv = await server();
    const port = Number(new URL(srv.url('/')).port);
    const v = new BinanceVenueData({
      kind: 'usdm', clock: new ManualClock(1), logger: silent,
      wsUrls: { market: srv.url('/market/stream') }, streamTuning: FAST,
    });
    cleanups.push(() => v.close(), () => srv.close());
    const events: MarketEvent[] = [];
    v.subscribe([{ kind: 'markPrice' }], (e) => events.push(e));
    await until(() => srv.live().length === 1);
    await srv.close(); // venue gone: connection refused on every attempt
    await until(() => events.some((e) => e.kind === 'status' && !e.connected));
    await new Promise((r) => setTimeout(r, 300));
    const back = new WebSocketServer({ port, host: '127.0.0.1' });
    const subs: string[][] = [];
    back.on('connection', (ws) => ws.on('message', (m) => subs.push((JSON.parse(m.toString()) as { params: string[] }).params)));
    cleanups.push(() => new Promise<void>((r) => { for (const c of back.clients) c.terminate(); back.close(() => r()); }));
    await until(() => subs.length === 1);
    expect(subs[0]).toEqual(['!markPrice@arr@1s']);
    expect(events.filter((e) => e.kind === 'status').map((e) => (e as { connected: boolean }).connected)).toEqual([true, false, true]);
  });

  it('terminates a silent connection when the pong does not come back', async () => {
    const { srv, v } = await setup({ autoPong: false, tuning: { pingIntervalMs: 40, pongTimeoutMs: 40 } });
    const events: MarketEvent[] = [];
    v.subscribe([{ kind: 'markPrice' }], (e) => events.push(e));
    await until(() => events.some((e) => e.kind === 'status' && !e.connected));
    expect(srv.conns.length).toBeGreaterThanOrEqual(1);
  });

  it('routes depth to the public route and markPrice/kline to the market route; parses all-symbol mark prices', async () => {
    const { srv, v } = await setup();
    const events: MarketEvent[] = [];
    v.subscribe([{ kind: 'markPrice' }, { kind: 'depth', instrument: 'binance-usdm:ETHUSDT' as InstrumentId }], (e) => events.push(e));
    await until(() => srv.live().length === 2 && srv.live().every((c) => c.subs.length === 1));
    const byPath = Object.fromEntries(srv.live().map((c) => [c.path, c]));
    expect(byPath['/market/stream']!.subs[0]).toEqual(['!markPrice@arr@1s']);
    expect(byPath['/public/stream']!.subs[0]).toEqual(['ethusdt@depth20@500ms']);

    byPath['/market/stream']!.ws.send(JSON.stringify({ stream: '!markPrice@arr@1s', data: [
      { e: 'markPriceUpdate', E: 5, s: 'BTCUSDT', p: '60000.10', i: '60001', r: '0.0001', T: 9 },
      { e: 'markPriceUpdate', E: 5, s: 'ETHUSDT', p: '3000.5', i: '3001', r: '', T: 9 },
    ] }));
    byPath['/public/stream']!.ws.send(JSON.stringify({ stream: 'ethusdt@depth20@500ms', data: { e: 'depthUpdate', E: 6, T: 6, s: 'ETHUSDT', b: [['3000', '1'], ['2999', '2']], a: [['3001', '1']] } }));
    await until(() => events.filter((e) => e.kind === 'markPrice').length === 2 && events.some((e) => e.kind === 'depth'));
    const marks = events.filter((e) => e.kind === 'markPrice') as Array<Extract<MarketEvent, { kind: 'markPrice' }>>;
    expect(marks[0]).toMatchObject({ instrument: 'binance-usdm:BTCUSDT', ts: 5 });
    expect(marks[0]!.price.eq('60000.1') && marks[0]!.fundingRate!.eq('0.0001')).toBe(true);
    expect(marks[1]!.fundingRate).toBeUndefined();
    const d = events.find((e) => e.kind === 'depth') as Extract<MarketEvent, { kind: 'depth' }>;
    expect(d.book.instrument).toBe('binance-usdm:ETHUSDT');
    expect(d.book.bids[1]![0].eq(2999)).toBe(true);
  });

  it('unsubscribing the last handler closes the connection; shared streams subscribe once', async () => {
    const { srv, v } = await setup();
    const topic = [{ kind: 'kline' as const, instrument: 'binance-usdm:BTCUSDT' as InstrumentId, tf: '4h' as const }];
    const a = v.subscribe(topic, () => {});
    const b = v.subscribe(topic, () => {});
    await until(() => srv.live().length === 1 && srv.live()[0]!.subs.length === 1);
    a();
    expect(v.streamStatus()[0]!.streams).toEqual(['btcusdt@kline_4h']);
    b();
    await until(() => srv.live().length === 0);
    expect(v.streamStatus()[0]!.connected).toBe(false);
  });
});

describe('backoff', () => {
  it('grows exponentially, is capped, and jitters within [d/2, d]', () => {
    expect(backoffDelay(0, 500, 30_000, () => 0)).toBe(250);
    expect(backoffDelay(0, 500, 30_000, () => 1)).toBe(500);
    expect(backoffDelay(3, 500, 30_000, () => 1)).toBe(4000);
    expect(backoffDelay(20, 500, 30_000, () => 1)).toBe(30_000);
  });
});
