import { describe, expect, it } from 'vitest';
import { D, ManualClock, TF_MS, type InstrumentId, type MarketEvent } from '@alpha/core';
import { venueDataContract } from '@alpha/contract-tests';
import { canonicalOf, HyperliquidVenueData, venuePrice } from '../src/index.ts';
import { fakeStream, fixture, fixtureRequest, RECORDED_AT, silent } from './fake-transport.ts';

/**
 * WP-42 on the public testnet responses recorded on 6 Dec 2026 (same shapes as mainnet). No network in tests.
 */
const BTC = 'hyperliquid:BTC' as InstrumentId;
const H1 = fixture<Array<{ t: number }>>('candleSnapshot-BTC-1h');
const make = (o: { now?: number; stream?: ReturnType<typeof fakeStream>; request?: ReturnType<typeof fixtureRequest>; weightPerMinute?: number; clock?: ManualClock } = {}) => {
  const clock = o.clock ?? new ManualClock(o.now ?? RECORDED_AT);
  return new HyperliquidVenueData({
    clock, logger: silent, request: o.request ?? fixtureRequest(), stream: () => o.stream ?? fakeStream(),
    weightPerMinute: o.weightPerMinute, sleep: async (ms) => clock.advance(ms),
  });
};

venueDataContract('hyperliquid (recorded testnet responses)', {
  make: () => make(),
  instrument: BTC,
  tf: '1h',
  from: H1[0]!.t,
  to: H1.at(-1)!.t, // the forming bar is in the window; the adapter must drop it
});

