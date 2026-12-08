import { describe, expect, it } from 'vitest';
import { D, ManualClock, TF_MS, type InstrumentId } from '@alpha/core';
import { BinanceVenueData, canonicalAsset, mapExchangeInfo, spotStatus, usdmStatus } from '../src/index.ts';
import { fixture, fixtureFetch, RECORDED_AT, silent } from './fake-fetch.ts';

const usdm = (clock = new ManualClock(RECORDED_AT), extra = {}) => {
  const f = fixtureFetch('usdm', extra);
  return { v: new BinanceVenueData({ kind: 'usdm', fetch: f.fetch, clock, logger: silent }), calls: f.calls };
};
const BTC = 'binance-usdm:BTCUSDT' as InstrumentId;

describe('exchangeInfo mapping', () => {
  it('maps USDT-M perps: ids, filters, canonical, status, onboard date; skips quarterlies and TradFi', () => {
    const list = mapExchangeInfo(fixture('usdm-exchangeInfo.json'), { venue: 'binance-usdm', kind: 'usdm', now: RECORDED_AT });
    const by = Object.fromEntries(list.map((i) => [i.venueSymbol, i]));
    expect(Object.keys(by).sort()).toEqual(['1000PEPEUSDT', 'BTCUSDT', 'ETHUSDT', 'GAIBUSDT', 'WAVESUSDT']);
    const btc = by.BTCUSDT!;
    expect(btc).toMatchObject({ id: BTC, market: 'perp', canonical: 'BTC', base: 'BTC', quote: 'USDT', settle: 'USDT', status: 'trading', onboardAt: 1567965300000 });
    expect(btc.tickSize.eq('0.1')).toBe(true);
    expect(btc.stepSize.eq('0.001')).toBe(true);
    expect(btc.minNotional.eq('50')).toBe(true);
    expect(by['1000PEPEUSDT']!.canonical).toBe('PEPE');
    expect(by.WAVESUSDT!.status).toBe('delisted'); // SETTLING with a past delivery date
    expect(by.GAIBUSDT!.status).toBe('halted'); // PENDING_TRADING
    const withTradFi = mapExchangeInfo(fixture('usdm-exchangeInfo.json'), { venue: 'binance-usdm', kind: 'usdm', now: RECORDED_AT, includeTradFi: true });
    expect(withTradFi.some((i) => i.venueSymbol === 'XAUUSDT')).toBe(true);
  });

  it('maps spot pairs: settle = quote, BREAK = delisted, multiplier prefix stripped', () => {
    const list = mapExchangeInfo(fixture('spot-exchangeInfo.json'), { venue: 'binance-spot', kind: 'spot', now: RECORDED_AT });
    const by = Object.fromEntries(list.map((i) => [i.venueSymbol, i]));
    expect(by.BTCUSDT).toMatchObject({ market: 'spot', settle: 'USDT', status: 'trading', maxLeverage: 1 });
    expect(by.BTCUSDT!.tickSize.eq('0.01') && by.BTCUSDT!.stepSize.eq('0.00001') && by.BTCUSDT!.minNotional.eq('5')).toBe(true);
    expect(by.ETHBTC).toMatchObject({ base: 'ETH', quote: 'BTC', canonical: 'ETH' });
    expect(by['1000SATSUSDT']!.canonical).toBe('SATS');
    expect(by.WAVESUSDT!.status).toBe('delisted');
  });

  it('status and canonical rules', () => {
    const NONE = 4133404800000;
    expect(usdmStatus('TRADING', NONE, 1)).toBe('trading');
    expect(usdmStatus('TRADING', 2_000, 1_000)).toBe('delisting'); // delist date announced
    expect(usdmStatus('SETTLING', 500, 1_000)).toBe('delisted');
    expect(usdmStatus('SETTLING', NONE, 1_000)).toBe('halted');
    expect(usdmStatus('PENDING_TRADING', NONE, 1)).toBe('halted');
    expect(usdmStatus('DELIVERING', NONE, 1)).toBe('delisting');
    expect(usdmStatus('DELIVERED', NONE, 1)).toBe('delisted');
    expect(spotStatus('HALT')).toBe('halted');
    expect([canonicalAsset('1000PEPE'), canonicalAsset('1000000MOG'), canonicalAsset('1MBABYDOGE'), canonicalAsset('1INCH'), canonicalAsset('BTC'), canonicalAsset('4')])
      .toEqual(['PEPE', 'MOG', 'BABYDOGE', '1INCH', 'BTC', '4']);
  });
});

