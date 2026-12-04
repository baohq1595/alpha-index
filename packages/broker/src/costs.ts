import { D, ZERO, type Decimal, type DecimalInput, type OrderSide, type Side } from '@alpha/core';

/**
 * Cost model (design: Signal families and edge ledger → Cost model).
 *
 *   cost_R = (fee_in + fee_out + slip_in + slip_out + Σ funding) / risk amount
 *
 * Every term is in quote currency and signed as a cost: positive = it cost us money,
 * negative = it paid us (price improvement, funding received).
 */

/** fee = notional × rate × (1 − discount). Rates and discounts are fractions. */
export function feeFor(notional: Decimal, rate: Decimal, discount = 0): Decimal {
  return notional.mul(rate).mul(D(1).minus(discount));
}

/** Slippage of one fill vs the mid at decision time, signed so an adverse fill is a positive cost. */
export function slippageCost(side: OrderSide, fillPrice: Decimal, qty: Decimal, midAtDecision: Decimal): Decimal {
  const perUnit = side === 'buy' ? fillPrice.minus(midAtDecision) : midAtDecision.minus(fillPrice);
  return perUnit.mul(qty);
}

/**
 * Funding at one settlement: position notional × rate, signed by side.
 * A positive rate means longs pay shorts, so the cost is +notional × rate for a long and −notional × rate for a short.
 */
export function fundingCost(side: Side, qty: Decimal, markPrice: Decimal, rate: Decimal): Decimal {
  const v = qty.abs().mul(markPrice).mul(rate);
  return side === 'long' ? v : v.neg();
}

export type Universe = 'perp_core' | 'perp_all' | 'spot_watch' | 'alpha_watch';

/** Extra backtest slippage beyond half the spread: 5 bps on perp_core, 25 bps elsewhere. */
export function backtestExtraBps(universe: Universe): number {
  return universe === 'perp_core' ? 5 : 25;
}

/**
 * Backtest fill model: fill = mid ± (half spread + mid × extra bps), adverse to the order side.
 * Returns the simulated fill price and the slippage cost vs mid for `qty`.
 */
export function backtestFill(
  side: OrderSide, bid: Decimal, ask: Decimal, qty: Decimal, universe: Universe,
): { mid: Decimal; price: Decimal; slippage: Decimal } {
  const mid = bid.plus(ask).div(2);
  const perUnit = ask.minus(bid).div(2).plus(mid.mul(backtestExtraBps(universe)).div(10_000));
  const price = side === 'buy' ? mid.plus(perUnit) : mid.minus(perUnit);
  return { mid, price, slippage: perUnit.mul(qty) };
}

export interface CostTerms {
  feeIn: Decimal;
  feeOut: Decimal;
  slipIn: Decimal;
  slipOut: Decimal;
  funding: Decimal;
}
export interface CostTermsR {
  feeIn: number;
  feeOut: number;
  slipIn: number;
  slipOut: number;
  funding: number;
  total: number;
}

export const totalCost = (c: CostTerms): Decimal => c.feeIn.plus(c.feeOut).plus(c.slipIn).plus(c.slipOut).plus(c.funding);

/** Each term over the risk amount (R is a plain number; money stays Decimal). */
export function costsInR(c: CostTerms, riskAmount: Decimal): CostTermsR {
  if (riskAmount.lte(0)) throw new Error('risk amount must be > 0');
  const r = (v: Decimal): number => v.div(riskAmount).toNumber();
  return { feeIn: r(c.feeIn), feeOut: r(c.feeOut), slipIn: r(c.slipIn), slipOut: r(c.slipOut), funding: r(c.funding), total: r(totalCost(c)) };
}

/**
 * The k× cost variant (reports are also computed at 2× costs). Only adverse terms are scaled:
 * a negative term (price improvement, funding received) stays at 1×, so the stress never flatters a trade.
 */
