import { D, type Clock, type Decimal, type InstrumentId, type PositionState, type VenueExecution } from '@alpha/core';
import type { BrokerStore } from './store.ts';
import type { TradeBroker } from './trade-broker.ts';

export interface ReconcilerOptions {
  broker: TradeBroker;
  execution: VenueExecution;
  store: BrokerStore;
  clock: Clock;
  /** instrument of a stored trade (trades.symbol is the venue symbol) */
  instrumentOf: (symbol: string) => InstrumentId | undefined;
  /** stop distance for a position the desk did not open, from its mark (default 5%) */
  externalStopPct?: number;
  /** a mismatch left unresolved this long → onHalt (risk_config.reconMismatchHaltMs, default 5 min) */
  mismatchHaltMs?: number;
  onHalt: (reason: string, detail: Record<string, unknown>) => void;
  onAlert?: (code: string, detail: Record<string, unknown>) => void;
  /**
   * 'position' (default, perps): the venue reports positions; one nobody here opened is adopted.
   * 'balance' (spot): the venue reports coin balances, which include the owner's own coins. Nothing is adopted, and a
   * size mismatch is only a balance below what the desk's trade holds (more coins than the trade is the owner's).
   */
  holdings?: 'position' | 'balance';
}

export interface ReconcileAction {
  kind: 'stop_placed' | 'closing' | 'adopted' | 'orphan_cancelled' | 'synced_flat';
  instrument: InstrumentId;
  tradeId?: string;
  detail?: string;
}
export interface ReconcileMismatch { key: string; since: number; detail: string }
export interface ReconcileReport { at: number; trades: number; positions: number; actions: ReconcileAction[]; mismatches: ReconcileMismatch[]; halted: boolean }

const OUR_ID = /^(trd_[0-9A-Z]+)-(en|sl|tp1|tp2|x)-[0-9a-z]+$/;

/**
 * Reconciliation (design: Execution and reconciliation; WP-30). Runs at startup, every 30 s and after a stream
 * reconnect. The exchange is the source of truth (D4):
 * 1. every active trade with a position on the venue gets a working stop first (restart recovery);
 * 2. other active trades are synced from the venue (fills, order states);
 * 3. a position with no local trade becomes an `external` trade with a stop at `externalStopPct` from the mark
 *    (not on spot, `holdings: 'balance'`: the owner's coins are not a trade);
 * 4. a local trade that still holds quantity with no venue position, or a size that differs, is a mismatch;
 * 5. our orders on the venue whose trade is no longer active are cancelled;
 * 6. a mismatch unresolved for `mismatchHaltMs` halts the desk (once per mismatch).
 */
export class Reconciler {
  private readonly firstSeen = new Map<string, number>();
  private readonly halted = new Set<string>();
  private running: Promise<ReconcileReport> | undefined;

  constructor(private readonly o: ReconcilerOptions) {}

  /** One pass; concurrent calls share the pass in flight. */
  run(): Promise<ReconcileReport> {
    this.running ??= this.pass().finally(() => { this.running = undefined; });
    return this.running;
  }