describe('listing date from the first daily candle (spot has no onboard date)', () => {
  it('one 1d kline from time 0: its open time; none when the venue has no candle', async () => {
    const f = fixtureFetch('spot', { klines: { 'ETHUSDT-1d': [[1502928000000, '301', '312', '298', '302', '1', 1503014399999, '300', 10, '0.5', '150', '0']] } });
    const v = new BinanceVenueData({ kind: 'spot', fetch: f.fetch, clock: new ManualClock(RECORDED_AT), logger: silent });
    expect(await v.listedAt('binance-spot:ETHUSDT' as InstrumentId)).toBe(1502928000000);
    const q = f.calls.at(-1)!.searchParams;
    expect([f.calls.at(-1)!.pathname, q.get('interval'), q.get('startTime'), q.get('limit')]).toEqual(['/api/v3/klines', '1d', '0', '1']);
    const none = fixtureFetch('spot', { klines: { 'NEWUSDT-1d': [] } });
    const w = new BinanceVenueData({ kind: 'spot', fetch: none.fetch, clock: new ManualClock(RECORDED_AT), logger: silent });
    expect(await w.listedAt('binance-spot:NEWUSDT' as InstrumentId)).toBeNull();
  });
});

describe('candles', () => {
  const rows = fixture<number[][]>('usdm-klines-BTCUSDT-1h.json');
  const first = rows[0]![0]!;
  const forming = rows.at(-1)![0]!;

  it('drops the forming bar using the injected clock', async () => {
    const { v } = usdm(new ManualClock(forming + 10 * 60_000));
    const cs = await v.candles(BTC, '1h', first, forming);
    expect(cs.at(-1)!.openTime).toBe(forming - TF_MS['1h']);
    expect(cs).toHaveLength(rows.length - 1);
    // the same window an hour later includes it
    const later = usdm(new ManualClock(forming + TF_MS['1h']));
    expect((await later.v.candles(BTC, '1h', first, forming)).at(-1)!.openTime).toBe(forming);
  });

  it('formingCandle: the newest kline while it is open, in one limit-1 request; null once it has closed', async () => {
    const { v, calls } = usdm(new ManualClock(forming + 10 * 60_000));
    const c = await v.formingCandle(BTC, '1h');
    expect(c!.openTime).toBe(forming);
    expect(c!.close.eq(D(rows.at(-1)![4] as unknown as string))).toBe(true);
    const q = calls.at(-1)!.searchParams;
    expect([q.get('interval'), q.get('limit'), q.has('startTime')]).toEqual(['1h', '1', false]);
    expect(await usdm(new ManualClock(forming + TF_MS['1h'])).v.formingCandle(BTC, '1h')).toBeNull();
  });

  it('returns only openTime in [from, to] and maps every field to Decimal', async () => {
    const { v } = usdm();
    const from = rows[10]![0]!;
    const to = rows[20]![0]!;
    const cs = await v.candles(BTC, '1h', from, to);
    expect(cs.map((c) => c.openTime)).toEqual(rows.slice(10, 21).map((r) => r[0]));
    const r = rows[10]!;
    expect(cs[0]!.open.eq(D(r[1] as unknown as string)) && cs[0]!.quoteVolume.eq(D(r[7] as unknown as string))).toBe(true);
    expect(cs[0]!.takerBuyQuote!.eq(D(r[10] as unknown as string))).toBe(true);
    expect(cs[0]!.trades).toBe(r[8]);
  });

  it('paginates past the 1000-bar page limit without duplicates', async () => {
    const t0 = Date.UTC(2024, 0, 1);
    const synth = Array.from({ length: 2500 }, (_, k) => [t0 + k * 3_600_000, '1', '2', '0.5', '1.5', '10', t0 + (k + 1) * 3_600_000 - 1, '15', 5, '4', '6', '0']);
    const { v, calls } = usdm(new ManualClock(t0 + 2600 * 3_600_000), { klines: { 'BTCUSDT-1h': synth } });
    const cs = await v.candles(BTC, '1h', t0, t0 + 2499 * 3_600_000);
    expect(cs).toHaveLength(2500);
    expect(new Set(cs.map((c) => c.openTime)).size).toBe(2500);
    expect(calls.filter((u) => u.pathname.endsWith('/klines'))).toHaveLength(3);
  });
});

