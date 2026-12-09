---
title: Complex pullback (CPB)
type: setup
summary: A multi-leg or long-lasting pullback in a trend; the classic form is a 3-swing retrace whose third leg traps early reversal traders before the trend resumes.
chapter: "4"
pages: "p.238-242, p.250, p.252, p.263, p.266, p.496"
tags: [setup, cpb, pullback, continuation, trend, three-swing]
codability: proxy
evidence: "Untested. Closest proxy: BOF with trend (failed swing-low break in an uptrend) -0.191 R then -0.016 R (fg §12.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Complex pullback (CPB)

**When a trend is tired or overextended, expect the pullback to take several legs or a long time; enter as the last leg
fails, usually after it has broken an earlier pullback low and trapped the reversal traders.**

## What the book says

**Definition (p.238).**
- A CPB is a complex pullback in a trend: several legs, a long duration, or both.

**When to expect it (p.238-239, p.241-242).**
- **A weakening trend.** The principles say to expect a complex retracement rather than a simple one (Second Principle,
  p.242). Expect correction before reversal until the market shows both acceptance and strength the other way.
- **A failed PB** that does not reverse the trend can set up a CPB (p.238).
- **An overextended swing.** A swing that ran too far with the trend will likely correct through a multi-swing pullback
  (p.239). Trends well above an uptrend moving average (or well below a downtrend one) usually need a CPB before going
  on, except in a very fast trend (p.241).
- **After S/R holds** with weakness in the trend but no counter-strength: expect a CPB before the next test of S/R
  (p.252).
- Trade only with acceptable R:R and a wholesale entry trigger (p.238).

**PB or CPB? (p.239).**
- Largely feel for the market flow, built with experience. Weakness in the trend, or overextension, points to waiting
  for the CPB.

**Form 1: the 3-swing retrace (p.238-239).**
- Uptrend case: the pullback has three legs. Leg 3 breaks below the low between legs 1 and 2.
- That break draws shorts trying to enter a reversal early. Price stalls, turns back above that low, and their stops
  fire. That trapped flow is often enough to restart a stalled trend (p.239).
- He calls a CPB often more powerful than a simple PB (p.238), and lists any PB or CPB that broke a previous swing
  high/low and then reversed among the best setups (p.496).

**Form 2: the extended pullback (p.240).**
- A slow grind back to a prior swing support area.
- Harder to trigger into than the 3-swing form: there is always the temptation to wait for more grinding.
- Confidence comes from a lower-timeframe trigger at prior swing areas (p.240).

**Where it fits (p.242, p.250).**
- **Steady trend:** PB and CPB are both higher probability.
- **Weakening trend:** CPB is the main setup. Deep PBs that break the prior swing low also qualify; plain single-leg PBs
  are lower probability. Trading only the deep PB or the multi-leg CPB gives more trapped-trader flow (p.242).
- **Inside a range with an internal trend:** lower probability (p.245).

**Initial stop.**
- Beyond the extreme of the complex pullback (p.263; his CPB example puts it below the pullback low, p.266).

## Why it works

- A tired trend invites reversal traders. Each extra leg recruits more of them.
- The break of the leg-1/leg-2 low looks like a lower low to swing traders: a trend change. They sell it with stops just
  above that low or above leg 3's start.
- If the break has no follow-through, the trend buyers who waited for a deeper price step in, and the reversal sellers'
  stops become buy orders at almost the same place. Two groups act together.
- An extended grind wears out patience instead: late shorts pile in as it drifts into old support, and get squeezed when
  it turns.

## As a rule (for signal builders)

**Inputs.** Trading-TF bars, ATR, confirmed swing points, trend state, a "weakening" flag, an overextension measure
(distance from an EMA in ATR), optional higher-TF zones.

