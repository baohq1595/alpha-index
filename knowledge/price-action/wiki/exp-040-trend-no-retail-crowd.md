---
title: E040 Trend without retail-crowded breakouts
type: experiment
summary: 'Registered 2026-12-10: When retail is already unusually long into an upside breakout (short into a downside one), the breakout''s buyers are the crowd, not the squeezed side; nobody is left to be forced in, and when it stalls the crowd is trapped and exits through the trail'
chapter: ''
pages: n/a
tags:
- experiment
- trend
- retail
- positioning
- crowding
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-10'
id: E040
rule: 'trend@1.2.0, but no new trade when retail is crowded on the trade''s side: the all-account long/short z (90 d) at the previous close >= +1 for a long breakout, <= -1 for a short'
hypothesis: When retail is already unusually long into an upside breakout (short into a downside one), the breakout's buyers are the crowd, not the squeezed side; nobody is left to be forced in, and when it stalls the crowd is trapped and exits through the trail
idea_from:
- trapped-traders
- exp-033-retail-crowd-break
- exp-002-crowded-gate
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

# E040 Trend without retail-crowded breakouts

**When retail is already unusually long into an upside breakout (short into a downside one), the breakout's buyers are the crowd, not the squeezed side; nobody is left to be forced in, and when it stalls the crowd is trapped and exits through the trail**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When retail is already unusually long into an upside breakout (short into a downside one), the breakout's buyers are the crowd, not the squeezed side; nobody is left to be forced in, and when it stalls the crowd is trapped and exits through the trail
- Idea from: [trapped-traders](trapped-traders.md), [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md), [exp-002-crowded-gate](exp-002-crowded-gate.md), [signal-builder-guide](signal-builder-guide.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-10, before any result was seen. A changed number is a new experiment. Candidate A of the
[signal builder guide](signal-builder-guide.md) turned around: the best measured crowd (retail's long/short ratio,
[E033](exp-033-retail-crowd-break.md)) used as a crowding gate on the family with an edge, the way breadth gates it
([E002](exp-002-crowded-gate.md), [E024](exp-024-washed-out-shorts.md)).

**Why.** [E039](exp-039-trend-no-climax.md) showed that a breakout's urgent buyers are the strong side, and that the
trapped crowd is whoever sold the range. That holds only if the range's sellers are still short. When retail is
already unusually long into an upside breakout, that fuel is spent: the breakout's buyers are the crowd. A paper
family can read this today (`positioning.globalLsZ90dPrev`, as retail_ls@1.1.0 does), so no new data is needed.

- **Base:** trend@1.2.0's stored signals from its runner backtest on the research snapshot
  (`data/research/backtests/trend_1.2.0_2021-03-01_2026-12-04_2026-12-09T135605`): 1,769 signals, 1d.
- **Retail z:** the all-account long/short ratio's z-score against its own last 90 days (`gls_z` in the fg
  `oi_daily` cache, Binance metrics archive, top-30 coins, from about Dec 2021), taken **at the close before the
  signal bar**, as retail_ls@1.1.0 does.
- **Filter:** drop a long when z >= +1, a short when z <= −1 (retail crowded on the trade's side). A signal without a
  z (other coins, earlier dates) is kept.
- **Numbers:** ±1 SD and 90 days are retail_ls's own cuts (fg §14.4, [E033](exp-033-retail-crowd-break.md)), no new
  number. Using them as a gate on trend is **our choice**.
- **Trades:** edgecheck as in [E039](exp-039-trend-no-climax.md): next open, trend's exits (3 ATR(20) stop, 3 ATR(20)
  trail from the best close), one position per coin, costs in, placebo entries.
- **Half split:** the midpoint of the signal times (the same split as E039).
- **Judging (filter check, 1 trial; trend line 22 to 23).** Base = all signals; kept = without the crowded ones;
  dropped = those alone. Progress = dropped net R < 0 in both halves and kept net R > base net R in both halves.
  Fewer than 50 dropped = too few, inconclusive. Capped replica (at most 4 open per side, 6 entries a day) for base
  and kept, DSR at N 23. Reported as description only, not used to decide: the dropped set by side, and the mirror
  (retail crowded against the trade, z on the other side of ±1).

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

- [trapped-traders](trapped-traders.md): where the idea came from.
- [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md): where the idea came from.
- [exp-002-crowded-gate](exp-002-crowded-gate.md): where the idea came from.
- [signal-builder-guide](signal-builder-guide.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
