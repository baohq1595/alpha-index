import { describe, expect, it } from 'vitest';
import { D, type Instrument, type VenueExecution } from '@alpha/core';

export interface VenueExecutionSuiteOptions {
  make: () => VenueExecution | Promise<VenueExecution>;
  instrument: Instrument;
  /** A limit price that rests (does not fill) and a size above minNotional. */
  restingBuyPrice: string;
  qty: string;
}

/** Shared suite every VenueExecution adapter must pass (paper in CI; live adapters on testnet nightly). */
export function venueExecutionContract(name: string, o: VenueExecutionSuiteOptions): void {
  describe(`VenueExecution contract: ${name}`, () => {
    it('declares capabilities', async () => {
      const x = await o.make();
      expect(x.capabilities.maxOpenOrders).toBeGreaterThan(0);
      expect(x.capabilities.clientId.maxLen).toBeGreaterThanOrEqual(32);
      expect(new RegExp(x.capabilities.clientId.pattern).test('trd_01JF00000000000000000000-en-1')).toBe(true);
    });

    it('place is idempotent on clientId; query and cancel round-trip', async () => {
      const x = await o.make();
      await x.prepare(o.instrument, 2, 'isolated');
      const intent = {
        clientId: 'trd_01JF00000000000000000000-en-1', instrument: o.instrument.id, role: 'en' as const, side: 'buy' as const,
        type: 'limit' as const, qty: D(o.qty), price: D(o.restingBuyPrice), tif: 'GTC' as const, reduceOnly: false, closePosition: false,
      };
      const a = await x.place(intent);
      const b = await x.place(intent);
      expect(b.clientId).toBe(a.clientId);
      expect(b.exchangeId).toBe(a.exchangeId);
      expect((await x.openOrders()).filter((s) => s.clientId === intent.clientId)).toHaveLength(1);
      const q = await x.query(intent.clientId);
      expect(q?.state).toBe('working');
      await x.cancel(intent.clientId);
      expect((await x.query(intent.clientId))?.state).toBe('cancelled');
      expect(await x.query('does-not-exist')).toBeNull();
    });

    it('positions use signed Decimal quantities', async () => {
      const x = await o.make();
      for (const p of await x.positions()) expect(p.qty.isZero()).toBe(false);
    });
  });
}
