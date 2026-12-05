// WP-40 end to end without the network: a plan card sent by the desk goes through the configured chart renderer and the
// Telegram adapter, and reaches the Bot API (a fake fetch) as sendPhoto with the chart PNG and the card as its caption.
import { describe, expect, it } from 'vitest';
import { D, loadConfig, ManualClock, type Candle, type Instrument, type InstrumentId, type Level } from '@alpha/core';
import { CardRepo, MarketRepo, openDb, SignalRepo, TradingRepo, type CardRow } from '@alpha/db';
import { BrokerStore } from '@alpha/broker';
import { PlanDesk } from '@alpha/plan';
import { createTelegramNotifier } from '@alpha/adapter-notify-telegram';
import { chartRenderer } from '../src/runtime.ts';

const ID = 'binance-usdm:BTCUSDT' as InstrumentId;
const OWNER = 111;
const NOW = Date.UTC(2026, 11, 4, 0, 0, 30);
const INST: Instrument = {
  id: ID, venue: 'binance-usdm', venueSymbol: 'BTCUSDT', market: 'perp', canonical: 'BTC', base: 'BTC', quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 125, onboardAt: Date.UTC(2019, 8, 8),
};

function dailyCandles(n: number): Candle[] {
  const day = 86_400_000;
  const end = Math.floor(NOW / day) * day;
  return Array.from({ length: n }, (_, i) => {
    const openTime = end - (n - i) * day;
    const open = 90000 + 150 * i + 900 * Math.sin(i / 4);
    const close = open + 600 * Math.cos(i / 3);
    const f = (x: number) => D(x.toFixed(1));
    return { instrument: ID, tf: '1d', openTime, closeTime: openTime + day - 1, open: f(open), high: f(Math.max(open, close) + 400), low: f(Math.min(open, close) - 400), close: f(close), volume: D(1), quoteVolume: D(1) };
  });
}

/** Records Bot API calls; multipart bodies are parsed back into form fields. */
function fakeTelegram() {
  const calls: Array<{ method: string; form?: FormData }> = [];
  const fetch = (async (url: string | URL, init?: { headers?: Record<string, string>; body?: unknown }) => {
    const method = String(url).split('/').at(-1)!;
    const type = init?.headers?.['content-type'] ?? '';
    let form: FormData | undefined;
    if (type.startsWith('multipart/form-data')) {
      const chunks: Uint8Array[] = [];
      for await (const c of init!.body as AsyncIterable<Uint8Array>) chunks.push(c);
      form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': type } }).formData();
    }
    calls.push({ method, ...(form ? { form } : {}) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls.length, date: 0, chat: { id: OWNER, type: 'private' } } }), { headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

function card(): CardRow {
  return {
    id: 'pln_01TEST', signalId: null, familyVersionId: 'trend@1.0.0', instrument: ID, venue: 'binance-usdm', side: 'long',
    entryRef: 'market', stopRef: 'atr:3', targetRefs: ['r:2'], entryPrice: '107000.5', stopPrice: '103500', targetPrices: ['114001'],
    qty: '0.142', leverage: 5, riskPct: 0.5, riskAmount: '497', expCostR: 0.031, liqDistPct: 19.6, verdict: 'ok', rejectCodes: [],
    draftedBy: 'owner', snapshotHash: 'x', riskConfigVersion: 1, createdAt: NOW, expiresAt: NOW + 600_000, nonce: 'abcdef0123', status: 'pending',
    tradeId: null, detail: { tf: '1d', heatPct: 0.5, multipliers: [] },
  };
}

describe('a plan card in Telegram carries its chart (WP-40)', () => {
  it('config picks the renderer: canvas by default, none turns it off', () => {
    const base = { ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '' };
    expect(chartRenderer(loadConfig(base).CHART_RENDERER)?.id).toBe('canvas');
    expect(chartRenderer(loadConfig({ ...base, CHART_RENDERER: 'none' }).CHART_RENDERER)).toBeUndefined();
  });

  it('desk → canvas renderer → Telegram adapter → sendPhoto with the PNG and the card caption', async () => {
    const market = new MarketRepo(openDb(':memory:', 'market'));
    market.upsertVenue('binance-usdm', 'test', {}, 0);
    market.upsertInstruments([INST], 0);
    market.insertCandles(dailyCandles(150), 0);
    const db = openDb(':memory:', 'trading');
    const trading = new TradingRepo(db);
    trading.seedDefaults(0);
    const levels: Level[] = [
      { id: 'L1', kind: 'res', price: D('110500'), distPct: 3.3, distAtr: 1.2, tf: '1d', touches: 3 },
      { id: 'L2', kind: 'sup', price: D('101800'), distPct: -4.9, distAtr: -1.8, tf: '4h', touches: 2 },
    ];
    const tg = fakeTelegram();
    const clock = new ManualClock(NOW);
    const notifier = createTelegramNotifier({ token: '123456:TEST-not-a-real-token', ownerUserId: OWNER, clock, fetch: tg.fetch, limits: { perChatGapMs: 0 } });
    const desk = new PlanDesk({
      sources: { market, trading, store: new BrokerStore(db), mark: () => undefined, staleFeeds: () => [] },
      cards: new CardRepo(db), signals: new SignalRepo(db), families: [], broker: null, clock,
      notify: (m) => notifier.send(m),
      chart: { renderer: chartRenderer('canvas')!, levels: () => levels },
    });

    await desk.sendForApproval(card());

    expect(tg.calls.map((c) => c.method)).toEqual(['sendPhoto']);
    const form = tg.calls[0]!.form!;
    expect(form.get('chat_id')).toBe(String(OWNER));
    expect(form.get('caption')).toContain('<b>LONG BTCUSDT</b>');
    expect(form.get('caption')).toContain('<code>107000.5</code>');
    expect(form.get('reply_markup')).toContain('Approve');
    const file = form.get(String(form.get('photo')).replace('attach://', '')) as File;
    const png = new Uint8Array(await file.arrayBuffer());
    expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdr = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect([ihdr.getUint32(16), ihdr.getUint32(20)]).toEqual([960, 540]);
    expect(png.byteLength).toBeGreaterThan(10_000); // a drawn chart, not a blank canvas
  });
});
