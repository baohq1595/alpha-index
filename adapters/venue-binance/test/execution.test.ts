import { describe, expect, it } from 'vitest';
import { AppError, D, ManualClock, type OrderIntent, type VenueEvent } from '@alpha/core';
import { venueExecutionContract } from '@alpha/contract-tests';
import { BinanceApiError, BinanceUsdmExecution } from '../src/index.ts';
import { silent } from './fake-fetch.ts';
import { FakeUsdm } from './fake-usdm.ts';
import { BTC, client, T0, until, usdm } from './usdm-setup.ts';

const TRD = 'trd_01JF00000000000000000000';
const intent = (over: Partial<OrderIntent> = {}): OrderIntent => ({
  clientId: `${TRD}-en-1`, instrument: BTC.id, role: 'en', side: 'buy', type: 'market', qty: D('0.1'), reduceOnly: false, closePosition: false, ...over,
});
const stop = (over: Partial<OrderIntent> = {}): OrderIntent => intent({ clientId: `${TRD}-sl-1`, role: 'sl', side: 'sell', type: 'stop_market', qty: undefined, triggerPrice: D('95'), reduceOnly: true, closePosition: true, workingType: 'mark', ...over });

describe('SignedClient (WP-29, S9)', () => {
  it('signs every private call (HMAC SHA256, timestamp, recvWindow 5000); a wrong secret is refused with -1022', async () => {
    const { ex, client: c, clock } = usdm();
    const r = await c.call<{ dualSidePosition: boolean }>('GET', '/fapi/v1/positionSide/dual', {}, { weight: 30 });
    expect(r.dualSidePosition).toBe(false);
    const q = ex.calls.at(-1)!.q;
    expect([q.get('recvWindow'), q.has('timestamp'), /^[0-9a-f]{64}$/.test(q.get('signature')!)]).toEqual(['5000', true, true]);
    expect([...q.keys()].at(-1)).toBe('signature');
    const bad = client(ex, clock, 'not-the-secret');
    await expect(bad.call('GET', '/fapi/v1/positionSide/dual', {}, { weight: 30 })).rejects.toMatchObject({ code: 'VENUE_REJECTED', binanceCode: -1022 });
  });

  it('-1021 (clock off) measures the server offset again and sends once more', async () => {
    const { ex, client: c } = usdm();
    await c.syncTime();
    ex.skewMs = 30_000; // the server clock jumps
    await c.call('GET', '/fapi/v1/positionSide/dual', {}, { weight: 30 });
    expect(ex.calls.filter((x) => x.path === '/fapi/v1/time')).toHaveLength(2);
    expect(c.offsetMs).toBe(30_000);
  });

  it('a GET that fails on the network is retried; an order POST that fails is never resent and is reported as unknown', async () => {
    const { ex, client: c } = usdm();
    ex.faults.push({ method: 'GET', path: '/fapi/v1/openOrders', when: 'before' });
    expect(await c.call('GET', '/fapi/v1/openOrders', {}, { weight: 40 })).toEqual([]);
    expect(ex.calls.filter((x) => x.path === '/fapi/v1/openOrders')).toHaveLength(2);
    ex.faults.push({ method: 'POST', path: '/fapi/v1/order', when: 'after' });
    const p = { symbol: 'BTCUSDT', side: 'BUY', type: 'MARKET', quantity: '0.1', newClientOrderId: `${TRD}-en-1` };
    await expect(c.call('POST', '/fapi/v1/order', p, { weight: 0, newOrder: true })).rejects.toMatchObject({ code: 'VENUE_UNAVAILABLE' });
    expect(ex.calls.filter((x) => x.path === '/fapi/v1/order')).toHaveLength(1);
    expect(ex.orderByClient(`${TRD}-en-1`)?.status).toBe('FILLED'); // it did run: the outcome was unknown, not failed
    ex.faults.push({ method: 'POST', path: '/fapi/v1/order', when: 'after', kind: '503' });
    await expect(c.call('POST', '/fapi/v1/order', { ...p, newClientOrderId: `${TRD}-en-2` }, { weight: 0, newOrder: true })).rejects.toMatchObject({ code: 'VENUE_UNAVAILABLE' });
  });
});

venueExecutionContract('binance-usdm on the fake exchange', {
  make: () => usdm().x,
  instrument: BTC,
  restingBuyPrice: '90',
  qty: '0.1',
});

