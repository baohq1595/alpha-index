import type { Decimal } from '../decimal.ts';
import type { Book, Candle, FundingRow, InstrumentId, LsRow, Market, OiRow, OrderSide, Tf, Unsubscribe, VenueId } from './types.ts';

export interface Instrument {
  id: InstrumentId;
  venue: VenueId;
  venueSymbol: string;
  market: Market;
  canonical: string; // 'BTC': joins the same asset across venues
  base: string;
  quote: string;
  settle: string; // collateral asset
  status: 'trading' | 'halted' | 'delisting' | 'delisted';
  tickSize: Decimal;
  stepSize: Decimal;
  minNotional: Decimal;
  maxLeverage: number;
  onboardAt?: number;
  /** scheduled delisting time when the venue has announced one (Binance USDT-M: deliveryDate); stored as a delist_notice listing event */
  delistAt?: number;
  priceRule?: { maxSigFigs: number; maxDecimals: number };
}

export interface VenueCapabilities {
  stopTrigger: Array<'mark' | 'last' | 'oracle'>;
  serverSideStops: boolean;
  /**
   * Stop and target are one order list on the venue (placeList): they lock the same coins, so there is one target at
   * most, a stop move is cancel-the-list-then-place-a-new-one, and a close cancels the list before it sells. Spot.
   */
  atomicBracket: boolean;
  modifyTrigger: boolean;
  postOnly: boolean;
  reduceOnly: boolean;
  closePositionStop: boolean;
  marketOrders: boolean;
  maxOpenOrders: number;
  clientId: { maxLen: number; pattern: string };
  fundingIntervalH: number;
  deadManSwitch: boolean;
  marginModes: Array<'isolated' | 'cross'>;
  /** how far past its trigger a triggered stop may fill, % of the trigger (Hyperliquid market triggers: 10); absent = 0. The risk engine sizes for it (WP-46) */
  stopFillGapPct?: number;
}

export type MarketTopic =
  | { kind: 'markPrice' } // all instruments of the venue
  | { kind: 'kline'; instrument: InstrumentId; tf: Tf }
  | { kind: 'depth'; instrument: InstrumentId };

export type MarketEvent =
  | { kind: 'markPrice'; instrument: InstrumentId; price: Decimal; fundingRate?: Decimal; ts: number }
  | { kind: 'kline'; candle: Candle; closed: boolean; ts: number }
  | { kind: 'depth'; book: Book }
  | { kind: 'status'; connected: boolean; reason: string; ts: number };

/** What the scheduler needs from a venue: stream topics, sync cadences, funding times. */
export interface VenueSchedule {
  candleSyncDelayMs: number; // fetch closed klines this long after each close
  oiSyncMs: number;
  fundingIntervalH: number;
  exchangeInfoSyncMs: number;
}

export interface VenueData {
  readonly venue: VenueId;
  readonly schedule: VenueSchedule;
  instruments(): Promise<Instrument[]>;
  /** Closed candles with openTime in [from, to]. */
  candles(i: InstrumentId, tf: Tf, from: number, to: number): Promise<Candle[]>;
  /**
   * The bar forming now (not closed), or null when the venue has none yet. For the chart only: never stored, never
   * read by a decision. Optional: a venue without it leaves the chart to build the forming bar from stream prices.
   */
  formingCandle?(i: InstrumentId, tf: Tf): Promise<Candle | null>;
  funding(i: InstrumentId, from: number, to: number): Promise<FundingRow[]>;
  /** Open interest now; pass the mark price when the caller already has it, so the venue skips a second call. */
  openInterest(i: InstrumentId, markPrice?: Decimal): Promise<OiRow>;
  /** Mark price of every instrument of the venue in one call. Optional: saves the radar a call per coin. */
  markPrices?(): Promise<Map<InstrumentId, Decimal>>;
  /**
   * Global long/short account ratio samples with ts in [from, to], oldest first (retail_ls@1.0.0). Optional: venues
   * that publish none leave it out.
   */
  longShortRatio?(i: InstrumentId, from: number, to: number): Promise<LsRow[]>;
  book(i: InstrumentId, depth: number): Promise<Book>;
  subscribe(topics: MarketTopic[], onEvent: (e: MarketEvent) => void): Unsubscribe;
  /**
   * Circulating supply in the instrument's own units (a 1000PEPE perp counts in 1000s), as the venue publishes it;
   * null when the venue has no figure for it. Optional: a venue without it gives the radar no market cap.
   */
  circulatingSupply?(i: InstrumentId): Promise<SupplyRow | null>;
  /**
   * Hourly open interest for about the last `hours` hours, oldest first. Optional: lets the radar get a coin's 24 h OI
   * change on its first run instead of waiting a day for its own samples.
   */
  openInterestHistory?(i: InstrumentId, hours: number): Promise<OiRow[]>;
}

export interface SupplyRow {
  instrument: InstrumentId;
  /** the venue's timestamp for the figure */
  ts: number;
  supply: Decimal;
  source: string;
}

/**
 * A venue's bulk history archive. It holds instruments the live API no longer lists (old delisted perps), so a
 * backfill without it has survivorship bias. Read-only, history only.
 */
