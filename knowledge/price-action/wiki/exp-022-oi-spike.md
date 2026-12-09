---
title: E022 oi_spike on the top-30 coins
type: experiment
summary: Gross edge about zero (+0.002 R) against 0.062 R of 1h costs; retired on the top-30 universe.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'fails: net R —, halves -0.103 / -0.01'
sources:
- exp
updated: '2026-12-09'
id: E022
rule: Open interest surge (24h >= 25% or 12h >= 15%) classified by price change and funding; 1h bars, 2 ATR stop, 2 R target (oi_spike@1.0.0)
hypothesis: A sudden OI build shows new positions that will be forced out
idea_from:
- order-flow-and-urgency
- trapped-traders
stage: research
status: done
verdict: fails
family: oi_spike@1.0.0
trials: 1
registered: '2026-12-07'
metrics:
  n: 1153
  first_half: -0.103
  second_half: -0.01
  gross_r: 0.002
  cost_r: 0.062
run: docs/evaluation/family-gate-2026-12/report.md §14.2
---

# E022 oi_spike on the top-30 coins

**A sudden OI build shows new positions that will be forced out**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A sudden OI build shows new positions that will be forced out
- Idea from: [order-flow-and-urgency](order-flow-and-urgency.md), [trapped-traders](trapped-traders.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §14.2) before the wiki existed. The rule was fixed before that run.

- Rule: Open interest surge (24h >= 25% or 12h >= 15%) classified by price change and funding; 1h bars, 2 ATR stop, 2 R target (oi_spike@1.0.0)
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `oi_spike@1.0.0`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E022 --check <json>`.
- Backtest: `pnpm backtest -- --family oi_spike@1.0.0 --from <date> --to <date>` → `edge.py record E022 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §14.2). Rule fixed before its run there; registered here after the fact.

- 2021-23: −0.103 R (n 626); 2024-26: −0.010 R (n 527).
<!-- results:end -->

## Verdict

**fails.** Gross edge about zero (+0.002 R) against 0.062 R of 1h costs; retired on the top-30 universe.

## What it teaches

1h costs need a gross edge above 0.2 R; designed for low caps, which are outside the data scope.

## Next

## Related

- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
