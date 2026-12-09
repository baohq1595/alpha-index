---
title: E020 Funding fade stream
type: experiment
summary: 'No edge: −0.002 R a trade in both halves; the deciles show no steady pattern.'
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'fails: net R —, halves -0.002 / -0.002'
sources:
- exp
updated: '2026-12-09'
id: E020
rule: Each day short the top funding decile and buy the bottom decile of the top-30 coins; hold 3 days
hypothesis: Crowded funding shows the trapped side; fading it should pay
idea_from:
- trapped-traders
- crypto-adaptation
stage: research
status: done
verdict: fails
family: none
trials: 1
registered: '2026-12-07'
metrics:
  first_half: -0.002
  second_half: -0.002
run: docs/evaluation/family-gate-2026-12/report.md §14.1
---

# E020 Funding fade stream

**Crowded funding shows the trapped side; fading it should pay**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Crowded funding shows the trapped side; fading it should pay
- Idea from: [trapped-traders](trapped-traders.md), [crypto-adaptation](crypto-adaptation.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §14.1) before the wiki existed. The rule was fixed before that run.

- Rule: Each day short the top funding decile and buy the bottom decile of the top-30 coins; hold 3 days
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E020 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E020 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §14.1). Rule fixed before its run there; registered here after the fact.

- −0.002 R a trade in 2021-23 and in 2024-26.
<!-- results:end -->

## Verdict

**fails.** No edge: −0.002 R a trade in both halves; the deciles show no steady pattern.

## What it teaches

Funding level alone is not a signal.

## Next

- [E029](exp-029-funding-crowd-break.md) added a price proof (a close beyond the prior 3 days' extreme against the crowd):
  still no price edge; the net came from funding carry.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
