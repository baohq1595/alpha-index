// The risk check (design: Risk engine): the only code that produces size, leverage and R. Every check runs and every
// failure is collected, so a card shows all its reasons at once; checks that need the size are skipped once the size
// cannot be computed (a bad stop), and say so through the earlier failure.
import { D, floorToStep } from '@alpha/core';
import { MAX_TARGETS, type Multiplier, type PlanCard, type Rejection, type RiskInput, type RiskResult } from './types.ts';

const isMajor = (canonical: string, majors: readonly string[]) => majors.includes(canonical.toUpperCase());
const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/**
 * Lowest leverage whose margin fits the free balance: L = max(1, ceil(notional / availableMargin)), capped by the
 * config (10 on majors, 5 on alts), the instrument and the bracket. It must also keep the liquidation estimate
 * (1/L − mmr) at least `liqStopMultiple` × the stop distance away. (The design's "lowest L whose liquidation distance
 * is ≥ 2× the stop" is always L = 1 without a margin limit; the free margin is what forces leverage up.) On a venue
 * whose stop may fill past its trigger (Hyperliquid), liquidation must also sit beyond that worst fill, `minLiqFrac`.
 */
export function chooseLeverage(
  notional: number, availableMargin: number, stopDistFrac: number, cap: number,
  brackets: ReadonlyArray<{ notionalCap: number; maxLeverage: number; mmr: number }>, liqStopMultiple: number, minLiqFrac = 0,
): { leverage: number; liqDistFrac: number; mmr: number } | { error: 'LEV_NO_BRACKET' | 'LEV_CAP' | 'LEV_LIQ_TOO_CLOSE'; detail: string } {
  const b = brackets.find((x) => notional <= x.notionalCap);
  if (!b) return { error: 'LEV_NO_BRACKET', detail: `no bracket covers notional ${notional.toFixed(2)}` };
  const maxL = Math.min(cap, b.maxLeverage);
  const need = availableMargin > 0 ? Math.max(1, Math.ceil(notional / availableMargin - 1e-12)) : Infinity;
  if (need > maxL) return { error: 'LEV_CAP', detail: `margin needs ${Number.isFinite(need) ? `${need}x` : 'more than the free balance'}, cap ${maxL}x` };
  const liq = 1 / need - b.mmr;
  const want = Math.max(liqStopMultiple * stopDistFrac, minLiqFrac);
  if (liq < want) {
    return { error: 'LEV_LIQ_TOO_CLOSE', detail: `at ${need}x liquidation ≈ ${(liq * 100).toFixed(2)}% away, needs ≥ ${(want * 100).toFixed(2)}%${want > liqStopMultiple * stopDistFrac ? ' (beyond the stop\'s worst fill)' : ''}` };
  }
  return { leverage: need, liqDistFrac: liq, mmr: b.mmr };
}

