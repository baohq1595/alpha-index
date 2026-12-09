---
title: Setup environment map
type: synthesis
summary: Which of the five setups to expect in each expected market environment, the rules for counter-trend trades, what follows when S/R holds, and what our routing test found.
chapter: "4"
pages: "p.241-256"
tags: [setup, environment, routing, counter-trend, regime]
codability: proxy
evidence: "Book routing added to trend cut annual Sharpe from 0.86 to -0.07 under the same gate and cap (fg §12.4)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Setup environment map

**Pick the setup from the environment you expect next, not the one you just saw: trend continuation gives pullbacks,
held S/R gives tests, expected breaks give breakout failures or breakout pullbacks.**

## What the book says

**Environment means the expected future, not the past trend (p.241).** The six principles of future direction
([six principles](six-principles-of-future-direction.md)) each point to a setup.

**Within the S/R framework (p.241-247).**
- **First Principle, trend continues** to the next S/R barrier unless it shows weakness. Trade [PB](setup-pb.md) and
  [CPB](setup-cpb.md) (p.241). If the trend is well stretched from its moving average, expect a CPB first, unless the
  trend is very fast (p.241).
- **Second Principle, trend shows weakness**: expect a complex correction rather than a reversal, until price is accepted
  the other way and shows strength there. CPB is the main setup. A PB only if it moves nicely into the prior swing area,
  ideally breaking it before failing; that deeper PB or multi-leg CPB traps more traders (p.242).
  - Counter-trend [TST](setup-tst.md) or [BOF](setup-bof.md) at the prior swing high (uptrend) or low (downtrend) are
    lower probability. Only in a wide-swinging slow trend or one clearly slowing, with small projection. Manage them
    aggressively. They can give an early entry into a reversal (p.243-244).
- **Third Principle, a range continues** unless strength shows toward a boundary. At the boundaries the BOF is always the
  higher-probability trade, for its trapped breakout traders; with no real strength toward the boundary, watch for a
  TST (p.245). If the range has an internal trend, PB/CPB inside it are possible but lower probability (p.245).
- **Fourth Principle, strength toward a range boundary**: expect a break, then read the next legs. Weakness after the
  break means a BOF back into the range; weakness on the pullback means a [BPB](setup-bpb.md) and continuation. Manage a
  BOF cautiously until it shows strength, and be ready to exit it and reverse into the BPB (p.246).

**At the edges of the framework (p.248-249).**
- **Fifth Principle, a test of higher-TF S/R holds** unless strength shows on the approach. Expect a TST (p.248).
- **Sixth Principle, strength on the approach** means a break is expected. Same fork as the Fourth: BOF on weakness after
  the break, BPB on weakness in the pullback (p.248-249).

**The map (restated from p.250 and p.255).**

| Expected environment | Higher probability | Lower probability |
|---|---|---|
| Steady trend | PB, CPB | none listed |
| Weakening trend | CPB; PB that breaks the prior swing point and fails | plain single-leg PB; counter-trend TST or BOF at the prior swing point |
| Range with an internal trend | none listed | PB, CPB |
| Approaching higher-TF or range S/R, no sign of a break | TST | none listed |
| Approaching higher-TF or range S/R with strength | BOF or BPB | none listed |

**Counter-trend trading in a strong trend (p.250-251).**
- Always lower probability against a strongly moving trend, and more so against a climactic move (p.250).
- The pull to trade counter-trend often comes from missing the with-trend entry and wanting revenge. Most tempting
  counter-trend setups are traps (p.250).
- In a strong trend: trust it to continue until clear weakness; expect S/R barriers to break and look for the first
  pullback after the break (BPB); expect shallow pullbacks that may turn before prior swing areas (p.251).
- If a counter-trend setup tempts you, pass. Many others will take it. Wait for it to fail and enter with the trend on
  that failure, using their stop-out flow (p.251).
- Before any counter-trend trade, wait for a clear weakening: not a pause, but a strong, deep pullback (deeper than
  earlier pullbacks, with more strength) followed by a weaker retest of the extreme. Even then prefer a BOF to a TST,
  and treat every counter-trend trade with caution (p.251).

**What happens after S/R holds (p.252-253).** After a TST or BOF holds the level, read strength and weakness again:
- **No weakness in the trend** (the trend that tested S/R): expect continuation back to another test. Look for a PB, then
  a TST or BOF/BPB at the level (p.252).
- **Weakness in that trend, no strength the other way**: expect a complex pullback, then another test. Look for a CPB,
  then a TST or BOF/BPB (p.252).
- **Strength against that trend**: expect a reversal. Treat any retest of the S/R as a pullback in the new trend and
  look for a PB in the new direction (p.253).

**Where it sits in the process (p.254-256).**
- This map is step 6 of [initial market analysis](initial-market-analysis.md): mark the next setup areas from the
  expected path (p.254-255).
- Run the trading process only when price enters an area, and do not trade in between (p.255-256); see
  [setup locations](setup-locations.md).

## Why it works

- Each setup needs a particular trapped group, and each environment produces a different one:
  - trends produce counter-trend pickers (fuel for PB/CPB);
  - levels that hold produce late pushers (fuel for TST);
  - levels expected to break produce breakout buyers and breakout faders (fuel for BOF and BPB).
