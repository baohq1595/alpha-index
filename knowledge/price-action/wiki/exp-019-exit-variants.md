---
title: E019 Exit variants on trend
type: experiment
summary: No exit variant moved trend's Sharpe by more than +0.05; exits are not the lever.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'fails: net R —, halves — / —'
sources:
- exp
updated: '2026-12-09'
id: E019
rule: Twelve stop, trail, target, break-even and time-stop variants on trend@1.0.0
hypothesis: Better trade management (the book's targets and trailing) raises R
idea_from:
- trade-management
- targets
- stop-placement
stage: research
status: done
verdict: fails
family: trend
trials: 12
registered: '2026-12-05'
metrics: {}
run: docs/evaluation/family-gate-2026-12/report.md §1, §7
---

# E019 Exit variants on trend

**Better trade management (the book's targets and trailing) raises R**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Better trade management (the book's targets and trailing) raises R
- Idea from: [trade-management](trade-management.md), [targets](targets.md), [stop-placement](stop-placement.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §1, §7) before the wiki existed. The rule was fixed before that run.

- Rule: Twelve stop, trail, target, break-even and time-stop variants on trend@1.0.0
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `trend`. Trials added: 12.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E019 --check <json>`.
- Backtest: `pnpm backtest -- --family trend --from <date> --to <date>` → `edge.py record E019 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §1, §7). Rule fixed before its run there; registered here after the fact.

- Best of twelve variants: Sharpe +0.05 over the 3 ATR stop and trail.
<!-- results:end -->

## Verdict

**fails.** No exit variant moved trend's Sharpe by more than +0.05; exits are not the lever.

## What it teaches

Spend trials on entry context, not exits.

## Next

## Related

- [trade-management](trade-management.md): where the idea came from.
- [targets](targets.md): where the idea came from.
- [stop-placement](stop-placement.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
