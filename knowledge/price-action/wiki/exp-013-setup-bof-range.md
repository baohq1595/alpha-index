---
title: E013 BOF setup in a range
type: experiment
summary: 'BOF in a range is positive in both halves (+0.020 R each) but t is below 1: the best of the book''s setups, not proven.'
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'promising: net R —, halves 0.02 / 0.02'
sources:
- exp
updated: '2026-12-09'
id: E013
rule: The book's BOF at a range edge, 1d, fills on 1h, T1 from structure, R:R skip rule
hypothesis: Breakout traders at a range edge are trapped when price returns inside
idea_from:
- setup-bof
- trapped-traders
- setup-environment-map
stage: research
status: done
verdict: promising
family: none
trials: 1
registered: '2026-12-07'
metrics:
  n: 1264
  first_half: 0.02
  second_half: 0.02
  gross_r: 0.053
run: docs/evaluation/family-gate-2026-12/report.md §12.3
---

# E013 BOF setup in a range

**Breakout traders at a range edge are trapped when price returns inside**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Breakout traders at a range edge are trapped when price returns inside
- Idea from: [setup-bof](setup-bof.md), [trapped-traders](trapped-traders.md), [setup-environment-map](setup-environment-map.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §12.3) before the wiki existed. The rule was fixed before that run.

- Rule: The book's BOF at a range edge, 1d, fills on 1h, T1 from structure, R:R skip rule
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E013 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E013 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §12.3). Rule fixed before its run there; registered here after the fact.

- 2021-23: +0.020 R (n 436); 2024-26: +0.020 R (n 828); gross 2024-26 +0.053 R; t below 1.
<!-- results:end -->

## Verdict

**promising.** BOF in a range is positive in both halves (+0.020 R each) but t is below 1: the best of the book's setups, not proven.

## What it teaches

Fading failed breaks is where the book's setups come closest to an edge.

## Next

## Related

- [setup-bof](setup-bof.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [setup-environment-map](setup-environment-map.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