- Taking a setup in the wrong environment means the group you expect to trap is not there, or you are the trapped one.

## As a rule (for signal builders)

**Build the environment label first, as its own module, from confirmed data only.**
- States: `steady_up`, `weak_up`, `range`, `weak_down`, `steady_down`, plus two location flags: `near_level` and
  `strength_into_level`.
- Trend from confirmed swings ([trend definition](trend-definition.md)). "Weak" from projection and depth vs earlier
  legs ([strength and weakness](strength-and-weakness.md)). Thresholds are **our choice**.
- `near_level` = price within x ATR of a ranked higher-TF zone or range boundary (**our choice**).
- `strength_into_level` = approach slope or projection above the prior leg's (**our choice**).

**Routing table (a code sketch of p.250).**

| Label | Allowed setups (with trend unless stated) | Lower-probability arm, test separately |
|---|---|---|
| steady trend | PB, CPB; BPB at levels in the trend direction | none; no counter-trend |
| weak trend | CPB; PB only if it reached or broke the prior swing point | plain PB; counter-trend BOF/TST at the swing point |
| range, no strength to the edge | TST at the boundary; BOF if a break happens | PB/CPB of an internal trend |
| near level, strength into it | BOF if the break fails, BPB if the pullback is weak | none |

**After-hold state machine.** After a TST/BOF entry closes or reaches T1, re-label: no weakness -> look for PB then a
retest; weakness only -> CPB then a retest; counter-strength -> flip direction and look for a PB in the new trend.

**Rules for the router.**
- One position per coin across setups, and say which setup has priority when two fire on the same bar (**our choice**).
- A counter-trend arm must require a prior "strong deep pullback then weaker retest" flag, not only a weak-trend label
  (p.251).
- Score every routed arm on its own first. A router cannot turn losing setups into a winning book.

**Lookahead traps.**
- The environment is the *expected* one at the bar, built from information known then. Labelling with later swings
  ("this was a range") makes any routing look good.
- Label at one fixed bar per setup (the signal bar), and keep it in the trade log.

## Crypto notes

**What our routing test used (fg §12.2, §12.4).**
- Situation from 2-bar swing pivots on daily bars: up, down or range. No "weakening" state and no level ranking.
- Book routing, fixed before any run: PB and BPB with the trend; TST and BOF in a range; BOF also in an uptrend at a swing
  low; no counter-trend TST/BOF against a steady trend. Plus our crowded gate: no new long when more than 60% of the
  core perps are above their 200-day EMA.
- One position per coin across setups; K = 4 is the heat cap (most open positions per side).

**What it found (fg §12.4, annual Sharpe over all years).**

| Portfolio | Cap | n | R/trade 2021-23 | R/trade 2024-26 | Sharpe |
|---|---|---|---|---|---|
| trend + crowded gate | K 4 | 280 | +0.176 | +0.335 | 0.86 |
| trend@1.0.0 | none | 982 | +0.094 | +0.102 | 0.34 |
| book routing + trend, crowded gate | K 4 | 1,088 | -0.055 | +0.036 | -0.07 |
| book routing + crowded gate | none | 4,793 | -0.109 | -0.001 | -0.21 |
| book routing, all setups | none | 5,477 | -0.118 | -0.055 | -0.41 |

- **Adding the book's setups to trend made it worse.** They lose on their own, take the coin's slot, and under the heat
  cap take slots trend trades would have used (fg §12.4).
- **The situation rule that earned money was market-level:** no new longs when the market is crowded, plus the heat cap
  (fg §12.4).
- **Lesson (fg §12.5):** routing by situation is the right idea, but the switch must use information the strategies do
  not already have, such as market breadth and how many correlated positions are open. Single-coin swing structure did
  not add that.

**Our reading.**
- The book's map assumes each routed setup has an edge in its own cell. On daily alts none had a proven one (fg §12.3),
  so the map had nothing to route.
- Our labels lacked the two states the book leans on most: "weakening trend" and "strength into the level". A fairer
  test would add those first, then re-score each setup per cell before any routing.

## Pitfalls

- Labelling the environment from the past trend instead of the expected path (p.241).
- Counter-trend trades in a strong or climactic trend, especially after missing the with-trend entry (p.250-251).
- Preferring a counter-trend TST to a BOF (p.251).
- Treating a pause as a weakening trend; the book wants a deep, strong pullback and a weaker retest (p.251).
- Ours: routing setups that lose on their own, and letting them crowd out the one strategy with an edge.
- Ours: picking cells by past results; three of six positive cells turned negative out of sample (fg §12.3).

## Related

- [six-principles-of-future-direction](six-principles-of-future-direction.md): the source of each row.
- [setup-locations](setup-locations.md): why setups live only in setup areas.
- [setup-tst](setup-tst.md), [setup-bof](setup-bof.md), [setup-bpb](setup-bpb.md), [setup-pb](setup-pb.md),
  [setup-cpb](setup-cpb.md): the five setups.
- [initial-market-analysis](initial-market-analysis.md): step 6, marking the setup areas.
- [money-management](money-management.md): correlated positions, the other input a router needs.
- [crypto-backtest-evidence](crypto-backtest-evidence.md): the full routing results.
