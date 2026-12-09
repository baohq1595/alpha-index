---
title: E034 Retail crowd break, no shorts in high volatility
type: experiment
summary: 'Dropping shorts on high-volatility coins failed its drop test: the dropped shorts made -0.024 / +0.000 R; the kept set rose per trade but the capped Sharpe did not (1.55 vs 1.57); not adopted.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- retail
- volatility
- round-1
codability: codable
evidence: 'inconclusive: net R 0.09966410219792657, halves 0.12495629782460718 / 0.07824400166718729'
sources:
- exp
updated: '2026-12-09'
id: E034
rule: E033, but no short when the coin's worker atrPctile180 >= 50
hypothesis: When a coin's volatility is already in the top half of its 180 days, the long crowd's forced selling has mostly happened in that expansion; a 3-day breakdown then comes late and meets short covering, so shorts need a quiet coin
idea_from:
- trapped-traders
- order-flow-and-urgency
- exp-025-oi-build-trap
- exp-033-retail-crowd-break
stage: research
status: done
verdict: inconclusive
family: retail_ls
trials: 1
registered: '2026-12-09'
metrics:
  n: 1134
  net_r: 0.09966410219792657
  gross_r: 0.11611945960994198
  placebo_gross_r: 0.016035914078162405
  edge_vs_placebo: 0.10008354553177957
  cost_r: 0.016455357412015408
  ci_lo: 0.035442846769848727
  ci_hi: 0.1666344097783789
  t: 3.726492997474789
  first_half: 0.12495629782460718
  second_half: 0.07824400166718729
  split: '2024-08-12'
  period: 2022-04-21 to 2026-12-04
  advance: false
  base_net_r: 0.07730233852760673
  dropped_n: 331
  dropped_net_r: -0.009875599025406996
  capped_n: 737
  capped_net_r: 0.1172
  capped_dsr: 0.948
run: data/evaluation/edge-research/E034.json
---

# E034 Retail crowd break, no shorts in high volatility

**When a coin's volatility is already in the top half of its 180 days, the long crowd's forced selling has mostly happened in that expansion; a 3-day breakdown then comes late and meets short covering, so shorts need a quiet coin**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When a coin's volatility is already in the top half of its 180 days, the long crowd's forced selling has mostly happened in that expansion; a 3-day breakdown then comes late and meets short covering, so shorts need a quiet coin
- Idea from: [trapped-traders](trapped-traders.md), [order-flow-and-urgency](order-flow-and-urgency.md), [exp-025-oi-build-trap](exp-025-oi-build-trap.md), [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 1 of the [E033](exp-033-retail-crowd-break.md)
loop.

**Attribution (E033, both halves).** Both sides win (longs +0.155 / +0.073 R, shorts +0.044 / +0.047). Shorts split on
the coin's volatility at the registered cut: atrPctile180 below 50 +0.093 / +0.081 R (n 379); 50 and above −0.030 /
−0.002 (n 314); the top fifth −0.119 / −0.115 (t −3.2). Longs do the opposite (high ATR +0.198 / +0.169). Washed-out
shorts are mixed (+0.038 / −0.308), so E024's rule is not the cause here.

**Root cause (market reason).** A coin's ATR is high because it has just had its move: for a breakdown, the leveraged long
crowd has mostly been flushed in that expansion already. A 3-day low broken then is late, the forced selling is spent, and
the short meets short covering in a coin that can bounce hard. In a quiet coin the retail longs are still all on board,
so the break starts their exits ([order flow and urgency](order-flow-and-urgency.md); E025: traps from contraction won).
Squeezes of trapped shorts need volatility, which is why longs do not share it.

**The one change.** No short when the worker's atrPctile180 >= 50 (the map's registered cut; no new number). Longs and
everything else as E033.

**Judging (filter check, 1 trial).** Base = E033's signals; kept = without the high-volatility shorts; dropped = those
alone. Progress = dropped net R < 0 in both halves and kept > base in both halves. Capped replica next to it.

## Test

- Stage: research. Family line `retail_ls`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e033_rounds.py E034`, then
  `edge.py record E034 --check data/evaluation/edge-research/E034.json`.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2022-04-21 to 2026-12-04, result file `data/evaluation/edge-research/E034.json`.

- Filter check. Without the filter: net +0.077 (halves +0.098 / +0.061). Dropped signals traded alone: n 331, net -0.010 (t -0.39; halves -0.024 / +0.000). The lines below are the kept signals.
- Signals 1134; gross R +0.116 vs placebo +0.016: edge before costs +0.100 R.
- Costs 0.016 R; net R +0.100 (t 3.73); 95% CI +0.035 to +0.167.
- Halves (split 2024-08-12): net +0.125 / +0.078; edge vs placebo +0.129 / +0.076.
- Advance to a family backtest: **no** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 737, net +0.117 (halves +0.154 / +0.081), annual Sharpe 1.55, DSR 0.948 at N 27. Without limits: annual Sharpe 1.31, DSR 0.829.
<!-- results:end -->

## Verdict

**inconclusive.** Dropping shorts on high-volatility coins failed its drop test: the dropped shorts made -0.024 / +0.000 R; the kept set rose per trade but the capped Sharpe did not (1.55 vs 1.57); not adopted.

## What it teaches

- **Shorts on high-volatility coins were flat, not losing.** Traded alone they made −0.024 / +0.000 R, so dropping them
  raised the per-trade number (+0.125 / +0.078) without adding money: the capped Sharpe stayed at 1.55 against 1.57.
  The top fifth of ATR did lose (−0.119 / −0.115), but cutting there would be a fitted number.
- Pages updated: [order flow and urgency](order-flow-and-urgency.md).

## Next

- Not adopted. The E033 loop stops here.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [exp-025-oi-build-trap](exp-025-oi-build-trap.md): where the idea came from.
- [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
