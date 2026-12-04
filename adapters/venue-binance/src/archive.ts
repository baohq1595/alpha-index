// Bulk history archive (data.binance.vision) for USDT-M perps the live API no longer lists.
// exchangeInfo drops perps delisted before mid-2022, so a backfill from the live API alone keeps only survivors.
// Layout (checked 4 Dec 2026):
//   list:    <listBase>?prefix=data/futures/um/monthly/klines/[&delimiter=/][&marker=...]  (S3 XML, 1,000 per page)
//   klines:  <fileBase>/data/futures/um/monthly/klines/<SYM>/<tf>/<SYM>-<tf>-<YYYY>-<MM>.zip  (+ .CHECKSUM)
//   funding: <fileBase>/data/futures/um/monthly/fundingRate/<SYM>/<SYM>-fundingRate-<YYYY>-<MM>.zip
// Each zip holds one CSV; newer files start with a header row, older ones do not.
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import {
  AppError, D, TF_MS, type Candle, type Clock, type FundingRow, type Instrument, type InstrumentId, type Logger, type Tf,
  type VenueArchive,
} from '@alpha/core';
import { endpoints, PATHS, VENUE_ID } from './config.ts';
import type { FetchFn } from './http.ts';
import { canonicalAsset, mapKline, type RawKline } from './map.ts';

export const ARCHIVE_LIST_BASE = 'https://s3-ap-northeast-1.amazonaws.com/data.binance.vision';
export const ARCHIVE_FILE_BASE = 'https://data.binance.vision';
const KLINES = 'data/futures/um/monthly/klines/';
const FUNDING = 'data/futures/um/monthly/fundingRate/';
const HOUR_MS = 3_600_000;

export interface BinanceArchiveOptions {
  clock: Clock;
  logger?: Logger;
  fetch?: FetchFn;
  listBase?: string;
  fileBase?: string;
  /** REST base for exchangeInfo (default: production USDT-M) */
  restBase?: string;
  retries?: number; // 3
  timeoutMs?: number; // 30 s
  sleep?: (ms: number) => Promise<void>;
  /** month files kept in memory (the backfill reads a month once per chunk); default 64 */
  cacheFiles?: number;
}

/**
 * `ABCUSDT`, `ABCUSDTSETTLED`, `ICPUSDT_SETTLED` -> base and quote. A `…SETTLED` symbol is an old contract the venue
 * renamed when it re-listed the pair; it is a separate delisted instrument. Dated delivery contracts are not perps.
 */
export function parseArchiveSymbol(sym: string): { base: string; quote: string } | null {
  const m = /^([A-Z0-9]+?)(USDT|USDC|BUSD)(?:_?SETTLED)*$/.exec(sym);
  return m ? { base: m[1]!, quote: m[2]! } : null;
}

const decimals = (v: string): number => (v.includes('.') ? v.length - v.indexOf('.') - 1 : 0);
const monthStart = (ym: string): number => Date.parse(`${ym}-01T00:00:00Z`);
const nextMonth = (ym: string): number => {
  const d = new Date(monthStart(ym));
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};
/** CSV rows without the optional header; open times in microseconds are brought back to ms. */
function csvRows(text: string): string[][] {
  const rows = text.split(/\r?\n/).filter((l) => l.trim() !== '').map((l) => l.split(','));
  return rows.filter((r) => /^\d+$/.test(r[0]!));
}
const ms = (v: string): number => {
  const n = Number(v);
  return n > 1e14 ? Math.floor(n / 1000) : n;
};

export class BinanceArchive implements VenueArchive {
  readonly venue = VENUE_ID.usdm;
  private readonly fetchFn: FetchFn;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly keys = new Map<string, Promise<string[]>>();
  private readonly files = new Map<string, Promise<string>>();

  constructor(private readonly o: BinanceArchiveOptions) {
    this.fetchFn = o.fetch ?? ((url, init) => fetch(url, init));
    this.sleep = o.sleep ?? ((t) => new Promise((r) => setTimeout(r, t)));
  }

