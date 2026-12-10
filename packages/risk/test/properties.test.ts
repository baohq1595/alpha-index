import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { D, floorToStep } from '@alpha/core';
import { DEFAULT_RISK_CONFIG, type TradingState } from '@alpha/db';
import { allows, checkDraft, REJECT_CODES, transition, type FamilyStatus, type RiskInput, type RiskState, type StateEvent } from '../src/index.ts';
import { account, ALT, BTC, draft, market } from './helpers.ts';

const C = DEFAULT_RISK_CONFIG;
const RUNS = { numRuns: 2000 };

/** mostly `good`, sometimes one of `bad`: each dimension fails on its own now and then, so approvals stay common */
const mostly = <T>(good: fc.Arbitrary<T>, bad: fc.Arbitrary<T>, badWeight = 1) => fc.oneof({ arbitrary: good, weight: 12 }, { arbitrary: bad, weight: badWeight });
const logUniform = (lo: number, hi: number) => fc.double({ min: Math.log(lo), max: Math.log(hi), noNaN: true }).map(Math.exp);

/** any input the plan builder could send, good or bad */
const anyInput: fc.Arbitrary<RiskInput> = fc.record({
  alt: fc.boolean(),
  long: fc.boolean(),
  entry: logUniform(0.05, 150_000),
  stopFrac: mostly(fc.double({ min: 0.02, max: 0.4, noNaN: true }), fc.double({ min: -0.05, max: 0.6, noNaN: true }), 3),
  equity: logUniform(5, 2_000_000),
  ddFrac: fc.double({ min: 0, max: 0.3, noNaN: true }),
  marginFrac: mostly(fc.double({ min: 0.2, max: 1, noNaN: true }), fc.double({ min: 0, max: 0.2, noNaN: true }), 2),
  state: mostly(fc.constant<TradingState>('ACTIVE'), fc.constantFrom<TradingState>('REDUCING', 'HALTED')),
  familyOk: mostly(fc.constant(true), fc.constant(false)),
  badStatus: fc.constantFrom<FamilyStatus>('research', 'paused', 'killed', 'live_half'),
  live: fc.boolean(),
  volOpt: fc.boolean(),
  vol: mostly(fc.double({ min: 5, max: 300, noNaN: true }), fc.constant(null)),
  open: fc.array(fc.record({ long: fc.boolean(), riskFrac: fc.integer({ min: 0, max: 1200 }).map((x) => x / 100_000), beta: fc.option(fc.integer({ min: 0, max: 300 }).map((x) => x / 100), { nil: null }) }), { maxLength: 6, size: 'medium' }),
  beta: fc.option(fc.double({ min: 0, max: 3, noNaN: true }), { nil: null }),
  depth: mostly(logUniform(1e5, 1e9), fc.oneof(fc.constant(null), logUniform(1e3, 1e5))),
  funding: fc.double({ min: -0.002, max: 0.002, noNaN: true }),
  lossToday: mostly(fc.double({ min: 0, max: 2.9, noNaN: true }), fc.double({ min: 3, max: 8, noNaN: true })),
  lossWeekExtra: mostly(fc.double({ min: 0, max: 2, noNaN: true }), fc.double({ min: 0, max: 8, noNaN: true })),
  notPerpCore: fc.boolean(),
  alpha: fc.boolean(),
  delist: mostly(fc.constant(false), fc.constant(true)),
  crowded: mostly(fc.constant(false), fc.constant(true)),
  age: mostly(fc.double({ min: 30, max: 3000, noNaN: true }), fc.option(fc.double({ min: 0, max: 30, noNaN: true }), { nil: null })),
  gap: fc.constantFrom(0, 10), // WP-46: Hyperliquid market triggers fill up to 10% past the trigger
}).map((g): RiskInput => {
  const inst = g.alt ? ALT : BTC;
  const entry = floorToStep(D(g.entry), inst.tickSize).plus(inst.tickSize);
  const raw = g.long ? entry.mul(1 - g.stopFrac) : entry.mul(1 + g.stopFrac);
  const stop = floorToStep(raw, inst.tickSize);
  const equity = D(g.equity.toFixed(2));
  const side = g.long ? 'long' as const : 'short' as const;
  const status = g.familyOk ? (g.live ? 'live' as const : 'paper' as const) : g.badStatus;
  return {
    draft: draft({ instrument: inst, side, entry, stop, broker: g.live ? 'live' : 'paper', family: { id: 'trend', versionId: 'trend@1.0.0', status, volMultiplier: g.volOpt } }),
    market: market({
      inPerpCore: !g.notPerpCore, isAlpha: g.alpha && g.notPerpCore, delistNotice: g.delist, crowded: g.crowded, listingAgeDays: g.age,
      stopFillGapPct: g.gap, realisedVol90dPct: g.vol, beta60d: g.beta, fundingRate8h: g.funding, depth1Pct: g.depth === null ? null : { bids: D(g.depth.toFixed(2)), asks: D(g.depth.toFixed(2)) },
    }),
    account: account({
      equity, peakEquity: equity.div(1 - g.ddFrac).toDecimalPlaces(2), availableMargin: equity.mul(g.marginFrac).toDecimalPlaces(2), state: g.state,
      lossTodayR: g.lossToday, lossWeekR: g.lossToday + g.lossWeekExtra,
      open: g.open.map((p, k) => ({ instrument: `x${k}`, side: p.long ? 'long' as const : 'short' as const, riskAmount: equity.mul(p.riskFrac), beta60d: p.beta })),
    }),
    config: C, configVersion: 1,
  };
});

