---
title: E039 Trend without climax breakouts
type: experiment
summary: 'Registered 2026-12-10: A breakout that closes as a climax is the last emotional chase: the late entrants who bought (sold) it are trapped once no one is left to follow, and their exits pull price back through the trail'
chapter: ''
pages: n/a
tags:
- experiment
- trend
- climax
- strength-and-weakness
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-10'
id: E039
rule: 'trend@1.2.0, but no new trade when the signal bar is a climax: close at least 2 ATR(14) beyond EMA 20 in the trade''s direction (worker ema20DistAtr) and volume at least 2x its 20-day average (worker volXAvg)'
hypothesis: 'A breakout that closes as a climax is the last emotional chase: the late entrants who bought (sold) it are trapped once no one is left to follow, and their exits pull price back through the trail'
idea_from:
- strength-and-weakness
- trapped-traders
- signal-builder-guide
stage: research
status: planned
verdict: pending
family: trend
trials: 1
registered: '2026-12-10'
metrics: {}
run: ''
---

# E039 Trend without climax breakouts

**A breakout that closes as a climax is the last emotional chase: the late entrants who bought (sold) it are trapped once no one is left to follow, and their exits pull price back through the trail**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A breakout that closes as a climax is the last emotional chase: the late entrants who bought (sold) it are trapped once no one is left to follow, and their exits pull price back through the trail
- Idea from: [strength-and-weakness](strength-and-weakness.md), [trapped-traders](trapped-traders.md), [signal-builder-guide](signal-builder-guide.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-10, before any result was seen. A changed number is a new experiment. Candidate C of the
[signal builder guide](signal-builder-guide.md) (strength and weakness as a filter on trend), in its climax form.

**Why this form.** Trend's attribution (E038's runner trades, both halves) shows no losing bucket on its current
features, so this test comes from the wiki, not from a found leak. The book says acceleration is usually strength, with
one exception: a climax, an extreme emotional chase that runs until no one is left to buy (sell), then turns into a
level or a reversal (p.132-133, p.139-140). A 50-day breakout bar that is also a climax is the case where trend's entry
buys from the last chasers.

- **Base:** trend@1.2.0's stored signals from its runner backtest on the research snapshot
  (`data/research/backtests/trend_1.2.0_2021-03-01_2026-12-04_2026-12-09T135605`, table `signals`): 1,769 signals
  (841 long, 928 short), 153 perp_core coins, 1d, 2021-03 to 2026-12.
- **Climax flag**, read from the worker's 1d frame of the signal bar (analysis@1.0.0, `ta_frames`):
  - long: `ema20DistAtr >= 2` (close at least 2 ATR(14) above EMA 20) and `volXAvg >= 2` (volume at least twice its
    20-day average, the bar included);
  - short: `ema20DistAtr <= -2` and `volXAvg >= 2`;
  - a missing value means no flag (the signal is kept).
- **Numbers:** both 2s are the wiki's suggested sizes on [strength and weakness](strength-and-weakness.md) ("As a
  rule"), **our choice**: the book names the signs of a climax (price far from an average, volume far above recent
  levels), not their sizes (p.132, p.139). ATR(14) as the yardstick is the worker's definition (**our choice**,
  inherited). The book's other signs (widening ranges over several bars, acceleration inside the leg) are left out,
  **our choice**: one bar's range overlaps the distance from EMA 20, and a family must read only stored worker keys.
- **Trades:** edgecheck, as in [E024](exp-024-washed-out-shorts.md): entry at the next open, the family's exits
  (3 ATR(20) stop, 3 ATR(20) trail from the best close, no target), one position per coin, costs in, placebo entries.
- **Half split:** the midpoint of the signal times.
- **Judging (filter check, 1 trial; trend line 21 to 22).** Base = all signals; kept = without climax bars; dropped =
  the climax signals alone. Progress = dropped net R < 0 in both halves and kept net R > base net R in both halves
  (E024's rule). Fewer than 50 dropped signals = too few, inconclusive. The capped replica (at most 4 open per side,
  6 entries a day) is reported next to the relaxed numbers, DSR at N 22. Dropped signals by side are reported only as
  description; a one-side version would be a new experiment and a new trial.

## Results

<!-- results:start -->
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [signal-builder-guide](signal-builder-guide.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
