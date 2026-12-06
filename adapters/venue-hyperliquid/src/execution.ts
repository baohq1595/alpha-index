import { createHash } from 'node:crypto';
import { ApiRequestError, ExchangeClient, HttpTransport, InfoClient, SubscriptionClient } from '@nktkas/hyperliquid';
import type { IRequestTransport } from '@nktkas/hyperliquid';
import type { AbstractWallet } from '@nktkas/hyperliquid/signing';
import { privateKeyToAccount } from 'viem/accounts';
import {
  AppError, D, Decimal as Dec, splitInstrumentId,
  type Clock, type Decimal, type Fill, type Instrument, type InstrumentId, type Logger, type OrderAck, type OrderIntent,
  type OrderState, type OrderStateName, type PositionState, type Unsubscribe, type VenueEvent, type VenueExecution,
} from '@alpha/core';
import { hyperliquidCapabilities, MARKET_TRIGGER_SLIPPAGE_PCT } from './config.ts';
import { instrumentId, MAX_SIG_FIGS, PERP_MAX_DECIMALS, venuePrice, VENUE_ID, type HlAsset } from './map.ts';
import { defaultStream, type HlStreamTransport } from './venue-data.ts';
import type { HlUserRateLimit } from './budget.ts';

// ---- wire shapes (only the fields we read) ----
interface HlOrder {
  coin: string; side: 'B' | 'A'; limitPx: string; sz: string; oid: number; timestamp: number; origSz: string;
  cloid?: string | null; isTrigger?: boolean; triggerPx?: string; reduceOnly?: boolean; isPositionTpsl?: boolean;
  orderType?: string; tif?: string | null;
}
interface HlFill {
  coin: string; px: string; sz: string; side: 'B' | 'A'; time: number; oid: number; crossed: boolean; fee: string;
  feeToken?: string; tid: number; cloid?: string | null; liquidation?: unknown;
}
interface HlPosition { coin: string; szi: string; entryPx: string | null; liquidationPx: string | null; leverage: { type: 'isolated' | 'cross'; value: number } }
type HlStatusEntry = { resting: { oid: number; cloid?: string } } | { filled: { totalSz: string; avgPx: string; oid: number; cloid?: string } } | { error: string } | 'waitingForFill' | 'waitingForTrigger' | 'success';

/** Order statuses (info endpoint docs) → ours. Everything not listed that ends in Rejected or Canceled maps by suffix. */
const STATUS: Record<string, OrderStateName> = {
  open: 'working', filled: 'filled', canceled: 'cancelled', triggered: 'triggered', rejected: 'rejected', scheduledCancel: 'cancelled',
  // an IOC that found nothing to fill: expired, as on paper and Binance
  iocCancelRejected: 'expired',
};
const stateOf = (s: string): OrderStateName => STATUS[s] ?? (/Rejected$/.test(s) ? 'rejected' : /Cancel(ed)?$/.test(s) ? 'cancelled' : 'unknown');
/** status names → the reasons paper uses */
const STATUS_REASON: Record<string, string> = {
  badAloPxRejected: 'POST_ONLY_WOULD_CROSS', minTradeNtlRejected: 'MIN_NOTIONAL', perpMarginRejected: 'MARGIN_INSUFFICIENT',
  marginCanceled: 'MARGIN_INSUFFICIENT', reduceOnlyRejected: 'REDUCE_ONLY_NO_POSITION', reduceOnlyCanceled: 'REDUCE_ONLY_NO_POSITION',
  badTriggerPxRejected: 'WOULD_IMMEDIATELY_TRIGGER', tickRejected: 'BAD_PRICE', iocCancelRejected: 'IOC_NO_MATCH',
  siblingFilledCanceled: 'SIBLING_FILLED', liquidatedCanceled: 'LIQUIDATED', tooManyOpenOrdersRejected: 'TOO_MANY_ORDERS',
};
/** error texts of a refused order (exchange endpoint) → reasons; the docs give these as free text */
const ERROR_REASON: Array<[RegExp, string]> = [
  [/post only|immediately matched/i, 'POST_ONLY_WOULD_CROSS'],
  [/minimum value/i, 'MIN_NOTIONAL'],
  [/insufficient margin/i, 'MARGIN_INSUFFICIENT'],
  [/reduce only/i, 'REDUCE_ONLY_NO_POSITION'],
  [/could not immediately match/i, 'IOC_NO_MATCH'],
  [/tp\/?sl|trigger/i, 'WOULD_IMMEDIATELY_TRIGGER'],
  [/tick|divisible|invalid price|price must/i, 'BAD_PRICE'],
  [/too many/i, 'TOO_MANY_ORDERS'],
];
const NOT_FOUND = /never placed|already canceled|already cancelled|or filled|unknown/i;
const FILLS_PAGE = 2000;

