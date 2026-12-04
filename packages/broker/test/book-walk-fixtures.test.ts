import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { D, ManualClock, toCanonical, type OrderIntent } from '@alpha/core';
import { openDb, TradingRepo } from '@alpha/db';
import { PaperExecution, slippageCost, walkBook, type PaperFill } from '../src/index.ts';
import { book, capabilities, cid, FakeVenueData, instrument, VENUE } from './helpers.ts';

interface Fixture {
  name: string;
  instrument: { market: 'perp' | 'spot'; tickSize: string; stepSize: string; minNotional: string };
  fees: Array<{ liquidity: 'maker' | 'taker'; rate: string; effectiveFrom: number }>;
  now: number;
  book: { bids: Array<[string, string]>; asks: Array<[string, string]> };
  order: { side: 'buy' | 'sell'; type: 'market' | 'limit'; qty: string; price?: string; tif?: 'IOC'; midAtDecision?: string };
  expected:
    | { state: 'filled'; qty: string; vwap: string; notional: string; feeRate: string; fee: string; midAtDecision: string; slippage: string; levels: number }
    | { state: 'rejected'; reason: string };
}

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'book-walk');
const fixtures: Fixture[] = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
  .map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Fixture);
const c = toCanonical;

async function run(fx: Fixture, via: 'venue-data' | 'onBook') {
  const inst = instrument({ market: fx.instrument.market, tickSize: D(fx.instrument.tickSize), stepSize: D(fx.instrument.stepSize), minNotional: D(fx.instrument.minNotional) });
  const repo = new TradingRepo(openDb(':memory:', 'trading'));
  for (const f of fx.fees) repo.addFee(VENUE, f.liquidity, f.rate, 0.1, f.effectiveFrom);
  const data = new FakeVenueData([inst]);
  const b = book(inst.id, fx.book.bids, fx.book.asks, fx.now);
  data.set(b);
  const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: [inst], fees: repo, clock: new ManualClock(fx.now), ...(via === 'venue-data' ? { books: data } : {}) });
  if (via === 'onBook') paper.onBook(b);
  const intent: OrderIntent = {
    clientId: cid('en'), instrument: inst.id, role: 'en', side: fx.order.side, type: fx.order.type, qty: D(fx.order.qty), reduceOnly: false, closePosition: false,
    ...(fx.order.price ? { price: D(fx.order.price) } : {}), ...(fx.order.tif ? { tif: fx.order.tif } : {}),
    ...(fx.order.midAtDecision ? { midAtDecision: D(fx.order.midAtDecision) } : {}),
  };
  const ack = await paper.place(intent);
  return { ack, fills: (await paper.fills(0)) as PaperFill[], positions: await paper.positions(), b };
}

describe('paper fills match hand book-walks', () => {
  it('has at least 10 filled fixtures and the rejection fixtures', () => {
    expect(fixtures.filter((f) => f.expected.state === 'filled').length).toBeGreaterThanOrEqual(10);
    expect(fixtures.filter((f) => f.expected.state === 'rejected').length).toBeGreaterThanOrEqual(1);
  });

  for (const fx of fixtures) {
    for (const via of ['venue-data', 'onBook'] as const) {
      it(`${fx.name} (book via ${via})`, async () => {
        const { ack, fills, positions, b } = await run(fx, via);
        const e = fx.expected;
        expect(ack.state).toBe(e.state);
        if (e.state === 'rejected') {
          expect(ack.reason).toBe(e.reason);
          expect(fills).toHaveLength(0); // never partially fabricated
          expect(positions).toHaveLength(0);
          return;
        }
        expect(fills).toHaveLength(1);
        const f = fills[0]!;
        expect(c(f.qty)).toBe(c(e.qty));
        expect(c(f.price)).toBe(c(e.vwap));
        expect(c(ack.avgPrice!)).toBe(c(e.vwap));
        expect(c(f.notional)).toBe(c(e.notional));
        expect(c(f.feeRate)).toBe(c(e.feeRate));
        expect(c(f.fee)).toBe(c(e.fee));
        expect(c(f.midAtDecision)).toBe(c(e.midAtDecision));
        expect(c(slippageCost(f.side, f.price, f.qty, f.midAtDecision))).toBe(c(e.slippage));
        expect(f.isMaker).toBe(false);
        // the pure walk agrees on how many levels were consumed
        const w = walkBook(b, fx.order.side, D(e.qty), { depth: 20, ...(fx.order.price ? { limit: D(fx.order.price) } : {}) });
        expect(w.levels).toBe(e.levels);
        // the position is the fill, signed
        const signed = fx.order.side === 'buy' ? D(e.qty) : D(e.qty).neg();
        expect(c(positions[0]!.qty)).toBe(c(signed));
      });
    }
  }
});
