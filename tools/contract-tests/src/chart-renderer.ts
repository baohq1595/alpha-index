import { describe, expect, it } from 'vitest';
import { D, type Candle, type ChartRenderer, type ChartSpec, type InstrumentId } from '@alpha/core';

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** width and height from the PNG's IHDR chunk (bytes 16–23, big-endian) */
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}

function candles(n: number): Candle[] {
  const out: Candle[] = [];
  let px = 100;
  for (let i = 0; i < n; i++) {
    const open = px;
    const close = px + Math.sin(i / 3) * 2;
    const t = Date.UTC(2026, 0, 1) + i * 3_600_000;
    out.push({
      instrument: 'test:X' as InstrumentId, tf: '1h', openTime: t, closeTime: t + 3_599_999,
      open: D(open.toFixed(2)), high: D((Math.max(open, close) + 1).toFixed(2)), low: D((Math.min(open, close) - 1).toFixed(2)), close: D(close.toFixed(2)),
      volume: D(1), quoteVolume: D(1),
    });
    px = close;
  }
  return out;
}

export const contractSpec = (o: Partial<ChartSpec> = {}): ChartSpec => ({
  title: 'TEST 1h',
  candles: candles(60),
  levels: [{ id: 'L1', kind: 'res', price: D('104'), label: 'Resistance 1h' }, { id: 'L2', kind: 'sup', price: D('96') }],
  plan: { entry: D('100'), stop: D('97'), targets: [D('106')] },
  width: 640,
  height: 360,
  ...o,
});

/** Shared ChartRenderer suite: PNG bytes at the asked size, deterministic, plan and levels drawn, empty specs allowed. */
export function chartRendererContract(name: string, make: () => Promise<ChartRenderer> | ChartRenderer): void {
  describe(`ChartRenderer contract: ${name}`, () => {
    it('returns a PNG of the asked size', async () => {
      const r = await make();
      expect(r.id).toMatch(/\S/);
      const png = await r.render(contractSpec());
      expect(Array.from(png.slice(0, 8))).toEqual(PNG_SIGNATURE);
      expect(pngSize(png)).toEqual({ width: 640, height: 360 });
      expect(pngSize(await r.render(contractSpec({ width: 300, height: 500 })))).toEqual({ width: 300, height: 500 });
    });

    it('is deterministic: the same spec gives the same bytes', async () => {
      const r = await make();
      const a = await r.render(contractSpec());
      const b = await r.render(contractSpec());
      expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    });

    it('draws the plan layer and the levels (changing them changes the image)', async () => {
      const r = await make();
      const base = Buffer.from(await r.render(contractSpec()));
      expect(base.equals(Buffer.from(await r.render(contractSpec({ plan: undefined }))))).toBe(false);
      expect(base.equals(Buffer.from(await r.render(contractSpec({ levels: [] }))))).toBe(false);
    });

    it('renders without candles, levels or a plan', async () => {
      const r = await make();
      const png = await r.render(contractSpec({ candles: [], levels: [], plan: undefined }));
      expect(Array.from(png.slice(0, 8))).toEqual(PNG_SIGNATURE);
    });

    it('refuses a size that is not a positive integer', async () => {
      const r = await make();
      await expect(r.render(contractSpec({ width: 0 }))).rejects.toThrow();
      await expect(r.render(contractSpec({ height: Number.NaN }))).rejects.toThrow();
    });
  });
}
