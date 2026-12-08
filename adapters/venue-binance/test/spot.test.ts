import { describe, expect, it } from 'vitest';
import { D, type OrderIntent } from '@alpha/core';
import { venueExecutionContract } from '@alpha/contract-tests';
import { SpotUserStream } from '../src/index.ts';
import { silent } from './fake-fetch.ts';
import { BTC_SPOT, spot, spotCard, spotDesk } from './spot-setup.ts';
import { until } from './usdm-setup.ts';

/**
 * WP-34: Binance spot on the fake exchange (docs/spikes/spot-samples). Long only; the entry and its protection are one
 * OPOCO list; the venue sizes the stop and target from what was received, net of the fee taken in BTC.
 */
const roles = (d: ReturnType<typeof spotDesk>, id: string) => d.store.orders(id).map((o) => `${o.role}:${o.state}`);
const fills = (d: ReturnType<typeof spotDesk>, id: string) => d.store.fills(id).map((f) => `${f.role}:${f.qty.toFixed()}`);
const btc = (d: ReturnType<typeof spotDesk>) => d.ex.balance('BTC');

venueExecutionContract('binance-spot on the fake exchange', {
  make: () => spot().x,
  instrument: BTC_SPOT,
  restingBuyPrice: '90',
  qty: '0.1',
});

