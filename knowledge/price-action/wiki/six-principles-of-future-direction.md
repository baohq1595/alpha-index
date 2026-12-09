---
title: Six principles of future direction
type: concept
summary: Six rules that turn trend state, location in the S/R framework and strength or weakness into an expected path, plus what to expect after S/R holds.
chapter: '3'
pages: p.152-166
tags:
- concept
- trend
- support-resistance
- breakout
- expectation
- premise
codability: proxy
evidence: Untested as a whole; routed setups −0.12 to +0.06 R (fg §12.3); a breakout failure measured from OI builds +0.047 to +0.058 R in both halves, in-sample (E026, E027)
sources:
- ytc
- fg
updated: '2026-12-09'
---

# Six principles of future direction

**Trends and ranges carry on to the next S/R barrier unless strength or weakness says otherwise, and S/R is a
barrier, not an automatic reversal.**

## What the book says

### Why principles beyond "the trend is your friend"

- Most traders assume the trend continues until their trend definition breaks. That is usually the better bet, but
  the trend turns on you when you stop watching (p.152).
- Strength and weakness ([strength and weakness](strength-and-weakness.md)) flag the times when a counter-trend
  correction or a reversal is the better bet (p.152).

### The six principles (p.152-153), restated

Inside the S/R framework (price between levels, see [market structure](market-structure.md)):

1. **Trend, no weakness**: an up or down trend keeps going in its current state until the next S/R barrier.
2. **Trend, with weakness**: expect a *complex correction* (long in time or several swings) rather than a reversal.
   Only call a reversal once price shows both *acceptance* past the trend-change point and strength in the new
   direction. See [trend definition](trend-definition.md) for acceptance.
3. **Range, no strength toward an edge**: a sideways trend stays sideways.
4. **Range, strength toward an edge**: expect the edge to break, then read what follows:
   - weakness right after the breakout: expect a breakout failure back into the range ([BOF](setup-bof.md));
   - weakness in the pullback after the breakout: expect a breakout pullback and continuation
     ([BPB](setup-bpb.md)).

At the edges of the framework (price arriving at a higher-timeframe level):

5. **Approach without strength**: expect the test of the level to hold ([TST](setup-tst.md)).
6. **Approach with strength**: expect a break, then read the post-break behaviour exactly as in principle 4
   (BOF if the breakout is weak, BPB if the pullback is weak).

- He illustrates each with a diagram and a chart (p.154-159).
- The result is only an *initial* assessment. Keep it simple; the bar-by-bar read will correct it (p.160).

### Visualising the future

- Once you have a bias, picture how price should behave next. Ask two questions: what price action would
  confirm the assessment, and what would invalidate it (p.160).
- Example: a range expected to continue, a large bull candle off support. Confirm: follow-through up, slowing into
  resistance as on the earlier upswing. Invalidate: a fall below that bull candle, which would shock the new longs
  and may start a downside break (p.161).
- Example: a second break of resistance now showing strength. Confirm: a pullback within a candle or two that is
  weak (shallow slope or small depth). Invalidate: a strong pullback, meaning the break was mostly stops; a close
  below the big breakout candle confirms a failure (p.162).
- You hold the view loosely and drop it the moment it stops describing the market (p.162-163).

### What happens after S/R holds (p.163-166)

- After a successful test (principle 5) or a successful breakout failure (principle 6), people ask: reversal now,
  or another test? Beggs treats S/R as a barrier that adds counter-trend flow, not as a trend reversal (p.163).
- *Evidence of a reversal* = acceptance beyond the trend-change point plus strength in the new direction.
  *Evidence of a likely reversal* = clear strength in the reversal direction and weakness in the old one, before the
  trend-change point is crossed (p.164).
- Three cases:
  1. **No weakness in the trend**: the trend resumes (principle 1) and comes back for another test or a break
     (principle 5 or 6) (p.164).
  2. **Weakness in the trend, no strength against it**: expect a complex pullback (principle 2), then another test
     or break (p.165).
  3. **Strength against the trend**: expect a reversal. A later retest of the level is then a pullback in the new
     trend (principle 1) (p.165).
- This zone is confusing and can take a swing or two to resolve. In doubt, trust the trend until it breaks
  (p.164, p.166).

## Why it works

- Without new information, the order flow that built the trend is still there; S/R adds opposing orders but does not
  remove the trend's participants (p.163).
- Weakness means one side's urgency has faded, which usually produces a pause or a messy correction before the other
  side has enough urgency to take over (p.152).