/** `userRole` (info): who an address is on one network. An approved agent names the account it trades for. */
export type HlRole = { role: 'missing' | 'user' | 'vault' } | { role: 'agent'; data: { user: `0x${string}` } } | { role: 'subAccount'; data: { master: `0x${string}` } };
/** `extraAgents` (info): the account's named agent wallets; validUntil null = no expiry */
export interface HlAgent { address: `0x${string}`; name: string; validUntil: number | null }

/** The signing wallet for an agent key (HYPERLIQUID_AGENT_KEY); its address is what the live guard checks. */
export const agentWallet = (key: `0x${string}`) => privateKeyToAccount(key);

/** Our client id → the venue's cloid: '0x' + the first 16 bytes of sha256(ours) in hex (design, D-ids). */
export const cloidOf = (clientId: string): `0x${string}` => `0x${createHash('sha256').update(clientId).digest('hex').slice(0, 32)}`;

export interface HyperliquidExecutionOptions {
  clock: Clock;
  logger: Logger;
  /** the master or sub-account address; every query uses it (the agent address returns nothing) */
  account: `0x${string}`;
  /** the agent (API) wallet that signs; never the master key (WP-46 refuses it at startup) */
  wallet: AbstractWallet;
  testnet: boolean;
  /** info and exchange requests; default HTTP to the network `testnet` names */
  request?: IRequestTransport;
  /** user streams; default a WebSocket to that network */
  stream?: () => HlStreamTransport;
  /** our client id for a cloid this process did not send (after a restart): the broker store's venue_client_id */
  clientIdOf?(cloid: string): string | undefined;
  /** told about every user-stream connect / disconnect (the server reconciles after a reconnect) */
  onStreamStatus?(connected: boolean, reason: string): void;
}

/**
 * VenueExecution for Hyperliquid perps (WP-43), on `@nktkas/hyperliquid`. Entries are `Alo` (post-only) or `Ioc`
 * limits; there is no market order. Stops are market TP/SL triggers on the mark price, reduce-only, sent with
 * `positionTpsl` and size 0 so one stop closes the whole position; the order's limit is the trigger moved 10% against
 * the position (the venue's own bound for market triggers). A stop moves with `modify` by cloid. Prices are cut to 5
 * significant figures toward the side that protects the order. Nonces: the client's per-signer millisecond counter
 * on our clock. Writes are not retried here: a write that fails without an answer from the venue is thrown, and the
 * broker queries it.
 */
export class HyperliquidExecution implements VenueExecution {
  readonly venue = VENUE_ID;
  readonly capabilities = hyperliquidCapabilities;
  private readonly info: InfoClient;
  private readonly ex: ExchangeClient;
  private readonly acks = new Map<string, OrderAck>(); // last ack per clientId (idempotent place in this process)
  private readonly intents = new Map<string, OrderIntent>(); // what we sent (modify resends the whole order)
  private readonly mids = new Map<string, Decimal>();
  private readonly byCloid = new Map<string, string>(); // cloid → our clientId
  private readonly byOid = new Map<number, string>(); // oid → our clientId ('' = not ours)
  private readonly prepared = new Map<InstrumentId, { leverage: number; margin: 'isolated' | 'cross' }>();
  private meta: { at: number; assets: HlAsset[] } | null = null;
  private lastNonce = 0;

  constructor(private readonly o: HyperliquidExecutionOptions) {
    const transport = o.request ?? new HttpTransport({ isTestnet: o.testnet });
    this.info = new InfoClient({ transport });
    this.ex = new ExchangeClient({
      transport, wallet: o.wallet,
      // unique and increasing per signer, on the injected clock (the venue keeps the 100 highest per signer)
      nonceManager: () => { this.lastNonce = Math.max(this.o.clock.now(), this.lastNonce + 1); return this.lastNonce; },
    });
  }

  // ---- orders ----

