---
title: E026 OI-build trap, level at the build's extreme
type: experiment
summary: 'Round 1 of E025: the trap springs only beyond the build''s extreme, where every position opened in the build is losing.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- open-interest
- trapped-traders
- round-1
codability: proxy
evidence: pending
sources:
- exp
updated: '2026-12-09'
id: E026
rule: 'E025, but the trap springs only on a daily close beyond the build''s extreme (long: above the highest high of the 3 build bars; short: below their lowest low) within 3 days'
hypothesis: In a volatile build the crowd's entries spread over a wide range, so a close back over the build's starting close leaves many of them in profit; only a close beyond the build's extreme puts every new position under water and forces exits
idea_from:
- trapped-traders
- strength-and-weakness
- exp-025-oi-build-trap
stage: research
status: planned
verdict: pending
family: oi_trap
trials: 5
registered: '2026-12-09'
metrics: {}
run: ''
contexts:
- name: side
  col: side
  values:
  - long
  - short
- name: volatility regime (BB width percentile)
  col: bbw_pctile
  cuts:
  - 50
  labels:
  - contraction
  - expansion
---

# E026 OI-build trap, level at the build's extreme

**In a volatile build the crowd's entries spread over a wide range, so a close back over the build's starting close leaves many of them in profit; only a close beyond the build's extreme puts every new position under water and forces exits**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: In a volatile build the crowd's entries spread over a wide range, so a close back over the build's starting close leaves many of them in profit; only a close beyond the build's extreme puts every new position under water and forces exits
- Idea from: [trapped-traders](trapped-traders.md), [strength-and-weakness](strength-and-weakness.md), [exp-025-oi-build-trap](exp-025-oi-build-trap.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 1 of the [E025](exp-025-oi-build-trap.md)
improvement loop.

**Attribution (E025, both halves).** Losses sit in high volatility: shorts in the top BB-width quintile −0.119 / −0.099 R
(t −2.85), both sides in the top ATR-percentile quintile; the context map shows expansion −0.031 / −0.035 R against
contraction +0.029 / +0.030 R. Stops are 8.5% of trades; costs 0.013 R, so neither costs nor exits explain it.

**Root cause (market reason).** In a volatile build the 3 build bars span a wide range, so new positions were opened
over that whole range. A close back over the build's *starting close* still leaves the positions opened at the far end
in profit: they are not trapped and do not have to exit. The book defines "wrong" as beyond the extreme of the entry
bar or pullback ([trapped traders](trapped-traders.md), p.218-223); E025 used a level inside the range.

**The one change.** Level = the build's extreme instead of its starting close:
- long (fading a short build): the highest high of bars b-2 .. b; short (fading a long build): the lowest low of b-2 .. b.
- Everything else as E025: build test (OI +5% over 3 days, close direction over 3 days), reclaim within 3 bars, entry
  next open, 3 ATR(20) stop, exit at the 7th close, one position per coin, same universe, data and period. No new
  number: the window is the build's own 3 bars.

**Judging.** Progress = net R above E025's in both halves (+0.002 / +0.006) and the expansion bucket no longer losing
in both halves. Contexts registered: side and volatility regime (4 buckets) + the rule = 5 trials. Same capped
portfolio replica next to the relaxed result.

## Test

- Stage: research. Family line `oi_trap`. Trials added: 5.
- `ALPHA_MARKET_DB=data/research/market.db EID=E026 LEVEL=extreme $PY docs/evaluation/edge-research/scripts/e025_oi_build_trap.py`
- `edge.py record E026 --check data/evaluation/edge-research/E026.json`; `edge.py context E026 --check ... --features data/evaluation/edge-research/E026_features.parquet`.

## Results

<!-- results:start -->
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [exp-025-oi-build-trap](exp-025-oi-build-trap.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
