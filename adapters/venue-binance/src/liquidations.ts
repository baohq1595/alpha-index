// Binance USDT-M all-market liquidation stream (attention radar AR-5, docs/plans/attention-radar.md §7).
// `!forceOrder@arr` on the /market route (checked live on 8 Dec 2026: /market delivers, /public sends nothing). The
// venue pushes at most the latest liquidation order per symbol per 1000 ms, so the stream undercounts; the feed says
// so in `sampling`. There is no archive: a disconnect is a gap, reported through onStatus. Market data is always
// mainnet (the demo venue has no real liquidations).
import {
  createLogger, D, instrumentId,
  type Decimal, type LiquidationFeed, type LiquidationHandlers, type LiquidationPrint, type Logger,
} from '@alpha/core';
import { endpoints, VENUE_ID } from './config.ts';
import { DEFAULT_TUNING, StreamClient, type StreamTuning, type WsFactory } from './stream/client.ts';

export const FORCE_ORDER_STREAM = '!forceOrder@arr';

export interface BinanceLiquidationFeedOptions {
  logger?: Logger;
  /** the combined-stream URL (default: the live USDT-M /market route) */
  url?: string;
  tuning?: Partial<StreamTuning>;
  wsFactory?: WsFactory;
}

interface RawForceOrder { e?: string; E?: number; o?: { s?: string; S?: string; q?: string; p?: string; ap?: string; z?: string; l?: string; X?: string; T?: number } }

const dec = (v: unknown): Decimal | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  try { const x = D(String(v)); return x.isFinite() ? x : null; } catch { return null; }
};

/**
 * One `forceOrder` event to a print; null when it carries no symbol, side, filled quantity or price. SELL closes a
 * long, BUY a short. Quantity is the order's filled total (`z`, else `q`) at its average price (`ap`, else `p`).
 */
export function mapForceOrder(data: unknown): LiquidationPrint | null {
  const o = (data as RawForceOrder | null)?.o;
  if (!o || typeof o.s !== 'string' || !o.s) return null;
  const side = o.S === 'SELL' ? 'long' : o.S === 'BUY' ? 'short' : null;
  if (!side) return null;
  const z = dec(o.z);
  const qty = z && z.gt(0) ? z : dec(o.q);
  const ap = dec(o.ap);
  const price = ap && ap.gt(0) ? ap : dec(o.p);
  if (!qty || !price || !qty.gt(0) || !price.gt(0)) return null;
  const ts = Number(o.T ?? (data as RawForceOrder).E);
  if (!Number.isFinite(ts)) return null;
  return { instrument: instrumentId(VENUE_ID.usdm, o.s.toUpperCase()), side, qty, price, notionalUsd: qty.mul(price), ts };
}

export class BinanceLiquidationFeed implements LiquidationFeed {
  readonly venue = VENUE_ID.usdm;
  readonly source = `${VENUE_ID.usdm}.forceOrder`;
  readonly sampling = 'latest_per_symbol_per_1s';
  private client: StreamClient | undefined;
  private readonly logger: Logger;
  private bad = 0;

  constructor(private readonly o: BinanceLiquidationFeedOptions = {}) {
    this.logger = o.logger ?? createLogger({ name: VENUE_ID.usdm });
  }

  start(h: LiquidationHandlers): void {
    if (this.client) return;
    this.client = new StreamClient({
      url: this.o.url ?? endpoints('usdm', false).ws.market,
      label: `${this.venue} liquidations`,
      logger: this.logger,
      tuning: { ...DEFAULT_TUNING, ...this.o.tuning },
      ...(this.o.wsFactory ? { wsFactory: this.o.wsFactory } : {}),
      onMessage: (stream, data) => {
        if (stream !== FORCE_ORDER_STREAM) return;
        const p = mapForceOrder(data);
        if (p) h.onPrint(p);
        else if (this.bad++ % 100 === 0) this.logger.warn({ venue: this.venue, stream }, 'unparseable liquidation message');
      },
      onStatus: (connected, reason) => h.onStatus(connected, reason),
    });
    this.client.add([FORCE_ORDER_STREAM]);
  }

  stop(): void {
    this.client?.stop();
    this.client = undefined;
  }
}