- Post-breakout behaviour shows whether the break attracted real new orders (acceptance) or only triggered stops
  (p.162); see [trapped traders](trapped-traders.md).

## As a rule (for signal builders)

Inputs per bar on the trading timeframe:
- `trend` in {up, down, sideways} from [trend definition](trend-definition.md), using confirmed pivots only.
- `zones`: ranked higher-timeframe zones ([S/R zones](support-and-resistance-zones.md)).
- `at_edge`: price inside a zone or within `d` of it, with `d` = 0.5 ATR (**our choice**); else `inside`.
- Flags from [strength and weakness](strength-and-weakness.md): `trend_weak`, `strength_toward_edge`
  (running leg toward the boundary faster than the prior same-direction leg, or with rising projection),
  `strength_against_trend`.

Expected-path function (a sketch, not the book's text):

| Location | State | Flag | Expected path | Principle |
|---|---|---|---|---|
| inside | up/down | none | continue to next zone | 1 |
| inside | up/down | `trend_weak` | complex correction; no reversal call | 2 |
| inside | sideways | none | range holds | 3 |
| inside | sideways | `strength_toward_edge` | expect break, then watch | 4 |
| at_edge | any | approach not strong | level holds (test) | 5 |
| at_edge | any | approach strong | expect break, then watch | 6 |

Post-break watcher (principles 4 and 6), each threshold **our choice**:
- `weak_breakout`: within 1-3 bars after the first close beyond the zone, the breakout leg's projection stalls or a
  close returns inside the zone -> expect BOF.
- `weak_pullback`: the first pullback after the break has `speed` and `depth` below the breakout leg's (dead band
  as on the strength page) and holds outside the zone -> expect BPB.
- Neither within N bars (N = 5, **our choice**): no premise; wait.

After a hold (the three cases): run the same table again with `strength_against_trend` added. Case 3 needs that flag;
case 2 needs `trend_weak` without it; case 1 is neither.

Each call should emit a *premise*: expected path, target zone, and an invalidation price (usually the last swing
on the other side). [Ongoing market analysis](ongoing-market-analysis.md) consumes it.

Lookahead traps:
- The approach leg is unfinished when price reaches the zone. Use the running leg only up to the current close.
- Acceptance and the weak-breakout test need bars after the break. A signal stamped on the break bar using them leaks.
- Zones must come from higher-timeframe bars that have closed.

## Crypto notes

- Our setup test routed each setup to a situation from swings alone, without the strength flags these principles
  need (fg §12.2). Results by cell: TST in a range -0.08 to -0.12 R net; BOF in a range +0.02 R; BPB with trend
  +0.02 to +0.06 R; none proven (fg §12.3).
- Choosing cells on 2021-23 did not carry to 2024-26 (fg §12.3). Any principle-to-setup map needs out-of-period
  checks.
- The situation switch that did earn money was market-level (crowded breadth and open-position count), not single-coin
  structure (fg §12.5). Our inference: run the principles inside a market regime gate.
- 4h/1d perps trend hard and pull back deep, so principle 2 (complex correction) will fire often. Our inference:
  require several weakness signals before flipping out of principle 1.
- **Principle 6 with measured positioning.** "A weak breakout becomes a breakout failure" coded as a failed 3-day OI
  build: the failure has to close beyond the build's extreme, not just back to where it started
  ([E025](exp-025-oi-build-trap.md) +0.004 R against [E026](exp-026-oi-trap-build-extreme.md) +0.047 R). It worked best
  in volatility contraction (+0.102 / +0.061 R), not in expansion (mixed).

## Pitfalls

- Treating a hold at S/R as a reversal. It is a barrier until strength shows against the trend (p.163-164).
- Calling a reversal from weakness alone. Weakness first means complex correction (p.152).
- Getting stuck predicting. The output is a first guess, updated every bar (p.160, p.166).
- Leaving out the invalidation level. Without it the bar-by-bar step has nothing to test (p.160).

## Related

- [Strength and weakness](strength-and-weakness.md): the flags each principle reads.
- [Market structure](market-structure.md) and [S/R zones](support-and-resistance-zones.md): the framework edges.
- [Setup environment map](setup-environment-map.md): which setup suits each expected path.
- [Setup CPB](setup-cpb.md): the trade inside principle 2's complex correction.
- [Initial market analysis](initial-market-analysis.md): steps 4 and 5 apply this page.
- [Ongoing market analysis](ongoing-market-analysis.md): how the premise is confirmed or dropped.
