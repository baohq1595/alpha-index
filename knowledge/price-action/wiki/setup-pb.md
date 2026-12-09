---
title: Simple pullback (PB)
type: setup
summary: A single-leg pullback in a trend that shows weakness; enter with the trend as it fails, against the counter-trend traders trying to pick the top.
chapter: "4"
pages: "p.219, p.234-237, p.241-242, p.250-251, p.262-263, p.496"
tags: [setup, pb, pullback, continuation, trend]
codability: proxy
evidence: "Daily alts with trend: -0.174 R and -0.105 R, loses before costs; 58% full stops (fg §12.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Simple pullback (PB)

**In a trend expected to continue, a one-leg pullback that weakens traps the traders trying to catch the reversal;
enter with the trend as the pullback fails.**

## What the book says

**Definition (p.234).**
- A PB is a simple, single-leg pullback within a trend.
- Expected when the principles of future direction say the current up or down trend continues (First Principle,
  p.241).
- Watch each pullback for signs of weakness. Weakness flags a possible PB. Trade only with acceptable R:R and a
  wholesale entry trigger (p.234).

**Who is trapped (p.234-235).**
- Many traders try to pick reversal points. Everyone repeats that the trend is your friend, but human nature keeps
  looking for the counter-trend trade (p.234).
- The market moves with strength and against weakness. When a weak pullback fails, those counter-trend traders are
  caught and must exit. Their exits help push the PB trade to profit (p.235).
- PBs that break a previous swing high or low before reversing are among his best setups, because someone is badly
  stuck (p.496).

**Where to watch (p.235-237).**
- A pullback can fail anywhere, but he watches prior swing high/low areas closely. They bring in new order flow and give
  clues to the pullback's strength and the timing of its failure (p.235).
- These are not the only entry places. Bar-by-bar reading says when the pullback is failing, and the lower timeframe
  can give the entry before the swing area is reached (p.235).
- Examples: pullbacks stalling at an old swing low (now resistance), at the lower part of an old swing-high area, beside
  an area of congestion, and beside a prior swing high (p.236-237).
- Any area of fast price movement, such as a strong breakout of a swing high, is worth watching as future S/R if price
  comes back to it (p.237).

**The weakness condition.**
- The pullback weakens: it stalls, slows, or shows rejection near a prior swing or congestion area (p.237).
- Weakness is relative to the trend's own legs; see [strength and weakness](strength-and-weakness.md).

**Initial stop (p.262-263).**
- Beyond the pullback's extreme. He may start beyond the pre-breakout price action and tighten to just beyond the
  pullback low once a candle shows the turn (p.263).
- How far beyond depends on confidence: right under the recent lows if price should not retest them; further away if a
  small overshoot is likely. His "immediately below" is two pips (p.263).

**Where it fits (p.241-242, p.250).**
- **Steady trend:** PB and CPB are the higher-probability setups (p.250).
- **Weakening trend:** a plain single-leg PB is lower probability. Take a PB only when the pullback goes nicely into the
  prior swing low area (uptrend case), preferably breaking it before failing. Otherwise wait for a
  [CPB](setup-cpb.md) (p.242).