  async prepare(i: Instrument, leverage: number, margin: 'isolated' | 'cross'): Promise<void> {
    if (!(leverage >= 1 && leverage <= i.maxLeverage)) throw new AppError('LEVERAGE_OUT_OF_RANGE', `leverage ${leverage} outside 1..${i.maxLeverage}`);
    const p = this.prepared.get(i.id);
    if (p && p.leverage === leverage && p.margin === margin) return;
    const { index } = await this.asset(i.id);
    // one call sets the margin mode and the leverage
    await this.ex.updateLeverage({ asset: index, isCross: margin === 'cross', leverage });
    this.prepared.set(i.id, { leverage, margin });
  }

  /** Hyperliquid perps are one-way; the margin mode is set per coin by prepare before every entry. */
  accountMode(): { margin: 'isolated'; positionMode: 'one_way'; multiAssets: boolean } {
    return { margin: 'isolated', positionMode: 'one_way', multiAssets: false };
  }

  async place(intent: OrderIntent): Promise<OrderAck> {
    const seen = this.acks.get(intent.clientId);
    if (seen) return { ...seen };
    const cloid = this.remember(intent.clientId);
    this.intents.set(intent.clientId, intent);
    if (intent.midAtDecision) this.mids.set(intent.clientId, intent.midAtDecision);
    const { index, asset } = await this.asset(intent.instrument);
    try {
      const wire = this.wire(intent, index, asset, cloid);
      const r = await this.ex.order({ orders: [wire.order], grouping: wire.grouping });
      const st = (r.response.data.statuses as HlStatusEntry[])[0]!;
      const ack = await this.fromPlaceStatus(intent, wire.order.p, st);
      this.acks.set(intent.clientId, ack);
      return { ...ack };
    } catch (e) {
      if (!(e instanceof ApiRequestError)) {
        if (e instanceof AppError && e.code === 'BAD_INTENT') return this.store(this.refused(intent, 'BAD_INTENT', e.message));
        throw e; // network, timeout, 5xx: unknown, the broker queries by client id
      }
      const msg = e.message;
      // the definitive status, when the venue recorded the order
      const q = await this.query(intent.clientId).catch(() => null);
      if (q && q.state !== 'unknown') return this.store(q);
      const reason = ERROR_REASON.find(([re]) => re.test(msg))?.[1] ?? 'HL_REJECTED';
      return this.store(this.refused(intent, reason, msg, reason === 'IOC_NO_MATCH' ? 'expired' : 'rejected'));
    }
  }

  async cancel(clientId: string): Promise<void> {
    const intent = await this.intentOf(clientId);
    if (!intent) throw new AppError('UNKNOWN_ORDER', `no open order ${clientId} on ${this.venue}`);
    const { index } = await this.asset(intent.instrument);
    try {
      await this.ex.cancelByCloid({ cancels: [{ asset: index, cloid: cloidOf(clientId) }] });
      this.acks.delete(clientId);
    } catch (e) {
      if (e instanceof ApiRequestError && NOT_FOUND.test(e.message)) throw new AppError('UNKNOWN_ORDER', `no open order ${clientId} on ${this.venue}: ${e.message}`);
      throw e;
    }
  }

  /** Change a resting order in place (a stop's trigger, a limit's price); the cloid stays, the oid changes. */
  async modify(clientId: string, change: { triggerPrice?: Decimal; price?: Decimal }): Promise<OrderAck> {
    const before = await this.intentOf(clientId);
    if (!before) throw new AppError('UNKNOWN_ORDER', `no open order ${clientId} on ${this.venue}`);
    const intent: OrderIntent = { ...before, ...(change.triggerPrice ? { triggerPrice: change.triggerPrice } : {}), ...(change.price ? { price: change.price } : {}) };
    const { index, asset } = await this.asset(intent.instrument);
    const wire = this.wire(intent, index, asset, cloidOf(clientId));
    try {
      await this.ex.modify({ oid: cloidOf(clientId), order: wire.order });
    } catch (e) {
      if (e instanceof ApiRequestError) {
        const q = await this.query(clientId);
        if (q) return { ...q, reason: `MODIFY_REFUSED: ${e.message}` };
        throw new AppError('UNKNOWN_ORDER', `modify ${clientId}: ${e.message}`);
      }
      throw e;
    }
    this.intents.set(clientId, intent);
    this.acks.delete(clientId);
    const q = await this.query(clientId);
    if (!q) throw new AppError('UNKNOWN_ORDER', `modify ${clientId}: the order is gone`);
    return q;
  }

