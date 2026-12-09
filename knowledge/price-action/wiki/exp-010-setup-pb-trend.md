---
title: E010 PB setup with the trend
type: experiment
summary: PB loses before costs in both halves; 58% of trades hit the full stop because the stop under a daily alt pullback is too tight.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'fails: net R —, halves -0.174 / -0.105'
sources:
- exp
updated: '2026-12-09'
id: E010
rule: The book's PB (pullback to the trend's last swing area) in an uptrend/downtrend, 1d, fills on 1h, T1 from structure, skip if reward to T1 < 1 R
hypothesis: Traders who missed the trend enter on the pullback; the counter-trend traders are trapped
idea_from:
- setup-pb
- setup-environment-map
stage: research
status: done
verdict: fails
family: none
trials: 1
registered: '2026-12-07'
metrics:
  n: 3016
  first_half: -0.174
  second_half: -0.105
  gross_r: -0.08
run: docs/evaluation/family-gate-2026-12/report.md §12.3
---

# E010 PB setup with the trend

**Traders who missed the trend enter on the pullback; the counter-trend traders are trapped**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Traders who missed the trend enter on the pullback; the counter-trend traders are trapped
- Idea from: [setup-pb](setup-pb.md), [setup-environment-map](setup-environment-map.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §12.3) before the wiki existed. The rule was fixed before that run.

- Rule: The book's PB (pullback to the trend's last swing area) in an uptrend/downtrend, 1d, fills on 1h, T1 from structure, skip if reward to T1 < 1 R
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E010 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E010 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §12.3). Rule fixed before its run there; registered here after the fact.

- 2021-23: −0.174 R (n 1,028); 2024-26: −0.105 R (n 1,988); gross 2024-26 −0.080 R.
<!-- results:end -->

## Verdict

**fails.** PB loses before costs in both halves; 58% of trades hit the full stop because the stop under a daily alt pullback is too tight.

## What it teaches

Book-width stops do not fit daily alt volatility.

## Next

## Related

- [setup-pb](setup-pb.md): where the idea came from.
- [setup-environment-map](setup-environment-map.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
