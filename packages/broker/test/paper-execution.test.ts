import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { D, floorToStep, toCanonical, type OrderIntent, type VenueEvent } from '@alpha/core';
import { venueExecutionContract } from '@alpha/contract-tests';
import { PaperExecution, walkBook, type PaperFill } from '../src/index.ts';
import { book, capabilities, cid, instrument, paperSetup, tradingRepo, VENUE } from './helpers.ts';
import { ManualClock } from '@alpha/core';

const inst = instrument();
const c = toCanonical;

venueExecutionContract('paper on a fake venue', {
  make: () => {
    const { paper, data } = paperSetup();
    data.set(book(inst.id, [['99.9', '5']], [['100.1', '5']]));
    return paper;
  },
  instrument: inst,
  restingBuyPrice: '90',
  qty: '0.5',
});

const intent = (over: Partial<OrderIntent>): OrderIntent => ({
  clientId: cid('en'), instrument: inst.id, role: 'en', side: 'buy', type: 'market', qty: D('1'), reduceOnly: false, closePosition: false, ...over,
});

function setup(caps = {}) {
  const s = paperSetup({ caps });
  s.data.set(book(inst.id, [['99.9', '5'], ['99.8', '5']], [['100.1', '5'], ['100.2', '5']]));
  return s;
}