  async query(clientId: string): Promise<OrderState | null> {
    const cloid = cloidOf(clientId);
    const r = await this.info.orderStatus({ user: this.o.account, oid: cloid });
    if (r.status !== 'order') return null;
    this.byCloid.set(cloid, clientId);
    const st = this.fromOrder(r.order.order as HlOrder, r.order.status, r.order.statusTimestamp, clientId);
    return st;
  }

  async positions(): Promise<PositionState[]> {
    const s = await this.info.clearinghouseState({ user: this.o.account });
    return (s.assetPositions as Array<{ position: HlPosition }>).map((a) => a.position).filter((p) => !D(p.szi).isZero()).map((p) => this.fromPosition(p));
  }

  async openOrders(): Promise<OrderState[]> {
    const rows = (await this.info.frontendOpenOrders({ user: this.o.account })) as HlOrder[];
    return rows.map((r) => this.fromOrder(r, 'open', r.timestamp));
  }

  /** Fills from `userFillsByTime` (2,000 a page; only the latest 10,000 exist). Fills of orders that are not ours are left out. */
  async fills(since: number, instrument?: InstrumentId): Promise<Fill[]> {
    const coin = instrument ? this.coinOf(instrument) : undefined;
    const out: Fill[] = [];
    let start = since;
    for (;;) {
      const page = (await this.info.userFillsByTime({ user: this.o.account, startTime: start, endTime: this.o.clock.now() })) as HlFill[];
      for (const f of page) {
        if (coin && f.coin !== coin) continue;
        const fill = await this.fromFill(f);
        if (fill) out.push(fill);
      }
      if (page.length < FILLS_PAGE) break;
      start = page.at(-1)!.time + 1;
    }
    return out;
  }

  /** The address's action budget (WP-44): `userRateLimit` for the account. */
  async rateLimit(): Promise<HlUserRateLimit> {
    return (await this.info.userRateLimit({ user: this.o.account })) as HlUserRateLimit;
  }

  /**
   * WP-46: the mark price on this execution's network. Market data always reads mainnet, so a testnet desk prices its
   * protective IOC orders from this instead (testnet books sit elsewhere).
   */
  async markPrice(i: InstrumentId): Promise<Decimal> {
    const coin = this.coinOf(i);
    const [meta, ctxs] = await this.info.metaAndAssetCtxs();
    const k = meta.universe.findIndex((a) => a.name === coin);
    const px = k >= 0 ? ctxs[k]?.markPx : undefined;
    if (!px) throw new AppError('UNKNOWN_INSTRUMENT', `no mark for ${i} on ${this.venue}${this.o.testnet ? ' testnet' : ''}`);
    return D(px);
  }

  /** WP-46: who `address` is on this execution's network (the live guard reads the agent's and the account's role). */
  async role(address: `0x${string}`): Promise<HlRole> {
    return (await this.info.userRole({ user: address })) as HlRole;
  }

  /** WP-46: the account's named agent wallets and when each approval ends. */
  async agents(): Promise<HlAgent[]> {
    return (await this.info.extraAgents({ user: this.o.account })) as HlAgent[];
  }

