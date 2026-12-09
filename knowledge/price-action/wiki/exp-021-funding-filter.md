---
title: E021 Funding top-third filter on trend
type: experiment
summary: Top-third-funding signals earn about zero in both halves; filtering them lifts the K 4 portfolio, but the filter was found on the same data.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'promising: net R —, halves 0.197 / 0.211'
sources:
- exp
updated: '2026-12-09'
id: E021
rule: trend + crowded gate, but skip signals whose coin's 3-day funding is in the market's top third
hypothesis: A breakout into crowded funding has its buyers already in; nobody is left to chase
idea_from:
- strength-and-weakness
- crypto-adaptation
stage: research
status: done
verdict: promising
family: trend
trials: 1
registered: '2026-12-07'
metrics:
  first_half: 0.197
  second_half: 0.211
  sharpe_annual: 1.05
  dsr: 0.75
run: docs/evaluation/family-gate-2026-12/report.md §14.1
---

# E021 Funding top-third filter on trend

**A breakout into crowded funding has its buyers already in; nobody is left to chase**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A breakout into crowded funding has its buyers already in; nobody is left to chase
- Idea from: [strength-and-weakness](strength-and-weakness.md), [crypto-adaptation](crypto-adaptation.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §14.1) before the wiki existed. The rule was fixed before that run.

- Rule: trend + crowded gate, but skip signals whose coin's 3-day funding is in the market's top third
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `trend`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E021 --check <json>`.
- Backtest: `pnpm backtest -- --family trend --from <date> --to <date>` → `edge.py record E021 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §14.1). Rule fixed before its run there; registered here after the fact.

- Top-third funding at signal: +0.018 / +0.082 R (n 108 / 90). Other signals: +0.197 / +0.211 R (n 312 / 302).
- Portfolio K 4: Sharpe 0.86 → 1.05, DSR 0.61 → 0.75 at N 19.
<!-- results:end -->

## Verdict

**promising.** Top-third-funding signals earn about zero in both halves; filtering them lifts the K 4 portfolio, but the filter was found on the same data.

## What it teaches

Crowding shows up in funding as well as breadth. Now a shadow field on trend@1.1.0.

## Next

## Related

- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