export interface VenueArchive {
  readonly venue: VenueId;
  /**
   * Archived instruments quoted in `quote` whose venue symbol is not in `known`, with bars on or after `since`.
   * All have status 'delisted'; onboardAt is the first archived bar.
   */
  missingInstruments(known: ReadonlySet<string>, quote: string, since: number): Promise<Instrument[]>;
  /** Closed candles with openTime in [from, to]. */
  candles(i: InstrumentId, tf: Tf, from: number, to: number): Promise<Candle[]>;
  funding(i: InstrumentId, from: number, to: number): Promise<FundingRow[]>;
}

// ---- execution ----
export type OrderRole = 'en' | 'sl' | 'tp1' | 'tp2' | 'x';
export type OrderStateName =
  | 'intent' | 'submitting' | 'unknown' | 'working' | 'partially_filled'
  | 'filled' | 'cancelled' | 'rejected' | 'expired' | 'triggered';

export interface OrderIntent {
  clientId: string; // `${tradeId}-${role}-${seq}`
  instrument: InstrumentId;
  role: OrderRole;
  side: OrderSide;
  type: 'limit' | 'market' | 'stop_market';
  qty?: Decimal; // omitted with closePosition
  price?: Decimal;
  triggerPrice?: Decimal;
  tif?: 'GTC' | 'GTX' | 'IOC';
  reduceOnly: boolean;
  closePosition: boolean;
  workingType?: 'mark' | 'last';
  midAtDecision?: Decimal;
}

export interface OrderState {
  clientId: string;
  venueClientId: string;
  exchangeId?: string;
  instrument: InstrumentId;
  state: OrderStateName;
  side: OrderSide;
  type: OrderIntent['type'];
  qty?: Decimal;
  filledQty: Decimal;
  avgPrice?: Decimal;
  price?: Decimal;
  triggerPrice?: Decimal;
  isTrigger: boolean;
  reason?: string;
  updatedAt: number;
}
export type OrderAck = OrderState;

export interface Fill {
  id: string;
  clientId: string;
  instrument: InstrumentId;
  side: OrderSide;
  price: Decimal;
  qty: Decimal;
  fee: Decimal;
  feeAsset: string;
  isMaker: boolean;
  ts: number;
  /** mid price when the order was decided; slippage = fill vs this */
  midAtDecision?: Decimal;
}

/**
 * One order list on venues with `capabilities.atomicBracket` (Binance spot, R4). With `entry`: the entry works first and
 * the stop and target start only once it has fully filled, sized by the venue from what was received (fees taken in
 * the bought asset are deducted). Without `entry`: the stop and target start at once, on `stop.qty`. With no target the
 * stop goes alone. Stop and target lock the same coins, so cancelling either cancels the list.
 */
export interface OrderList {
  entry?: OrderIntent;
  stop: OrderIntent;
  target?: OrderIntent;
}

export interface PositionState {
  instrument: InstrumentId;
  qty: Decimal; // signed: + long, - short
  entryPrice: Decimal;
  markPrice?: Decimal;
  liqPrice?: Decimal;
  leverage?: number;
  margin: 'isolated' | 'cross';
}

export type VenueEvent =
  | { kind: 'order'; order: OrderState }
  | { kind: 'fill'; fill: Fill }
  | { kind: 'position'; position: PositionState }
  | { kind: 'funding'; instrument: InstrumentId; amount: Decimal; ts: number; rate?: Decimal; markPrice?: Decimal }
  | { kind: 'liquidation'; instrument: InstrumentId; ts: number }
  | { kind: 'status'; connected: boolean; reason: string; ts: number };

/**
 * A funding payment booked on the account, read back from the venue (the backfill after a user-stream gap). `amount`
 * is the cash flow in the settle asset (positive = received); `ref` is the venue's id for it (Binance `tranId`).
 */
export interface FundingPayment {
  instrument: InstrumentId;
  amount: Decimal;
  ts: number;
  ref: string;
}

export interface VenueExecution {
  readonly venue: VenueId;
  readonly capabilities: VenueCapabilities;
  prepare(i: Instrument, leverage: number, margin: 'isolated' | 'cross'): Promise<void>;
  /** Idempotent on clientId. */
  place(o: OrderIntent): Promise<OrderAck>;
  cancel(clientId: string): Promise<void>;
  /** Only on venues whose capabilities.modifyTrigger is true; others place-new-then-cancel-old. */
  modify?(clientId: string, change: { triggerPrice?: Decimal; price?: Decimal }): Promise<OrderAck>;
  query(clientId: string): Promise<OrderState | null>;
  /** Only on venues whose capabilities.atomicBracket is true: one order list; returns an ack per leg (entry, stop, target). */
  placeList?(list: OrderList): Promise<OrderAck[]>;
  positions(): Promise<PositionState[]>;
  openOrders(): Promise<OrderState[]>;
  /** Fills since `since`. Venues that read fills per symbol (Binance) use `instrument`; without it they read the
   *  symbols that have open orders or positions. */
  fills(since: number, instrument?: InstrumentId): Promise<Fill[]>;
  /**
   * Optional (Binance USDT-M): funding payments on one instrument booked in [from, to]. The broker reads it at startup
   * and after a user-stream reconnect to store payments the stream did not deliver. Venues without it (paper, whose
   * funding comes from the deriv sync; Hyperliquid) leave it out.
   */
  fundingPayments?(instrument: InstrumentId, from: number, to: number): Promise<FundingPayment[]>;
  userStream(onEvent: (e: VenueEvent) => void): Unsubscribe;
}