  /** orderUpdates, userFills (the snapshot on subscribe is skipped: fills() reads history) and userEvents. */
  userStream(onEvent: (e: VenueEvent) => void): Unsubscribe {
    const transport = (this.o.stream ?? (() => defaultStream(this.o.testnet)))();
    transport.onStatus?.((connected, reason) => { onEvent({ kind: 'status', connected, reason, ts: this.o.clock.now() }); this.o.onStreamStatus?.(connected, reason); });
    const client = new SubscriptionClient({ transport });
    const user = this.o.account;
    const subs: Array<Promise<{ unsubscribe(): Promise<void> }>> = [
      client.orderUpdates({ user }, (rows) => {
        for (const r of rows as Array<{ order: HlOrder; status: string; statusTimestamp: number }>) {
          const st = this.fromOrder(r.order, r.status, r.statusTimestamp);
          if (this.isOurs(st.clientId)) onEvent({ kind: 'order', order: st });
        }
      }),
      client.userFills({ user }, (d) => {
        const m = d as { isSnapshot?: boolean; fills: HlFill[] };
        if (m.isSnapshot) return;
        void (async () => {
          for (const f of m.fills) {
            if (f.liquidation) onEvent({ kind: 'liquidation', instrument: instrumentId(f.coin), ts: f.time });
            const fill = await this.fromFill(f);
            if (fill) onEvent({ kind: 'fill', fill });
          }
        })().catch((err) => this.o.logger.warn({ venue: this.venue, err: (err as Error).message }, 'user fill mapping failed'));
      }),
      client.userEvents({ user }, (d) => {
        const e = d as { funding?: { time: number; coin: string; usdc: string; fundingRate: string }; liquidation?: unknown };
        if (e.funding) onEvent({ kind: 'funding', instrument: instrumentId(e.funding.coin), amount: D(e.funding.usdc), rate: D(e.funding.fundingRate), ts: e.funding.time });
      }),
    ];
    for (const p of subs) p.catch((err) => onEvent({ kind: 'status', connected: false, reason: `subscribe: ${(err as Error).message}`, ts: this.o.clock.now() }));
    return () => {
      for (const p of subs) void p.then((s) => s.unsubscribe()).catch(() => undefined);
      void transport.close();
    };
  }

  // ---- mapping ----

  /** The order as sent: rounding to the venue's rule in the direction that protects it. */
  private wire(intent: OrderIntent, index: number, asset: HlAsset, cloid: `0x${string}`): {
    order: { a: number; b: boolean; p: string; s: string; r: boolean; t: { limit: { tif: 'Alo' | 'Gtc' | 'Ioc' } } | { trigger: { isMarket: boolean; triggerPx: string; tpsl: 'tp' | 'sl' } }; c: `0x${string}` };
    grouping: 'na' | 'positionTpsl';
  } {
    const rule = { maxSigFigs: MAX_SIG_FIGS, maxDecimals: Math.max(0, PERP_MAX_DECIMALS - asset.szDecimals) };
    const buy = intent.side === 'buy';
    const size = (q: Decimal | undefined) => (q ? q.toDecimalPlaces(asset.szDecimals, Dec.ROUND_DOWN).toFixed() : '0');
    if (intent.type === 'stop_market') {
      if (!intent.triggerPrice) throw new AppError('BAD_INTENT', 'a stop needs a trigger price');
      // a sell stop (long position) is rounded up, a buy stop down: never looser than asked
      const trigger = venuePrice(intent.triggerPrice, rule, buy ? 'down' : 'up');
      const k = D(MARKET_TRIGGER_SLIPPAGE_PCT).div(100);
      const limit = venuePrice(buy ? trigger.mul(D(1).plus(k)) : trigger.mul(D(1).minus(k)), rule, buy ? 'up' : 'down');
      return {
        order: { a: index, b: buy, p: limit.toFixed(), s: intent.closePosition ? '0' : size(intent.qty), r: true, t: { trigger: { isMarket: true, triggerPx: trigger.toFixed(), tpsl: 'sl' } }, c: cloid },
        grouping: intent.closePosition ? 'positionTpsl' : 'na',
      };
    }
    if (intent.type === 'market' || !intent.price) throw new AppError('BAD_INTENT', `${this.venue} has no market orders; send an IOC limit at a protective price`);
    const tif = intent.tif === 'GTX' ? 'Alo' : intent.tif === 'IOC' ? 'Ioc' : 'Gtc';
    // a resting order rounds away from the market (buy down, sell up); an IOC rounds toward it so it can still fill
    const dir = tif === 'Ioc' ? (buy ? 'up' : 'down') : (buy ? 'down' : 'up');
    return { order: { a: index, b: buy, p: venuePrice(intent.price, rule, dir).toFixed(), s: size(intent.qty), r: intent.reduceOnly, t: { limit: { tif } }, c: cloid }, grouping: 'na' };
  }