describe('PaperExecution', () => {
  it('rejects a post-only limit that would cross; rests one that would not', async () => {
    const { paper } = setup();
    const cross = await paper.place(intent({ clientId: cid('en', 1), type: 'limit', tif: 'GTX', price: D('100.1') }));
    expect(cross).toMatchObject({ state: 'rejected', reason: 'POST_ONLY_WOULD_CROSS' });
    const rest = await paper.place(intent({ clientId: cid('en', 2), type: 'limit', tif: 'GTX', price: D('100') }));
    expect(rest.state).toBe('working');
    expect(await paper.fills(0)).toHaveLength(0);
  });

  it('fills a resting limit as maker at its price when a later book crosses it', async () => {
    const { paper } = setup();
    await paper.place(intent({ type: 'limit', tif: 'GTX', price: D('100'), qty: D('2') }));
    paper.onBook(book(inst.id, [['99.8', '5']], [['100.05', '5']])); // ask 100.05 > 100: no fill
    expect(await paper.fills(0)).toHaveLength(0);
    paper.onBook(book(inst.id, [['99.8', '5']], [['99.95', '5']]));
    const [f] = (await paper.fills(0)) as PaperFill[];
    expect(f).toMatchObject({ isMaker: true });
    expect(c(f!.price)).toBe('100');
    expect(c(f!.fee)).toBe('0.04'); // 200 x 0.0002
    expect(c(f!.midAtDecision)).toBe('100'); // no decision mid on the intent → the limit price: zero slippage
    expect((await paper.query(cid('en')))!.state).toBe('filled');
  });

  it('fills a resting limit when a trade prints through it', async () => {
    const { paper } = setup();
    await paper.place(intent({ type: 'limit', tif: 'GTX', price: D('100'), qty: D('1') }));
    await paper.onTrade(inst.id, D('100')); // at the price: not through
    expect(await paper.fills(0)).toHaveLength(0);
    await paper.onTrade(inst.id, D('99.9'));
    expect(await paper.fills(0)).toHaveLength(1);
  });

  it('GTC limit that crosses takes within the limit as taker and rests the remainder', async () => {
    const { paper } = setup();
    const a = await paper.place(intent({ type: 'limit', tif: 'GTC', price: D('100.1'), qty: D('7') }));
    expect(a.state).toBe('partially_filled');
    expect(c(a.filledQty)).toBe('5');
    expect((await paper.openOrders()).map((o) => o.clientId)).toEqual([cid('en')]);
  });

  it('stop_market triggers on mark price per workingType and walks the book as taker', async () => {
    const { paper, data } = setup();
    await paper.place(intent({ qty: D('1') })); // long 1 @ 100.1
    await paper.place(intent({ clientId: cid('sl'), role: 'sl', side: 'sell', type: 'stop_market', triggerPrice: D('95'), closePosition: true, qty: undefined, workingType: 'mark' }));
    await paper.onTrade(inst.id, D('94')); // last price does not trigger a mark stop
    expect((await paper.query(cid('sl')))!.state).toBe('working');
    data.set(book(inst.id, [['94.9', '0.4'], ['94.8', '5']], [['95.1', '5']]));
    await paper.onMarkPrice(inst.id, D('95'));
    const s = (await paper.query(cid('sl')))!;
    expect(s.state).toBe('filled');
    const f = ((await paper.fills(0)) as PaperFill[]).find((x) => x.clientId === cid('sl'))!;
    // 0.4 @ 94.9 = 37.96; 0.6 @ 94.8 = 56.88 → 94.84 VWAP, mid at trigger (94.9+95.1)/2 = 95
    expect(c(f.price)).toBe('94.84');
    expect(c(f.midAtDecision)).toBe('95');
    expect(f.isMaker).toBe(false);
    expect(await paper.positions()).toHaveLength(0);
  });

  it('rejects a stop that would trigger immediately and a trigger type the venue lacks', async () => {
    const { paper } = setup({ stopTrigger: ['mark'] });
    await paper.place(intent({}));
    await paper.onMarkPrice(inst.id, D('94'));
    const a = await paper.place(intent({ clientId: cid('sl'), side: 'sell', type: 'stop_market', triggerPrice: D('95'), closePosition: true, qty: undefined }));
    expect(a).toMatchObject({ state: 'rejected', reason: 'WOULD_IMMEDIATELY_TRIGGER' });
    const b = await paper.place(intent({ clientId: cid('sl', 2), side: 'sell', type: 'stop_market', triggerPrice: D('90'), closePosition: true, qty: undefined, workingType: 'last' }));
    expect(b).toMatchObject({ state: 'rejected', reason: 'TRIGGER_TYPE_UNSUPPORTED' });
  });

  it('reduce-only never opens or increases a position; reduce-only orders expire when flat', async () => {
    const { paper } = setup();
    expect(await paper.place(intent({ clientId: cid('x'), side: 'sell', reduceOnly: true }))).toMatchObject({ state: 'rejected', reason: 'REDUCE_ONLY_NO_POSITION' });
    await paper.place(intent({ qty: D('1') }));
    await paper.place(intent({ clientId: cid('tp1'), role: 'tp1', side: 'sell', type: 'limit', tif: 'GTX', price: D('110'), qty: D('1'), reduceOnly: true }));
    const x = await paper.place(intent({ clientId: cid('x', 2), role: 'x', side: 'sell', qty: D('3'), reduceOnly: true })); // clipped to 1
    expect(c(x.filledQty)).toBe('1');
    expect(await paper.positions()).toHaveLength(0);
    expect((await paper.query(cid('tp1')))).toMatchObject({ state: 'expired', reason: 'POSITION_CLOSED' });
  });

  it('is idempotent on clientId even for rejected orders', async () => {
    const { paper } = setup();
    const a = await paper.place(intent({ qty: D('100') }));
    expect(a).toMatchObject({ state: 'rejected', reason: 'INSUFFICIENT_DEPTH' });
    const b = await paper.place(intent({ qty: D('1') }));
    expect(b).toEqual(a);
  });

  it('respects capabilities of the simulated venue', async () => {
    const { paper } = setup({ marketOrders: false, postOnly: false, closePositionStop: false });
    expect((await paper.place(intent({}))).reason).toBe('MARKET_ORDERS_UNSUPPORTED');
    expect((await paper.place(intent({ clientId: cid('en', 2), type: 'limit', tif: 'GTX', price: D('90') }))).reason).toBe('POST_ONLY_UNSUPPORTED');
    expect((await paper.place(intent({ clientId: cid('sl'), side: 'sell', type: 'stop_market', triggerPrice: D('90'), closePosition: true, qty: undefined }))).reason).toBe('CLOSE_POSITION_UNSUPPORTED');
    expect((await paper.place(intent({ clientId: 'bad id with spaces' }))).reason).toBe('BAD_CLIENT_ID');
  });

  it('rounds price toward safety and quantity down', async () => {
    const { paper } = setup();
    const b = await paper.place(intent({ type: 'limit', tif: 'GTX', price: D('99.99'), qty: D('0.0019') }));
    expect(c(b.price!)).toBe('99.9');
    expect(c(b.qty!)).toBe('0.001');
    const sl = await paper.place(intent({ clientId: cid('sl'), side: 'sell', type: 'stop_market', triggerPrice: D('95.01'), qty: D('1'), reduceOnly: false }));
    expect(c(sl.triggerPrice!)).toBe('95.1'); // a sell stop rounds up, toward the entry
  });

  it('rejects below min notional and without a fee schedule', async () => {
    const { paper } = setup();
    expect((await paper.place(intent({ type: 'limit', tif: 'GTX', price: D('90'), qty: D('0.05') }))).reason).toBe('MIN_NOTIONAL');
    const clock = new ManualClock(0);
    const p2 = new PaperExecution({ venue: 'v2', capabilities: capabilities(), instruments: [instrument({ id: 'v2:X', venue: 'v2' })], fees: tradingRepo(), clock });
    expect((await p2.place(intent({ instrument: 'v2:X', type: 'limit', tif: 'GTX', price: D('90') }))).reason).toBe('NO_FEE_SCHEDULE');
  });

  it('modifies a stop trigger in place only when the venue can', async () => {
    const no = setup();
    await no.paper.place(intent({}));
    await no.paper.place(intent({ clientId: cid('sl'), side: 'sell', type: 'stop_market', triggerPrice: D('95'), closePosition: true, qty: undefined }));
    await expect(no.paper.modify(cid('sl'), { triggerPrice: D('97') })).rejects.toThrow(/MODIFY_UNSUPPORTED/);
    const yes = setup({ modifyTrigger: true });
    await yes.paper.place(intent({}));
    await yes.paper.place(intent({ clientId: cid('sl'), side: 'sell', type: 'stop_market', triggerPrice: D('95'), closePosition: true, qty: undefined }));
    expect(c((await yes.paper.modify(cid('sl'), { triggerPrice: D('97') })).triggerPrice!)).toBe('97');
  });

  it('applies funding signed by side and emits it with the rate', async () => {
    const { paper } = setup();
    const events: VenueEvent[] = [];
    paper.userStream((e) => events.push(e));
    await paper.place(intent({ side: 'sell', qty: D('2') })); // short 2
    const amt = paper.applyFunding(inst.id, D('0.0001'), D('100'));
    expect(c(amt)).toBe('0.02'); // short receives 2 x 100 x 0.0001
    const f = events.find((e) => e.kind === 'funding') as { rate: unknown } | undefined;
    expect(f && c(f.rate as never)).toBe('0.0001');
    // the event is stamped with the settlement time when given (the store keys payments by trade and time), so a
    // replay whose clock is past two settlements still records both
    paper.applyFunding(inst.id, D('0.0001'), D('100'), 1_000);
    paper.applyFunding(inst.id, D('0.0001'), D('100'), 2_000);
    expect(events.filter((e) => e.kind === 'funding').map((e) => e.ts).slice(1)).toEqual([1_000, 2_000]);
  });

  it('tracks signed positions with average entry across adds, reductions and flips', async () => {
    const { paper } = setup();
    await paper.place(intent({ clientId: cid('en', 1), qty: D('1') })); // +1 @ 100.1
    await paper.place(intent({ clientId: cid('en', 2), qty: D('1') })); // +1 @ 100.1
    let [p] = await paper.positions();
    expect(c(p!.qty)).toBe('2');
    expect(c(p!.entryPrice)).toBe('100.1');
    await paper.place(intent({ clientId: cid('x', 1), side: 'sell', qty: D('3') })); // 3 @ 99.9 → -1 @ 99.9
    [p] = await paper.positions();
    expect(c(p!.qty)).toBe('-1');
    expect(c(p!.entryPrice)).toBe('99.9');
  });

  it('uses only books pushed with onBook when there is no book source', async () => {
    const { paper } = paperSetup({ withSource: false });
    expect((await paper.place(intent({}))).reason).toBe('NO_BOOK');
    paper.onBook(book(inst.id, [['99', '1']], [['101', '1']]));
    expect((await paper.place(intent({ clientId: cid('en', 2) }))).state).toBe('filled');
    expect(VENUE).toBe(paper.venue);
  });
});