describe('TradeBroker on Binance spot (fake exchange)', () => {
  it('OPOCO entry fills → the venue starts the stop and target on what was received (0.5 − 0.1% fee) → OPEN', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    expect(d.store.trade(id)!.state).toBe('open');
    expect(roles(d, id)).toEqual(['en:filled', 'sl:working', 'tp1:working']);
    const post = d.ex.calls.filter((c) => c.method === 'POST' && c.path.startsWith('/api/v3/'));
    expect(post.map((c) => c.path)).toEqual(['/api/v3/orderList/opoco']);
    // a market entry on a list is a marketable GTC limit at the protective price; no pendingQuantity is sent
    expect([post[0]!.q.get('workingType'), post[0]!.q.get('workingPrice'), post[0]!.q.has('pendingQuantity')]).toEqual(['LIMIT', '100.5', false]);
    expect(d.ex.byClient(d.store.orders(id)[1]!.clientId)!.origQty.toFixed()).toBe('0.4995');
    expect([btc(d).free.toFixed(), btc(d).locked.toFixed()]).toEqual(['0', '0.4995']);
    expect(d.broker.openQty(id).toFixed()).toBe('0.4995');
  });

  it('the stop triggers → the stop-limit sells what is held → closed by stop; the target expired with it', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    d.clock.advance(3_600_000);
    d.ex.setPrice('BTCUSDT', '94.5');
    await d.broker.sync(id);
    const t = d.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'stop']);
    expect(fills(d, id)).toEqual(['en:0.5', 'sl:0.4995']);
    expect(roles(d, id)).toEqual(['en:filled', 'sl:filled', 'tp1:expired']);
    expect(btc(d).free.plus(btc(d).locked).isZero()).toBe(true);
    expect(d.ex.openCount()).toBe(0);
  });

  it('the target fills (maker) → closed by target; the stop expired', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    d.ex.setPrice('BTCUSDT', '110');
    await d.broker.sync(id);
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'target']);
    expect(roles(d, id)).toEqual(['en:filled', 'sl:expired', 'tp1:filled']);
    expect(d.store.fills(id).find((f) => f.role === 'tp1')?.isMaker).toBe(true);
    expect(d.ex.openCount()).toBe(0);
  });

  it('a card with two targets keeps the first on spot (one target per list) and audits the trim', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard({ targetPrices: [D('105'), D('110')] }));
    expect(roles(d, id)).toEqual(['en:filled', 'sl:working', 'tp1:working']);
    const a = d.store.db.prepare("SELECT detail_json AS detail FROM audit_log WHERE action = 'targets.trimmed'").all();
    expect(a).toHaveLength(1);
  });

  it('moving the stop: the list is cancelled, a new OCO goes out at the new stop on the held quantity', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    await d.broker.moveStop(id, D('98'));
    expect(roles(d, id).sort()).toEqual(['en:filled', 'sl:cancelled', 'sl:working', 'tp1:cancelled', 'tp1:working']);
    expect(d.ex.listCount()).toBe(1);
    const oco = d.ex.calls.filter((c) => c.path === '/api/v3/orderList/oco');
    expect(oco.map((c) => [c.q.get('quantity'), c.q.get('belowStopPrice'), c.q.get('belowPrice'), c.q.get('abovePrice')])).toEqual([['0.4995', '98', '97.02', '110']]);
    d.ex.setPrice('BTCUSDT', '97.9');
    await d.broker.sync(id);
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'stop']);
  });

  it('a new OCO the venue refuses after the cancel → closed at market, STOP_MOVE_FAILED', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    // 100.5 is above the last price: a sell stop there would trigger at once and is refused
    await expect(d.broker.moveStop(id, D('100.5'))).rejects.toMatchObject({ code: 'STOP_MOVE_FAILED' });
    await d.broker.sync(id);
    const t = d.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'emergency']);
    expect(d.alerts).toContain('STOP_MOVE_FAILED');
    expect(btc(d).free.plus(btc(d).locked).isZero()).toBe(true);
  });

  it('a gap through the stop-limit leaves it resting: after stopFillMs the broker closes at market (STOP_GAPPED)', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    d.ex.setPrice('BTCUSDT', '93'); // triggers at 95, but the limit 94.05 is above the market: it rests
    await d.broker.sync(id);
    expect(d.store.trade(id)!.state).toBe('open');
    d.clock.advance(11_000);
    await d.broker.sync(id);
    await d.broker.sync(id);
    const t = d.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'emergency']);
    expect(d.alerts).toContain('STOP_GAPPED');
    expect(fills(d, id)).toEqual(['en:0.5', 'x:0.4995']);
    expect(d.ex.openCount()).toBe(0);
  });

  it('the price stream closes a gapped stop-limit at once: a last trade beyond its limit → market close, no wait (open item 27)', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    const sl = d.store.orders(id).find((o) => o.role === 'sl')!;
    expect(sl.price!.toFixed()).toBe('94.05'); // the stop-limit's limit, read back from the venue
    d.broker.onPrice(BTC_SPOT.id, D('94.5')); // through the trigger, above the limit: the stop-limit can still fill
    await d.broker.idle();
    expect(d.store.trade(id)!.state).toBe('open');
    d.ex.setPrice('BTCUSDT', '93'); // gaps: triggers at 95, the limit 94.05 is above the market, it rests
    const t0 = d.clock.now();
    d.broker.onPrice(BTC_SPOT.id, D('93'));
    d.broker.onPrice(BTC_SPOT.id, D('92.9')); // a second tick while the close is queued: one close only
    await d.broker.idle();
    const t = d.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'emergency']);
    expect(d.clock.now() - t0).toBeLessThan(10_000); // no stopFillMs wait, no sync needed
    expect(d.alerts.filter((a) => a === 'STOP_GAPPED')).toHaveLength(1);
    expect(fills(d, id)).toEqual(['en:0.5', 'x:0.4995']);
    expect(d.ex.openCount()).toBe(0);
    d.broker.onPrice(BTC_SPOT.id, D('90')); // closed: nothing guarded any more
    await d.broker.idle();
    expect(d.alerts.filter((a) => a === 'STOP_GAPPED')).toHaveLength(1);
  });

  it('the price-stream check leaves a stop that started filling to act', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    const sl = d.store.orders(id).find((o) => o.role === 'sl')!;
    d.ex.setPrice('BTCUSDT', '94.5'); // triggers and fills at 94.5 on the venue (the event not yet seen by the broker)
    d.broker.onPrice(BTC_SPOT.id, D('94'));
    await d.broker.idle();
    const t = d.store.trade(id)!;
    expect([t.state, t.exitReason, d.alerts.includes('STOP_GAPPED')]).toEqual(['closed', 'stop', false]);
    expect(d.store.orders(id).find((o) => o.clientId === sl.clientId)!.state).toBe('filled');
  });

  it('/panic: the list is cancelled first, then the free balance is sold at market; flat', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    await d.broker.flattenAll('panic');
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'panic']);
    expect(fills(d, id)).toEqual(['en:0.5', 'x:0.4995']);
    expect(d.ex.openCount()).toBe(0);
    expect(btc(d).free.isZero()).toBe(true);
  });

  it('the fee remainder: 0.0603 bought → 0.06023 sold; the 0.0000097 under the step stays as dust, recorded on the trade', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard({ qty: D('0.0603') }));
    expect(d.ex.byClient(d.store.orders(id)[1]!.clientId)!.origQty.toFixed()).toBe('0.06023');
    d.ex.setPrice('BTCUSDT', '110');
    await d.broker.sync(id);
    expect([d.store.trade(id)!.state, d.store.trade(id)!.exitReason]).toEqual(['closed', 'target']);
    expect(btc(d).free.toFixed()).toBe('0.0000097');
    const dust = d.store.db.prepare("SELECT detail_json AS detail FROM audit_log WHERE action = 'trade.dust'").all() as Array<{ detail: string }>;
    expect(JSON.parse(dust[0]!.detail)).toMatchObject({ qty: '0.0000097', asset: 'BTC' });
    // the fee in BTC is costed at the fill price: 0.0000603 × 100
    expect(d.store.trade(id)!.feeEntry!.toFixed()).toBe('0.00603');
  });

  it('a limit entry fills in part and keeps working: after the wait the rest is cancelled (the list ends) and what was received gets a stop', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard({ entryType: 'limit', entryPrice: D('99') }));
    expect(roles(d, id)).toEqual(['en:working', 'sl:submitting', 'tp1:submitting']);
    d.ex.partialFill(d.store.orders(id)[0]!.clientId, '0.2');
    await d.broker.sync(id);
    expect(d.store.trade(id)!.state).toBe('entering');
    d.clock.advance(31_000);
    await d.broker.sync(id);
    expect(d.store.trade(id)!.state).toBe('open');
    expect(roles(d, id).sort()).toEqual(['en:cancelled', 'sl:cancelled', 'sl:working', 'tp1:cancelled', 'tp1:working']);
    expect(d.ex.calls.filter((c) => c.path === '/api/v3/orderList/oco').map((c) => c.q.get('quantity'))).toEqual(['0.1998']);
  });

  it('a post-only entry that would take: the whole list is refused; the trade is cancelled and nothing is left', async () => {
    const d = spotDesk();
    await d.broker.openTrade(spotCard({ entryType: 'limit', entryPrice: D('100.5') })).catch(() => undefined);
    expect((d.store.db.prepare('SELECT state FROM trades').all() as Array<{ state: string }>).map((r) => r.state)).toEqual(['cancelled']);
    expect(d.store.db.prepare("SELECT DISTINCT state, last_error FROM orders").all()).toEqual([{ state: 'rejected', last_error: 'POST_ONLY_WOULD_CROSS' }]);
    expect(d.ex.openCount()).toBe(0);
  });

  it('the list ack is lost (network error after the venue ran it) → queried leg by leg, not resent → OPEN', async () => {
    const d = spotDesk();
    d.ex.faults.push({ method: 'POST', path: '/api/v3/orderList/opoco', when: 'after' });
    const id = await d.broker.openTrade(spotCard());
    expect(d.store.trade(id)!.state).toBe('open');
    expect(d.ex.calls.filter((c) => c.path === '/api/v3/orderList/opoco')).toHaveLength(1);
    expect(d.ex.listCount()).toBe(1);
  });

  it('user-stream events drive the sync: the stop triggers with no explicit sync call', async () => {
    const d = spotDesk();
    await until(() => d.ex.sockets.some((s) => s.subscribed));
    const id = await d.broker.openTrade(spotCard());
    d.ex.setPrice('BTCUSDT', '94.5'); // above the stop's limit (94.05): a gap below it would leave the stop-limit resting
    await until(() => d.store.trade(id)!.state === 'closed');
    await d.broker.idle();
    expect(d.store.trade(id)!.exitReason).toBe('stop');
    d.broker.close();
  });
});

