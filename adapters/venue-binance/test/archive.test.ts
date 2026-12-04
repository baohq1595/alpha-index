import { createHash } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { DAY_MS, ManualClock, type InstrumentId } from '@alpha/core';
import { BinanceArchive, parseArchiveSymbol, type FetchFn } from '../src/index.ts';
import { silent } from './fake-fetch.ts';

const LIST = 'https://list.test/bucket';
const FILES = 'https://files.test';
const REST = 'https://rest.test';
const K = 'data/futures/um/monthly/klines/';
const F = 'data/futures/um/monthly/fundingRate/';
const HEADER = 'open_time,open,high,low,close,volume,close_time,quote_volume,count,taker_buy_volume,taker_buy_quote_volume,ignore';

/** Daily kline rows for a month, from `fromDay` to `toDay` (1-based, inclusive). */
function dailyCsv(ym: string, fromDay: number, toDay: number, header: boolean, px = '0.4461'): string {
  const rows = [];
  for (let d = fromDay; d <= toDay; d++) {
    const t = Date.parse(`${ym}-${String(d).padStart(2, '0')}T00:00:00Z`);
    rows.push(`${t},${px},0.4655,0.4408,${px},39035038,${t + DAY_MS - 1},17627621.8589,92817,18938143,8555068.0915,0`);
  }
  return (header ? `${HEADER}\n` : '') + rows.join('\n') + '\n';
}

/** An in-memory archive: S3-style listings (paged at `pageSize`) and checksummed month zips. */
function fakeArchive(files: Record<string, string>, pageSize = 2, corrupt = new Set<string>()) {
  const zips = new Map<string, Uint8Array>();
  for (const [key, csv] of Object.entries(files)) zips.set(key, zipSync({ [key.split('/').at(-1)!.replace('.zip', '.csv')]: strToU8(csv) }));
  const keys = [...zips.keys()].flatMap((k) => [k, `${k}.CHECKSUM`]).sort();
  const calls: string[] = [];
  const fetchFn: FetchFn = async (url) => {
    calls.push(url);
    if (url.startsWith(REST)) return new Response(JSON.stringify({ symbols: [{ symbol: 'BTCUSDT' }, { symbol: 'XAUUSDT' }] }));
    if (url.startsWith(LIST)) {
      const q = new URL(url).searchParams;
      const prefix = q.get('prefix')!;
      const marker = q.get('marker') ?? '';
      const dirs = q.get('delimiter') === '/';
      const all = [...new Set(keys.filter((k) => k.startsWith(prefix)).map((k) => (dirs ? prefix + k.slice(prefix.length).split('/')[0] + '/' : k)))].sort();
      const page = all.filter((k) => k > marker).slice(0, pageSize);
      const more = all.filter((k) => k > marker).length > pageSize;
      const body = page.map((k) => (dirs ? `<CommonPrefixes><Prefix>${k}</Prefix></CommonPrefixes>` : `<Contents><Key>${k}</Key></Contents>`)).join('');
      return new Response(`<?xml version="1.0"?><ListBucketResult><Prefix>${prefix}</Prefix><IsTruncated>${more}</IsTruncated>${more ? `<NextMarker>${page.at(-1)}</NextMarker>` : ''}${body}</ListBucketResult>`);
    }
    const key = url.slice(FILES.length + 1);
    if (key.endsWith('.CHECKSUM')) {
      const zip = zips.get(key.replace('.CHECKSUM', ''));
      if (!zip) return new Response('', { status: 404 });
      const sum = corrupt.has(key.replace('.CHECKSUM', '')) ? '0'.repeat(64) : createHash('sha256').update(zip).digest('hex');
      return new Response(`${sum}  ${key.split('/').at(-1)!.replace('.CHECKSUM', '')}\n`);
    }
    const zip = zips.get(key);
    return zip ? new Response(zip) : new Response('', { status: 404 });
  };
  return { fetchFn, calls };
}

const kl = (sym: string, tf: string, ym: string) => `${K}${sym}/${tf}/${sym}-${tf}-${ym}.zip`;
const NOW = Date.UTC(2026, 11, 4);
const archive = (fetchFn: FetchFn, now = NOW) =>
  new BinanceArchive({ clock: new ManualClock(now), logger: silent, fetch: fetchFn, listBase: LIST, fileBase: FILES, restBase: REST, retries: 0 });

const FILESET = {
  // KEEP: listed 22 Jun 2021, last bar 15 Feb 2022; older files have no header row
  [kl('KEEPUSDT', '1d', '2021-06')]: dailyCsv('2021-06', 22, 30, false),
  [kl('KEEPUSDT', '1d', '2021-07')]: dailyCsv('2021-07', 1, 31, false),
  [kl('KEEPUSDT', '1d', '2022-02')]: dailyCsv('2022-02', 1, 15, true, '0.6018'),
  // ...then flat zero-volume placeholders after settlement (still a real instrument)
  [kl('KEEPUSDT', '1d', '2022-03')]: dailyCsv('2022-03', 1, 31, true, '0.6018').replace(/,39035038,/g, ',0,'),
  // a re-listed pair's old contract
  [kl('CVXUSDTSETTLED', '1d', '2023-01')]: dailyCsv('2023-01', 1, 10, true, '3.120'),
  // a settlement stub: one flat bar, never traded
  [kl('AIAUSDTSETTLED', '1d', '2025-07')]: `${HEADER}\n1753228800000,2.374000,2.374000,2.374000,2.374000,0,1753315199999,0,0,0,0,0\n`,
  // a TradFi perp the venue still lists but the backfill filters out: not delisted
  [kl('XAUUSDT', '1d', '2025-01')]: dailyCsv('2025-01', 1, 3, true),
  // still listed live, other quote, delivery contract, gone before the window
  [kl('BTCUSDT', '1d', '2025-01')]: dailyCsv('2025-01', 1, 3, true),
  [kl('BTCBUSD', '1d', '2022-01')]: dailyCsv('2022-01', 1, 3, true),
  [kl('BTCUSDT_210326', '1d', '2021-01')]: dailyCsv('2021-01', 1, 3, true),
  [kl('LENDUSDT', '1d', '2020-11')]: dailyCsv('2020-11', 1, 3, true),
  [`${F}KEEPUSDT/KEEPUSDT-fundingRate-2022-01.zip`]: 'calc_time,funding_interval_hours,last_funding_rate\n1640995200006,8,0.00010000\n1641024000009,8,-0.00020000\n',
};