describe('HyperliquidVenueData (WP-42)', () => {
  it('instruments: coin as symbol, USDC, rounding from szDecimals, k-coins are 1,000 units, delisted kept', async () => {
    const all = await make().instruments();
    expect(all).toHaveLength(213);
    const btc = all.find((i) => i.id === BTC)!;
    expect([btc.venueSymbol, btc.canonical, btc.quote, btc.settle, btc.maxLeverage, btc.minNotional.toFixed()]).toEqual(['BTC', 'BTC', 'USDC', 'USDC', 40, '10']);
    // szDecimals 5: sizes in 0.00001, prices at most 6 − 5 = 1 decimal and 5 significant figures
    expect([btc.stepSize.toFixed(), btc.tickSize.toFixed(), btc.priceRule]).toEqual(['0.00001', '0.1', { maxSigFigs: 5, maxDecimals: 1 }]);
    expect(all.find((i) => i.venueSymbol === 'kPEPE')!.canonical).toBe('PEPE');
    expect(all.find((i) => i.venueSymbol === 'MATIC')!.status).toBe('delisted');
    expect(canonicalOf('kBONK')).toBe('BONK');
    expect(await make().assetIndex(BTC)).toBe(3);
  });

  it('listedAt: the open of the first daily candle (no listing time from the venue); null without candles', async () => {
    const D1 = fixture<Array<{ t: number }>>('candleSnapshot-BTC-1d');
    expect(await make().listedAt(BTC)).toBe(Math.min(...D1.map((c) => c.t)));
    expect(await make().listedAt('hyperliquid:ETH' as InstrumentId)).toBeNull();
  });

  it('candles: the forming bar is dropped; quote volume is base volume × typical price', async () => {
    const cs = await make().candles(BTC, '1h', H1[0]!.t, H1.at(-1)!.t);
    expect(cs).toHaveLength(H1.length - 1);
    expect(cs.at(-1)!.closeTime).toBeLessThan(RECORDED_AT);
    const c = cs[0]!;
    expect([c.open.toFixed(), c.close.toFixed(), c.volume.toFixed()]).toEqual(['41508', '42478', '2.3345']);
    expect(c.quoteVolume.toFixed(4)).toBe(D('2.3345').mul(D('43275').plus('41032').plus('42478')).div(3).toFixed(4));
  });

  it('formingCandle: the candle that is still open; null when the venue has none for the current bar', async () => {
    const c = await make().formingCandle(BTC, '1h');
    expect(c!.openTime).toBe(H1.at(-1)!.t);
    expect(c!.closeTime).toBeGreaterThanOrEqual(RECORDED_AT);
    expect(await make({ now: H1.at(-1)!.t + 2 * TF_MS['1h'] }).formingCandle(BTC, '1h')).toBeNull();
  });

  it('funding is hourly; open interest is coins × mark from the asset contexts; the book has 20 levels a side', async () => {
    const v = make();
    const f = await v.funding(BTC, 0, RECORDED_AT);
    expect(f.map((r) => [r.rate.toFixed(), r.intervalH])).toEqual(Array(6).fill(['0.0000125', 1]));
    const oi = await v.openInterest(BTC);
    expect([oi.oiContracts.toFixed(), oi.oiUsd.toFixed()]).toEqual(['59.92564', D('59.92564').mul('46864').toFixed()]);
    const b = await v.book(BTC, 5);
    expect([b.bids.length, b.asks.length, b.bids[0]![0].toFixed()]).toEqual([5, 5, '46889']);
  });

  it('one asset-context read serves instruments, open interest and the asset index for 10 s', async () => {
    const req = fixtureRequest();
    const clock = new ManualClock(RECORDED_AT);
    const v = make({ request: req, clock });
    await v.openInterest(BTC);
    await v.assetIndex(BTC);
    clock.advance(9_000);
    await v.openInterest(BTC);
    expect(req.calls.filter((c) => c.type === 'metaAndAssetCtxs')).toHaveLength(1);
    clock.advance(2_000);
    await v.openInterest(BTC);
    expect(req.calls.filter((c) => c.type === 'metaAndAssetCtxs')).toHaveLength(2);
  });

  it('request weight: a call that would pass the per-minute budget waits for the window to move', async () => {
    const clock = new ManualClock(RECORDED_AT);
    const v = make({ clock, weightPerMinute: 50 });
    await v.book(BTC, 5); // 2
    await v.openInterest(BTC); // 20
    await v.candles(BTC, '1h', H1[0]!.t, H1.at(-1)!.t); // 20 + 84: over 50, waits
    expect(clock.now()).toBeGreaterThanOrEqual(RECORDED_AT + 60_000);
  });

  it('prices are cut to 5 significant figures and the decimal limit, in the direction asked (docs examples)', () => {
    const r1 = { maxSigFigs: 5, maxDecimals: 6 };
    expect([venuePrice(D('1234.56'), r1, 'down').toFixed(), venuePrice(D('1234.56'), r1, 'up').toFixed()]).toEqual(['1234.5', '1234.6']);
    expect([venuePrice(D('0.0012345'), r1, 'down').toFixed(), venuePrice(D('0.0012345'), r1, 'up').toFixed()]).toEqual(['0.001234', '0.001235']);
    expect(venuePrice(D('0.012345'), { maxSigFigs: 5, maxDecimals: 5 }, 'down').toFixed()).toBe('0.01234');
    expect([venuePrice(D('123456.7'), r1, 'down').toFixed(), venuePrice(D('123456.7'), r1, 'up').toFixed()]).toEqual(['123456', '123457']);
    expect(venuePrice(D('46864.25'), { maxSigFigs: 5, maxDecimals: 1 }, 'up').toFixed()).toBe('46865');
    expect(venuePrice(D('12'), r1, 'down').toFixed()).toBe('12');
  });
});

