// tools/vision-smoke (WP-36): one real chart-vision call on a synthetic chart whose levels are known.
//   pnpm vision-smoke [--out chart.png]
// Draws 120 1h bars between a support and a resistance with the canvas renderer, plus a plan stop on no level, sends
// the PNG to the configured `vision` model and prints the code-checked report and the cost. The stop must come back
// flagged and the two levels matched. One call, well under $0.01 on gemini-3.5-flash-lite.
import { existsSync, writeFileSync } from 'node:fs';
import { createLogger, D, loadConfig, ManualClock, type Candle, type Level } from '@alpha/core';
import { LlmRepo, openDb, TradingRepo } from '@alpha/db';
import { readChart } from '@alpha/llm';
import type { Rendered, Snapshot } from '@alpha/snapshot';
import { CanvasChartRenderer } from '@alpha/adapter-chart-canvas';
import { buildLlm } from '../../../apps/server/src/llm.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : undefined;
const cfg = loadConfig({ ...process.env, NOTIFIERS: '' });
const log = createLogger({ level: 'warn', name: 'vision-smoke' });
const now = Date.now();
const H = 3_600_000;
const t0 = Math.floor(now / H) * H - 120 * H;

// a bounded random walk between 98,000 and 102,000, ending near 100,000 (seeded, so every run draws the same chart)
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
let px = 99_000;
const candles: Candle[] = [];
for (let i = 0; i < 120; i++) {
  const o = px;
  px = Math.min(101_800, Math.max(98_200, px + (rnd() - 0.48) * 600));
  if (i > 110) px += (100_000 - px) * 0.3;
  const hi = Math.max(o, px) + rnd() * 150;
  const lo = Math.min(o, px) - rnd() * 150;
  candles.push({ instrument: 'binance-usdm:BTCUSDT', tf: '1h', openTime: t0 + i * H, closeTime: t0 + (i + 1) * H - 1, open: D(o.toFixed(1)), high: D(hi.toFixed(1)), low: D(lo.toFixed(1)), close: D(px.toFixed(1)), volume: D('10'), quoteVolume: D('1000000') });
}
const last = candles.at(-1)!.close;
const lvl = (id: string, kind: Level['kind'], price: string, tf: string): Level => ({ id, kind, price: D(price), distPct: 0, distAtr: 0, tf, touches: 2 });
const LEVELS = [lvl('L1111111111', 'res', '102000', '4h'), lvl('L2222222222', 'sup', '98000', '1h')];
const png = await new CanvasChartRenderer().render({
  title: 'BTCUSDT 1h', candles, width: 1000, height: 560,
  levels: LEVELS.map((l) => ({ id: l.id, price: l.price, kind: l.kind, label: l.kind === 'res' ? 'Resistance 4h' : 'Support 1h' })),
  plan: { stop: D('97000') },
});
if (out) writeFileSync(out, png);

const snap = {
  instrument: 'binance-usdm:BTCUSDT', canonical: 'BTC', pxRef: last, t: now,
  levels: { items: LEVELS }, structure: { recent: [] }, mtf: { rows: [{ tf: '1h', atrPct: 0.6 }] },
} as unknown as Snapshot;
const view: Rendered = {
  text: `## SNAPSHOT binance-usdm:BTCUSDT perp | render_v=8\npx_ref=${last.toString()}\nlevels: L111111 res ${(102000 / last.toNumber() * 100 - 100).toFixed(2)}% (4h) | L222222 sup ${(98000 / last.toNumber() * 100 - 100).toFixed(2)}% (1h)`,
  hash: `smoke-${now}`, renderVersion: 8, view: 'plan',
};
const trading = new TradingRepo(openDb(':memory:', 'trading'));
trading.seedDefaults(now);
const llm = buildLlm(cfg, { trading, clock: new ManualClock(now), log });
if (!llm.enabled('vision')) {
  console.error('vision has no provider: set GEMINI_BACKEND (and its key) for this run');
  process.exit(2);
}
const r = await readChart({ llm, input: { id: `smoke-${now}`, snapshot: snap, view, image: { mime: 'image/png', data: png } } });
const calls = new LlmRepo(trading.db).spend(0, now + H);
console.log(r.text);
console.log(JSON.stringify({ ok: r.ok, ...(r.ok ? { flagged: r.check.flagged, lines: r.check.lines.map((l) => [l.price, l.what, l.status]) } : {}), calls: calls.calls, usd: calls.usd, png: out ?? null }));