describe('archive symbols', () => {
  it('parses perps and settled contracts, not delivery contracts', () => {
    expect(parseArchiveSymbol('1000BTTCUSDT')).toEqual({ base: '1000BTTC', quote: 'USDT' });
    expect(parseArchiveSymbol('AERGOUSDTSETTLEDSETTLED')).toEqual({ base: 'AERGO', quote: 'USDT' });
    expect(parseArchiveSymbol('ICPUSDT_SETTLED')).toEqual({ base: 'ICP', quote: 'USDT' });
    expect(parseArchiveSymbol('USDCUSDT')).toEqual({ base: 'USDC', quote: 'USDT' });
    expect(parseArchiveSymbol('BTCUSDT_210326')).toBeNull();
  });
});

describe('BinanceArchive', () => {
  it('lists the delisted perps the live API does not know, across listing pages', async () => {
    const { fetchFn } = fakeArchive(FILESET);
    // `known` lacks XAUUSDT (the backfill drops TradFi perps), but the venue still lists it
    const got = await archive(fetchFn).missingInstruments(new Set(['BTCUSDT']), 'USDT', Date.UTC(2021, 0, 1));
    expect(got.map((i) => i.venueSymbol)).toEqual(['CVXUSDTSETTLED', 'KEEPUSDT']);
    const keep = got.find((i) => i.venueSymbol === 'KEEPUSDT')!;
    expect(keep).toMatchObject({ id: 'binance-usdm:KEEPUSDT', market: 'perp', canonical: 'KEEP', quote: 'USDT', status: 'delisted', onboardAt: Date.UTC(2021, 5, 22) });
    expect(keep.tickSize.toString()).toBe('0.0001');
    expect(keep.stepSize.toString()).toBe('1');
    expect(got.find((i) => i.venueSymbol === 'CVXUSDTSETTLED')).toMatchObject({ canonical: 'CVX', base: 'CVX' });
  });

  it('reads closed candles in range from the month files, with or without a header row', async () => {
    const { fetchFn, calls } = fakeArchive(FILESET);
    const a = archive(fetchFn);
    const id = 'binance-usdm:KEEPUSDT' as InstrumentId;
    const cs = await a.candles(id, '1d', Date.UTC(2021, 5, 28), Date.UTC(2021, 6, 2));
    expect(cs.map((c) => new Date(c.openTime).toISOString().slice(0, 10))).toEqual(['2021-06-28', '2021-06-29', '2021-06-30', '2021-07-01', '2021-07-02']);
    expect(cs[0]).toMatchObject({ instrument: id, tf: '1d', closeTime: Date.UTC(2021, 5, 29) - 1 });
    expect(cs[0]!.close.toString()).toBe('0.4461');
    expect(cs[0]!.quoteVolume.toString()).toBe('17627621.8589');
    const last = await a.candles(id, '1d', Date.UTC(2022, 1, 1), Date.UTC(2022, 2, 31));
    // the adapter returns the archive as it is; the post-settlement placeholders (zero volume) are trimmed by the backfill
    expect(last.at(-1)!.openTime).toBe(Date.UTC(2022, 2, 31));
    expect(last.filter((c) => !c.volume.isZero()).at(-1)!.openTime).toBe(Date.UTC(2022, 1, 15));
    // a month already read comes from memory
    const n = calls.length;
    await a.candles(id, '1d', Date.UTC(2021, 6, 3), Date.UTC(2021, 6, 9));
    expect(calls.length).toBe(n);
  });

  it('rounds funding times to the hour and keeps the interval', async () => {
    const { fetchFn } = fakeArchive(FILESET);
    const rows = await archive(fetchFn).funding('binance-usdm:KEEPUSDT' as InstrumentId, 0, NOW);
    expect(rows.map((r) => [r.fundingTime, r.rate.toString(), r.intervalH])).toEqual([[1640995200000, '0.0001', 8], [1641024000000, '-0.0002', 8]]);
  });

  it('refuses a file whose checksum does not match', async () => {
    const { fetchFn } = fakeArchive(FILESET, 2, new Set([kl('KEEPUSDT', '1d', '2021-07')]));
    await expect(archive(fetchFn).candles('binance-usdm:KEEPUSDT' as InstrumentId, '1d', Date.UTC(2021, 6, 1), Date.UTC(2021, 6, 5))).rejects.toThrow(/checksum mismatch/);
  });
});