describe('BinanceUsdmExecution (WP-29)', () => {
  it('prepare: refuses hedge mode, ignores "margin type already set" (-4046), sets leverage', async () => {
    const hedged = usdm();
    hedged.ex.hedgeMode = true;
    await expect(hedged.x.prepare(BTC, 3, 'isolated')).rejects.toMatchObject({ code: 'HEDGE_MODE' });
    const { ex, x, clock } = usdm();
    await x.prepare(BTC, 3, 'isolated');
    const again = new BinanceUsdmExecution({ client: client(ex, clock), clock, logger: silent, stream: { wsBase: 'wss://x/private', wsFactory: ex.wsFactory } });
    await again.prepare(BTC, 3, 'isolated'); // -4046 on marginType: fine
    expect(ex.calls.filter((c) => c.path === '/fapi/v1/leverage').map((c) => c.q.get('leverage'))).toEqual(['3', '3']);
    await expect(x.prepare(BTC, 50, 'isolated')).rejects.toMatchObject({ code: 'LEVERAGE_OUT_OF_RANGE' });
  });

  it('account mode for the risk engine: one-way / hedge and multi-assets from the venue, margin isolated', async () => {
    const { ex, x } = usdm();
    expect(x.accountMode()).toBeNull();
    await x.refreshAccountMode();
    expect(x.accountMode()).toEqual({ margin: 'isolated', positionMode: 'one_way', multiAssets: false });
    ex.hedgeMode = true;
    ex.multiAssets = true;
    await x.refreshAccountMode();
    expect(x.accountMode()).toEqual({ margin: 'isolated', positionMode: 'hedge', multiAssets: true });
  });

  it('a post-only entry that would take is refused (-5022 → rejected POST_ONLY_WOULD_CROSS) and is not on the venue', async () => {
    const { ex, x } = usdm();
    const ack = await x.place(intent({ type: 'limit', price: D('101'), tif: 'GTX' }));
    expect([ack.state, ack.reason]).toEqual(['rejected', 'POST_ONLY_WOULD_CROSS']);
    expect(ex.orderByClient(`${TRD}-en-1`)).toBeUndefined();
    const rest = await x.place(intent({ clientId: `${TRD}-en-2`, type: 'limit', price: D('99'), tif: 'GTX' }));
    expect(rest.state).toBe('working');
  });

  it('a stop is an algo order: CONDITIONAL STOP_MARKET, closePosition, MARK_PRICE, clientAlgoId = our id, no quantity or reduceOnly', async () => {
    const { ex, x } = usdm();
    await x.place(intent());
    const ack = await x.place(stop());
    expect([ack.state, ack.isTrigger, ack.exchangeId?.startsWith('algo:')]).toEqual(['working', true, true]);
    const q = ex.calls.find((c) => c.path === '/fapi/v1/algoOrder' && c.method === 'POST')!.q;
    expect(Object.fromEntries([...q].filter(([k]) => !['timestamp', 'signature', 'recvWindow'].includes(k)))).toEqual({
      algoType: 'CONDITIONAL', symbol: 'BTCUSDT', side: 'SELL', type: 'STOP_MARKET', triggerPrice: '95', workingType: 'MARK_PRICE',
      priceProtect: 'true', closePosition: 'true', clientAlgoId: `${TRD}-sl-1`,
    });
    expect((await x.query(`${TRD}-sl-1`))?.state).toBe('working');
    expect((await x.openOrders()).map((o) => `${o.clientId}:${o.type}`)).toEqual([`${TRD}-sl-1:stop_market`]);
    await x.cancel(`${TRD}-sl-1`);
    expect((await x.query(`${TRD}-sl-1`))?.state).toBe('cancelled');
    await expect(x.cancel(`${TRD}-sl-1`)).rejects.toMatchObject({ code: 'UNKNOWN_ORDER' });
    expect(await x.query(`${TRD}-sl-9`)).toBeNull();
  });

  it('a second closePosition stop on the same side is refused (-4130) as a rejected ack', async () => {
    const { x } = usdm();
    await x.place(intent());
    expect((await x.place(stop())).state).toBe('working');
    const ack = await x.place(stop({ clientId: `${TRD}-sl-2`, triggerPrice: D('96') }));
    expect([ack.state, ack.reason]).toEqual(['rejected', 'CLOSE_POSITION_STOP_EXISTS']);
    expect((await x.place(stop({ clientId: `${TRD}-sl-3`, triggerPrice: D('96'), closePosition: false, qty: D('0.1') }))).state).toBe('working');
  });

  it('place is idempotent across a lost ack: a duplicate client id (-4116) answers with the order that exists', async () => {
    const { ex, x } = usdm();
    await x.place(intent({ type: 'limit', price: D('90'), tif: 'GTC' }));
    const fresh = usdm({ ex, clock: new ManualClock(T0), orderInstrument: () => BTC.id });
    const ack = await fresh.x.place(intent({ type: 'limit', price: D('90'), tif: 'GTC' }));
    expect([ack.state, ack.exchangeId]).toEqual(['working', String(ex.orderByClient(`${TRD}-en-1`)!.orderId)]);
  });

  it('venue refusals become rejected acks with the paper reasons; a stop that would trigger now is rejected', async () => {
    const { x } = usdm();
    expect((await x.place(intent({ qty: D('0.01') }))).reason).toBe('MIN_NOTIONAL');
    expect((await x.place(intent({ clientId: `${TRD}-x-1`, role: 'x', side: 'sell', reduceOnly: true }))).reason).toBe('REDUCE_ONLY_NO_POSITION');
    await x.place(intent({ clientId: `${TRD}-en-2` }));
    expect((await x.place(stop({ triggerPrice: D('101') }))).reason).toBe('WOULD_IMMEDIATELY_TRIGGER');
  });

  it('a triggered stop: FINISHED → filled, and its fills (venue-made client id) map to the stop, also after a restart', async () => {
    const { ex, x, clock } = usdm();
    await x.place(intent());
    await x.place(stop());
    clock.advance(60_000);
    ex.setMark('BTCUSDT', '94');
    const q = await x.query(`${TRD}-sl-1`);
    expect([q?.state, q?.filledQty.toFixed()]).toEqual(['filled', '0.1']);
    expect(ex.position('BTCUSDT').isZero()).toBe(true);
    // a fresh process: no in-memory maps; the algo history links the matching-engine order to the stop
    const fresh = usdm({ ex, clock, orderInstrument: () => BTC.id });
    const fills = await fresh.x.fills(T0, BTC.id);
    expect(fills.map((f) => `${f.clientId}:${f.side}:${f.qty.toFixed()}@${f.price.toFixed()}`)).toEqual([`${TRD}-en-1:buy:0.1@100`, `${TRD}-sl-1:sell:0.1@94`]);
    expect(fills.every((f) => !f.isMaker && f.fee.gt(0))).toBe(true);
  });

  it('fills read 7-day windows back to the start (userTrades refuses longer windows)', async () => {
    const { ex, x, clock } = usdm();
    await x.place(intent());
    clock.advance(20 * 86_400_000);
    await x.place(intent({ clientId: `${TRD}-x-1`, role: 'x', side: 'sell', reduceOnly: true }));
    expect((await x.fills(T0 - 1000, BTC.id)).map((f) => f.clientId)).toEqual([`${TRD}-en-1`, `${TRD}-x-1`]);
    expect(ex.calls.filter((c) => c.path === '/fapi/v1/userTrades')).toHaveLength(3);
  });

  it('positions: signed quantities, one-way; external positions show too', async () => {
    const { ex, x } = usdm();
    ex.setMark('ETHUSDT', '2000');
    ex.externalPosition('ETHUSDT', '-0.5', '2000');
    await x.place(intent());
    const p = await x.positions();
    expect(p.map((r) => `${r.instrument}:${r.qty.toFixed()}`).sort()).toEqual(['binance-usdm:BTCUSDT:0.1', 'binance-usdm:ETHUSDT:-0.5']);
  });
});