describe('funding, open interest, book', () => {
  it('funding rows carry Decimal rate, mark price and the interval from fundingInfo', async () => {
    const { v } = usdm();
    const raw = fixture<Array<{ fundingTime: number; fundingRate: string }>>('usdm-fundingRate-BTCUSDT.json');
    const rows = await v.funding(BTC, raw[0]!.fundingTime, raw.at(-1)!.fundingTime);
    expect(rows).toHaveLength(raw.length);
    expect(rows[0]!.rate.eq(raw[0]!.fundingRate)).toBe(true);
    expect(rows[0]!.intervalH).toBe(8);
    expect(rows[0]!.markPrice).toBeDefined();
  });

  it('open interest in USD = contracts x mark price', async () => {
    const { v } = usdm();
    const oi = await v.openInterest(BTC);
    const mark = fixture('usdm-premiumIndex-BTCUSDT.json').markPrice as string;
    expect(oi.oiUsd.eq(oi.oiContracts.mul(mark))).toBe(true);
    expect(oi.oiContracts.eq(fixture('usdm-openInterest-BTCUSDT.json').openInterest)).toBe(true);
  });

  it('long/short ratio: 5-minute samples in [from, to], pages of 500, the last 30 days only', async () => {
    const raw = fixture('usdm-globalLongShortAccountRatio-BTCUSDT.json') as Array<{ longShortRatio: string; timestamp: number }>;
    const { v, calls } = usdm(new ManualClock(raw.at(-1)!.timestamp + 60_000));
    const rows = await v.longShortRatio(BTC, raw[2]!.timestamp, raw.at(-1)!.timestamp);
    expect(rows).toHaveLength(raw.length - 2);
    expect(rows[0]).toEqual({ instrument: BTC, ts: raw[2]!.timestamp, ratio: Number(raw[2]!.longShortRatio) });
    const q = calls.at(-1)!.searchParams;
    expect([calls.at(-1)!.pathname, q.get('period'), q.get('limit')]).toEqual(['/futures/data/globalLongShortAccountRatio', '5m', '500']);
    // more rows than a page: pages walk backward from `to` (the venue returns a window's newest rows), oldest first
    const many = Array.from({ length: 1200 }, (_, k) => ({ symbol: 'BTCUSDT', longAccount: '0.6', longShortRatio: String(1 + k / 10_000), shortAccount: '0.4', timestamp: 1_796_000_000_000 + k * 300_000 }));
    const big = new BinanceVenueData({ kind: 'usdm', fetch: fixtureFetch('usdm', { globalLongShortAccountRatio: { BTCUSDT: many } }).fetch, clock: new ManualClock(many.at(-1)!.timestamp), logger: silent });
    const all = await big.longShortRatio(BTC, many[0]!.timestamp, many.at(-1)!.timestamp);
    expect(all.map((r) => r.ts)).toEqual(many.map((r) => r.timestamp));
    // a start older than the venue keeps is clamped to the last 30 days
    await v.longShortRatio(BTC, 0, raw.at(-1)!.timestamp);
    expect(Number(calls.at(-1)!.searchParams.get('startTime'))).toBeGreaterThan(raw.at(-1)!.timestamp - 30 * 86_400_000);
    const spot = new BinanceVenueData({ kind: 'spot', fetch: fixtureFetch('spot').fetch, clock: new ManualClock(RECORDED_AT), logger: silent });
    expect(await spot.longShortRatio('binance-spot:BTCUSDT' as InstrumentId, 0, RECORDED_AT)).toEqual([]);
  });

  it('book uses a valid depth limit and trims to the requested depth', async () => {
    const { v, calls } = usdm();
    const b = await v.book(BTC, 7);
    expect(calls.at(-1)!.searchParams.get('limit')).toBe('10');
    expect(b.bids).toHaveLength(7);
    expect(b.ts).toBe(fixture('usdm-depth-BTCUSDT.json').T);
  });

  it('rejects another venue\'s instrument', async () => {
    const { v } = usdm();
    await expect(v.candles('binance-spot:BTCUSDT' as InstrumentId, '1h', 0, 1)).rejects.toThrow(/WRONG_VENUE/);
  });

  it('spot has no funding and no open interest', async () => {
    const v = new BinanceVenueData({ kind: 'spot', fetch: fixtureFetch('spot').fetch, clock: new ManualClock(RECORDED_AT), logger: silent });
    expect(await v.funding('binance-spot:BTCUSDT' as InstrumentId, 0, RECORDED_AT)).toEqual([]);
    await expect(v.openInterest('binance-spot:BTCUSDT' as InstrumentId)).rejects.toThrow(/NOT_SUPPORTED/);
  });

  it('reads the weight limit from exchangeInfo and declares the schedule', async () => {
    const { v } = usdm();
    await v.instruments();
    expect(v.limiter.snapshot().weightLimit).toBe(2400);
    expect(v.schedule).toEqual({ candleSyncDelayMs: 10_000, oiSyncMs: 300_000, fundingIntervalH: 8, exchangeInfoSyncMs: 900_000 });
  });
});

