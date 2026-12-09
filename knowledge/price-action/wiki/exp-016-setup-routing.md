---
title: E016 Route the setups by market situation
type: experiment
summary: 'Routing made the portfolio worse: the setups lose alone and take slots trend trades would have used.'
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'fails: net R —, halves -0.118 / -0.055'
sources:
- exp
updated: '2026-12-09'
id: E016
rule: Trade each of PB/TST/BOF/BPB only in the situation the book assigns it, one position per coin, alone or next to trend, K 4
hypothesis: Different situations need different strategies; routing each setup to its own situation should add up to an edge
idea_from:
- setup-environment-map
- effective-vs-ineffective-strategies
stage: research
status: done
verdict: fails
family: none
trials: 2
registered: '2026-12-07'
metrics:
  first_half: -0.118
  second_half: -0.055
  sharpe_annual: -0.41
run: docs/evaluation/family-gate-2026-12/report.md §12.4
---

# E016 Route the setups by market situation

**Different situations need different strategies; routing each setup to its own situation should add up to an edge**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Different situations need different strategies; routing each setup to its own situation should add up to an edge
- Idea from: [setup-environment-map](setup-environment-map.md), [effective-vs-ineffective-strategies](effective-vs-ineffective-strategies.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §12.4) before the wiki existed. The rule was fixed before that run.

- Rule: Trade each of PB/TST/BOF/BPB only in the situation the book assigns it, one position per coin, alone or next to trend, K 4
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 2.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E016 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E016 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §12.4). Rule fixed before its run there; registered here after the fact.

- Book routing, all setups, no cap: −0.118 / −0.055 R a trade, annual Sharpe −0.41.
- Book routing + trend, crowded gate, K 4: −0.055 / +0.036 R, Sharpe −0.07, against trend + crowded gate alone at +0.176 / +0.335, Sharpe 0.86.
<!-- results:end -->

## Verdict

**fails.** Routing made the portfolio worse: the setups lose alone and take slots trend trades would have used.

## What it teaches

Adding weak strategies dilutes a strong one under a position cap.

## Next

## Related

- [setup-environment-map](setup-environment-map.md): where the idea came from.
- [effective-vs-ineffective-strategies](effective-vs-ineffective-strategies.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