describe('HyperliquidVenueData streams (recorded testnet messages)', () => {
  it('marks: every perp from assetCtxs (one message for all, about every 15 s); watched coins also from activeAssetCtx', async () => {
    const s = fakeStream();
    const ev: MarketEvent[] = [];
    const stop = make({ stream: s }).subscribe([{ kind: 'markPrice' }, { kind: 'depth', instrument: BTC }], (e) => ev.push(e));
    await new Promise((r) => setTimeout(r, 0));
    expect(s.subs.filter((x) => x.type === 'activeAssetCtx').map((x) => x.coin)).toEqual(['BTC']); // the watch list only
    expect(s.subs.filter((x) => x.type === 'assetCtxs')).toHaveLength(1);
    s.push('assetCtxs', fixture<unknown[]>('ws-assetCtxs')[0]);
    await new Promise((r) => setTimeout(r, 0));
    const marks = ev.filter((e) => e.kind === 'markPrice');
    const delisted = fixture<[{ universe: Array<{ isDelisted?: boolean }> }]>('metaAndAssetCtxs')[0].universe.filter((u) => u.isDelisted).length;
    expect([delisted, marks.length]).toEqual([54, 213 - 54]); // every coin but the delisted ones
    expect(marks.some((e) => e.kind === 'markPrice' && e.instrument === 'hyperliquid:MATIC')).toBe(false);
    const btc = marks.find((e) => e.kind === 'markPrice' && e.instrument === BTC);
    const recorded = fixture<Array<{ ctxs: Array<{ markPx: string }> }>>('ws-assetCtxs')[0]!.ctxs[3]!.markPx; // BTC is asset 3
    expect(btc?.kind === 'markPrice' && btc.price.toFixed()).toBe(D(recorded).toFixed());
    ev.length = 0;
    s.push('activeAssetCtx', fixture<unknown[]>('ws-activeAssetCtx')[0]);
    expect(ev.map((e) => e.kind === 'markPrice' && [e.instrument, e.price.toFixed(), e.fundingRate?.toFixed()])).toEqual([[BTC, '46864', '0.0000125']]);
    stop();
    expect(s.closed).toBe(true);
  });

  it('klines: the stream sends only the open bar; the bar is reported closed when the next bar starts', async () => {
    const s = fakeStream();
    const ev: MarketEvent[] = [];
    make({ stream: s }).subscribe([{ kind: 'kline', instrument: BTC, tf: '15m' }], (e) => ev.push(e));
    await new Promise((r) => setTimeout(r, 0));
    // the recorded 1m messages, relabelled as 15m bars: two bars, the first updated many times
    const msgs = fixture<Array<{ t: number; T: number; i: string }>>('ws-candle');
    const base = msgs[0]!.t;
    const align = base - (base % 900_000);
    for (const m of msgs) s.push('candle', { ...m, i: '15m', t: align + ((m.t - base) / 60_000) * 900_000, T: align + ((m.t - base) / 60_000 + 1) * 900_000 - 1 });
    const closed = ev.filter((e) => e.kind === 'kline' && e.closed);
    expect(closed).toHaveLength(1);
    const c = closed[0]!.kind === 'kline' ? closed[0]!.candle : null;
    const lastOfFirst = msgs.filter((m) => m.t === base).at(-1) as unknown as { c: string };
    expect([c!.openTime, c!.close.toFixed()]).toEqual([align, D(lastOfFirst.c).toFixed()]);
    expect(ev.filter((e) => e.kind === 'kline' && !e.closed).length).toBe(msgs.length);
  });

  it('depth events are the top of book from bbo; connection status comes through; unsubscribing closes the connection', async () => {
    const s = fakeStream();
    const ev: MarketEvent[] = [];
    const stop = make({ stream: s }).subscribe([{ kind: 'depth', instrument: BTC }], (e) => ev.push(e));
    await new Promise((r) => setTimeout(r, 0));
    expect(s.subs.map((x) => x.type)).toEqual(['bbo']);
    s.push('bbo', fixture<unknown[]>('ws-bbo')[0]);
    s.status(false);
    expect(ev.map((e) => e.kind)).toEqual(['depth', 'status']);
    const b = ev[0]!.kind === 'depth' ? ev[0]!.book : null;
    expect([b!.ts, b!.bids.map((l) => l[0].toFixed()), b!.asks.map((l) => l[0].toFixed())]).toEqual([1796566061498, ['47066'], ['47075']]);
    stop();
    expect(s.closed).toBe(true);
    expect(() => make().subscribe([{ kind: 'depth', instrument: 'binance-usdm:BTCUSDT' as InstrumentId }], () => undefined)).toThrow(/not a hyperliquid instrument/);
  });
});
