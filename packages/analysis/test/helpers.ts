import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  D, type AnalysisEngine, type AnalysisRequest, type AnalysisResult, type Bar, type Candle, type Instrument, type InstrumentId,
  type StructureEvent, type Tf,
} from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';

const FIXTURES = fileURLToPath(new URL('../../../tools/ta-fixtures/fixtures/', import.meta.url));

export function loadBars(symbol: string, tf: '1h' | '1d' = '1h'): Candle[] {
  const fx = JSON.parse(readFileSync(`${FIXTURES}bars/${symbol}-${tf}.json`, 'utf8')) as {
    instrument: string; tf: string;
    bars: Array<{ openTime: number; closeTime: number; open: string; high: string; low: string; close: string; volume: string; quoteVolume: string }>;
  };
  return fx.bars.map((b) => ({
    instrument: fx.instrument as InstrumentId, tf: fx.tf as Tf, openTime: b.openTime, closeTime: b.closeTime,
    open: D(b.open), high: D(b.high), low: D(b.low), close: D(b.close), volume: D(b.volume), quoteVolume: D(b.quoteVolume),
  }));
}

export function instrumentFor(id: InstrumentId): Instrument {
  const [venue, sym] = id.split(':') as [string, string];
  return {
    id, venue, venueSymbol: sym, market: 'perp', canonical: sym.replace(/USDT$/, ''), base: sym.replace(/USDT$/, ''), quote: 'USDT',
    settle: 'USDT', status: 'trading', tickSize: D('0.01'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 20,
  };
}

export function marketRepo(...ids: InstrumentId[]): MarketRepo {
  const repo = new MarketRepo(openDb(':memory:', 'market'));
  for (const id of ids) {
    const inst = instrumentFor(id);
    repo.upsertVenue(inst.venue, 'test', {}, 0);
    repo.upsertInstruments([inst], 0);
  }
  return repo;
}

const eid = (r: AnalysisRequest, kind: string, drawnAt: number) =>
  'E' + createHash('sha256').update(`${r.instrument}|${r.tf}|${kind}|${drawnAt}`).digest('hex').slice(0, 12);

/**
 * A causal test double: a swing high/low is a bar whose high/low is the extreme of the 3 bars on each side, reported
 * once the 3 bars after it exist, in the newer half of the window. Frame values are a few plain numbers.
 */
/**
 * Plain-number stand-ins for the engine's donchHi50 / donchLo50 / atr20 (max high, min low and mean true range over
 * the window's last bars, current bar included, as TA-Lib MAX/MIN/ATR do). Null until 50 / 21 bars exist.
 */
function trendKeys(b: Bar[]): Record<string, number | null> {
  const last50 = b.slice(-50);
  const tr = b.slice(-20).map((x, k, arr) => {
    const prev = k === 0 ? b[b.length - 21] : arr[k - 1];
    const hi = x.high.toNumber();
    const lo = x.low.toNumber();
    return prev ? Math.max(hi - lo, Math.abs(hi - prev.close.toNumber()), Math.abs(lo - prev.close.toNumber())) : hi - lo;
  });
  return {
    donchHi50: b.length >= 50 ? Math.max(...last50.map((x) => x.high.toNumber())) : null,
    donchLo50: b.length >= 50 ? Math.min(...last50.map((x) => x.low.toNumber())) : null,
    atr20: b.length >= 21 ? tr.reduce((s, x) => s + x, 0) / tr.length : null,
  };
}

export class FakeEngine implements AnalysisEngine {
  readonly id = 'fake';
  calls = 0;
  async compute(r: AnalysisRequest): Promise<AnalysisResult> {
    this.calls++;
    const b: Bar[] = r.bars;
    if (!b.length) throw new Error('empty window');
    const last = b.at(-1)!;
    const events: StructureEvent[] = [];
    for (let i = Math.max(3, Math.floor(b.length / 2)); i + 3 < b.length; i++) {
      const around = b.slice(i - 3, i + 4);
      if (around.every((x) => x.high.lte(b[i]!.high))) {
        events.push({ id: eid(r, 'swing_high', b[i]!.closeTime), instrument: r.instrument, tf: r.tf, kind: 'swing_high', drawnAt: b[i]!.closeTime, finalAt: last.closeTime, price: b[i]!.high });
      }
      if (around.every((x) => x.low.gte(b[i]!.low))) {
        events.push({ id: eid(r, 'swing_low', b[i]!.closeTime), instrument: r.instrument, tf: r.tf, kind: 'swing_low', drawnAt: b[i]!.closeTime, finalAt: last.closeTime, price: b[i]!.low });
      }
    }
    return {
      frame: {
        instrument: r.instrument, tf: r.tf, closeTime: last.closeTime, version: r.version,
        values: { atr14: 100, bars: b.length, close: last.close.toNumber(), ...trendKeys(b) }, structure: 'unknown', warm: b.length >= 20,
      },
      events, patterns: [],
    };
  }
  async versions(): Promise<Record<string, string>> {
    return { fake: '1' };
  }
  async spec(): Promise<unknown> {
    return { engine: 'fake', swing: 3 };
  }
  async close(): Promise<void> {}
}

/**
 * A deliberately leaky wrapper: it reads up to `peek` bars after the window from whatever store is current and
 * hands them to the engine, then reports the results as if it had only seen bars up to t.
 */
export class LeakyEngine implements AnalysisEngine {
  readonly id = 'leaky';
  constructor(private readonly inner: AnalysisEngine, private readonly store: () => MarketRepo, private readonly peek = 5) {}
  async compute(r: AnalysisRequest): Promise<AnalysisResult> {
    const last = r.bars.at(-1)!.closeTime;
    const future = this.store().candles(r.instrument, r.tf, last + 1, Number.MAX_SAFE_INTEGER).slice(0, this.peek);
    const res = await this.inner.compute({ ...r, bars: [...r.bars.slice(future.length), ...future] });
    return {
      frame: { ...res.frame, closeTime: last },
      events: res.events.filter((e) => e.drawnAt <= last).map((e) => ({ ...e, finalAt: last })),
      patterns: res.patterns,
    };
  }
  versions() {
    return this.inner.versions();
  }
  spec() {
    return this.inner.spec();
  }
  close() {
    return this.inner.close();
  }
}
