---
title: Test of support or resistance (TST)
type: setup
summary: Fade a weak push into S/R that is expected to hold; the late traders who pushed into the level get trapped when it turns.
chapter: "4"
pages: "p.225-228, p.243-245, p.248, p.250, p.258-259"
tags: [setup, tst, reversal, range, support-resistance]
codability: proxy
evidence: "Range-support TST on daily alts lost in both periods, before costs: -0.117 R and -0.080 R (fg §12.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Test of support or resistance (TST)

**When price pushes weakly into an S/R area that should hold, trade the turn away from it, with the stop just beyond
the area.**

## What the book says

**Definition (p.225).**
- A TST is a test of support or resistance that is expected to hold.
- Best locations: higher-timeframe S/R, or the top or bottom of a sideways range.
- In a weak trend it can also be a trading-timeframe swing high or low. That version is counter-trend, aimed at a short
  pullback scalp (sometimes an early entry into a reversal), and much lower probability (p.225).

**When to expect it (p.225, p.248).**
- When the principles of future direction say the level should hold. In practice: price approaches framework S/R and
  shows no strength on the approach (Fifth Principle, p.248).
- Trade only with acceptable R:R and a wholesale entry trigger inside the S/R area (p.225).

**The weakness condition (p.226).**
- The move into S/R typically shows weakness: slowing, smaller candles, tails.
- A grossly overextended move into S/R can also qualify (p.226).
- S/R is an area, not a line. Price may touch the zone without touching the drawn line; look left to find the real area
  of influence (p.227).
- A test may take two pushes into the area, giving two possible entries (p.227).

**Who is trapped (p.226).**
- Traders who enter late on the push into S/R take a low-probability trade. When price stalls and turns, their stops
  add to the reversal flow, and the TST trader rides it.

**Initial stop (p.258-259).**
- The easiest setup for stops: just beyond the far edge of the S/R area, because a real test should not exceed it.
- A tighter option is just beyond the reversal tail. Less risk, but more chance of a stop-out that the wider stop would
  have survived (p.259).
- If no trigger comes and price keeps going through the level, change the premise and get ready for a
  [BOF](setup-bof.md) or [BPB](setup-bpb.md) (p.258).

**Where it fits (p.245, p.250).**
- Range boundaries with no real strength toward them: TST (Third Principle, p.245).
- Approaching higher-TF or range S/R with no sign of a breakout: TST is the higher-probability setup (p.250).
- Within a range, a BOF at the boundary is higher probability than a TST because it adds trapped breakout traders
  (p.245).

**Variants (p.243-244, p.250-251).**
- **Counter-trend TST** at a swing high in an uptrend (or swing low in a downtrend): only in a wide-swinging slow trend
  or a clearly slowing one with small projection. Manage aggressively (p.243).
- Against a strong trend, counter-trend trades are always lower probability. Even after a clear weakening, he prefers a
  counter-trend BOF to a TST because the BOF traps more traders (p.251).

## Why it works

- Traders who buy late into resistance (or sell late into support) are paying a retail price where sellers have
  appeared before. If the push is already weak, few new buyers are left.
- When the turn comes, their stops sit just behind the push. Their forced selling joins the sellers already at the level.
- In a range, holders from the other side of the range also get a chance to exit near breakeven, which adds supply
  (p.221).

## As a rule (for signal builders)

**Inputs.** Trading-TF bars (OHLC, ATR), confirmed swing points, higher-TF S/R zones or range bounds from confirmed
swings, a strength measure for the approach.

**Long TST at support (shorts mirrored).**
1. **Location.** A zone `Z = [z_lo, z_hi]` is active: either a higher-TF support zone or the range low built from
   confirmed swings. The bar's low trades into `Z` or within `b` ATR of `z_hi` (`b` **our choice**, e.g. 0.25).
2. **Situation.** Expected environment says the level holds: range state, or approach to higher-TF support with no
   strength. Not a steady downtrend unless you allow the counter-trend variant.
