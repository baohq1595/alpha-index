---
title: E012 BOF setup with the trend
type: experiment
summary: BOF with the trend lost in both halves.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'fails: net R —, halves -0.191 / -0.016'
sources:
- exp
updated: '2026-12-09'
id: E012
rule: The book's BOF (breakout failure) traded in the trend direction, 1d, fills on 1h, T1 from structure, R:R skip rule
hypothesis: Breakout traders against the trend get trapped when the break fails
idea_from:
- setup-bof
- setup-environment-map
stage: research
status: done
verdict: fails
family: none
trials: 1
registered: '2026-12-07'
metrics:
  n: 587
  first_half: -0.191
  second_half: -0.016
  gross_r: 0.007
run: docs/evaluation/family-gate-2026-12/report.md §12.3
---

# E012 BOF setup with the trend

**Breakout traders against the trend get trapped when the break fails**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Breakout traders against the trend get trapped when the break fails
- Idea from: [setup-bof](setup-bof.md), [setup-environment-map](setup-environment-map.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §12.3) before the wiki existed. The rule was fixed before that run.

- Rule: The book's BOF (breakout failure) traded in the trend direction, 1d, fills on 1h, T1 from structure, R:R skip rule
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E012 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E012 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §12.3). Rule fixed before its run there; registered here after the fact.

- 2021-23: −0.191 R (n 192); 2024-26: −0.016 R (n 395); gross 2024-26 +0.007 R.
<!-- results:end -->

## Verdict

**fails.** BOF with the trend lost in both halves.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [setup-bof](setup-bof.md): where the idea came from.
- [setup-environment-map](setup-environment-map.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
