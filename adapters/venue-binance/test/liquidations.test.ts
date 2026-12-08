import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import type { LiquidationPrint } from '@alpha/core';
import { BinanceLiquidationFeed, FORCE_ORDER_STREAM, mapForceOrder } from '../src/index.ts';
import { fixture, silent } from './fake-fetch.ts';

/** 30 messages recorded from the live /market route on 8 Dec 2026 (90 s, every one FILLED). */
const REC = fixture<Array<{ stream: string; data: { o: Record<string, string | number> } }>>('usdm-forceOrder-arr.json');

describe('USDT-M liquidation stream (recorded forceOrder messages)', () => {
  it('maps every recorded message: SELL closes a long, BUY a short, notional = filled qty x average price', () => {
    const ps = REC.map((m) => mapForceOrder(m.data));
    expect(ps.every((p) => p !== null)).toBe(true);
    const first = ps[0]!;
    expect(REC[0]!.data.o).toMatchObject({ s: 'POWERUSDT', S: 'BUY', z: '2139', ap: '0.1354145' });
    expect(first).toMatchObject({ instrument: 'binance-usdm:POWERUSDT', side: 'short', ts: 1796699317141 });
    expect(first.notionalUsd.toFixed()).toBe('289.6516155');
    const sides = new Set(ps.map((p) => p!.side));
    expect(sides).toEqual(new Set(['long', 'short']));
    for (const [k, m] of REC.entries()) expect(ps[k]!.side).toBe(m.data.o.S === 'SELL' ? 'long' : 'short');
  });

  it('refuses a message without symbol, side, quantity or price', () => {
    const o = REC[0]!.data.o;
    expect(mapForceOrder({ o: { ...o, s: '' } })).toBeNull();
    expect(mapForceOrder({ o: { ...o, S: 'HOLD' } })).toBeNull();
    expect(mapForceOrder({ o: { ...o, z: '0', q: '0' } })).toBeNull();
    expect(mapForceOrder({ o: { ...o, ap: '0', p: 'x' } })).toBeNull();
    expect(mapForceOrder(null)).toBeNull();
    // no average price yet: the order price
    expect(mapForceOrder({ o: { ...o, ap: '0', p: '2' } })!.notionalUsd.toFixed()).toBe('4278');
  });
});

describe('BinanceLiquidationFeed over a local stream', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => { for (const c of cleanups.splice(0)) await c(); });

  it('subscribes to the all-market stream, delivers prints and reports the connection going down', async () => {
    const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise<void>((r) => wss.once('listening', () => r()));
    const subs: string[][] = [];
    const conns: WebSocket[] = [];
    wss.on('connection', (ws) => {
      conns.push(ws);
      ws.on('message', (m) => {
        const msg = JSON.parse(m.toString()) as { method: string; params: string[]; id: number };
        if (msg.method === 'SUBSCRIBE') subs.push(msg.params);
        ws.send(JSON.stringify({ result: null, id: msg.id }));
        for (const r of REC.slice(0, 3)) ws.send(JSON.stringify(r));
        ws.send(JSON.stringify({ stream: 'btcusdt@kline_1h', data: {} })); // another stream: ignored
      });
    });
    const url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/market/stream`;
    const feed = new BinanceLiquidationFeed({ url, logger: silent, tuning: { backoffBaseMs: 20, backoffMaxMs: 50, messageGapMs: 0 } });
    cleanups.push(() => feed.stop(), () => new Promise<void>((r) => { for (const c of conns) c.terminate(); wss.close(() => r()); }));
    const prints: LiquidationPrint[] = [];
    const status: boolean[] = [];
    feed.start({ onPrint: (p) => prints.push(p), onStatus: (c) => status.push(c) });
    const until = async (cond: () => boolean) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > 5000) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 5)); } };
    await until(() => prints.length === 3);
    expect(subs[0]).toEqual([FORCE_ORDER_STREAM]);
    expect(prints.map((p) => p.instrument)).toEqual(['binance-usdm:POWERUSDT', 'binance-usdm:BLESSUSDT', 'binance-usdm:STRKUSDT']);
    conns[0]!.terminate();
    await until(() => status.includes(false));
    await until(() => prints.length === 6); // reconnected and resubscribed
    expect(status.slice(0, 3)).toEqual([true, false, true]);
    expect(feed.sampling).toBe('latest_per_symbol_per_1s');
  });
});
