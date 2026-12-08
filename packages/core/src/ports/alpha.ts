import type { Decimal } from '../decimal.ts';
import type { Candle, InstrumentId, Tf, VenueId } from './types.ts';

/**
 * Alpha tokens (F11, WP-35): early tokens a venue lists before (or instead of) its spot and perp markets. Read only:
 * alerts, never orders. Keyed by the venue's token id, never by symbol (one symbol can name several tokens).
 */
export interface AlphaToken {
  /** the venue's token id (the key) */
  alphaId: string;
  /** `${venue}:${venueSymbol}` of its Alpha market */
  instrument: InstrumentId;
  symbol: string;
  name: string;
  /** the venue's chain id as given (EVM chain ids and the venue's own ids for other chains) */
  chain: string;
  contract: string | null;
  /** when it was listed on Alpha (the venue can re-stamp it after a contract migration) */
  listedAt: number | null;
  /** tradeable on Alpha now */
  live: boolean;
  /** the venue's own flag that it has a spot market (misses some; see the graduation detector) */
  onCex: boolean;
  /** the spot coin name when the venue gives one */
  cexCoin: string | null;
  /** a tokenised stock, not a crypto token */
  stock: boolean;
  priceUsd: Decimal | null;
  liquidityUsd: Decimal | null;
  marketCapUsd: Decimal | null;
  volume24hUsd: Decimal | null;
  holders: number | null;
  /** trades in the last 24 h on Alpha (AR-5 snapshots); absent when the venue does not give it */
  trades24h?: number | null;
  /** the venue's `listingCex` flag as given (noisy, recorded for history only; see spike S4) */
  listingCex?: boolean | null;
}

export interface AlphaTicker {
  instrument: InstrumentId;
  last: Decimal;
  changePct: number;
  quoteVolume24h: Decimal;
  ts: number;
}

/** Read-only Alpha market data. There is deliberately no execution port for Alpha (F11: no Alpha orders). */
export interface AlphaData {
  readonly venue: VenueId;
  /** every token the venue lists, removed ones included (they stay in the list) */
  tokens(): Promise<AlphaToken[]>;
  /** closed candles with openTime in [from, to] */
  candles(alphaId: string, tf: Tf, from: number, to: number): Promise<Candle[]>;
  ticker(alphaId: string): Promise<AlphaTicker>;
}