describe('circulating supply (radar band)', () => {
  const served = (rows: unknown[]) => {
    const calls: URL[] = [];
    const fetch = async (url: string) => {
      const u = new URL(url);
      calls.push(u);
      return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json', 'x-mbx-used-weight-1m': '1' } });
    };
    return { v: new BinanceVenueData({ kind: 'usdm', fetch, clock: new ManualClock(RECORDED_AT), logger: silent }), calls };
  };

  it('reads CMCCirculatingSupply from the last daily openInterestHist row', async () => {
    const { v, calls } = served([{ symbol: 'BTCUSDT', CMCCirculatingSupply: '19900000.5', timestamp: 1_700_000_000_000 }]);
    const s = await v.circulatingSupply(BTC);
    expect(calls[0]!.pathname).toBe('/futures/data/openInterestHist');
    expect(Object.fromEntries(calls[0]!.searchParams)).toEqual({ symbol: 'BTCUSDT', period: '1d', limit: '1' });
    expect(s).toMatchObject({ instrument: BTC, ts: 1_700_000_000_000, source: 'binance:openInterestHist' });
    expect(s!.supply.eq('19900000.5')).toBe(true);
  });

  it('hourly OI history: sum OI in contracts and USD, oldest first, period 1h', async () => {
    const { v, calls } = served([
      { symbol: 'BTCUSDT', sumOpenInterest: '120', sumOpenInterestValue: '240', timestamp: 7_200_000 },
      { symbol: 'BTCUSDT', sumOpenInterest: '100', sumOpenInterestValue: '200', timestamp: 3_600_000 },
    ]);
    const rows = await v.openInterestHistory(BTC, 26);
    expect(Object.fromEntries(calls[0]!.searchParams)).toEqual({ symbol: 'BTCUSDT', period: '1h', limit: '26' });
    expect(rows.map((r) => [r.ts, r.oiContracts.toNumber(), r.oiUsd.toNumber()])).toEqual([[3_600_000, 100, 200], [7_200_000, 120, 240]]);
  });

  it('mark prices for every symbol in one call; OI with a given mark makes one call, not two', async () => {
    const { v, calls } = served([{ symbol: 'BTCUSDT', markPrice: '50000' }, { symbol: 'DEADUSDT', markPrice: '0' }]);
    const marks = await v.markPrices();
    expect(calls[0]!.pathname).toBe('/fapi/v1/premiumIndex');
    expect(calls[0]!.searchParams.has('symbol')).toBe(false);
    expect([...marks.keys()]).toEqual([BTC]);
    const o = usdm();
    const oi = await o.v.openInterest(BTC, D('2'));
    expect(o.calls.map((c) => c.pathname)).toEqual(['/fapi/v1/openInterest']);
    expect(oi.oiUsd.eq(oi.oiContracts.mul(2))).toBe(true);
  });

  it('null when the field is missing, zero or the list is empty; spot has none', async () => {
    expect(await served([{ timestamp: 1 }]).v.circulatingSupply(BTC)).toBeNull();
    expect(await served([{ CMCCirculatingSupply: '0', timestamp: 1 }]).v.circulatingSupply(BTC)).toBeNull();
    expect(await served([]).v.circulatingSupply(BTC)).toBeNull();
    const spot = new BinanceVenueData({ kind: 'spot', fetch: fixtureFetch('spot').fetch, clock: new ManualClock(RECORDED_AT), logger: silent });
    expect(await spot.circulatingSupply('binance-spot:BTCUSDT' as InstrumentId)).toBeNull();
  });
});
