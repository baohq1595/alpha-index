import type { IRequestTransport } from '@nktkas/hyperliquid';
import { createL1ActionHash } from '@nktkas/hyperliquid/signing';
import { recoverTypedDataAddress } from 'viem';
import { D, type Decimal, type ManualClock } from '@alpha/core';
import { fakeStream, fixture } from './fake-transport.ts';

/**
 * A fake Hyperliquid perp exchange behind the SDK's transport (WP-43): the real client signs and sends, the fake checks
 * that each signature recovers to the approved agent, runs the order book rules from the docs (Alo refused when it
 * would take, Ioc cancels what it cannot fill, reduce-only, $10 minimum, market TP/SL on the mark with up to 10%
 * slippage, `positionTpsl` size 0 = the whole position) and pushes orderUpdates, userFills and userEvents.
 * Behaviour the docs leave open (spike S12) is marked where the fake has to pick one.
 */
type Side = 'B' | 'A';
interface FOrder {
  oid: number; coin: string; side: Side; limitPx: string; sz: string; origSz: string; cloid: string | null; timestamp: number;
  isTrigger: boolean; triggerPx: string; isMarket: boolean; reduceOnly: boolean; isPositionTpsl: boolean; tif: 'Alo' | 'Gtc' | 'Ioc' | null;
  status: string; statusTimestamp: number;
}
interface FFill { coin: string; px: string; sz: string; side: Side; time: number; oid: number; crossed: boolean; fee: string; feeToken: string; tid: number; cloid?: string; startPosition: string; dir: string; closedPnl: string; hash: string }
type WireOrder = { a: number; b: boolean; p: string; s: string; r: boolean; t: { limit: { tif: 'Alo' | 'Gtc' | 'Ioc' } } | { trigger: { isMarket: boolean; triggerPx: string; tpsl: 'tp' | 'sl' } }; c?: string };

const META = fixture<[{ universe: Array<{ name: string; szDecimals: number; maxLeverage: number }> }]>('metaAndAssetCtxs')[0];
const TAKER = D('0.00045');
const MAKER = D('0.00015');

export class FakeHl {
  readonly account: `0x${string}`;
  readonly agent: `0x${string}`;
  readonly marks = new Map<string, Decimal>();
  readonly orders: FOrder[] = [];
  readonly fills: FFill[] = [];
  readonly positions = new Map<string, { szi: Decimal; entryPx: Decimal }>();
  readonly leverage = new Map<number, { isCross: boolean; leverage: number }>();
  readonly actions: Array<{ type: string; nonce: number }> = [];
  readonly stream = fakeStream();
  /** half the spread around the mark */
  halfSpread = D('0.1');
  /** the next exchange call runs on the venue, then the transport fails (a lost ack) */
  dropNextAck = false;
  /** how the venue answers a trigger order: `resting` (default) or the bare string 'waitingForTrigger' (S12: unrecorded) */
  triggerAnswer: 'resting' | 'waitingForTrigger' = 'resting';
  badSignatures = 0;
  /** `userRole` answers by lowercase address (default: the account is a user, the agent is its approved agent) */
  readonly roles = new Map<string, unknown>();
  /** `extraAgents` answer */
  extraAgents: Array<{ address: string; name: string; validUntil: number | null }> = [];
  private oid = 1000;
  private tid = 1;

  constructor(private readonly clock: ManualClock, o: { account: `0x${string}`; agent: `0x${string}` }) {
    this.account = o.account;
    this.agent = o.agent;
    this.roles.set(o.account.toLowerCase(), { role: 'user' });
    this.roles.set(o.agent.toLowerCase(), { role: 'agent', data: { user: o.account.toLowerCase() } });
  }

  setMark(coin: string, px: string): void {
    this.marks.set(coin, D(px));
    this.match(coin);
  }

  position(coin: string): Decimal { return this.positions.get(coin)?.szi ?? D(0); }
  open(coin?: string): FOrder[] { return this.orders.filter((o) => o.status === 'open' && (!coin || o.coin === coin)); }

  /** The SDK's request transport. */
  readonly transport: IRequestTransport = {
    isTestnet: true,
    request: async <T>(endpoint: string, payload: unknown): Promise<T> => {
      const p = payload as Record<string, unknown>;
      if (endpoint === 'info') return this.infoCall(p) as T;
      if (endpoint !== 'exchange') throw new Error(`fake: no ${endpoint}`);
      await this.checkSignature(p);
      const out = this.exchangeCall(p.action as Record<string, unknown>);
      if (this.dropNextAck) { this.dropNextAck = false; throw new TypeError('fetch failed (fake: ack lost)'); }
      return out as T;
    },
  };

