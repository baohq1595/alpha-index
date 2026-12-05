import { D, type Candle, type ChartSpec, type InstrumentId, type Tf } from '@alpha/core';

const TF_MS: Record<string, number> = { '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000 };

/** A seeded random walk (mulberry32), so the golden charts never depend on market data. */
export function walk(o: { n: number; tf: Tf; start: number; px: number; vol: number; seed: number; dp: number; drift?: number }): Candle[] {
  let s = o.seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const len = TF_MS[o.tf]!;
  const out: Candle[] = [];
  let px = o.px;
  for (let i = 0; i < o.n; i++) {
    const open = px;
    const close = open * (1 + (o.drift ?? 0) + (rnd() - 0.5) * 2 * o.vol);
    const high = Math.max(open, close) * (1 + rnd() * o.vol * 0.6);
    const low = Math.min(open, close) * (1 - rnd() * o.vol * 0.6);
    const f = (x: number) => D(x.toFixed(o.dp));
    const openTime = o.start + i * len;
    out.push({ instrument: 'test:X' as InstrumentId, tf: o.tf, openTime, closeTime: openTime + len - 1, open: f(open), high: f(high), low: f(low), close: f(close), volume: D(1), quoteVolume: D(1) });
    px = close;
  }
  return out;
}

const lv = (id: string, kind: string, price: string, label?: string) => ({ id, kind, price: D(price), ...(label ? { label } : {}) });

/** The golden specs: a long card on daily bars, a short card on 4h bars with far levels, a tiny-price coin on 15m. */
export function goldenSpecs(): Record<string, ChartSpec> {
  const daily = walk({ n: 120, tf: '1d', start: Date.UTC(2026, 7, 6), px: 60000, vol: 0.025, seed: 7, dp: 1, drift: 0.002 });
  const lastD = daily.at(-1)!.close;
  const h4 = walk({ n: 90, tf: '4h', start: Date.UTC(2026, 10, 19), px: 3200, vol: 0.012, seed: 42, dp: 2, drift: -0.0008 });
  const lastH = h4.at(-1)!.close;
  const m15 = walk({ n: 160, tf: '15m', start: Date.UTC(2026, 11, 2, 12), px: 0.00001234, vol: 0.01, seed: 3, dp: 8 });
  return {
    'long-daily': {
      title: 'BTCUSDT 1d · LONG · trend@1.0.0 · paper', width: 960, height: 540, candles: daily,
      levels: [
        lv('L1', 'res', lastD.mul(1.04).toFixed(1), 'Resistance daily'),
        lv('L2', 'swing_h', lastD.mul(1.045).toFixed(1), 'Swing high 4h'),
        lv('L3', 'sup', lastD.mul(0.95).toFixed(1), 'Support daily'),
        lv('L4', 'pdl', lastD.mul(0.97).toFixed(1), "Yesterday's low"),
        lv('L5', 'poc', lastD.mul(0.99).toFixed(1), 'Most traded price'),
        lv('L6', 'val', lastD.mul(0.9).toFixed(1)),
      ],
      plan: { entry: lastD, stop: lastD.mul(0.94).toDecimalPlaces(1), targets: [lastD.mul(1.06).toDecimalPlaces(1), lastD.mul(1.12).toDecimalPlaces(1)] },
    },
    'short-4h-far-levels': {
      title: 'ETHUSDT 4h · SHORT · owner · paper', width: 960, height: 540, candles: h4,
      levels: [
        lv('L1', 'res', lastH.mul(1.02).toFixed(2), 'Resistance 4h'),
        lv('L2', 'pwh', lastH.mul(1.6).toFixed(2), "Last week's high"),
        lv('L3', 'swing_l', lastH.mul(0.3).toFixed(2), 'Swing low daily'),
        lv('L4', 'sup', lastH.mul(0.25).toFixed(2), 'Support daily'),
      ],
      plan: { entry: lastH, stop: lastH.mul(1.03).toDecimalPlaces(2) },
    },
    'tiny-price-15m': {
      title: '1000PEPEUSDT 15m · no plan', width: 800, height: 450, candles: m15,
      levels: [lv('L1', 'sess_open', m15[60]!.open.toFixed(), "Today's open"), lv('L2', 'fvg', m15.at(-1)!.close.mul(1.01).toFixed(8))],
    },
  };
}
