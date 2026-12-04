import { describe, expect, it } from 'vitest';
import { D, toCanonical } from '@alpha/core';
import { backtestExtraBps, backtestFill, costsInR, feeFor, fundingCost, scaleCosts, slippageCost, stressedResult, totalCost, tradeResult } from '../src/index.ts';

const c = toCanonical;

describe('cost terms', () => {
  it('fee = notional × rate × (1 − discount)', () => {
    expect(c(feeFor(D('1000'), D('0.0005')))).toBe('0.5');
    expect(c(feeFor(D('1000'), D('0.0005'), 0.1))).toBe('0.45');
  });

  it('slippage vs mid at decision is signed so adverse is a cost', () => {
    expect(c(slippageCost('buy', D('101'), D('2'), D('100')))).toBe('2'); // paid 1 above mid on 2
    expect(c(slippageCost('sell', D('99'), D('2'), D('100')))).toBe('2'); // sold 1 below mid on 2
    expect(c(slippageCost('buy', D('99.5'), D('2'), D('100')))).toBe('-1'); // price improvement
  });

  it('funding = notional × rate, signed by side', () => {
    expect(c(fundingCost('long', D('0.5'), D('100'), D('0.0001')))).toBe('0.005'); // long pays a positive rate
    expect(c(fundingCost('short', D('0.5'), D('100'), D('0.0001')))).toBe('-0.005'); // short receives it
    expect(c(fundingCost('long', D('2'), D('50'), D('-0.0003')))).toBe('-0.03'); // negative rate: long receives
  });

  it('backtest slippage = half spread + 5 bps on perp_core, + 25 bps elsewhere', () => {
    expect(backtestExtraBps('perp_core')).toBe(5);
    expect(backtestExtraBps('alpha_watch')).toBe(25);
    // bid 99.9 / ask 100.1: mid 100, half spread 0.1; 5 bps of 100 = 0.05 → 0.15 per unit
    const core = backtestFill('buy', D('99.9'), D('100.1'), D('2'), 'perp_core');
    expect([c(core.mid), c(core.price), c(core.slippage)]).toEqual(['100', '100.15', '0.3']);
    // 25 bps of 100 = 0.25 → 0.35 per unit, adverse for a sell
    const other = backtestFill('sell', D('99.9'), D('100.1'), D('2'), 'perp_all');
    expect([c(other.price), c(other.slippage)]).toEqual(['99.65', '0.7']);
  });

  it('cost in R is each term over the risk amount', () => {
    const terms = { feeIn: D('0.05'), feeOut: D('0.05'), slipIn: D('0.1'), slipOut: D('0.2'), funding: D('0.1') };
    expect(c(totalCost(terms))).toBe('0.5');
    expect(costsInR(terms, D('5'))).toEqual({ feeIn: 0.01, feeOut: 0.01, slipIn: 0.02, slipOut: 0.04, funding: 0.02, total: 0.1 });
    expect(() => costsInR(terms, D('0'))).toThrow();
  });

  it('2× variant scales only adverse terms', () => {
    const s = scaleCosts({ feeIn: D('0.05'), feeOut: D('0.03'), slipIn: D('-0.1'), slipOut: D('0.2'), funding: D('-0.01') });
    expect([s.feeIn, s.feeOut, s.slipIn, s.slipOut, s.funding].map(c)).toEqual(['0.1', '0.06', '-0.1', '0.4', '-0.01']);
  });
});

describe('tradeResult', () => {
  it('long stopped out: hand-computed net PnL and costs', () => {
    // entry: buy 0.5 @ VWAP 100.14 (notional 50.07), fee 0.025035, mid 100 → slip_in 0.07
    // exit:  sell 0.5 @ VWAP 94.84 (notional 47.42), fee 0.02371, mid 95 → slip_out 0.08
    // funding paid 0.005; risk 2.5
    const r = tradeResult({
      side: 'long',
      entries: [{ side: 'buy', price: D('100.14'), qty: D('0.5'), fee: D('0.025035'), midAtDecision: D('100') }],
      exits: [{ side: 'sell', price: D('94.84'), qty: D('0.5'), fee: D('0.02371'), midAtDecision: D('95') }],
      funding: [D('0.005')],
      riskAmount: D('2.5'),
    });
    expect(c(r.realizedPnl)).toBe('-2.65'); // 47.42 − 50.07
    expect(c(r.netPnl)).toBe('-2.703745'); // −2.65 − 0.025035 − 0.02371 − 0.005
    expect([r.costs.feeIn, r.costs.feeOut, r.costs.slipIn, r.costs.slipOut, r.costs.funding].map(c)).toEqual(['0.025035', '0.02371', '0.07', '0.08', '0.005']);
    expect(c(r.totalCost)).toBe('0.203745');
    expect(c(r.grossPnl)).toBe('-2.5'); // (95 − 100) × 0.5 at decision mids
    expect(r.grossR).toBe(-1);
    expect(r.netR).toBeCloseTo(-1.081498, 12);
    expect(r.costsR.total).toBeCloseTo(0.081498, 12);
    expect([c(r.avgEntry), c(r.avgExit!)]).toEqual(['100.14', '94.84']);
  });

  it('short with a target and a stop exit, funding received, and the 2× variant', () => {
    // entry: sell 2 @ 50, mid 50.05 → slip_in (50.05−50)×2 = 0.1; fee 100 × 0.0005 = 0.05
    // tp1: buy 1 @ 45 maker, fee 0.009, mid 45 → 0; sl: buy 1 @ 52.1, fee 0.02605, mid 52 → slip 0.1
    // funding received 0.01 → cost −0.01; risk 2
    const r = tradeResult({
      side: 'short',
      entries: [{ side: 'sell', price: D('50'), qty: D('2'), fee: D('0.05'), midAtDecision: D('50.05') }],
      exits: [
        { side: 'buy', price: D('45'), qty: D('1'), fee: D('0.009'), midAtDecision: D('45') },
        { side: 'buy', price: D('52.1'), qty: D('1'), fee: D('0.02605'), midAtDecision: D('52') },
      ],
      funding: [D('-0.01')],
      riskAmount: D('2'),
    });
    expect(c(r.realizedPnl)).toBe('2.9'); // 100 − 97.1
    expect(c(r.netPnl)).toBe('2.82495'); // 2.9 − 0.05 − 0.03505 + 0.01
    expect(c(r.totalCost)).toBe('0.27505'); // 0.05 + 0.03505 + 0.1 + 0.1 − 0.01
    expect(c(r.grossPnl)).toBe('3.1'); // 2 × 50.05 − (45 + 52) at mids
    expect(r.netR).toBeCloseTo(1.412475, 12);
    expect(r.grossR).toBeCloseTo(1.55, 12);
    const s = stressedResult(r, D('2'));
    expect(c(s.totalCost)).toBe('0.5601'); // 0.1 + 0.0701 + 0.2 + 0.2 − 0.01
    expect(c(s.netPnl)).toBe('2.5399');
    expect(s.netR).toBeCloseTo(1.26995, 12);
  });

  it('partial close realizes only the closed quantity', () => {
    const r = tradeResult({
      side: 'long',
      entries: [{ side: 'buy', price: D('100'), qty: D('2'), fee: D('0') }],
      exits: [{ side: 'sell', price: D('110'), qty: D('1'), fee: D('0') }],
      funding: [], riskAmount: D('10'),
    });
    expect(c(r.realizedPnl)).toBe('10');
    expect(c(r.costs.slipIn)).toBe('0'); // no decision mid → no slippage term
  });
});
