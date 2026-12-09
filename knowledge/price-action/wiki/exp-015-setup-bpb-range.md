---
title: E015 BPB setup in a range
type: experiment
summary: 'BPB in a range flipped sign: +0.045 R then −0.252 R.'
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'inconclusive: net R —, halves 0.045 / -0.252'
sources:
- exp
updated: '2026-12-09'
id: E015
rule: The book's BPB inside a range, 1d, fills on 1h, T1 from structure, R:R skip rule
hypothesis: A range breakout's pullback holds the broken edge
idea_from:
- setup-bpb
- setup-environment-map
stage: research
status: done
verdict: inconclusive
family: none
trials: 1
registered: '2026-12-07'
metrics:
  n: 590
  first_half: 0.045
  second_half: -0.252
  gross_r: -0.23
run: docs/evaluation/family-gate-2026-12/report.md §12.3
---

# E015 BPB setup in a range

**A range breakout's pullback holds the broken edge**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A range breakout's pullback holds the broken edge
- Idea from: [setup-bpb](setup-bpb.md), [setup-environment-map](setup-environment-map.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §12.3) before the wiki existed. The rule was fixed before that run.

- Rule: The book's BPB inside a range, 1d, fills on 1h, T1 from structure, R:R skip rule
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E015 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E015 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §12.3). Rule fixed before its run there; registered here after the fact.

- 2021-23: +0.045 R (n 301); 2024-26: −0.252 R (n 289).
<!-- results:end -->

## Verdict

**inconclusive.** BPB in a range flipped sign: +0.045 R then −0.252 R.

## What it teaches

Cells picked on 2021-23 did not carry forward: 3 of 6 positive cells turned negative.

## Next

## Related

- [setup-bpb](setup-bpb.md): where the idea came from.
- [setup-environment-map](setup-environment-map.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
