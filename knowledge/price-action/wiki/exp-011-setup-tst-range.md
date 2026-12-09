---
title: E011 TST setup in a range
type: experiment
summary: TST in a range loses before costs in both halves.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'fails: net R —, halves -0.117 / -0.08'
sources:
- exp
updated: '2026-12-09'
id: E011
rule: The book's TST (test of support/resistance) at a range edge, 1d, fills on 1h, T1 from structure, skip if reward to T1 < 1 R
hypothesis: Range edges hold because buyers/sellers defend them
idea_from:
- setup-tst
- setup-environment-map
stage: research
status: done
verdict: fails
family: none
trials: 1
registered: '2026-12-07'
metrics:
  n: 2240
  first_half: -0.117
  second_half: -0.08
  gross_r: -0.046
run: docs/evaluation/family-gate-2026-12/report.md §12.3
---

# E011 TST setup in a range

**Range edges hold because buyers/sellers defend them**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Range edges hold because buyers/sellers defend them
- Idea from: [setup-tst](setup-tst.md), [setup-environment-map](setup-environment-map.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §12.3) before the wiki existed. The rule was fixed before that run.

- Rule: The book's TST (test of support/resistance) at a range edge, 1d, fills on 1h, T1 from structure, skip if reward to T1 < 1 R
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E011 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E011 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §12.3). Rule fixed before its run there; registered here after the fact.

- 2021-23: −0.117 R (n 795); 2024-26: −0.080 R (n 1,445); gross 2024-26 −0.046 R.
<!-- results:end -->

## Verdict

**fails.** TST in a range loses before costs in both halves.

## What it teaches

Range edges on daily alts break as often as they hold.

## Next

## Related

- [setup-tst](setup-tst.md): where the idea came from.
- [setup-environment-map](setup-environment-map.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