  private async fromPlaceStatus(intent: OrderIntent, sentPx: string, st: HlStatusEntry): Promise<OrderAck> {
    const base = {
      clientId: intent.clientId, venueClientId: cloidOf(intent.clientId), instrument: intent.instrument, side: intent.side, type: intent.type,
      ...(intent.qty ? { qty: intent.qty } : {}), isTrigger: intent.type === 'stop_market', updatedAt: this.o.clock.now(),
      ...(intent.type === 'stop_market' ? { triggerPrice: D(this.wireTrigger(intent)) } : { price: D(sentPx) }),
    };
    if (typeof st === 'object' && 'resting' in st) {
      this.byOid.set(st.resting.oid, intent.clientId);
      return { ...base, exchangeId: String(st.resting.oid), state: 'working', filledQty: D(0) };
    }
    if (typeof st === 'object' && 'filled' in st) {
      this.byOid.set(st.filled.oid, intent.clientId);
      const filled = D(st.filled.totalSz);
      const whole = !intent.qty || filled.gte(intent.qty);
      // an IOC that filled part: the rest is cancelled at once
      return { ...base, exchangeId: String(st.filled.oid), state: whole ? 'filled' : intent.tif === 'IOC' ? 'expired' : 'partially_filled', filledQty: filled, avgPrice: D(st.filled.avgPx) };
    }
    // 'waitingForTrigger' / 'waitingForFill' / 'success': the venue holds it; read it back for its oid and state
    const q = await this.query(intent.clientId);
    if (q) return q;
    return { ...base, state: 'unknown', filledQty: D(0) };
  }

  private wireTrigger(intent: OrderIntent): string {
    const asset = this.meta?.assets.find((a) => a.name === this.coinOf(intent.instrument));
    const rule = { maxSigFigs: MAX_SIG_FIGS, maxDecimals: Math.max(0, PERP_MAX_DECIMALS - (asset?.szDecimals ?? 0)) };
    return venuePrice(intent.triggerPrice!, rule, intent.side === 'buy' ? 'down' : 'up').toFixed();
  }

  private fromOrder(r: HlOrder, status: string, ts: number, knownClientId?: string): OrderState {
    const clientId = knownClientId ?? this.clientIdFor(r.cloid ?? undefined, r.oid);
    if (this.isOurs(clientId)) this.byOid.set(r.oid, clientId);
    const orig = D(r.origSz || r.sz);
    const left = D(r.sz);
    const trigger = r.isTrigger || (r.orderType ?? '').startsWith('Stop') || (r.orderType ?? '').startsWith('Take');
    const state = stateOf(status);
    // a position TP/SL has size 0 while it waits; filled = original − left only for sized orders
    const filled = orig.gt(0) ? orig.minus(left) : D(0);
    return {
      clientId, venueClientId: r.cloid ?? `oid:${r.oid}`, exchangeId: String(r.oid), instrument: instrumentId(r.coin), state,
      side: r.side === 'B' ? 'buy' : 'sell', type: trigger ? 'stop_market' : 'limit',
      ...(orig.gt(0) ? { qty: orig } : {}), filledQty: state === 'filled' && orig.gt(0) ? orig : filled,
      ...(!trigger && D(r.limitPx).gt(0) ? { price: D(r.limitPx) } : {}),
      ...(trigger && r.triggerPx && D(r.triggerPx).gt(0) ? { triggerPrice: D(r.triggerPx) } : {}),
      isTrigger: !!trigger, ...(STATUS_REASON[status] ? { reason: STATUS_REASON[status] } : {}), updatedAt: ts,
    };
  }

  private async fromFill(f: HlFill): Promise<Fill | null> {
    let clientId = this.clientIdFor(f.cloid ?? undefined, f.oid);
    if (!this.isOurs(clientId) && !f.cloid && !this.byOid.has(f.oid)) {
      // a fill without a cloid (a triggered stop's fill may carry none): ask the venue for the order
      const r = await this.info.orderStatus({ user: this.o.account, oid: f.oid }).catch(() => null);
      clientId = r && r.status === 'order' ? this.clientIdFor(r.order.order.cloid ?? undefined, f.oid) : '';
      if (!this.isOurs(clientId)) this.byOid.set(f.oid, '');
    }
    if (!this.isOurs(clientId)) return null;
    this.byOid.set(f.oid, clientId);
    const mid = this.mids.get(clientId);
    return {
      id: `${f.coin}:${f.tid}`, clientId, instrument: instrumentId(f.coin), side: f.side === 'B' ? 'buy' : 'sell',
      price: D(f.px), qty: D(f.sz), fee: D(f.fee), feeAsset: f.feeToken ?? 'USDC', isMaker: !f.crossed, ts: f.time,
      ...(mid ? { midAtDecision: mid } : {}),
    };
  }