describe('Reconciler on Binance spot (holdings: balance)', () => {
  it("the owner's own coins are not adopted and are not a mismatch", async () => {
    const d = spotDesk();
    d.ex.deposit('BTC', '1');
    const r = await d.rec.run();
    expect(r.actions).toEqual([]);
    expect(r.mismatches).toEqual([]);
    expect(d.store.activeTrades()).toHaveLength(0);
    const id = await d.broker.openTrade(spotCard());
    const r2 = await d.rec.run();
    expect([r2.mismatches, d.halts]).toEqual([[], []]);
    expect(d.store.trade(id)!.state).toBe('open');
  });

  it('a stop cancelled in the app (the list ends) is replaced on the next pass with a new OCO', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    d.ex.cancelOutside(d.store.orders(id).find((o) => o.role === 'sl')!.clientId);
    await d.rec.run();
    expect(roles(d, id).filter((x) => x.startsWith('sl'))).toEqual(['sl:cancelled', 'sl:working']);
    expect(d.ex.listCount()).toBe(1);
    expect(d.alerts).toContain('STOP_CANCELLED_OUTSIDE');
  });

  it('coins sold outside the desk (balance below what the trade holds) is a mismatch', async () => {
    const d = spotDesk();
    await d.broker.openTrade(spotCard());
    d.ex.cancelOutside(d.ex.byClient(d.store.activeTrades()[0]!.id + '-sl-1')?.clientOrderId ?? '');
    d.ex.totals.set('BTC', D('0.1'));
    d.ex.setPrice('BTCUSDT', '100');
    const r = await d.rec.run();
    expect(r.mismatches.map((m) => m.key)).toContain('size:binance-spot:BTCUSDT');
  });
});