describe('properties', () => {
  // ascending ask ladder: best first, strictly increasing prices, positive sizes (integers scaled to decimals)
  const ladder = fc.array(fc.tuple(fc.integer({ min: 1, max: 500 }), fc.integer({ min: 1, max: 10_000 })), { minLength: 1, maxLength: 20 })
    .map((steps) => {
      let p = D('1000');
      return steps.map(([gap, size]) => {
        p = p.plus(D(gap).div(100));
        return [p, D(size).div(1000)] as const;
      });
    });

  it('a walked buy VWAP is between the best ask and the worst level consumed', () => {
    fc.assert(fc.property(ladder, fc.double({ min: 0.0001, max: 1, noNaN: true }), (asks, frac) => {
      const depth = asks.reduce((a, [, q]) => a.plus(q), D(0));
      const qty = floorToStep(depth.mul(frac), '0.001');
      fc.pre(qty.gt(0));
      const w = walkBook({ bids: [], asks }, 'buy', qty);
      expect(w.complete).toBe(true);
      expect(w.vwap!.gte(asks[0]![0])).toBe(true);
      expect(w.vwap!.lte(w.worstPrice!)).toBe(true);
      expect(w.filledQty.eq(qty)).toBe(true);
    }));
  });

  it('more than the visible depth never fills', () => {
    fc.assert(fc.property(ladder, fc.integer({ min: 1, max: 1000 }), (asks, extra) => {
      const depth = asks.reduce((a, [, q]) => a.plus(q), D(0));
      expect(walkBook({ bids: [], asks }, 'buy', depth.plus(D(extra).div(1000))).complete).toBe(false);
    }));
  });

  it('floor rounding never increases quantity and loses less than one step', () => {
    const steps = fc.constantFrom('1', '0.1', '0.01', '0.001', '0.00001', '5', '0.25');
    fc.assert(fc.property(fc.integer({ min: 0, max: 10 ** 12 }), fc.integer({ min: 0, max: 12 }), steps, (n, scale, step) => {
      const q = D(n).div(D(10).pow(scale));
      const r = floorToStep(q, step);
      expect(r.lte(q)).toBe(true);
      expect(q.minus(r).lt(D(step))).toBe(true);
      expect(r.div(step).isInteger()).toBe(true);
    }));
  });
});