  private fromPosition(p: HlPosition): PositionState {
    const id = instrumentId(p.coin);
    return {
      instrument: id, qty: D(p.szi), entryPrice: D(p.entryPx ?? '0'),
      ...(p.liquidationPx && D(p.liquidationPx).gt(0) ? { liqPrice: D(p.liquidationPx) } : {}),
      leverage: p.leverage.value, margin: p.leverage.type,
    };
  }

  private refused(intent: OrderIntent, reason: string, detail: string, state: 'rejected' | 'expired' = 'rejected'): OrderAck {
    this.o.logger.warn({ venue: this.venue, clientId: intent.clientId, reason, detail }, 'order refused by the venue');
    return {
      clientId: intent.clientId, venueClientId: cloidOf(intent.clientId), instrument: intent.instrument, state, side: intent.side,
      type: intent.type, ...(intent.qty ? { qty: intent.qty } : {}), filledQty: D(0), ...(intent.price ? { price: intent.price } : {}),
      ...(intent.triggerPrice ? { triggerPrice: intent.triggerPrice } : {}), isTrigger: intent.type === 'stop_market', reason, updatedAt: this.o.clock.now(),
    };
  }

  private store(ack: OrderAck): OrderAck {
    this.acks.set(ack.clientId, ack);
    return { ...ack };
  }

  private remember(clientId: string): `0x${string}` {
    const c = cloidOf(clientId);
    this.byCloid.set(c, clientId);
    return c;
  }

  /** A venue order → our client id: by cloid (ours in memory or in the broker store), else by oid; '' when not ours. */
  private clientIdFor(cloid: string | undefined, oid: number): string {
    if (cloid) {
      const known = this.byCloid.get(cloid) ?? this.o.clientIdOf?.(cloid);
      if (known) { this.byCloid.set(cloid, known); return known; }
      return '';
    }
    return this.byOid.get(oid) ?? '';
  }

  private isOurs(clientId: string): boolean {
    return clientId !== '';
  }

  /** What we sent for an order: from this process, else rebuilt from the venue (after a restart). */
  private async intentOf(clientId: string): Promise<OrderIntent | undefined> {
    const own = this.intents.get(clientId);
    if (own) return own;
    const r = await this.info.orderStatus({ user: this.o.account, oid: cloidOf(clientId) });
    if (r.status !== 'order') return undefined;
    const o = r.order.order as HlOrder;
    const trigger = !!o.isTrigger;
    const intent: OrderIntent = {
      clientId, instrument: instrumentId(o.coin), role: 'sl', side: o.side === 'B' ? 'buy' : 'sell', type: trigger ? 'stop_market' : 'limit',
      ...(D(o.origSz).gt(0) ? { qty: D(o.origSz) } : {}), ...(trigger ? { triggerPrice: D(o.triggerPx ?? '0') } : { price: D(o.limitPx) }),
      tif: o.tif === 'Alo' ? 'GTX' : o.tif === 'Ioc' ? 'IOC' : 'GTC', reduceOnly: !!o.reduceOnly, closePosition: !!o.isPositionTpsl,
    };
    this.intents.set(clientId, intent);
    this.byCloid.set(cloidOf(clientId), clientId);
    return intent;
  }

  /** The coin's asset index and size decimals on the execution network (testnet and mainnet number assets differently). */
  private async asset(i: InstrumentId): Promise<{ index: number; asset: HlAsset }> {
    const coin = this.coinOf(i);
    const now = this.o.clock.now();
    if (!this.meta || now - this.meta.at > 15 * 60_000 || !this.meta.assets.some((a) => a.name === coin)) {
      const m = await this.info.meta();
      this.meta = { at: now, assets: m.universe as HlAsset[] };
    }
    const index = this.meta.assets.findIndex((a) => a.name === coin);
    if (index < 0) throw new AppError('UNKNOWN_INSTRUMENT', `${i} is not listed on ${this.venue}${this.o.testnet ? ' testnet' : ''}`);
    return { index, asset: this.meta.assets[index]! };
  }

  private coinOf(i: InstrumentId): string {
    const { venue, symbol } = splitInstrumentId(i);
    if (venue !== this.venue) throw new AppError('VENUE_MISMATCH', `${i} is not on ${this.venue}`);
    return symbol;
  }
}

export const createHyperliquidExecution = (o: HyperliquidExecutionOptions): HyperliquidExecution => new HyperliquidExecution(o);