  async missingInstruments(known: ReadonlySet<string>, quote: string, since: number): Promise<Instrument[]> {
    const syms = (await this.list(KLINES, true)).map((p) => p.slice(KLINES.length).replace(/\/$/, ''));
    // `known` holds the instruments the backfill keeps; the venue also lists contracts it filters out on purpose
    // (TradFi perps such as XAUUSDT, delivery contracts). Those are not delisted, so compare with every listed symbol.
    const listed = await this.listedSymbols();
    const out: Instrument[] = [];
    for (const sym of syms) {
      const parsed = parseArchiveSymbol(sym);
      if (!parsed || parsed.quote !== quote || known.has(sym) || listed.has(sym)) continue;
      const months = await this.months(sym, '1d');
      if (!months.length || nextMonth(months.at(-1)!) <= since) continue;
      // settlement stubs (a `…SETTLED` name with one flat zero-volume bar) never traded: not an instrument.
      // Real contracts may end in months of flat zero-volume bars after settlement; the backfill trims those.
      const traded = csvRows(await this.file(this.klineUrl(sym, '1d', months[0]!))).filter((r) => Number(r[5]) > 0);
      const first = traded[0];
      if (!first) continue;
      out.push({
        id: `${this.venue}:${sym}` as InstrumentId, venue: this.venue, venueSymbol: sym, market: 'perp',
        canonical: canonicalAsset(parsed.base), base: parsed.base, quote: parsed.quote, settle: parsed.quote, status: 'delisted',
        // the archive pads prices and quantities to the contract precision; that is the best tick/step left
        tickSize: D(10).pow(-Math.max(...traded.flatMap((r) => [decimals(r[1]!), decimals(r[2]!), decimals(r[3]!), decimals(r[4]!)]))),
        stepSize: D(10).pow(-Math.max(...traded.map((r) => decimals(r[5]!)))),
        minNotional: D(5), maxLeverage: 20, onboardAt: ms(first[0]!),
      });
    }
    this.o.logger?.info({ archived: syms.length, missing: out.length, quote }, 'archive instruments');
    return out;
  }

  async candles(i: InstrumentId, tf: Tf, from: number, to: number): Promise<Candle[]> {
    const sym = this.symbolOf(i);
    const now = this.o.clock.now();
    const out: Candle[] = [];
    for (const ym of await this.months(sym, tf)) {
      if (nextMonth(ym) <= from || monthStart(ym) > to) continue;
      for (const r of csvRows(await this.file(this.klineUrl(sym, tf, ym)))) {
        const raw = [ms(r[0]!), r[1], r[2], r[3], r[4], r[5], ms(r[6]!), r[7], Number(r[8]), r[9], r[10], r[11] ?? '0'] as RawKline;
        const c = mapKline(i, tf, raw);
        if (c.openTime < from || c.openTime > to || c.closeTime >= now) continue;
        if (c.openTime > (out.at(-1)?.openTime ?? -Infinity)) out.push(c);
      }
    }
    return out;
  }

  async funding(i: InstrumentId, from: number, to: number): Promise<FundingRow[]> {
    const sym = this.symbolOf(i);
    const months = (await this.list(`${FUNDING}${sym}/`, false))
      .map((k) => /-(\d{4}-\d{2})\.zip$/.exec(k)?.[1]).filter((x): x is string => x !== undefined).sort();
    const out: FundingRow[] = [];
    for (const ym of months) {
      if (nextMonth(ym) <= from || monthStart(ym) > to) continue;
      for (const r of csvRows(await this.file(`${this.fileBase}/${FUNDING}${sym}/${sym}-fundingRate-${ym}.zip`))) {
        // calc_time carries a few ms of jitter (1640995200006); funding settles on the hour
        const t = Math.round(ms(r[0]!) / HOUR_MS) * HOUR_MS;
        if (t < from || t > to || t <= (out.at(-1)?.fundingTime ?? -Infinity)) continue;
        out.push({ instrument: i, fundingTime: t, rate: D(r[2]!), intervalH: Number(r[1]) || 8 });
      }
    }
    return out;
  }

  // ---- internals ----

  /** Every symbol the live venue lists, whatever its contract type or status. */
  private async listedSymbols(): Promise<Set<string>> {
    const url = `${this.o.restBase ?? endpoints('usdm', false).rest}${PATHS.usdm.exchangeInfo}`;
    const ei = (await (await this.get(url)).json()) as { symbols?: Array<{ symbol: string }> };
    if (!ei.symbols?.length) throw new AppError('VENUE_ERROR', 'exchangeInfo returned no symbols');
    return new Set(ei.symbols.map((x) => x.symbol));
  }

  private get fileBase(): string {
    return this.o.fileBase ?? ARCHIVE_FILE_BASE;
  }

