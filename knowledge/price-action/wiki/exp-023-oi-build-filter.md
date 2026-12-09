---
title: E023 OI build filter on trend breakouts
type: experiment
summary: OI-build breakouts are the weakest (−0.145 / +0.071 R) against OI-flat ones (+0.333 / +0.329 R), but the samples are small and the build bucket flips sign.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'inconclusive: net R —, halves -0.145 / 0.071'
sources:
- exp
updated: '2026-12-09'
id: E023
rule: trend@1.0.0, but skip signals where open interest rose more than 5% over 3 days
hypothesis: A breakout fuelled by new leveraged positions is crowded and fails
idea_from:
- strength-and-weakness
- crypto-adaptation
stage: research
status: done
verdict: inconclusive
family: trend
trials: 1
registered: '2026-12-07'
metrics:
  first_half: -0.145
  second_half: 0.071
run: docs/evaluation/family-gate-2026-12/report.md §14.3
---

# E023 OI build filter on trend breakouts

**A breakout fuelled by new leveraged positions is crowded and fails**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A breakout fuelled by new leveraged positions is crowded and fails
- Idea from: [strength-and-weakness](strength-and-weakness.md), [crypto-adaptation](crypto-adaptation.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §14.3) before the wiki existed. The rule was fixed before that run.

- Rule: trend@1.0.0, but skip signals where open interest rose more than 5% over 3 days
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `trend`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E023 --check <json>`.
- Backtest: `pnpm backtest -- --family trend --from <date> --to <date>` → `edge.py record E023 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §14.3). Rule fixed before its run there; registered here after the fact.

- OI up > 5% over 3 days: −0.145 / +0.071 R (n 69 / 135).
- OI flat: +0.333 / +0.329 R (n 46 / 94).
<!-- results:end -->

## Verdict

**inconclusive.** OI-build breakouts are the weakest (−0.145 / +0.071 R) against OI-flat ones (+0.333 / +0.329 R), but the samples are small and the build bucket flips sign.

## What it teaches

Same crowding story as funding and breadth. Shadow-logged on trend@1.1.0.

## Next

## Related

- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
