---
title: E009 Textbook engulfing, daily
type: experiment
summary: Daily engulfing is the one faint candle lead (+0.065 R), CI spans zero and part of it is trend drift.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'inconclusive: net R 0.065, halves — / —'
sources:
- exp
updated: '2026-12-09'
id: E009
rule: Daily engulfing bar; stop 0.1 ATR beyond it; 2 R target or time exit; stop-order (confirm) or market entry
hypothesis: An engulfing bar shows the other side took control within one bar
idea_from:
- candle-classification
stage: research
status: done
verdict: inconclusive
family: none
trials: 2
registered: '2026-12-07'
metrics:
  net_r: 0.065
  ci_lo: -0.011
  ci_hi: 0.144
run: docs/evaluation/family-gate-2026-12/report.md §11.4
---

# E009 Textbook engulfing, daily

**An engulfing bar shows the other side took control within one bar**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: An engulfing bar shows the other side took control within one bar
- Idea from: [candle-classification](candle-classification.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §11.4) before the wiki existed. The rule was fixed before that run.

- Rule: Daily engulfing bar; stop 0.1 ATR beyond it; 2 R target or time exit; stop-order (confirm) or market entry
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 2.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E009 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E009 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §11.4). Rule fixed before its run there; registered here after the fact.

- 1d, confirm entry: net +0.065 R (95% CI −0.011 to +0.144); market entry +0.045 R.
- 4h engulfing (confirm): −0.032 R (CI −0.062 to −0.002).
- About 30% of stop-order entries never filled.
<!-- results:end -->

## Verdict

**inconclusive.** Daily engulfing is the one faint candle lead (+0.065 R), CI spans zero and part of it is trend drift.

## What it teaches

Confirmation by a stop order adds about +0.02 R; the candle itself adds little beyond trend.

## Next

## Related

- [candle-classification](candle-classification.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
