---
title: Initial market analysis
type: process
summary: The short pre-session routine (structure, trend, strength, expected path, confirm/invalidate, setup areas) that produces a premise for the session.
chapter: "3"
pages: "p.160-178"
tags: [process, analysis, premise, structure, trend]
codability: proxy
evidence: untested
sources: [ytc, fg]
updated: 2026-12-09
---

# Initial market analysis

**Before trading, build one premise in about a minute: where the levels are, which way the trend runs, who is
stronger, where price should go next, and what would prove that wrong.**

## What the book says

- The theory of chapter 3 is combined into one routine, run when you first open the charts. It later becomes part
  of the procedures manual (p.167). See [trading plan and procedures](trading-plan-and-procedures.md).
- It has six steps (p.167-170). Restated, with the output each one hands to the next:

| Step | What you do | Output |
|---|---|---|
| 1. Structure | Mark support and resistance from higher-timeframe swing highs and lows | The S/R framework: zones above and below price |
| 2. Trend | Mark the important trading-timeframe swings; call the trend up, down or sideways | Trend state plus the key swings, including the trend-change point |
| 3. Strength and weakness | Compare recent swings: speed and acceleration, projection, depth; look for failures to continue; add volume or internals if you have them | Which side is strong, which is weak, and whether that recently changed |
| 4. Future direction | Apply the six principles to the trend state, location and strength read | An expected path and the next zone it heads for |
| 5. Visualise | Decide what price action would confirm the path and what would invalidate it | Confirmation signs and an invalidation level |
| 6. Trade areas | Mark where setups may form along the path | Setup areas (taught in chapter 4) |

- Step 3 draws on [strength and weakness](strength-and-weakness.md); step 4 on
  [six principles of future direction](six-principles-of-future-direction.md); step 6 on
  [setup locations](setup-locations.md) (p.170).
- **Keep it simple.** The routine should take a minute or so. If it feels hard you are trying to predict exactly;
  the aim is only a likely path that ongoing analysis will confirm or change. Getting it wrong is fine because the
  bar-by-bar process corrects itself (p.171, p.178).

### The worked example, in brief (GBP, UK session open, 28 July 2010, p.172-178)

- **Structure** (30-min chart): three supports below price and one resistance above. The resistance was the
  overnight session high. It was not yet a full swing high (only one lower bar to its right), but he kept it
  because a session extreme matters. The next higher resistance was far away on the daily chart, after a two-month
  uptrend (p.172-173).
- **Trend** (3-min): a fresh lower low below the last swing low before the high, then a lower high, then a break
  lower. Downtrend (p.173).
- **Strength**: bullish swings slowing and bearish swings quickening, confirmed on the 1-min chart. But
  projections were small against a deep pullback, so the bearish edge was modest. He notes mixed signals are common
  just before a major session opens (p.174-176).
- **Future direction**: principle 1, continue down to the nearest support (p.176).
- **Visualise**: confirm = strong down swings and weak up swings; any push up at the open rejected fast and below
  the last swing high. Invalidate = sustained strength at the open, above all a break of the last swing high
  (p.177).
- He adds an order-flow check: a push lower would be fed by stops of pre-session longs, while a push higher had no
  stop fuel until the resistance, so an up move should fail fast or be new buying worth reassessing (p.177).
- Step 6 was left for chapter 4 (p.177). The [ongoing analysis](ongoing-market-analysis.md) page continues this
  example.

## Why it works

- The routine forces a view of who is in control and where their stops sit before the session's order flow arrives,
  so the trader reacts to surprises instead of chasing setups that are already obvious (p.177, p.179).
- Writing the invalidation down in advance makes the later bar-by-bar test cheap and honest (p.160, p.177).

## As a rule (for signal builders)

Treat the routine as a function that returns a *premise* object. Field names are ours.

```text
premise = {
  zones_above, zones_below,          # step 1: ranked HTF zones, closed HTF bars only
  trend, trend_change_level,         # step 2: from confirmed pivots on the trading TF
  last_swing_high, last_swing_low,
  strength: {bull, bear, changed},   # step 3: flags from strength-and-weakness
  expected_path, target_zone,        # step 4: six-principles table
  confirm_if, invalidate_level,      # step 5
  setup_areas                        # step 6: see setup-locations
}
```

- **When to run** (**our choice**; the book runs it at the session open, p.172): crypto has no session open. Run it
  at each daily close (00:00 UTC), and again whenever the ongoing loop breaks `invalidate_level` or price reaches
  `target_zone`.
- **Step 1**: zones from the higher timeframe, closed bars only ([S/R zones](support-and-resistance-zones.md)).
  The example shows an unconfirmed recent extreme can still count as a level. A crypto proxy is the prior day's
  high and low (**our choice**).
- **Step 2**: [trend definition](trend-definition.md) on confirmed [swing points](swing-points.md).
- **Step 3**: compute the leg features on the last 3-4 legs. Output per side: strong, weak or no change. Mixed
  readings (like the example's strong momentum but weak projection) give a low-confidence premise, not a forced one.
- **Step 4**: the expected-path table on the six-principles page.
- **Step 5**: `invalidate_level` defaults to the last swing on the opposite side of the expected move (the example
  used the last swing high). `confirm_if` is a list of checks for the ongoing loop: e.g. next pullback slower and
  shallower than the last extension.
- **Step 6**: hand `target_zone`, the zones on the path and the trend-change level to the setup layer
  ([setup environment map](setup-environment-map.md)).
- Log the premise each time it is created, so a backtest can score how often premises held. That gives a gradient
  for tuning the analysis before any trade logic is added (**our choice**).

Lookahead traps:
- On 4h bars, the daily zone set changes only after the 00:00 UTC close; a 04:00 bar must not see that day's high.
- Swings need 2 bars after the pivot to confirm ([swing points](swing-points.md)).
- The book's analyst also used the 1-min chart to confirm step 3. If you add a lower timeframe, align closes.

## Crypto notes

- Mapping of the three timeframes (our inference, see [crypto adaptation](crypto-adaptation.md)): 1d structure,
  4h trading, 1h for fine-tuning; or 1d trading with the 1h path, which is what we used for costs (fg §12.1).
- No session open means no natural moment for the routine and no Asian-range levels. The daily close and funding
  times are the nearest clock (our inference).
- His stop-fuel check (who gets stopped if price pushes each way) has a crypto analogue in liquidation levels and
  funding-crowded sides. Our funding and open-interest study is in fg §14; untested here.
- Our evidence says context at market level (breadth, trend side) matters more than single-coin detail (fg §6,
  §12.5). Our inference: add a market-regime line to step 1 or step 4.

## Pitfalls

- Over-analysing. A minute or so is the target; complexity means you are trying to predict exactly (p.171).
- Skipping step 5. Without a stated invalidation the ongoing loop cannot work (p.160).
- Forcing a strong view from mixed signals. The example's honest answer was a modest bearish edge (p.176).
- Running it once a day and never again. It is only a starting point (p.178).

## Related

- [Ongoing market analysis](ongoing-market-analysis.md): the bar-by-bar loop that tests this premise.
- [Six principles of future direction](six-principles-of-future-direction.md): step 4.
- [Strength and weakness](strength-and-weakness.md): step 3.
- [Market structure](market-structure.md) and [trend definition](trend-definition.md): steps 1 and 2.
- [Setup locations](setup-locations.md): step 6.
- [Trading process](trading-process.md): where this routine sits in the full loop.