**3-swing CPB, long in an uptrend (shorts mirrored).**
1. **Trend.** State = up from confirmed swings at the start of the pullback.
2. **Expect a CPB** (any one; **our choice** of thresholds):
   - trend weakening: the last up-leg's projection beyond the prior high is smaller than the one before, or the last
     pullback was deeper than the previous ones;
   - overextension: close - EMA(n) > k ATR at the leg high;
   - a PB candidate failed (stopped or invalidated) without a lower swing high forming above it.
3. **Legs.** After the leg high `H`: down-leg 1 to swing low `A`, up-leg 2 to a lower swing high `B < H`, down-leg 3.
   Use confirmed swings for `A` and `B`.
4. **Trap.** Leg 3 trades below `A` (by at least a tick, or b ATR, **our choice**).
5. **Failure.** Within `N` bars (**our choice**) a bar closes back above `A`. Track the lowest low of leg 3: `ext`.
6. **Room to the old trend.** The pullback must not break the swing low that began the up-leg to `H`; if it does, the
   trend label flips and this is no longer a CPB.
7. **Trigger.** Buy stop at the reclaim bar's high (LWP), valid a few bars.
8. **Stop.** `ext` minus a buffer (**our choice**).
9. **Targets.** T1 = `B` (the leg-2 high, the nearest opposing level) or `H`; T2 = `H` or the next higher-TF zone.
   Skip unless reward to T1 >= risk.

**Extended CPB (form 2).**
- Pullback duration > d times the up-leg's duration (**our choice**) with low slope, reaching a prior swing or zone.
- Entry only on a reversal pattern inside that zone (on a lower TF if available); see
  [lower-timeframe triggers](lower-timeframe-triggers.md).
- Much harder to code; mark it `judgement` in any study and expect weak results from a proxy.

**Lookahead traps.**
- `A` and `B` confirm late. With 2-bar pivots, `A` is known 2 bars after its low; leg 3 cannot "break A" before then.
- Do not label a pullback "complex" using swings that formed after the trigger.
- The "weakening" flag must use legs completed before the pullback began.

## Crypto notes

**Not tested.** Our study coded TST, BOF, BPB and PB only (fg §12.2). No CPB rule exists in script 13.

**Closest evidence.**
- Our BOF rule allowed a long at the last swing low in an uptrend: a pullback that breaks a swing low and closes back
  above it within 3 bars (fg §12.2). That resembles the trap in leg 3, without the 3-leg count, the weakening gate or
  the overextension gate.
- It lost -0.191 R (t -2.4) in 2021-23 and -0.016 R in 2024-26 (fg §12.3). That is a warning, not a verdict on the CPB:
  the book's CPB needs a tired or overextended trend first.
- The plain PB lost before costs, with tight stops under daily pullbacks that often retrace 65-75% (fg §12.3). A CPB's
  stop under leg 3's extreme sits beyond the earlier low, which is structurally wider. That is the main reason it might
  behave differently. Untested.

**If we test it.**
- Daily alts swing hard; three-leg structures on 2-bar pivots will be common and noisy. Require leg sizes of at least x
  ATR (**our choice**) so noise wiggles do not count as legs.
- Count every gate variant as a trial for the deflated Sharpe.

## Pitfalls

- Taking a plain PB in a weakening or overextended trend instead of waiting for the CPB (p.241-242).
- Waiting forever in an extended pullback; the trigger is a lower-TF reversal at a prior swing area (p.240).
- Calling a real reversal a CPB. Once the market shows acceptance and strength the other way, the Second Principle no
  longer applies (p.242).
- Ours: no direct test. Do not quote the BOF-with-trend number as a CPB result.

## Related

- [setup-pb](setup-pb.md): the single-leg version.
- [trend-definition](trend-definition.md): when a trend is weakening vs reversing.
- [six-principles-of-future-direction](six-principles-of-future-direction.md): the Second Principle behind the CPB.
- [setup-bof](setup-bof.md): the failed-break mechanics that leg 3 shares.
- [lower-timeframe-triggers](lower-timeframe-triggers.md): triggering an extended pullback.
- [setup-environment-map](setup-environment-map.md): where the CPB is the primary setup.