- **Overextended trend** (well above an uptrend's moving average): expect a CPB instead, except in a very fast trend
  (p.241).
- **Inside a range with an internal trend:** PB and CPB are possible but lower probability (p.245).
- **Strong trend:** expect shallow pullbacks that may turn before reaching prior swing areas (p.251).

## Why it works

- In a trend, every pullback draws traders who want to catch the top. They sell with stops above the pullback's start
  or the recent high.
- If the pullback is weak, the trend's buyers have not left; they are waiting for a better price.
- When the pullback fails, trend buyers return and the counter-trend sellers' stops fire. That is the fuel.
- A pullback that breaks a prior swing low draws more of these sellers (breakdown traders), so its failure releases more
  flow (p.242, p.496).

## As a rule (for signal builders)

**Inputs.** Trading-TF bars, ATR, confirmed swing points, trend state, a pullback weakness measure, optional prior
swing/congestion zones.

**Long PB in an uptrend (shorts mirrored).**
1. **Trend.** State = up from confirmed swings (higher highs and higher lows; see
   [trend definition](trend-definition.md)), and not flagged "weakening" unless you apply rule 6.
2. **Leg high.** `H` = highest high since the last confirmed swing low.
3. **Pullback.** One or more bars after `H` that make lower highs or down closes. Single leg: no confirmed swing low
   followed by a lower swing high inside the pullback (otherwise it is a CPB candidate).
4. **Weakness** (**our choice**, the core of the setup, freeze before testing):
   - pullback slope < the up-leg's slope (ATR per bar);
   - deceleration: the last third of the pullback slower than the first third;
   - a stall of m bars, or a bar closing in its upper third after a lower tail
     ([candle classification](candle-classification.md));
   - location bonus: the stall sits inside a prior swing or congestion zone.
5. **Invalidation.** A close below the last confirmed swing low ends the PB (it may become a CPB or a reversal).
6. **Weakening-trend variant.** Only take the PB if the pullback reached, and preferably broke, the prior swing low
   before failing (p.242). In code: `min(low) since H <= SL1 + b·ATR` (`b` **our choice**).
7. **Trigger.** Buy stop at the high of the latest pullback bar (LWP), valid a few bars (**our choice**).
8. **Stop.** Below the pullback low minus a buffer (**our choice**). Given how deep volatile crypto pullbacks run, also
   test a structural stop below the last swing low.
9. **Targets.** T1 = the leg high `H` (minus a small buffer); T2 = the next higher-TF zone. Skip unless reward to T1 >=
   risk.

**Lookahead traps.**
- The trend label must come from swings confirmed before the pullback bar.
- `H` is the high known at each bar, not the eventual leg top.
- "Single leg" is only known after the fact if you wait for later swings. Decide it with confirmed swings at the
  trigger bar.

## Crypto notes

**What our test used (fg §12.2, script 13).**
- Daily bars, fills on the 1h path. Situation = with trend (up for longs).
- Pullback: down-close bar(s) after the leg high, holding above the last swing low. One attempt per leg.
- **No weakness measure** and no swing-zone location: any down-close bar qualified.
- Buy stop at the latest down-close bar's high, valid 10 bars; stop 0.25 ATR under the pullback low; T1 = the leg high;
  skip unless reward to T1 >= risk; two halves, 10-bar time stop.

**What it found (fg §12.3, ytc_setups.csv).**

| Period | n | Net R | t | Gross R | Cost R | Win | Reached T1 |
|---|---|---|---|---|---|---|---|
| 2021-23 | 1,028 | -0.174 | -3.7 | -0.151 | 0.024 | 37% | 29% |
| 2024-26 | 1,988 | -0.105 | -2.5 | -0.080 | 0.025 | 36% | 29% |

- **It loses before costs**, with the most negative t of the five setups (fg §12.3).
- About 58% of trades hit the full stop and about 27% reached T1, so expectancy is about -0.2 R (fg §12.3).
- The report's diagnosis: a stop just under the pullback is too tight for daily altcoin pullbacks, which often retrace
  65-75% of the leg. Stop distance is a judgement call in the book, so this is the discretionary layer at work
  (fg §12.3).
- Long PBs taken while the market was crowded (breadth > 60%) did worse: -0.30 R and -0.16 R (ytc_setups.csv).

**Our reading.**
- The test bought every pause in an uptrend. The book buys a pause that has shown weakness, at a place that matters.
  Neither filter was coded, so the result says little about the book's PB and a lot about naive pullback buying.
- Next tests, if any: the weakness gate, the weakening-trend variant (pullback reaches or breaks the prior swing low),
  and a structural stop. Each is a trial; count them.

## Pitfalls

- Hunting for the reversal instead of trading the pullback's failure: the trapped side of this setup (p.234).
- Taking a plain PB in a weakening or overextended trend, where a CPB is the better expectation (p.241-242).
- Waiting for a deep pullback in a strong trend: there it may turn early (p.251).
- Tight stops that sit exactly where a normal pullback goes. The book places the stop by confidence, not by formula
  (p.263).
- Ours: no weakness measure, which turned the PB into "buy any down day in an uptrend".

## Related

- [setup-cpb](setup-cpb.md): the multi-leg version, preferred in weakening or overextended trends.
- [trend-definition](trend-definition.md): the trend the PB must sit in.
- [strength-and-weakness](strength-and-weakness.md): measuring the pullback.
- [setup-environment-map](setup-environment-map.md): when a PB is higher or lower probability.
- [stop-placement](stop-placement.md): why the stop distance is a judgement.
- [crypto-backtest-evidence](crypto-backtest-evidence.md): all setup results side by side.
