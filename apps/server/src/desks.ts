import type { Config, Instrument, VenueCapabilities } from '@alpha/core';
import type { PaperExecution, TradeBroker } from '@alpha/broker';
import { binanceVenueCapabilities, type BinanceKind } from '@alpha/adapter-venue-binance';
import { hyperliquidCapabilities } from '@alpha/adapter-venue-hyperliquid';

/** Venue ids from config map to adapter kinds here, in the composition root only. */
export type VenueKind = BinanceKind | 'hyperliquid';
export const VENUE_KINDS: Record<string, VenueKind> = { 'binance-usdm': 'usdm', 'binance-spot': 'spot', hyperliquid: 'hyperliquid' };
/** venues whose instruments are perps (funding, open interest) */
export const isPerpKind = (k: VenueKind | undefined): boolean => k === 'usdm' || k === 'hyperliquid';

/**
 * The venues that get a desk (broker, plan desk, guardian), perps first: the first desk takes `/plan SYMBOL` without a
 * venue and the account-wide reads. Paper (WP-45, open item 26): every perp and spot venue in VENUES, each on its own
 * paper venue. Live: the execution venues (Binance USDT-M, Binance spot, Hyperliquid). A venue with no adapter kind
 * gets none.
 */
export function deskVenues(cfg: Pick<Config, 'MODE' | 'VENUES' | 'EXECUTION_VENUES'>): Array<{ venue: string; kind: VenueKind }> {
  const out = cfg.VENUES.flatMap((venue) => {
    const kind = VENUE_KINDS[venue];
    if (!kind) return [];
    // live mode trades only the execution venues (paper trades never go into live.db)
    if (cfg.MODE === 'live' && !cfg.EXECUTION_VENUES.includes(venue)) return [];
    return [{ venue, kind }];
  });
  return [...out.filter((d) => isPerpKind(d.kind)), ...out.filter((d) => !isPerpKind(d.kind))];
}

/**
 * What a desk's paper venue simulates: the venue's own capabilities. Spot keeps its order types (stops on the last
 * price, no reduce-only, no funding); paper has no order lists, so the broker sends its stop and target as two orders
 * and paper clips every spot sell to the coins held (long only).
 */
export function paperCapabilities(kind: VenueKind): VenueCapabilities {
  return kind === 'hyperliquid' ? hyperliquidCapabilities : binanceVenueCapabilities[kind];
}

/** The instruments a desk's broker and paper venue trade: those trading now (a later exchange-info sync adds more). */
export const tradable = (items: Instrument[]): Instrument[] => items.filter((i) => i.status === 'trading');

/**
 * An exchange-info sync reached a running desk (open item 12): instruments listed since startup become tradable on its
 * broker and paper venue without a restart, and a changed status (halted, delisting) replaces the old row. Returns how
 * many the broker did not know.
 */
export function syncDeskInstruments(desk: { broker: Pick<TradeBroker, 'addInstruments'>; paper?: Pick<PaperExecution, 'addInstruments'> }, items: Instrument[]): number {
  desk.paper?.addInstruments(items);
  return desk.broker.addInstruments(items);
}