describe('user-data stream (WP-29)', () => {
  it('maps ORDER_TRADE_UPDATE, ALGO_UPDATE and ACCOUNT_UPDATE (funding) to venue events; reconnects with a status event', async () => {
    const { ex, x } = usdm();
    const events: VenueEvent[] = [];
    const off = x.userStream((e) => events.push(e));
    await until(() => ex.sockets.length === 1);
    await x.place(intent());
    await x.place(stop());
    ex.setMark('BTCUSDT', '94');
    const kinds = events.map((e) => (e.kind === 'order' ? `order:${e.order.clientId.split('-').slice(1, 2)}:${e.order.state}` : e.kind === 'fill' ? `fill:${e.fill.clientId.split('-')[1]}` : e.kind));
    expect(kinds).toContain('fill:en');
    expect(kinds).toContain('order:sl:working');
    expect(kinds).toContain('order:sl:triggered');
    expect(kinds).toContain('fill:sl'); // the triggered order's fill, linked by ai
    expect(kinds).toContain('order:sl:filled');
    expect(kinds).toContain('position');
    expect(events[0]).toMatchObject({ kind: 'status', connected: true });
    // funding
    ex.setMark('BTCUSDT', '100');
    await x.place(intent({ clientId: `${TRD}-en-2` }));
    ex.funding('BTCUSDT', '0.0001');
    expect(events.find((e) => e.kind === 'funding')).toMatchObject({ kind: 'funding', instrument: BTC.id });
    // network loss → disconnected, then reconnected
    const n = events.length;
    ex.dropSockets();
    await until(() => ex.sockets.length === 1 && events.slice(n).some((e) => e.kind === 'status' && e.connected));
    expect(events.slice(n).filter((e) => e.kind === 'status').map((e) => (e as { connected: boolean }).connected)).toEqual([false, true]);
    // the key expires → a new key and a new connection
    ex.expireListenKeys();
    await until(() => ex.listenKeys.size === 1 && ex.sockets.length === 1);
    off();
    await until(() => ex.sockets.length === 0);
  });

  it('liquidation orders (autoclose-) become liquidation events; orders that are not ours are ignored', () => {
    const { x } = usdm();
    expect(x.mapEvent({ e: 'ORDER_TRADE_UPDATE', T: 1, o: { s: 'BTCUSDT', c: 'autoclose-123', i: 1, X: 'FILLED', x: 'TRADE' } })).toEqual([{ kind: 'liquidation', instrument: BTC.id, ts: 1 }]);
    expect(x.mapEvent({ e: 'ORDER_TRADE_UPDATE', T: 1, o: { s: 'BTCUSDT', c: 'web_abc', i: 2, X: 'NEW', x: 'NEW' } })).toEqual([]);
  });

  it('BinanceApiError keeps the code and message; AppError code is VENUE_REJECTED', () => {
    const e = new BinanceApiError(400, -2019, 'Margin is insufficient.', '/fapi/v1/order');
    expect(e).toBeInstanceOf(AppError);
    expect([e.code, e.binanceCode]).toEqual(['VENUE_REJECTED', -2019]);
  });
});