describe('risk engine properties', () => {
  it('an approved card never breaks a limit', () => {
    fc.assert(fc.property(anyInput, (i) => {
      const r = checkDraft(i);
      if (r.verdict !== 'ok') return;
      const c = r.card;
      const { draft: d, account: a, market: m } = i;
      const dist = d.entry.minus(d.stop).abs();
      // risk: never above the hard cap, never above the multiplied risk %, multipliers only shrink it
      expect(c.riskAmount.lte(a.equity.mul(C.maxRiskPct).div(100))).toBe(true);
      expect(c.riskAmount.lte(a.equity.mul(c.riskPct).div(100).plus(1e-9))).toBe(true);
      expect(c.riskPct).toBeLessThanOrEqual(C.baseRiskPct);
      // the worst-case stop fill (the venue's gap included) never loses more than maxWorstLossPct of equity
      expect(c.worstLossAmount.lte(a.equity.mul(C.maxWorstLossPct).div(100).plus(1e-9))).toBe(true);
      expect(c.riskPct).toBeGreaterThan(0);
      expect(c.riskAmount.eq(c.qty.mul(dist))).toBe(true);
      // size: a whole number of steps, above the venue minimum
      expect(c.qty.mod(d.instrument.stepSize).isZero()).toBe(true);
      expect(c.notional.gte(d.instrument.minNotional)).toBe(true);
      // stop: loss side, far enough
      expect(d.side === 'long' ? d.stop.lt(d.entry) : d.stop.gt(d.entry)).toBe(true);
      expect(dist.gte(d.instrument.tickSize.mul(C.minStopTicks))).toBe(true);
      expect(c.stopDistPct).toBeGreaterThanOrEqual(C.minStopPct);
      // cost, liquidity, heat
      expect(c.expCostR).toBeLessThanOrEqual(C.maxCostR);
      expect(c.notional.lte(m.depth1Pct!.asks.mul(C.maxBookShare))).toBe(true);
      expect(c.heatPct).toBeLessThanOrEqual(C.heatCapPct + 1e-9);
      // leverage: within the cap, margin fits, liquidation at least 2x the stop distance away
      const cap = d.instrument.canonical === 'BTC' ? C.maxLeverageMajor : C.maxLeverageAlt;
      expect(c.leverage).not.toBeNull();
      expect(c.leverage!).toBeLessThanOrEqual(cap);
      expect(c.notional.div(c.leverage!).lte(a.availableMargin.plus(1e-9))).toBe(true);
      expect(c.liqDistPct!).toBeGreaterThanOrEqual(C.liqStopMultiple * c.stopDistPct - 1e-9);
      // state, limits and events
      expect(a.state).toBe('ACTIVE');
      expect(a.lossTodayR).toBeLessThan(C.dailyLossR);
      expect(a.lossWeekR).toBeLessThan(C.weeklyLossR);
      expect(m.delistNotice).toBe(false);
      if (d.side === 'long') expect(m.crowded || (m.listingAgeDays ?? 0) < C.minListingAgeDays).toBe(false);
    }), RUNS);
  });

  it('the generator reaches approvals and every rejection code often enough to mean something', () => {
    const seen = new Map<string, number>();
    let ok = 0;
    for (const i of fc.sample(anyInput, { numRuns: 4000, seed: 7 })) {
      const r = checkDraft(i);
      if (r.verdict === 'ok') ok++;
      else for (const x of r.rejections) seen.set(x.code, (seen.get(x.code) ?? 0) + 1);
    }
    expect(ok).toBeGreaterThan(200); // at least 5% of draws are approved (about 8% at this seed)
    // every code but the ones tied to fixed fixture parts (stale feeds, unlocks, brackets, live account mode, turnover, venue gate)
    const fixed = new Set(['FAMILY_VENUE_GATE', 'STALE_FEED', 'EVENT_UNLOCK', 'LEV_NO_BRACKET', 'ACCOUNT_MODE', 'TURNOVER_CAP', 'POSITION_OPEN', 'CLOCK_SKEW',
      // the generator draws no targets; check.test.ts covers a third target
      'TOO_MANY_TARGETS',
      // radar rules: the generator draws no radar facts; packages/risk/test/attention.test.ts covers them
      'ATTN_CHASE', 'ATTN_UNSHORTABLE', 'ATTN_DEPTH_CAP', 'ATTN_SQUEEZE', 'ATTN_SHORT_STOP',
      // spot rules: the generator draws perps only; check.test.ts covers them
      'SPOT_LONG_ONLY', 'SPOT_CASH',
      // the default config has no open-trade limit; check.test.ts covers it
      'MAX_OPEN_TRADES']);
    for (const code of REJECT_CODES.filter((x) => !fixed.has(x))) {
      expect(seen.get(code) ?? 0, code).toBeGreaterThan(10);
    }
  });

  it('a rejection always names at least one known code, with a reason', () => {
    fc.assert(fc.property(anyInput, (i) => {
      const r = checkDraft(i);
      if (r.verdict === 'ok') return;
      expect(r.rejections.length).toBeGreaterThan(0);
      for (const x of r.rejections) {
        expect(REJECT_CODES).toContain(x.code);
        expect(x.detail.length).toBeGreaterThan(0);
      }
    }), RUNS);
  });

  it('HALTED and REDUCING approve nothing new', () => {
    fc.assert(fc.property(anyInput, fc.constantFrom<TradingState>('HALTED', 'REDUCING'), (i, state) => {
      const r = checkDraft({ ...i, account: { ...i.account, state } });
      expect(r.verdict).toBe('rejected');
      if (r.verdict === 'rejected') expect(r.rejections.map((x) => x.code)).toContain(state === 'HALTED' ? 'STATE_HALTED' : 'STATE_REDUCING');
    }), RUNS);
  });

  it('is deterministic; more open risk never turns a rejection into an approval; a smaller account never sizes larger', () => {
    fc.assert(fc.property(anyInput, fc.double({ min: 0, max: 0.01, noNaN: true }), fc.double({ min: 0.5, max: 1, noNaN: true }), (i, extra, shrink) => {
      expect(checkDraft(i)).toEqual(checkDraft(i));
      const base = checkDraft(i).verdict;
      const more = { ...i, account: { ...i.account, open: [...i.account.open, { instrument: 'y', side: i.draft.side, riskAmount: i.account.equity.mul(extra), beta60d: 1 }] } };
      if (checkDraft(more).verdict === 'ok') expect(base).toBe('ok');
      // a smaller account sizes no larger
      const small = checkDraft({ ...i, account: { ...i.account, equity: i.account.equity.mul(shrink).toDecimalPlaces(2) } });
      const big = checkDraft(i);
      if (small.verdict === 'ok' && big.verdict === 'ok') expect(small.card.qty.lte(big.card.qty)).toBe(true);
    }), { numRuns: 500 });
  });
});