describe('BinanceSpotExecution (WP-34)', () => {
  const TRD = 'trd_01JF00000000000000000000';
  const intent = (over: Partial<OrderIntent> = {}): OrderIntent => ({
    clientId: `${TRD}-x-1`, instrument: BTC_SPOT.id, role: 'x', side: 'sell', type: 'market', qty: D('0.3'), reduceOnly: false, closePosition: false, ...over,
  });

  it('a market sell sells at most the free balance, floored to the step', async () => {
    const { ex, x } = spot();
    ex.deposit('BTC', '0.2999903');
    const a = await x.place(intent());
    expect([a.state, a.filledQty.toFixed()]).toEqual(['filled', '0.29999']);
    expect(ex.balance('BTC').free.toFixed()).toBe('0.0000003');
  });

  it('a stop is a STOP_LOSS_LIMIT with its limit 1% beyond the trigger, on the tick', async () => {
    const { ex, x } = spot();
    ex.deposit('BTC', '1');
    const a = await x.place(intent({ clientId: `${TRD}-sl-1`, role: 'sl', type: 'stop_market', triggerPrice: D('95.55') }));
    expect(a.state).toBe('working');
    const q = ex.calls.at(-1)!.q;
    expect([q.get('type'), q.get('stopPrice'), q.get('price'), q.get('timeInForce')]).toEqual(['STOP_LOSS_LIMIT', '95.55', '94.59', 'GTC']);
  });

  it('refusals map to the reasons paper uses; NOTIONAL under $5', async () => {
    const { x } = spot();
    const a = await x.place(intent({ clientId: `${TRD}-en-1`, role: 'en', side: 'buy', type: 'limit', price: D('90'), qty: D('0.05'), tif: 'GTC' }));
    expect([a.state, a.reason]).toEqual(['rejected', 'MIN_NOTIONAL']);
    const b = await x.place(intent({ clientId: `${TRD}-en-2`, role: 'en', side: 'buy', type: 'limit', price: D('101'), qty: D('0.1'), tif: 'GTX' }));
    expect([b.state, b.reason]).toEqual(['rejected', 'POST_ONLY_WOULD_CROSS']);
  });

  it('positions are balances of known base assets (free + locked), long, with no entry price', async () => {
    const { ex, x } = spot();
    ex.deposit('BTC', '0.25');
    ex.deposit('DOGE', '100');
    const p = await x.positions();
    expect(p.map((q) => [q.instrument, q.qty.toFixed(), q.entryPrice.toFixed()])).toEqual([['binance-spot:BTCUSDT', '0.25', '0']]);
  });

  it('fills come from myTrades with the fee asset; a later read pages on from the last trade id', async () => {
    const d = spotDesk();
    const id = await d.broker.openTrade(spotCard());
    const since = d.clock.now() - 60_000;
    const f = await d.x.fills(since, BTC_SPOT.id);
    expect(f.map((x) => [x.side, x.qty.toFixed(), x.fee.toFixed(), x.feeAsset])).toEqual([['buy', '0.5', '0.0005', 'BTC']]);
    d.ex.setPrice('BTCUSDT', '110');
    const g = await d.x.fills(since, BTC_SPOT.id);
    expect(g.map((x) => [x.side, x.feeAsset])).toEqual([['buy', 'BTC'], ['sell', 'USDT']]);
    expect(d.ex.calls.filter((c) => c.path === '/api/v3/myTrades').at(-1)!.q.has('fromId')).toBe(true);
    expect(id).toBeTruthy();
  });

  it('the user stream subscribes over the WebSocket API with a signed request; a refused subscription is not connected', async () => {
    const { ex, client } = spot();
    const status: string[] = [];
    const s = new SpotUserStream({ client, logger: silent, wsApi: 'wss://fake-ws-api/ws-api/v3', wsFactory: ex.wsFactory, backoffBaseMs: 1, backoffMaxMs: 5, random: () => 0, onMessage: () => undefined, onStatus: (c, r) => status.push(`${c}:${r}`) });
    s.start();
    await until(() => s.isConnected);
    s.stop();
    ex.refuseSubscribe = true;
    const t = new SpotUserStream({ client, logger: silent, wsApi: 'wss://fake-ws-api/ws-api/v3', wsFactory: ex.wsFactory, backoffBaseMs: 1, backoffMaxMs: 5, random: () => 0, onMessage: () => undefined, onStatus: () => undefined });
    t.start();
    await until(() => ex.sockets.length === 0 || !t.isConnected);
    await new Promise((r) => setTimeout(r, 30));
    expect(t.isConnected).toBe(false);
    t.stop();
    expect(status[0]).toMatch(/^true/);
  });
});