export function scaleCosts(c: CostTerms, k = 2): CostTerms {
  const s = (v: Decimal): Decimal => (v.gt(0) ? v.mul(k) : v);
  return { feeIn: s(c.feeIn), feeOut: s(c.feeOut), slipIn: s(c.slipIn), slipOut: s(c.slipOut), funding: s(c.funding) };
}

/** A fill as the cost model sees it. `midAtDecision` missing → no slippage term for that fill. */
export interface CostFill {
  side: OrderSide;
  price: Decimal;
  qty: Decimal;
  fee: Decimal;
  midAtDecision?: Decimal | undefined;
}

export interface TradeResult {
  qty: Decimal; // entry quantity
  exitQty: Decimal;
  avgEntry: Decimal;
  avgExit?: Decimal;
  /** Cash PnL from fill prices only: sign × (exit notional − entry notional of the closed quantity). */
  realizedPnl: Decimal;
  /** What actually hit the account: realized − fees − funding. */
  netPnl: Decimal;
  /** netPnl + all cost terms = the PnL at decision mids, before any cost. */
  grossPnl: Decimal;
  costs: CostTerms;
  totalCost: Decimal;
  costsR: CostTermsR;
  grossR: number;
  netR: number;
}

const sum = (xs: Decimal[]): Decimal => xs.reduce((a, b) => a.plus(b), ZERO);
const slip = (fs: CostFill[]): Decimal => sum(fs.map((f) => (f.midAtDecision ? slippageCost(f.side, f.price, f.qty, f.midAtDecision) : ZERO)));

/**
 * Net PnL and cost terms of one trade from its fills.
 * Identity: grossPnl − totalCost = netPnl, where netPnl is the real cash result and slippage is already inside the fill prices.
 */
export function tradeResult(input: {
  side: Side;
  entries: CostFill[];
  exits: CostFill[];
  /** Funding costs per settlement (positive = paid). */
  funding: Decimal[];
  riskAmount: Decimal;
}): TradeResult {
  const qty = sum(input.entries.map((f) => f.qty));
  if (qty.lte(0)) throw new Error('trade has no entry fills');
  const exitQty = sum(input.exits.map((f) => f.qty));
  const entryNotional = sum(input.entries.map((f) => f.price.mul(f.qty)));
  const exitNotional = sum(input.exits.map((f) => f.price.mul(f.qty)));
  const closedEntryNotional = exitQty.eq(qty) ? entryNotional : entryNotional.mul(exitQty).div(qty);
  const realizedPnl = input.side === 'long' ? exitNotional.minus(closedEntryNotional) : closedEntryNotional.minus(exitNotional);
  const costs: CostTerms = {
    feeIn: sum(input.entries.map((f) => f.fee)),
    feeOut: sum(input.exits.map((f) => f.fee)),
    slipIn: slip(input.entries),
    slipOut: slip(input.exits),
    funding: sum(input.funding),
  };
  const total = totalCost(costs);
  const netPnl = realizedPnl.minus(costs.feeIn).minus(costs.feeOut).minus(costs.funding);
  const grossPnl = netPnl.plus(total);
  const out: TradeResult = {
    qty, exitQty, avgEntry: entryNotional.div(qty), realizedPnl, netPnl, grossPnl, costs, totalCost: total,
    costsR: costsInR(costs, input.riskAmount),
    grossR: grossPnl.div(input.riskAmount).toNumber(),
    netR: netPnl.div(input.riskAmount).toNumber(),
  };
  if (exitQty.gt(0)) out.avgExit = exitNotional.div(exitQty);
  return out;
}

/** The same trade at k× costs: net = gross − scaled costs. */
export function stressedResult(r: TradeResult, riskAmount: DecimalInput, k = 2): { costs: CostTerms; totalCost: Decimal; netPnl: Decimal; netR: number } {
  const costs = scaleCosts(r.costs, k);
  const total = totalCost(costs);
  const netPnl = r.grossPnl.minus(total);
  return { costs, totalCost: total, netPnl, netR: netPnl.div(D(riskAmount)).toNumber() };
}
