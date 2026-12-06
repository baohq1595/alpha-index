import type { Clock } from '@alpha/core';

/**
 * WP-44. State comes from the WebSocket first (orderUpdates, userFills, userEvents); a REST reconciliation pass runs
 * every 60 s on this venue (Binance: 30 s). The address budget counts every exchange action, so the slower pass
 * also leaves more of it for orders.
 */
export const HL_RECONCILE_MS = 60_000;

/** `userRateLimit` as the info endpoint returns it. */
export interface HlUserRateLimit { cumVlm: string; nRequestsUsed: number; nRequestsCap: number; nRequestsSurplus: number }

export interface AddressBudget {
  /** exchange actions this address has sent (all time) */
  used: number;
  /** 10,000 + 1 per USDC traded, plus any surplus bought */
  cap: number;
  left: number;
  /** left / cap, 0..1 */
  leftShare: number;
  at: number;
}

export interface AddressBudgetWatchOptions {
  clock: Clock;
  read(): Promise<HlUserRateLimit>;
  /** told once when the share left falls below `alertBelow`; told again only after it has risen above `rearmAbove` */
  onLow(b: AddressBudget): void;
  onRecovered?(b: AddressBudget): void;
  alertBelow?: number; // default 0.2 (design: owner alert below 20%)
  rearmAbove?: number; // default 0.3
}

/**
 * The per-address request budget (WP-44). Hyperliquid gives an address 10,000 actions plus one per USDC it has
 * traded; past the cap the address may send one action every 10 s, which would leave stops unmovable. `poll()`
 * reads `userRateLimit` and tells the owner once when less than 20% is left.
 */
export class AddressBudgetWatch {
  private low = false;
  private latest: AddressBudget | undefined;

  constructor(private readonly o: AddressBudgetWatchOptions) {}

  async poll(): Promise<AddressBudget> {
    const r = await this.o.read();
    const cap = r.nRequestsCap + r.nRequestsSurplus;
    const left = Math.max(0, cap - r.nRequestsUsed);
    const b: AddressBudget = { used: r.nRequestsUsed, cap, left, leftShare: cap > 0 ? left / cap : 0, at: this.o.clock.now() };
    this.latest = b;
    if (!this.low && b.leftShare < (this.o.alertBelow ?? 0.2)) {
      this.low = true;
      this.o.onLow(b);
    } else if (this.low && b.leftShare > (this.o.rearmAbove ?? 0.3)) {
      this.low = false;
      this.o.onRecovered?.(b);
    }
    return b;
  }

  last(): AddressBudget | undefined {
    return this.latest;
  }
}
