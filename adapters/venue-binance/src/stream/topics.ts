import { D, splitInstrumentId, TF_MS, isTf, type InstrumentId, type MarketEvent, type MarketTopic } from '@alpha/core';
import type { BinanceKind, StreamRoute } from '../config.ts';
import { mapDepth } from '../map.ts';

export interface StreamRef {
  name: string;
  route: StreamRoute;
}

const MARK_ALL: Record<BinanceKind, string> = { usdm: '!markPrice@arr@1s', spot: '!miniTicker@arr' };

/** Port topic to the venue stream name and the connection route that carries it. */
export function topicStream(kind: BinanceKind, t: MarketTopic): StreamRef {
  if (t.kind === 'markPrice') return { name: MARK_ALL[kind], route: 'market' };
  const sym = splitInstrumentId(t.instrument).symbol.toLowerCase();
  if (t.kind === 'kline') return { name: `${sym}@kline_${t.tf}`, route: 'market' };
  // USDT-M partial book at 500 ms on the /public route; spot partial book (1 s) on its single route
  return { name: kind === 'usdm' ? `${sym}@depth20@500ms` : `${sym}@depth20`, route: 'public' };
}

interface RawMark { e?: string; E: number; s: string; p?: string; c?: string; r?: string }
interface RawKlineEvt { E: number; s: string; k: { t: number; i: string; o: string; h: string; l: string; c: string; v: string; q: string; Q: string; n?: number; x: boolean } }
interface RawDepthEvt { E?: number; T?: number; s?: string; b?: Array<[string, string]>; a?: Array<[string, string]>; bids?: Array<[string, string]>; asks?: Array<[string, string]> }

/** One combined-stream message to port events. Unknown streams yield nothing. */
export function parseStream(venue: string, stream: string, data: unknown, now: number): MarketEvent[] {
  const id = (sym: string) => `${venue}:${sym.toUpperCase()}` as InstrumentId;
  if (stream.startsWith('!markPrice@arr') || stream === '!miniTicker@arr') {
    return (data as RawMark[]).flatMap((m) => {
      const px = m.p ?? m.c;
      if (px === undefined) return [];
      return [{
        kind: 'markPrice' as const,
        instrument: id(m.s),
        price: D(px),
        ...(m.r !== undefined && m.r !== '' ? { fundingRate: D(m.r) } : {}),
        ts: m.E,
      }];
    });
  }
  if (stream.includes('@kline_')) {
    const e = data as RawKlineEvt;
    const tf = e.k.i;
    if (!isTf(tf)) return [];
    const k = e.k;
    return [{
      kind: 'kline',
      closed: k.x,
      ts: e.E,
      candle: {
        instrument: id(e.s), tf, openTime: k.t, closeTime: k.t + TF_MS[tf] - 1,
        open: D(k.o), high: D(k.h), low: D(k.l), close: D(k.c), volume: D(k.v), quoteVolume: D(k.q), takerBuyQuote: D(k.Q), ...(k.n !== undefined ? { trades: k.n } : {}),
      },
    }];
  }
  if (stream.includes('@depth')) {
    const e = data as RawDepthEvt;
    const sym = e.s ?? stream.slice(0, stream.indexOf('@'));
    const bids = e.b ?? e.bids ?? [];
    const asks = e.a ?? e.asks ?? [];
    return [{ kind: 'depth', book: mapDepth(id(sym), { bids, asks }, e.T ?? e.E ?? now, Math.max(bids.length, asks.length)) }];
  }
  return [];
}
