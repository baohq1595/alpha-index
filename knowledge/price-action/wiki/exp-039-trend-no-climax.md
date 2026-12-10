---
title: E039 Trend without climax breakouts
type: experiment
summary: 'Climax breakouts are trend''s best trades, not traps: the dropped signals made +0.248 / +0.236 R (climax longs +0.44 R, n 177), so the filter lowered net R in both halves (kept +0.188 / +0.138 against base +0.224 / +0.199)'
chapter: ''
pages: n/a
tags:
- experiment
- trend
- climax
- strength-and-weakness
codability: codable
evidence: 'fails: net R 0.16178135861337878, halves 0.1879155542807537 / 0.1377213054592876'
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
status: done
verdict: fails
family: trend
trials: 1
registered: '2026-12-10'
metrics:
  n: 605
  net_r: 0.16178135861337878
  gross_r: 0.17400391151991468
  placebo_gross_r: 0.09529438665851155
  edge_vs_placebo: 0.07870952486140313
  cost_r: 0.012222552906535842
  ci_lo: 0.04233785706081747
  ci_hi: 0.2880796912795419
  t: 3.1005020506131435
  first_half: 0.1879155542807537
  second_half: 0.1377213054592876
  split: '2024-01-20'
  period: 2021-03-07 to 2026-12-04
  advance: false
  base_net_r: 0.21086523413043076
  dropped_n: 318
  dropped_net_r: 0.24242401342198347
  capped_n: 236
  capped_net_r: 0.2792
  capped_dsr: 0.643
run: data/evaluation/edge-research/E039.json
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
Research check (`edgecheck`), 2021-03-07 to 2026-12-04, result file `data/evaluation/edge-research/E039.json`.

- Filter check. Without the filter: net +0.211 (halves +0.224 / +0.199). Dropped signals traded alone: n 318, net +0.242 (t 2.50; halves +0.248 / +0.236). The lines below are the kept signals.
- Signals 605; gross R +0.174 vs placebo +0.095: edge before costs +0.079 R.
- Costs 0.012 R; net R +0.162 (t 3.10); 95% CI +0.042 to +0.288.
- Halves (split 2024-01-20): net +0.188 / +0.138; edge vs placebo +0.159 / +0.018.
- Advance to a family backtest: **no** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves; under 50 dropped = too few).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 236, net +0.279 (halves +0.280 / +0.268), annual Sharpe 0.96, DSR 0.643 at N 22. Without limits: annual Sharpe 0.55, DSR 0.265.
<!-- results:end -->

## Verdict

**fails.** Climax breakouts are trend's best trades, not traps: the dropped signals made +0.248 / +0.236 R (climax longs +0.44 R, n 177), so the filter lowered net R in both halves (kept +0.188 / +0.138 against base +0.224 / +0.199)

## What it teaches

- **On daily crypto breakouts the book's climax signs mark strength, not exhaustion.** A 50-day breakout that closed
  at least 2 ATR above (below) EMA 20 on at least twice the usual volume made +0.242 R (+0.248 / +0.236, n 318), more
  than the other breakouts (+0.188 / +0.138). Climax longs made +0.44 R (+0.48 / +0.39, n 177); climax shorts were
  mixed (−0.154 / +0.099, n 141).
- **With portfolio limits the filter also hurts:** trend@1.2.0's signals made +0.346 R (Sharpe 1.11) in the capped
  replica, the filtered set +0.279 R (Sharpe 0.96).
- **This agrees with the book's main rule and not with our reading of its exception.** Acceleration usually means
  strength and continuation (p.131-132); a climax is the exception, and the book says the background decides which
  reading applies (p.133). One bar's distance from EMA 20 and its volume cannot tell them apart: at a 50-day breakout
  the urgent buyers are the strong side, and the trapped crowd is whoever sold the range.
- Pages updated: [strength and weakness](strength-and-weakness.md), [trapped traders](trapped-traders.md),
  [signal builder guide](signal-builder-guide.md) (candidate C).

## Next

- This form is closed: the round made no progress in either half, so no further rounds (the research brief's stop rule).
- The mirror (prefer climax longs when the desk is short of slots) was found in this sample, so it would be a new
  experiment and a new trial. It matters little while the paper desk allows 10 open trades; not proposed now.
- Candidate C's other forms (projection and depth against the last swing) are still untested.

## Related

- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [signal-builder-guide](signal-builder-guide.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
