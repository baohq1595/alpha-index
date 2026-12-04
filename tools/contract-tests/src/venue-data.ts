import { describe, expect, it } from 'vitest';
import { isDecimal, TF_MS, type InstrumentId, type Tf, type VenueData } from '@alpha/core';

export interface VenueDataSuiteOptions {
  /** Build the adapter under test (recorded fixtures in CI). */
  make: () => VenueData | Promise<VenueData>;
  /** An instrument the fixtures cover, and a closed window for candles. */
  instrument: InstrumentId;
  tf: Tf;
  from: number;
  to: number;
}

/** Shared suite every VenueData adapter must pass (WP-38). Nothing venue-shaped may leave the adapter. */
export function venueDataContract(name: string, o: VenueDataSuiteOptions): void {
  describe(`VenueData contract: ${name}`, () => {
    it('instruments use the port shape: venue-prefixed ids, Decimals, canonical asset', async () => {
      const v = await o.make();
      const list = await v.instruments();
      expect(list.length).toBeGreaterThan(0);
      for (const i of list) {
        expect(i.id.startsWith(`${v.venue}:`)).toBe(true);
        expect(i.venue).toBe(v.venue);
        expect(i.id).toBe(`${v.venue}:${i.venueSymbol}`);
        expect(['perp', 'spot', 'alpha']).toContain(i.market);
        expect(i.canonical).toMatch(/^[A-Z0-9]+$/);
        for (const d of [i.tickSize, i.stepSize, i.minNotional]) expect(isDecimal(d)).toBe(true);
        expect(i.tickSize.gt(0) && i.stepSize.gt(0)).toBe(true);
        expect(['trading', 'halted', 'delisting', 'delisted']).toContain(i.status);
      }
      expect(list.some((i) => i.id === o.instrument)).toBe(true);
    });

    it('candles are closed, ordered, aligned, inside the window and in Decimals', async () => {
      const v = await o.make();
      const cs = await v.candles(o.instrument, o.tf, o.from, o.to);
      expect(cs.length).toBeGreaterThan(0);
      let prev = -Infinity;
      for (const c of cs) {
        expect(c.instrument).toBe(o.instrument);
        expect(c.tf).toBe(o.tf);
        expect(c.openTime).toBeGreaterThan(prev);
        prev = c.openTime;
        expect(c.openTime).toBeGreaterThanOrEqual(o.from);
        expect(c.openTime).toBeLessThanOrEqual(o.to);
        if (o.tf !== '1w') expect(c.openTime % TF_MS[o.tf]).toBe(0);
        expect(c.closeTime).toBe(c.openTime + TF_MS[o.tf] - 1);
        for (const d of [c.open, c.high, c.low, c.close, c.volume, c.quoteVolume]) expect(isDecimal(d)).toBe(true);
        expect(c.high.gte(c.low)).toBe(true);
        expect(c.high.gte(c.open) && c.high.gte(c.close) && c.low.lte(c.open) && c.low.lte(c.close)).toBe(true);
      }
    });

    it('book is sorted best-first and uncrossed', async () => {
      const v = await o.make();
      const b = await v.book(o.instrument, 20);
      expect(b.instrument).toBe(o.instrument);
      expect(b.bids.length).toBeGreaterThan(0);
      expect(b.asks.length).toBeGreaterThan(0);
      for (let k = 1; k < b.bids.length; k++) expect(b.bids[k]![0].lt(b.bids[k - 1]![0])).toBe(true);
      for (let k = 1; k < b.asks.length; k++) expect(b.asks[k]![0].gt(b.asks[k - 1]![0])).toBe(true);
      expect(b.bids[0]![0].lt(b.asks[0]![0])).toBe(true);
    });

    it('funding and open interest come back in port shape', async () => {
      const v = await o.make();
      const inst = (await v.instruments()).find((i) => i.id === o.instrument)!;
      if (inst.market !== 'perp') return;
      const f = await v.funding(o.instrument, o.from, o.to);
      for (const r of f) {
        expect(isDecimal(r.rate)).toBe(true);
        expect(r.intervalH).toBeGreaterThan(0);
      }
      const oi = await v.openInterest(o.instrument);
      expect(isDecimal(oi.oiContracts)).toBe(true);
      expect(oi.instrument).toBe(o.instrument);
    });

    it('declares a schedule', async () => {
      const v = await o.make();
      expect(v.schedule.candleSyncDelayMs).toBeGreaterThanOrEqual(0);
      expect(v.schedule.fundingIntervalH).toBeGreaterThan(0);
    });
  });
}