  private async checkSignature(p: Record<string, unknown>): Promise<void> {
    const sig = p.signature as { r: `0x${string}`; s: `0x${string}`; v: number };
    const connectionId = createL1ActionHash({ action: p.action as Record<string, unknown>, nonce: p.nonce as number });
    const signer = await recoverTypedDataAddress({
      domain: { name: 'Exchange', version: '1', chainId: 1337, verifyingContract: '0x0000000000000000000000000000000000000000' },
      types: { Agent: [{ name: 'source', type: 'string' }, { name: 'connectionId', type: 'bytes32' }] },
      primaryType: 'Agent', message: { source: 'b', connectionId },
      signature: `${sig.r}${sig.s.slice(2)}${sig.v.toString(16)}` as `0x${string}`,
    });
    this.actions.push({ type: String((p.action as { type: string }).type), nonce: p.nonce as number });
    if (signer.toLowerCase() !== this.agent.toLowerCase()) {
      this.badSignatures++;
      throw new Error(`fake: signed by ${signer}, not the approved agent`);
    }
  }

  // ---- info ----

  private infoCall(p: Record<string, unknown>): unknown {
    switch (p.type) {
      case 'meta': return { universe: META.universe };
      case 'metaAndAssetCtxs': return [{ universe: META.universe }, META.universe.map((u) => ({ markPx: this.marks.get(u.name)?.toFixed() ?? '0' }))];
      case 'orderStatus': {
        const key = p.oid;
        // a modified order keeps its cloid under a new oid: the newest one answers
        const o = this.orders.findLast((x) => (typeof key === 'number' ? x.oid === key : x.cloid === key));
        return o ? { status: 'order', order: { order: this.view(o), status: o.status, statusTimestamp: o.statusTimestamp } } : { status: 'unknownOid' };
      }
      case 'frontendOpenOrders': return this.open().map((o) => this.view(o));
      case 'clearinghouseState': return {
        assetPositions: [...this.positions.entries()].filter(([, v]) => !v.szi.isZero()).map(([coin, v]) => ({
          type: 'oneWay',
          position: { coin, szi: v.szi.toFixed(), entryPx: v.entryPx.toFixed(), liquidationPx: null, leverage: { type: this.lev(coin).isCross ? 'cross' : 'isolated', value: this.lev(coin).leverage } },
        })),
        marginSummary: {}, crossMarginSummary: {}, withdrawable: '0', time: this.clock.now(),
      };
      case 'userFillsByTime': return this.fills.filter((f) => f.time >= (p.startTime as number) && f.time <= ((p.endTime as number | undefined) ?? Infinity)).slice(0, 2000);
      case 'userRole': return this.roles.get(String(p.user).toLowerCase()) ?? { role: 'missing' };
      case 'extraAgents': return this.extraAgents;
      case 'userRateLimit': return { cumVlm: '0', nRequestsUsed: this.actions.length, nRequestsCap: 10000, nRequestsSurplus: 0 };
      default: throw new Error(`fake: no info ${String(p.type)}`);
    }
  }

  private view(o: FOrder): Record<string, unknown> {
    return {
      coin: o.coin, side: o.side, limitPx: o.limitPx, sz: o.sz, oid: o.oid, timestamp: o.timestamp, origSz: o.origSz, cloid: o.cloid,
      isTrigger: o.isTrigger, triggerPx: o.triggerPx, triggerCondition: o.isTrigger ? 'mark' : 'N/A', children: [], isPositionTpsl: o.isPositionTpsl,
      reduceOnly: o.reduceOnly, orderType: o.isTrigger ? 'Stop Market' : 'Limit', tif: o.tif,
    };
  }

  private lev(coin: string) { return this.leverage.get(META.universe.findIndex((a) => a.name === coin)) ?? { isCross: true, leverage: 20 }; }

  // ---- exchange ----

