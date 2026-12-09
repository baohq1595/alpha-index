---
title: Targets
type: concept
summary: T1 is the next trading-timeframe level that should bring opposing order flow, T2 the next higher-timeframe level beyond it; ranges use one target; with no level above, take the first stall or trail; fixed R-multiple targets are rejected.
chapter: "4"
pages: "p.264-269, p.278-280, p.285, p.313, p.316"
tags: [targets, exits, structure, execution]
codability: proxy
evidence: "Not isolated as a variable; fixed 2R targets in the candle tests (fg §11.4), structure T1 in the setup tests (fg §12.2-12.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Targets

**Aim at the next place where opposing orders should sit, not at a multiple of your risk: T1 at the next trading-TF
level, T2 at the next higher-TF level, and treat both as zones.**

## What the book says

- **Order of work.** Targets come after the stop and before the entry (p.264, p.278). The entry zone is derived from
  them (see [entry methods](entry-methods.md)).
- **Fixed R-multiples are rejected.** He calls entering, then setting a 2:1 or 3:1 target and walking away an amateur
  habit (p.264). It ignores where opposing order flow sits and ignores that sentiment keeps changing after entry
  (p.264). Putting a 3R target beyond S/R and hoping price breaks through is, he says, simply foolish (p.278).
- **Two-part position.** Part 1 always has a target, T1. Part 2 has a tentative target, T2, and may run past it with a
  trailing stop when a trend develops (p.265). See [trade management](trade-management.md).
- **Where they go** (p.265, p.269):
  - **T1**: the next trading-timeframe (TTF) area expected to bring opposing order flow: a TTF swing high/low or S/R
    level. Placed just short of it.
  - **T2**: just short of the next higher-timeframe (HTF) S/R level beyond T1. T2 is flexible: pull it closer or
    trail past it.
  - Use the TTF to define targets (the aim is to trade TTF swings); fine-tune on the lower TF (p.265). In one BOF he
    set the targets just beyond the high of the lowest LTF candle at the last swing low (p.268).
- **No next level.** At all-time or long-time highs/lows there is no "next level". Then target the first TTF stall
  beyond T1, or let the trade trend with a trailing stop (p.265). In his CPB example the 30-min chart had no
  resistance and the daily level was far away; he would take the first stall above T1 or trail toward a far T2
  (p.266-267).
- **Ranges: T1 = T2.** Inside a sideways range he puts both targets at the next support or resistance, because he
  has little faith in price reaching the level after it; he would rather bank all of it and look for the next trade
  (p.267, p.316).
- **Orderly vs disorderly trends.** In an orderly trend he would put T1 *beyond* the next swing, since trend legs are
  expected to break it. When the trend is messy he keeps T1 short of the swing (p.285).
- **Targets are zones.** If price stalls a little short of the target for a while, holding for the last few ticks
  while risking many back to the stop makes no R:R sense; take the profit. "Consider targets to be a zone, rather
  than an exact price." (p.313).
- **Not fixed after entry.** Targets are where price is expected to go given the current premise; he exits earlier if
  the premise changes, and extends T2 when strength grows (p.265, p.316).

## Why it works

- A target sits in front of a level where traders who missed the last move, or who are trapped from it, will act
  against you: profit-taking and fresh fades meet your trade there. See
  [support and resistance zones](support-and-resistance-zones.md).
- Exiting just before the level means you sell to the late buyers who want to buy the breakout of it, rather than
  competing with every other seller resting at it.

## As a rule (for signal builders)

Inputs: confirmed TTF swing points, ranked HTF zones, trend/range state ([trend definition](trend-definition.md)),
ATR, entry, stop.

```
# long; mirror for shorts
levels_ttf = confirmed TTF swing highs + zone bottoms above entry, from bars closed before the decision bar
levels_htf = HTF zone bottoms above entry, from completed HTF bars only
T1 = min(levels_ttf) - inset                      # inset: our choice, e.g. 0.1 ATR_ttf or a few ticks
T2 = min(l for l in levels_htf if l > T1) - inset
if state == RANGE:            T2 = T1             # book p.267
if no HTF level within D:     T2 = None -> trail part 2 (or first TTF stall after T1)   # D: our choice, e.g. 5 ATR
if state == ORDERLY_TREND:    T1 may sit beyond the next swing (judgement, p.285; default: short of it)
reward1 = T1 - entry ; reward2 = T2 - entry
```

- **Gate on T1, not T2.** The skip rule uses T1: reward to T1 must be at least the risk (the LRP rule, see
  [entry methods](entry-methods.md)). A big T2 does not rescue a bad T1.
- **Target fill model.** A target is a resting limit. Count it filled only when price trades through it by a margin
  (**our choice**: fg used 5 bps through on 1h bars for limits, fg §13), or treat a bare touch as unfilled. A
  touch-equals-fill model inflates win rate exactly at the levels where price reverses.
- **Zone exit proxy.** His stall-short-of-target exit (p.313) as a rule: if price is within `z` of T1 and makes no new
  favourable extreme for `m` bars, exit at the close (**our choice**: z = 0.2 R, m = 2 TTF bars).
- **Lookahead traps.**
  - A swing high becomes a T1 candidate only after its confirmation bars; a level drawn from a pivot that confirms
    after the decision bar is future data.
  - HTF zones must come from completed HTF bars (the daily bar is not complete until its close).
  - Intrabar order: if one bar spans both T1 and the stop, assume the stop first unless the LTF path resolves it.
  - Do not re-derive targets after the trade from the eventual swing high; that is hindsight T1.
- **Fixed R as a baseline only.** A fixed 2R target is a useful control to compare against, never the book's method.

## Crypto notes

- Our candle tests used fixed 2R targets with a time exit (fg §11.4). That is the exit the book calls amateur
  (p.264), so their losses say nothing about structure targets.
- The setup tests used structure targets: pb T1 = the leg high; tst T1 = range middle and T2 = range top; bof T1 =
  last swing high (fg §12.2). pb and tst still lost (fg §12.3), so structure targets alone did not rescue the
  mechanical setups. Note that splitting the range targets differs from the book's range rule (T1 = T2, p.267).
- On 4h/1d alts the "next level" can be many ATR away after a trend leg, and long-time highs are common for single
  coins in bull phases. The no-next-level branch (first stall or trail) fires more often than on 6B.
- Liquidation cascades overshoot levels. A target placed just short of a level fills on those overshoots; a target
  beyond it is a bet that the cascade continues.

## Pitfalls

- Fixed 2R/3R targets beyond S/R barriers (p.264, p.278).
- Taking T1 from a level the trade has to break first: if T1 sits beyond an untested opposing zone, the real first
  target is that zone.
- Holding for the exact price while the trade stalls a few ticks short (p.313).
- Running part 2 in a range, where reversal is the higher-odds outcome (p.316).
- Touch-as-fill target models in backtests.

## Related

- [Stop placement](stop-placement.md): the other end of the R:R.
- [Entry methods](entry-methods.md): the LRP is half way from stop to T1.
- [Trade management](trade-management.md): scale-out at T1, extending or trailing T2, tightening when R:R decays.
- [Support and resistance zones](support-and-resistance-zones.md): where the levels come from.
- [Setup environment map](setup-environment-map.md): ranges vs trends decide T1 = T2 vs running part 2.