// keep the fake honest: its stop endpoint refuses the legacy route like Binance (-4120)
describe('fake exchange', () => {
  it('refuses STOP_MARKET on /fapi/v1/order with -4120', async () => {
    const clock = new ManualClock(T0);
    const ex = new FakeUsdm(clock);
    ex.setMark('BTCUSDT', '100');
    const c = client(ex, clock);
    await expect(c.call('POST', '/fapi/v1/order', { symbol: 'BTCUSDT', side: 'SELL', type: 'STOP_MARKET', stopPrice: '95', closePosition: 'true' }, { weight: 0 })).rejects.toMatchObject({ binanceCode: -4120 });
  });
});

describe('fundingPayments (open item 24)', () => {
  it('reads FUNDING_FEE income for one symbol in 7-day windows, pages at 1,000 rows and drops a repeated tranId', async () => {
    const { ex, x, clock } = usdm();
    clock.advance(20 * 86_400_000);
    const row = (time: number, tranId: number, income = '-0.01', symbol = 'BTCUSDT') => ({ symbol, incomeType: 'FUNDING_FEE', income, asset: 'USDT', info: '', time, tranId, tradeId: '' });
    // 1,001 payments in the first day (pages), one in the third week, one on another symbol, one zero
    for (let k = 0; k < 1001; k++) ex.income.push(row(T0 + k * 60_000, k + 1));
    ex.income.push(row(T0 + 15 * 86_400_000, 5000, '0.02'), row(T0 + 15 * 86_400_000, 5001, '-1', 'ETHUSDT'), row(T0 + 16 * 86_400_000, 5002, '0'));
    const pays = await x.fundingPayments(BTC.id, T0, clock.now());
    expect(pays).toHaveLength(1002);
    expect(new Set(pays.map((p) => p.ref)).size).toBe(1002);
    expect(pays.at(-1)).toMatchObject({ instrument: BTC.id, ref: '5000', ts: T0 + 15 * 86_400_000 });
    expect(pays.at(-1)!.amount.toFixed()).toBe('0.02');
    const calls = ex.calls.filter((c) => c.path === '/fapi/v1/income');
    // week 1 twice (a full page, then the rest), weeks 2 and 3 once each
    expect(calls).toHaveLength(4);
    for (const c of calls) {
      expect([c.q.get('symbol'), c.q.get('incomeType'), c.q.get('limit')]).toEqual(['BTCUSDT', 'FUNDING_FEE', '1000']);
      expect(Number(c.q.get('endTime')) - Number(c.q.get('startTime'))).toBeLessThan(7 * 86_400_000);
    }
  });
});