  private symbolOf(i: InstrumentId): string {
    const [venue, sym] = i.split(':');
    if (venue !== this.venue || !sym) throw new AppError('BAD_INPUT', `${i} is not a ${this.venue} instrument`);
    return sym;
  }

  private klineUrl(sym: string, tf: Tf, ym: string): string {
    return `${this.fileBase}/${KLINES}${sym}/${tf}/${sym}-${tf}-${ym}.zip`;
  }

  /** Months (YYYY-MM) with a kline file for the symbol and timeframe, oldest first. */
  private async months(sym: string, tf: Tf): Promise<string[]> {
    if (!TF_MS[tf]) throw new AppError('BAD_INPUT', `unknown timeframe ${tf}`);
    const keys = await this.list(`${KLINES}${sym}/${tf}/`, false);
    return keys.map((k) => /-(\d{4}-\d{2})\.zip$/.exec(k)?.[1]).filter((x): x is string => x !== undefined).sort();
  }

  /** Every key (or common prefix, with the delimiter) under a prefix, across pages. Cached per prefix. */
  private list(prefix: string, dirs: boolean): Promise<string[]> {
    const k = `${dirs ? 'd' : 'f'}:${prefix}`;
    let p = this.keys.get(k);
    if (!p) {
      p = (async () => {
        const out: string[] = [];
        let marker = '';
        for (;;) {
          const qs = new URLSearchParams({ prefix, ...(dirs ? { delimiter: '/' } : {}), ...(marker ? { marker } : {}) });
          const xml = await (await this.get(`${this.o.listBase ?? ARCHIVE_LIST_BASE}?${qs}`)).text();
          const tag = dirs ? /<Prefix>([^<]+)<\/Prefix>/g : /<Key>([^<]+)<\/Key>/g;
          const page = [...xml.matchAll(tag)].map((m) => m[1]!).filter((x) => x !== prefix);
          out.push(...page);
          if (!/<IsTruncated>true<\/IsTruncated>/.test(xml) || !page.length) break;
          marker = /<NextMarker>([^<]+)<\/NextMarker>/.exec(xml)?.[1] ?? page.at(-1)!;
        }
        return out;
      })();
      p.catch(() => this.keys.delete(k));
      this.keys.set(k, p);
    }
    return p;
  }

  /** The CSV inside a month zip, after checking the zip against its published SHA-256. */
  private file(url: string): Promise<string> {
    let p = this.files.get(url);
    if (p) {
      this.files.delete(url); // LRU: re-insert as newest
      this.files.set(url, p);
      return p;
    }
    p = (async () => {
      const [zip, sum] = await Promise.all([
        this.get(url).then(async (r) => new Uint8Array(await r.arrayBuffer())),
        this.get(`${url}.CHECKSUM`).then((r) => r.text()),
      ]);
      const want = sum.trim().split(/\s+/)[0]!.toLowerCase();
      const got = createHash('sha256').update(zip).digest('hex');
      if (want !== got) throw new AppError('INTEGRITY', `checksum mismatch for ${url}`);
      const entries = Object.entries(unzipSync(zip)).filter(([name]) => name.endsWith('.csv'));
      if (entries.length !== 1) throw new AppError('INTEGRITY', `${url} holds ${entries.length} csv files`);
      return new TextDecoder().decode(entries[0]![1]);
    })();
    p.catch(() => this.files.delete(url));
    this.files.set(url, p);
    const cap = this.o.cacheFiles ?? 64;
    while (this.files.size > cap) this.files.delete(this.files.keys().next().value!);
    return p;
  }

  private async get(url: string): Promise<Response> {
    const tries = (this.o.retries ?? 3) + 1;
    let last: Error = new Error('no attempt');
    for (let n = 0; n < tries; n++) {
      if (n) await this.sleep(500 * 2 ** (n - 1));
      let r: Response;
      try {
        r = await this.fetchFn(url, { signal: AbortSignal.timeout(this.o.timeoutMs ?? 30_000) });
      } catch (err) {
        last = err as Error; // network error or timeout: retry
        continue;
      }
      if (r.ok) return r;
      last = new AppError(r.status === 404 ? 'NOT_FOUND' : 'VENUE_ERROR', `archive ${r.status} for ${url}`);
      if (r.status < 500 && r.status !== 429) throw last; // a missing file does not appear on retry
    }
    throw last;
  }
}