  private exchangeCall(a: Record<string, unknown>): unknown {
    const ok = (type: string, data: unknown) => ({ status: 'ok', response: { type, data } });
    switch (a.type) {
      case 'updateLeverage': this.leverage.set(a.asset as number, { isCross: a.isCross as boolean, leverage: a.leverage as number }); return { status: 'ok', response: { type: 'default' } };
      case 'order': {
        const statuses = (a.orders as WireOrder[]).map((w) => this.placeOne(w, a.grouping as string));
        return ok('order', { statuses });
      }
      case 'cancelByCloid': {
        const statuses = (a.cancels as Array<{ asset: number; cloid: string }>).map((c) => {
          const o = this.orders.find((x) => x.cloid === c.cloid && x.status === 'open');
          if (!o) return { error: 'Order was never placed, already canceled, or filled.' };
          this.setStatus(o, 'canceled');
          return 'success';
        });
        return ok('cancel', { statuses });
      }
      case 'modify': {
        const o = this.orders.find((x) => (typeof a.oid === 'number' ? x.oid === a.oid : x.cloid === a.oid) && x.status === 'open');
        if (!o) return { status: 'err', response: 'Cannot modify canceled or filled order' };
        const w = a.order as WireOrder;
        // modify gives the order a new oid; the cloid stays (the old oid is not reported cancelled: S12 detail, unrecorded)
        o.status = 'canceled';
        const next: FOrder = { ...o, oid: this.oid++, limitPx: w.p, sz: w.s, origSz: w.s, timestamp: this.clock.now(), status: 'open', statusTimestamp: this.clock.now() };
        if ('trigger' in w.t) next.triggerPx = w.t.trigger.triggerPx;
        this.orders.push(next);
        this.pushOrder(next);
        return { status: 'ok', response: { type: 'default' } };
      }
      default: return { status: 'err', response: `fake: no action ${String(a.type)}` };
    }
  }

  private placeOne(w: WireOrder, grouping: string): unknown {
    const coin = META.universe[w.a]?.name;
    if (!coin) return { error: `Asset ${w.a} does not exist.` };
    const now = this.clock.now();
    const pos = this.position(coin);
    const side: Side = w.b ? 'B' : 'A';
    const reduces = (w.b && pos.lt(0)) || (!w.b && pos.gt(0));
    const reject = (error: string, status: string) => {
      this.orders.push(this.order(coin, side, w, grouping, status));
      return { error };
    };
    if (w.c && this.orders.some((o) => o.cloid === w.c && o.status === 'open')) return { error: 'Duplicate cloid.' };
    if ('trigger' in w.t) {
      const mark = this.marks.get(coin)!;
      const trig = D(w.t.trigger.triggerPx);
      // a stop that would trigger at once is refused (sell stop at or above the mark, buy stop at or below)
      if ((w.b && trig.lte(mark)) || (!w.b && trig.gte(mark))) return reject('Invalid TP/SL price. asset=' + w.a, 'badTriggerPxRejected');
      const o = this.order(coin, side, w, grouping, 'open');
      this.orders.push(o);
      this.pushOrder(o);
      return this.triggerAnswer === 'resting' ? { resting: { oid: o.oid, ...(w.c ? { cloid: w.c } : {}) } } : 'waitingForTrigger';
    }
    const px = D(w.p);
    if (!w.r && px.mul(w.s).lt(10)) return reject('Order must have minimum value of $10.', 'minTradeNtlRejected');
    if (w.r && !reduces) return reject('Reduce only order would increase position. asset=' + w.a, 'reduceOnlyRejected');
    const { bid, ask } = this.bbo(coin);
    const crosses = w.b ? px.gte(ask) : px.lte(bid);
    const tif = w.t.limit.tif;
    if (tif === 'Alo' && crosses) return reject(`Post only order would have immediately matched, bbo was ${bid.toFixed()}@${ask.toFixed()}. asset=${w.a}`, 'badAloPxRejected');
    if (tif === 'Ioc' && !crosses) return reject('Order could not immediately match against any resting orders. asset=' + w.a, 'iocCancelRejected');
    const o = this.order(coin, side, w, grouping, 'open');
    if (w.r) o.sz = o.origSz = D(w.s).gt(pos.abs()) ? pos.abs().toFixed() : w.s;
    this.orders.push(o);
    o.timestamp = now;
    if (crosses) {
      const fillPx = w.b ? ask : bid;
      this.fill(o, D(o.sz), fillPx, true);
      return { filled: { totalSz: o.origSz, avgPx: fillPx.toFixed(), oid: o.oid, ...(w.c ? { cloid: w.c } : {}) } };
    }
    this.pushOrder(o);
    return { resting: { oid: o.oid, ...(w.c ? { cloid: w.c } : {}) } };
  }

  private order(coin: string, side: Side, w: WireOrder, grouping: string, status: string): FOrder {
    const trig = 'trigger' in w.t ? w.t.trigger : null;
    return {
      oid: this.oid++, coin, side, limitPx: w.p, sz: w.s, origSz: w.s, cloid: w.c ?? null, timestamp: this.clock.now(),
      isTrigger: !!trig, triggerPx: trig?.triggerPx ?? '0.0', isMarket: trig?.isMarket ?? false, reduceOnly: w.r,
      isPositionTpsl: grouping === 'positionTpsl', tif: trig ? null : (w.t as { limit: { tif: 'Alo' | 'Gtc' | 'Ioc' } }).limit.tif,
      status, statusTimestamp: this.clock.now(),
    };
  }