export function checkDraft(i: RiskInput): RiskResult {
  const { draft: d, market: m, account: a, config: c } = i;
  const out: Rejection[] = [];
  const fail = (code: Rejection['code'], detail: string) => out.push({ code, detail });
  const long = d.side === 'long';
  const inst = d.instrument;
  const perp = inst.market === 'perp';

  // 1. trading state
  if (a.state === 'HALTED') fail('STATE_HALTED', 'trading is halted');
  else if (a.state === 'REDUCING') fail('STATE_REDUCING', 'trading is reducing: exits only');

  // 2. family status vs broker (an owner-drafted card is approved by the owner, so the status does not gate it)
  if (d.family && d.draftedBy !== 'owner') {
    const s = d.family.status;
    const ok = d.broker === 'paper' ? s === 'paper' : s === 'live_half' || s === 'live';
    if (!ok) fail('FAMILY_STATUS', `${d.family.versionId} is ${s}; the ${d.broker} broker needs ${d.broker === 'paper' ? 'paper' : 'live_half or live'}`);
    // R5: live on Hyperliquid also needs the family's Hyperliquid ledger row to pass the gate (its own paper trades)
    if (d.broker === 'live' && d.family.venueGatePass === false) fail('FAMILY_VENUE_GATE', `${d.family.versionId} has not passed the promotion gate on ${inst.venue} paper trades`);
  }

  // 3. event risk
  if (long && (m.listingAgeDays === null || m.listingAgeDays < c.minListingAgeDays)) {
    fail('EVENT_LISTING_AGE', m.listingAgeDays === null ? 'listing date unknown' : `listed ${m.listingAgeDays.toFixed(1)} days ago, needs ${c.minListingAgeDays}`);
  }
  if (m.delistNotice) fail('EVENT_DELIST_NOTICE', 'a delisting notice is out');
  if (long && m.unlockPct30d !== null && m.unlockPct30d > c.maxUnlockPct) fail('EVENT_UNLOCK', `unlock of ${m.unlockPct30d}% of supply within 30 days`);

  // 3b. attention radar (every draft source: family cards, the web ticket, the copilot's drafts)
  const at = m.attention;
  if (at) {
    if (long && at.chase && at.chase.until > m.t) fail('ATTN_CHASE', `${at.chase.label} on the radar (${at.chase.eventId}): no new long until ${utc(at.chase.until)}`);
    if (long && at.unshortable && at.unshortable.until > m.t) fail('ATTN_UNSHORTABLE', `radar event ${at.unshortable.eventId} on a coin that cannot be shorted: no new long until ${utc(at.unshortable.until)}`);
    if (!long && perp && m.fundingRate8h <= at.squeezeFunding8h) fail('ATTN_SQUEEZE', `funding ${(m.fundingRate8h * 100).toFixed(3)}%/8h: shorts already pay hard (limit ${(at.squeezeFunding8h * 100).toFixed(2)}%)`);
    if (!long && at.shortStopMin && d.stop.lt(at.shortStopMin)) fail('ATTN_SHORT_STOP', `stop ${d.stop} is inside the spike: put it at or above ${at.shortStopMin} (spike high + 0.5 ATR)`);
  }

  // 3c. spot (WP-34): long only; the desk never sells coins it did not buy
  if (!perp && !long) fail('SPOT_LONG_ONLY', `${inst.venueSymbol} is a spot market: long only`);

  // 4. freshness
  if (m.staleFeeds.length) fail('STALE_FEED', `stale: ${m.staleFeeds.join(', ')}`);
  // one position per instrument (the backtest's rule; adding to a position is not a planned entry)
  if (a.open.some((p) => p.instrument === inst.id)) fail('POSITION_OPEN', `a position on ${inst.venueSymbol} is already open`);
  if (c.maxOpenTrades !== null && a.open.length >= c.maxOpenTrades) fail('MAX_OPEN_TRADES', `${a.open.length} positions open, limit ${c.maxOpenTrades}`);

  // 5. stop sanity
  const dist = d.entry.minus(d.stop).abs();
  const stopDistFrac = d.entry.gt(0) ? dist.div(d.entry).toNumber() : 0;
  let stopOk = true;
  if (long ? !d.stop.lt(d.entry) : !d.stop.gt(d.entry)) {
    fail('STOP_WRONG_SIDE', `${d.side} stop ${d.stop} must be ${long ? 'below' : 'above'} entry ${d.entry}`);
    stopOk = false;
  } else if (d.stop.lte(0)) {
    fail('STOP_WRONG_SIDE', 'stop at or below zero');
    stopOk = false;
  } else if (dist.lt(inst.tickSize.mul(c.minStopTicks)) || stopDistFrac * 100 < c.minStopPct) {
    fail('STOP_TOO_CLOSE', `stop ${(stopDistFrac * 100).toFixed(3)}% (${dist.div(inst.tickSize).toFixed(0)} ticks) away, needs ≥ ${c.minStopPct}% and ≥ ${c.minStopTicks} ticks`);
    stopOk = false;
  }
  // the broker places tp1 and tp2 only: a third target would fail at execution, so the card is refused here
  if (d.targets.length > MAX_TARGETS) fail('TOO_MANY_TARGETS', `${d.targets.length} targets; the broker places at most ${MAX_TARGETS} (tp1, tp2)`);

  // multipliers
  const mult: Multiplier[] = [];
  if (m.isAlpha || !m.inPerpCore) mult.push({ name: 'venue', value: c.venueMult });
  if (d.family?.status === 'live_half') mult.push({ name: 'family', value: c.familyHalfMult });
  if (a.peakEquity.gt(0) && a.equity.lte(a.peakEquity.mul(1 - c.drawdownMultPct / 100))) mult.push({ name: 'drawdown', value: c.drawdownMult });
  if (d.family?.volMultiplier) {
    if (m.realisedVol90dPct === null || !(m.realisedVol90dPct > 0)) fail('VOL_UNKNOWN', 'no 90-day realised volatility for the volatility multiplier');
    else mult.push({ name: 'volatility', value: Math.min(1, c.volTargetPct / m.realisedVol90dPct) });
  }
  if (long && m.crowded) {
    mult.push({ name: 'crowding', value: 0 });
    fail('CROWDING_BRAKE', 'funding and OI change both in their 30-day top 1%: no new longs');
  }
  // the stop-fill gap (WP-46): a Hyperliquid market trigger may fill up to 10% past its trigger. The planned R stays
  // |entry − stop|; the worst-case loss adds the gap, and the size shrinks until that worst case fits maxWorstLossPct
  const gapDist = stopOk && m.stopFillGapPct > 0 ? d.stop.mul(m.stopFillGapPct).div(100) : D(0);
  const worstDist = dist.plus(gapDist);
  const plannedPct = Math.min(c.baseRiskPct, c.maxRiskPct) * mult.reduce((p, x) => p * x.value, 1);
  if (gapDist.gt(0) && plannedPct > 0) {
    const worstPct = plannedPct * worstDist.div(dist).toNumber();
    if (worstPct > c.maxWorstLossPct) mult.push({ name: 'stop_gap', value: c.maxWorstLossPct / worstPct });
  }
  // a manual ticket from a radar Watch row is capped (0.25% by owner decision); the cap only ever lowers the risk
  if (d.riskCap) {
    const before = Math.min(c.baseRiskPct, c.maxRiskPct) * mult.reduce((p, x) => p * x.value, 1);
    if (before > d.riskCap.pct) mult.push({ name: 'radar_cap', value: d.riskCap.pct / before });
  }
  const riskPct = Math.min(c.baseRiskPct, c.maxRiskPct) * mult.reduce((p, x) => p * x.value, 1);

  // 6. cost: fees and slippage both ways, funding over the median hold (a funding credit is not counted on)
  const fundingFrac = perp ? Math.max(0, (long ? 1 : -1) * m.fundingRate8h * (d.medianHoldHours / 8)) : 0;
  const expCostR = stopOk ? (2 * m.feeRate + (2 * m.slipBps) / 10_000 + fundingFrac) / stopDistFrac : Infinity;
  if (stopOk && expCostR > c.maxCostR) fail('COST_TOO_HIGH', `expected cost ${expCostR.toFixed(3)} R, cap ${c.maxCostR} R`);

  const partial: Partial<PlanCard> = { instrument: inst, side: d.side, entry: d.entry, stop: d.stop, targets: d.targets, multipliers: mult, riskPct, riskConfigVersion: i.configVersion };
  if (stopOk) Object.assign(partial, { stopDistPct: stopDistFrac * 100, expCostR });

  let card: PlanCard | null = null;
  if (stopOk) {
    // 7. size
    const qty = floorToStep(a.equity.mul(riskPct).div(100).div(dist), inst.stepSize);
    const notional = qty.mul(d.entry);
    const riskAmount = qty.mul(dist);
    const worstLossAmount = qty.mul(worstDist);
    Object.assign(partial, { qty, notional, riskAmount, worstLossAmount });
    if (qty.lte(0)) {
      if (riskPct > 0) fail('SIZE_ZERO', `size floors to 0 at ${riskPct.toFixed(3)}% risk`); // a zero multiplier gave its own reason
    }
    else if (notional.lt(inst.minNotional)) fail('SIZE_BELOW_MIN_NOTIONAL', `notional ${notional.toFixed(2)} < minimum ${inst.minNotional}`);
    // spot has no leverage: the buy is paid in full from what open positions leave free
    if (!perp && qty.gt(0) && notional.gt(a.availableMargin)) fail('SPOT_CASH', `spot notional ${notional.toFixed(2)} > free cash ${a.availableMargin.toFixed(2)} (paid in full, no leverage)`);

    // 8. liquidity: the side we take
    if (!m.depth1Pct) fail('LIQ_NO_BOOK', 'no book depth within 1% of mid');
    else {
      const depth = long ? m.depth1Pct.asks : m.depth1Pct.bids;
      if (notional.gt(depth.mul(c.maxBookShare))) fail('LIQ_BOOK_SHARE', `notional ${notional.toFixed(0)} > ${c.maxBookShare * 100}% of ${depth.toFixed(0)} depth within 1%`);
    }
    if (at && at.depth2PctUsd !== null && notional.toNumber() > at.depth2PctUsd * at.depth2MaxShare) {
      fail('ATTN_DEPTH_CAP', `notional ${notional.toFixed(0)} > ${at.depth2MaxShare * 100}% of ${Math.round(at.depth2PctUsd)} depth within ±2%`);
    }

    // 9. heat: same direction, beta-weighted with beta floored at 1; unknown beta counts as config.unknownBeta
    const w = (b: number | null) => Math.max(b ?? c.unknownBeta, 1);
    const heat = a.open.filter((p) => p.side === d.side).reduce((s, p) => s.plus(p.riskAmount.mul(w(p.beta60d))), D(0)).plus(riskAmount.mul(w(m.beta60d)));
    const heatPct = a.equity.gt(0) ? heat.div(a.equity).mul(100).toNumber() : Infinity;
    partial.heatPct = heatPct;
    if (heatPct > c.heatCapPct + 1e-9) fail('RISK_HEAT_CAP', `heat ${heatPct.toFixed(2)}% > cap ${c.heatCapPct}%`);

    // 10. leverage (perps)
    let leverage: number | null = null;
    let liqDistPct: number | null = null;
    if (perp && qty.gt(0)) {
      const cap = Math.min(isMajor(inst.canonical, c.majors) ? c.maxLeverageMajor : c.maxLeverageAlt, inst.maxLeverage);
      const lev = chooseLeverage(notional.toNumber(), a.availableMargin.toNumber(), stopDistFrac, cap, m.brackets, c.liqStopMultiple, worstDist.div(d.entry).toNumber());
      if ('error' in lev) fail(lev.error, lev.detail);
      else {
        leverage = lev.leverage;
        liqDistPct = lev.liqDistFrac * 100;
        Object.assign(partial, { leverage, liqDistPct });
      }
    }
    card = { ...(partial as PlanCard), qty, notional, riskAmount, worstLossAmount, heatPct, leverage, liqDistPct, stopDistPct: stopDistFrac * 100, expCostR };
  }

  // 11. loss limits
  if (a.lossTodayR >= c.dailyLossR) fail('LOSS_LIMIT_DAILY', `loss today ${a.lossTodayR.toFixed(2)} R ≥ ${c.dailyLossR} R`);
  if (a.lossWeekR >= c.weeklyLossR) fail('LOSS_LIMIT_WEEKLY', `loss this week ${a.lossWeekR.toFixed(2)} R ≥ ${c.weeklyLossR} R`);

  // 12. turnover (live)
  if (d.broker === 'live' && a.newLiveEntriesToday >= c.maxNewEntriesPerDay) fail('TURNOVER_CAP', `${a.newLiveEntriesToday} live entries today, cap ${c.maxNewEntriesPerDay}`);

  // 13. account mode (live perps)
  if (d.broker === 'live' && perp) {
    const md = a.mode;
    if (!md || md.margin !== 'isolated' || md.positionMode !== 'one_way' || md.multiAssets) {
      fail('ACCOUNT_MODE', md ? `margin ${md.margin}, ${md.positionMode}, multi-assets ${md.multiAssets ? 'on' : 'off'}; needs isolated, one_way, off` : 'account mode unknown');
    }
  }

  // 14. clock skew (live): the caller sets the reason while the local clock is off the venue's server time
  if (a.clockSkew) fail('CLOCK_SKEW', a.clockSkew);

  return out.length || !card ? { verdict: 'rejected', rejections: out, partial } : { verdict: 'ok', card };
}

