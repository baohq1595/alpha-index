---
title: E040 Trend without retail-crowded breakouts
type: experiment
summary: 'Too few to judge: retail was crowded on the trade''s side for only 36 trend trades (under the pre-registered 50), which lost in the first half and won in the second (-0.539 / +0.112), and the kept set did not beat the base in the second half (+0.187 against +0.199)'
chapter: ''
pages: n/a
tags:
- experiment
- trend
- retail
- positioning
- crowding
codability: codable
evidence: 'inconclusive: net R 0.20606985585612647, halves 0.2259922306712652 / 0.1867988938414827'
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
status: done
verdict: inconclusive
family: trend
trials: 1
registered: '2026-12-10'
metrics:
  n: 722
  net_r: 0.20606985585612647
  gross_r: 0.21243837442361063
  placebo_gross_r: 0.08802509700033004
  edge_vs_placebo: 0.1244132774232806
  cost_r: 0.006368518567484184
  ci_lo: 0.0806129785390545
  ci_hi: 0.3396533101927298
  t: 3.6947528710501083
  first_half: 0.2259922306712652
  second_half: 0.1867988938414827
  split: '2024-01-20'
  period: 2021-03-07 to 2026-12-04
  advance: false
  base_net_r: 0.21086523413043076
  dropped_n: 36
  dropped_net_r: 0.03993958185773034
  capped_n: 262
  capped_net_r: 0.3593
  capped_dsr: 0.82
run: data/evaluation/edge-research/E040.json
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
Research check (`edgecheck`), 2021-03-07 to 2026-12-04, result file `data/evaluation/edge-research/E040.json`.

- Filter check. Without the filter: net +0.211 (halves +0.224 / +0.199). Dropped signals traded alone: n 36, net +0.040 (t 0.21; halves -0.539 / +0.112). The lines below are the kept signals.
- Signals 722; gross R +0.212 vs placebo +0.088: edge before costs +0.124 R.
- Costs 0.006 R; net R +0.206 (t 3.69); 95% CI +0.081 to +0.340.
- Halves (split 2024-01-20): net +0.226 / +0.187; edge vs placebo +0.197 / +0.064.
- Advance to a family backtest: **no** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves; under 50 dropped = too few).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 262, net +0.359 (halves +0.331 / +0.380), annual Sharpe 1.13, DSR 0.820 at N 23. Without limits: annual Sharpe 0.67, DSR 0.360.
<!-- results:end -->

## Verdict

**inconclusive.** Too few to judge: retail was crowded on the trade's side for only 36 trend trades (under the pre-registered 50), which lost in the first half and won in the second (-0.539 / +0.112), and the kept set did not beat the base in the second half (+0.187 against +0.199)

## What it teaches

- **Retail is almost never crowded into trend's breakouts; it usually fades them.** Of the 726 trend@1.2.0 signals
  with a known retail z, 59 (8%) had retail crowded on the trade's side and 335 (46%) had it crowded against. The
  gate had too little to remove: 36 trades, −0.539 / +0.112 R.
- **Description only, not a test:** breakouts with retail crowded against them made +0.250 R (+0.313 / +0.209,
  n 166), against +0.211 R for all signals. That fits [E039](exp-039-trend-no-climax.md): at a breakout the trapped
  side is whoever sold the range, and on the top-30 coins that is usually retail.
- With portfolio limits the gate changed little: +0.359 R (Sharpe 1.13) against +0.346 R (Sharpe 1.11) for all
  signals.
- Pages updated: [trapped traders](trapped-traders.md), [E033](exp-033-retail-crowd-break.md),
  [E002](exp-002-crowded-gate.md), [signal builder guide](signal-builder-guide.md).

## Next

- Closed: too few crowded breakouts to ever pass a drop test on this universe; no further rounds.
- Not proposed: a "retail against" priority for trend. It was seen in this sample, so it would be a new trial, and
  the paper desk's 10-trade limit rarely forces a choice.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md): where the idea came from.
- [exp-002-crowded-gate](exp-002-crowded-gate.md): where the idea came from.
- [signal-builder-guide](signal-builder-guide.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
