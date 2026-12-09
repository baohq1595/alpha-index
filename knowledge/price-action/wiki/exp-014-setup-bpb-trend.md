---
title: E014 BPB setup with the trend
type: experiment
summary: BPB with the trend is positive in both halves (+0.018 / +0.058 R) with t below 1; trend@1.0.0 already earns most of it.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'promising: net R —, halves 0.018 / 0.058'
sources:
- exp
updated: '2026-12-09'
id: E014
rule: The book's BPB (breakout pullback) with the trend, 1d, fills on 1h, T1 from structure, R:R skip rule
hypothesis: After a breakout the first pullback traps the faders; trend traders reload
idea_from:
- setup-bpb
- setup-environment-map
stage: research
status: done
verdict: promising
family: none
trials: 1
registered: '2026-12-07'
metrics:
  n: 737
  first_half: 0.018
  second_half: 0.058
  gross_r: 0.085
run: docs/evaluation/family-gate-2026-12/report.md §12.3
---

# E014 BPB setup with the trend

**After a breakout the first pullback traps the faders; trend traders reload**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: After a breakout the first pullback traps the faders; trend traders reload
- Idea from: [setup-bpb](setup-bpb.md), [setup-environment-map](setup-environment-map.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §12.3) before the wiki existed. The rule was fixed before that run.

- Rule: The book's BPB (breakout pullback) with the trend, 1d, fills on 1h, T1 from structure, R:R skip rule
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E014 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E014 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §12.3). Rule fixed before its run there; registered here after the fact.

- 2021-23: +0.018 R (n 371); 2024-26: +0.058 R (n 366); gross 2024-26 +0.085 R; t below 1.
<!-- results:end -->

## Verdict

**promising.** BPB with the trend is positive in both halves (+0.018 / +0.058 R) with t below 1; trend@1.0.0 already earns most of it.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [setup-bpb](setup-bpb.md): where the idea came from.
- [setup-environment-map](setup-environment-map.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
