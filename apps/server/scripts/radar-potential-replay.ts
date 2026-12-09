// Radar long-potential replay: for every stored 1h radar close, the radar list as the desk showed it then (same
// RadarView, same daily trend from closed 1d bars), with what price did next from the stored 1h candles.
// Reads DATA_DIR/market.db (default ./data) read-only. Writes one JSON line per listed row.
//   pnpm exec tsx apps/server/scripts/radar-potential-replay.ts > rows.jsonl
//   pnpm exec tsx apps/server/scripts/radar-potential-replay.ts --coin MARSCOINUSDT     that coin, hour by hour
import { join } from 'node:path';
import { TF_MS, type InstrumentId } from '@alpha/core';
import { AttentionRepo, MarketRepo, openDbReadOnly } from '@alpha/db';
import { dailyTrend, offHigh24hPct, RADAR_FEATURES_VERSION, RadarView } from '@alpha/radar';

const db = openDbReadOnly(join(process.env.DATA_DIR ?? 'data', 'market.db'), 'market');
const market = new MarketRepo(db);
const attention = new AttentionRepo(db);
const view = new RadarView(attention);
const coinArg = process.argv.indexOf('--coin');
const coin = coinArg > 0 ? process.argv[coinArg + 1] : undefined;
const H = TF_MS['1h'];

const closes = (db.prepare("SELECT DISTINCT close_time c FROM attention_frames WHERE tf='1h' AND version=? ORDER BY c").all(RADAR_FEATURES_VERSION) as Array<{ c: number }>).map((r) => r.c);

/** what price did after the close: returns at 4/12/24 h and the best and worst point within 24 h (high/low of 1h bars) */
function forward(i: InstrumentId, close: number) {
  const bars = market.candles(i, '1h', close, close + 24 * H);
  const entry = bars.find((b) => b.closeTime === close)?.close.toNumber();
  if (!entry) return null;
  const after = bars.filter((b) => b.closeTime > close);
  const at = (h: number) => after.find((b) => b.closeTime === close + h * H)?.close.toNumber();
  const r = (x: number | undefined) => (x === undefined ? null : (x / entry - 1) * 100);
  const first24 = after.filter((b) => b.closeTime <= close + 24 * H);
  return {
    entry, bars: first24.length,
    r4: r(at(4)), r12: r(at(12)), r24: r(at(24)),
    best24: first24.length ? r(Math.max(...first24.map((b) => b.high.toNumber()))) : null,
    worst24: first24.length ? r(Math.min(...first24.map((b) => b.low.toNumber()))) : null,
  };
}

for (const close of closes) {
  // the list as of just before the next close: every frame of this close is final by then (they land 1-50 min after it)
  const t = close + H - 60_000;
  const { rows } = view.list(t, {
    venue: 'binance-usdm',
    inBand: (i) => { const m = market.instrument(i); return !!m; },
    daily: (i) => dailyTrend(market.lastCandles(i, '1d', 40, t)),
    offHigh24h: (i) => offHigh24hPct(market.lastCandles(i, '1h', 24, t)),
  });
  rows.forEach((r, k) => {
    if (coin && !r.instrument.endsWith(`:${coin}`)) return;
    console.log(JSON.stringify({
      close: new Date(close + 1).toISOString().slice(0, 16), pos: k + 1, listed: rows.length,
      // fresh: the coin has a frame at this close (else the list scores the last event's facts, up to 24 h old)
      fresh: !!attention.frame(r.instrument, '1h', close, RADAR_FEATURES_VERSION),
      instrument: r.instrument, score: r.potential.score, tier: r.potential.tier, label: r.label,
      version: r.potential.version, eventAgeH: r.event ? Math.round((close - r.event.closeTime) / H) : null,
      reasons: r.potential.reasons.map((x) => `${x.pts > 0 ? '+' : ''}${x.pts} ${x.text}`),
      f: { chg: r.chgPct, moveAtr: r.moveAtr, runBars: r.runBars, runChg: r.runChgPct, oi24: r.oiChgPct24h, funding: r.funding8h, rvolTod: r.rvolTod, tradesX: r.tradesX, taker: r.takerShare, mcap: r.mcapUsd },
      fwd: forward(r.instrument, close),
    }));
  });
}