describe('trading state properties', () => {
  const ev: fc.Arbitrary<StateEvent> = fc.oneof(
    fc.double({ min: 0, max: 30, noNaN: true }).map((p) => ({ kind: 'drawdown' as const, drawdownPct: p })),
    fc.constantFrom('daily', 'weekly').map((p) => ({ kind: 'loss_limit' as const, period: p as 'daily' })),
    fc.constantFrom('daily', 'weekly').map((p) => ({ kind: 'loss_period_end' as const, period: p as 'daily' })),
    fc.constant({ kind: 'halt' as const }),
    fc.boolean().map((b) => ({ kind: 'resume' as const, cleanReconciliation: b })),
    fc.constant({ kind: 'panic' as const }),
    fc.constant({ kind: 'ban_418' as const }),
    fc.integer({ min: 0, max: 900_000 }).map((ms) => ({ kind: 'recon_mismatch' as const, unresolvedMs: ms })),
    fc.constant({ kind: 'non_usdt_collateral' as const }),
  );

  it('leaves HALTED only by /resume after a clean reconciliation, and a loss limit only when its period ends', () => {
    fc.assert(fc.property(fc.array(ev, { maxLength: 40 }), (events) => {
      let s: RiskState = { state: 'ACTIVE', reason: 'start' };
      for (const e of events) {
        const t = transition(s, e, C);
        if (s.state === 'HALTED' && t.state !== 'HALTED') expect(e).toEqual({ kind: 'resume', cleanReconciliation: true });
        if (s.state === 'REDUCING' && (s.reason === 'loss_daily' || s.reason === 'loss_weekly') && t.state === 'ACTIVE') {
          expect(e).toEqual({ kind: 'loss_period_end', period: s.reason === 'loss_daily' ? 'daily' : 'weekly' });
        }
        if (e.kind === 'panic' || e.kind === 'ban_418' || e.kind === 'non_usdt_collateral') expect(t.state).toBe('HALTED');
        if (t.state === 'ACTIVE' && s.state === 'ACTIVE') expect(t.changed).toBe(false);
        expect(allows(t.state, 'exit')).toBe(true);
        expect(allows(t.state, 'stop_toward_safety')).toBe(true);
        expect(allows(t.state, 'new_entry')).toBe(t.state === 'ACTIVE');
        s = t;
      }
    }), RUNS);
  });
});