  private bbo(coin: string): { bid: Decimal; ask: Decimal } {
    const m = this.marks.get(coin)!;
    return { bid: m.minus(this.halfSpread), ask: m.plus(this.halfSpread) };
  }

  /** Resting limits that the new mark crosses fill as maker; stops whose trigger the mark reached fill as taker. */
  private match(coin: string): void {
    const mark = this.marks.get(coin)!;
    const { bid, ask } = this.bbo(coin);
    for (const o of this.open(coin)) {
      if (o.isTrigger) {
        const hit = o.side === 'A' ? mark.lte(o.triggerPx) : mark.gte(o.triggerPx);
        if (!hit) continue;
        const pos = this.position(coin);
        // positionTpsl size 0: the whole position at trigger (S12 asks whether this holds after adds)
        const want = o.isPositionTpsl ? pos.abs() : D(o.sz).gt(pos.abs()) ? pos.abs() : D(o.sz);
        this.setStatus(o, 'triggered');
        if (want.isZero()) { this.setStatus(o, 'canceled'); continue; }
        // a market trigger fills at the touch, but never past its limit (trigger ± 10%)
        const touch = o.side === 'A' ? bid : ask;
        const px = o.side === 'A' ? Decimal_max(touch, D(o.limitPx)) : Decimal_min(touch, D(o.limitPx));
        o.origSz = want.toFixed();
        o.sz = want.toFixed();
        this.fill(o, want, px, true);
      } else if ((o.side === 'B' && ask.lte(o.limitPx)) || (o.side === 'A' && bid.gte(o.limitPx))) {
        this.fill(o, D(o.sz), D(o.limitPx), false);
      }
    }
  }

  private fill(o: FOrder, qty: Decimal, px: Decimal, taker: boolean): void {
    const pos = this.positions.get(o.coin) ?? { szi: D(0), entryPx: D(0) };
    const signed = o.side === 'B' ? qty : qty.neg();
    const next = pos.szi.plus(signed);
    const entry = pos.szi.isZero() || pos.szi.isNeg() === signed.isNeg() ? pos.szi.abs().mul(pos.entryPx).plus(qty.mul(px)).div(pos.szi.abs().plus(qty)) : pos.entryPx;
    this.positions.set(o.coin, { szi: next, entryPx: next.isZero() ? D(0) : entry });
    const f: FFill = {
      coin: o.coin, px: px.toFixed(), sz: qty.toFixed(), side: o.side, time: this.clock.now(), oid: o.oid, crossed: taker,
      fee: qty.mul(px).mul(taker ? TAKER : MAKER).toFixed(6), feeToken: 'USDC', tid: this.tid++,
      ...(o.cloid ? { cloid: o.cloid } : {}), startPosition: pos.szi.toFixed(), dir: '', closedPnl: '0', hash: '0x',
    };
    this.fills.push(f);
    o.sz = D(o.sz).minus(qty).toFixed();
    this.setStatus(o, D(o.sz).lte(0) ? 'filled' : o.tif === 'Ioc' ? 'canceled' : 'open');
    this.stream.push('userFills', { user: this.account.toLowerCase(), fills: [f] }); // the venue sends addresses lowercase
  }

  /** An hourly funding payment for the position (userEvents). */
  payFunding(coin: string, rate: string): void {
    const p = this.positions.get(coin);
    if (!p || p.szi.isZero()) return;
    const usdc = p.szi.mul(this.marks.get(coin)!).mul(rate).neg();
    this.stream.push('user', { funding: { time: this.clock.now(), coin, usdc: usdc.toFixed(6), szi: p.szi.toFixed(), fundingRate: rate, nSamples: null } });
  }

  private setStatus(o: FOrder, status: string): void {
    o.status = status;
    o.statusTimestamp = this.clock.now();
    this.pushOrder(o);
  }

  private pushOrder(o: FOrder): void {
    this.stream.push('orderUpdates', [{ order: { coin: o.coin, side: o.side, limitPx: o.limitPx, sz: o.sz, oid: o.oid, timestamp: o.timestamp, origSz: o.origSz, ...(o.cloid ? { cloid: o.cloid } : {}) }, status: o.status, statusTimestamp: o.statusTimestamp }]);
  }
}

const Decimal_max = (a: Decimal, b: Decimal) => (a.gt(b) ? a : b);
const Decimal_min = (a: Decimal, b: Decimal) => (a.lt(b) ? a : b);