  private async pass(): Promise<ReconcileReport> {
    const { broker, execution: x, store, clock } = this.o;
    const venue = x.venue;
    const actions: ReconcileAction[] = [];
    const current = new Map<string, string>();
    const positions = await x.positions();
    const posBy = new Map<InstrumentId, PositionState>(positions.filter((p) => !p.qty.isZero()).map((p) => [p.instrument, p]));
    const trades = store.activeTrades(venue);
    const withPos = new Set<InstrumentId>();
    const balance = this.o.holdings === 'balance';
    // spot: a balance only stands for the trade when it covers what the trade holds (the owner's coins are not it)
    const covers = (t: (typeof trades)[number], p: PositionState | undefined) => !!p && (!balance || p.qty.gte(broker.openQty(t.id)));

    // 1. protection first
    for (const t of trades) {
      const inst = this.o.instrumentOf(t.symbol);
      if (!inst || !covers(t, posBy.get(inst))) continue;
      withPos.add(inst);
      const r = await broker.ensureProtected(t.id).catch((e: unknown) => {
        this.alert('RECON_PROTECT_FAILED', { tradeId: t.id, error: (e as Error).message });
        return 'failed' as const;
      });
      if (r === 'stop_placed' || r === 'closing') actions.push({ kind: r, instrument: inst, tradeId: t.id });
      if (r === 'failed') current.set(`protect:${t.id}`, 'stop could not be ensured');
    }
    // 2. the rest: sync
    for (const t of trades) {
      const inst = this.o.instrumentOf(t.symbol);
      if (!inst || withPos.has(inst)) continue;
      await broker.ensureProtected(t.id, false).catch((e: unknown) => this.alert('RECON_SYNC_FAILED', { tradeId: t.id, error: (e as Error).message }));
      const after = store.trade(t.id);
      if (after && (after.state === 'closed' || after.state === 'cancelled')) actions.push({ kind: 'synced_flat', instrument: inst, tradeId: t.id, detail: after.state });
    }
    // 3. positions nobody here opened (positions read again: steps 1 and 2 may have closed some)
    posBy.clear();
    for (const p of await x.positions()) if (!p.qty.isZero()) posBy.set(p.instrument, p);
    const activeNow = store.activeTrades(venue);
    const tradeOn = new Map<InstrumentId, (typeof activeNow)[number]>();
    for (const t of activeNow) {
      const inst = this.o.instrumentOf(t.symbol);
      if (inst) tradeOn.set(inst, t);
    }
    for (const [inst, p] of posBy) {
      if (tradeOn.has(inst) || balance) continue;
      const pct = D(this.o.externalStopPct ?? 5).div(100);
      const ref = p.markPrice ?? p.entryPrice;
      const stop = p.qty.gt(0) ? ref.mul(D(1).minus(pct)) : ref.mul(D(1).plus(pct));
      try {
        const id = await broker.adoptExternal(p, stop);
        actions.push({ kind: 'adopted', instrument: inst, tradeId: id, detail: `qty ${p.qty.toFixed()} stop ${stop.toFixed()}` });
        tradeOn.set(inst, store.trade(id)!);
      } catch (e) {
        current.set(`external:${inst}`, `position ${p.qty.toFixed()} not adopted: ${(e as Error).message}`);
      }
    }
    // 4. sizes
    for (const [inst, t] of tradeOn) {
      const local = signed(broker.openQty(t.id), t.side);
      const venueQty = posBy.get(inst)?.qty ?? D(0);
      if (balance ? venueQty.lt(local) : !local.eq(venueQty)) current.set(`size:${inst}`, `local ${local.toFixed()} vs venue ${venueQty.toFixed()} (trade ${t.id} ${t.state})`);
    }
    // 5. orphans: our client ids on the venue whose trade is gone
    const open = await x.openOrders();
    for (const o of open) {
      const m = OUR_ID.exec(o.clientId);
      if (!m) continue;
      const tr = store.trade(m[1]!);
      if (tr && ['closed', 'cancelled', 'expired'].includes(tr.state)) {
        await x.cancel(o.clientId).catch(() => undefined);
        actions.push({ kind: 'orphan_cancelled', instrument: o.instrument, tradeId: tr.id, detail: o.clientId });
      } else if (!tr) {
        current.set(`unknown_order:${o.clientId}`, `order ${o.clientId} on the venue has no local trade`);
      }
    }
    // 6. mismatch clock
    const now = clock.now();
    for (const k of [...this.firstSeen.keys()]) if (!current.has(k)) { this.firstSeen.delete(k); this.halted.delete(k); }
    const mismatches: ReconcileMismatch[] = [];
    let haltedNow = false;
    for (const [k, detail] of current) {
      const since = this.firstSeen.get(k) ?? now;
      if (!this.firstSeen.has(k)) {
        this.firstSeen.set(k, now);
        this.alert('RECON_MISMATCH', { key: k, detail });
      }
      mismatches.push({ key: k, since, detail });
      if (now - since >= (this.o.mismatchHaltMs ?? 300_000) && !this.halted.has(k)) {
        this.halted.add(k);
        haltedNow = true;
        this.o.onHalt('reconcile_mismatch', { key: k, detail, sinceMs: now - since });
      }
    }
    for (const a of actions) this.alert(`RECON_${a.kind.toUpperCase()}`, { ...a });
    store.audit('reconciler', 'reconcile.pass', { trades: trades.length, positions: posBy.size, actions, mismatches: mismatches.map((m) => m.key) }, now);
    return { at: now, trades: trades.length, positions: posBy.size, actions, mismatches, halted: haltedNow };
  }

  private alert(code: string, detail: Record<string, unknown>): void {
    this.o.onAlert?.(code, detail);
  }
}

const signed = (q: Decimal, side: 'long' | 'short'): Decimal => (side === 'long' ? q : q.neg());