3. **Weakness on the approach** (**our choice**, pick one and freeze it):
   - distance fallen over the last N bars < k ATR;
   - approach slope (ATR per bar) lower than the previous down-swing's slope;
   - stall: at least m overlapping bars in the zone, or a bar closing in its upper third after a lower-tail rejection
     ([candle classification](candle-classification.md)).
4. **Not overextended the wrong way.** If the approach is a climax (range > x ATR, far from the EMA), the book still
   allows a TST (p.226), but flag it separately: it is a different population.
5. **Trigger.** Buy stop at the high of the test bar (the last wholesale price, see
   [entry methods](entry-methods.md)), valid for a few bars (**our choice**).
6. **Stop.** Below `min(z_lo, lowest low of the test)` minus a buffer (**our choice**, e.g. 0.25 ATR). The tighter
   tail stop is a separate variant.
7. **Targets.** T1 = the next opposing level (range middle or the next swing high); T2 = just inside the next higher-TF
   zone or range top ([targets](targets.md)).
8. **Room.** Skip unless `T1 - entry >= entry - stop`.
9. **Invalidation.** A close through the zone with strength cancels the TST and hands over to the
   [BOF](setup-bof.md)/[BPB](setup-bpb.md) logic.

**Lookahead traps.**
- Range bounds must come from swings already confirmed at the test bar. A range drawn after the fact always "holds".
- Weakness must use bars up to the test bar only.
- Two pushes: the second push is a fresh candidate; do not move the first one's trigger with hindsight.

## Crypto notes

**What our test used (fg §12.2, script 13).**
- Daily bars, fills on the 1h path. Situation = range (not up, not down, from 2-bar pivots).
- Location: only the range low built from the last two swing lows; no higher-TF zones.
- Test bar: trades within 0.25 ATR of the range low and closes no more than 0.25 ATR below it.
- Weakness proxy: price fell less than 1.5 ATR over the last 5 bars.
- Buy stop at the test bar's high, valid 3 bars; stop 0.25 ATR under the lowest low of the test.
- T1 = range middle, T2 = range top; skip unless reward to T1 >= risk. Two halves, breakeven after T1, 10-bar time stop.

**What it found (fg §12.3, ytc_setups.csv).**

| Period | n | Net R | t | Gross R | Cost R | Win | Reached T1 |
|---|---|---|---|---|---|---|---|
| 2021-23 | 795 | -0.117 | -2.5 | -0.086 | 0.031 | 38% | 25% |
| 2024-26 | 1,445 | -0.080 | -2.2 | -0.046 | 0.034 | 37% | 29% |

- It loses **before** costs in both periods. Costs are only about 0.03 R.
- Fewer than three in ten trades reached the range middle.

**Our reading.**
- The test skipped what the book cares about most: a real level (higher-TF zone ranked by past turns) and real
  weakness (deceleration, stall). A 5-bar distance filter is a thin proxy.
- Daily alt ranges are noisy. A range from two swing points is often not a range the market respects.
- Worth trying next, if at all: TST only at ranked higher-TF zones, with a deceleration measure, and the tighter tail
  stop as a separate arm. Count every variant in the trial count.

## Pitfalls

- Fading strength. If the approach is strong, expect a break, not a test (p.248).
- Treating the line as the level. S/R is an area (p.227).
- Taking counter-trend TSTs in a strong trend (p.250-251).
- Entering without R:R or a trigger inside the area (p.225, p.227).
- Ours: range bounds from too few swings, and a weakness test that measured only distance.

## Related

- [setup-locations](setup-locations.md): why tests of S/R are setup areas at all.
- [setup-bof](setup-bof.md): what to look for if the level breaks after all.
- [support-and-resistance-zones](support-and-resistance-zones.md): how to draw the zone.
- [strength-and-weakness](strength-and-weakness.md): how to judge the approach.
- [setup-environment-map](setup-environment-map.md): when a TST is the expected setup.
- [stop-placement](stop-placement.md): the zone stop vs the tail stop.
