---
title: E026 OI-build trap, level at the build's extreme
type: experiment
summary: Moving the trap level to the build's extreme (every new position under water) lifted the signal to +0.047 R (t 1.68), halves +0.070 / +0.026, +0.031 R with portfolio limits; shorts and volatility contraction win in both halves; found on the same data.
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- open-interest
- trapped-traders
- round-1
codability: proxy
evidence: 'promising: net R 0.047348584823015884, halves 0.07018349026637685 / 0.025536831965711812'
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
status: done
verdict: promising
family: oi_trap
trials: 5
registered: '2026-12-09'
metrics:
  n: 960
  net_r: 0.047348584823015884
  gross_r: 0.06225504513022881
  placebo_gross_r: 0.001455050724212343
  edge_vs_placebo: 0.06079999440601647
  cost_r: 0.014906460307212923
  ci_lo: -0.014455781390048722
  ci_hi: 0.11900754926828229
  t: 1.682454980493912
  first_half: 0.07018349026637685
  second_half: 0.025536831965711812
  split: '2024-06-07'
  period: 2021-12-10 to 2026-12-04
  advance: true
  capped_n: 789
  capped_net_r: 0.0306
  capped_dsr: 0.19
run: data/evaluation/edge-research/E026.json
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
context_map:
  side=long:
    n: 411
    h1: 0.1086
    h2: -0.0179
    status: mixed
  side=short:
    n: 549
    h1: 0.0409
    h2: 0.0575
    status: wins in both halves
  volatility regime (BB width percentile)=contraction:
    n: 572
    h1: 0.1023
    h2: 0.0609
    status: wins in both halves
  volatility regime (BB width percentile)=expansion:
    n: 356
    h1: 0.0156
    h2: -0.0364
    status: mixed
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
Research check (`edgecheck`), 2021-12-10 to 2026-12-04, result file `data/evaluation/edge-research/E026.json`.

- Signals 960; gross R +0.062 vs placebo +0.001: edge before costs +0.061 R.
- Costs 0.015 R; net R +0.047 (t 1.68); 95% CI -0.014 to +0.119.
- Halves (split 2024-06-07): net +0.070 / +0.026; edge vs placebo +0.092 / +0.033.
- Advance to a family backtest: **yes** (n >= 100, net R > 0 in both halves, edge vs placebo > 0 in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 789, net +0.031 (halves +0.041 / +0.023), annual Sharpe 0.48, DSR 0.190 at N 27. Without limits: annual Sharpe 0.69, DSR 0.356.
<!-- results:end -->

## Context map

<!-- context:start -->
Context map of the research check `data/evaluation/edge-research/E026.json`: every signal traded (no portfolio caps), 960 trades, halves split 2024-06-07. Buckets were fixed at registration; a bucket counts only with n >= 50 and the same sign in both halves. 4 buckets tested, each a trial.

| Context | Bucket | n (h1 / h2) | Net R | Net R h1 / h2 | Gross R | t | Status |
|---|---|---|---|---|---|---|---|
| side | long | 411 (203 / 208) | +0.045 | +0.109 / -0.018 | +0.064 | 0.75 | mixed |
| side | short | 549 (266 / 283) | +0.049 | +0.041 / +0.057 | +0.061 | 2.37 | wins in both halves |
| volatility regime (BB width percentile) | contraction | 572 (291 / 281) | +0.082 | +0.102 / +0.061 | +0.099 | 1.85 | wins in both halves |
| volatility regime (BB width percentile) | expansion | 356 (165 / 191) | -0.012 | +0.016 / -0.036 | -0.000 | -0.49 | mixed |
| volatility regime (BB width percentile) | missing | 32 (13 / 19) | +0.092 | +0.044 / +0.125 | +0.104 | 1.22 | not tested (missing data) |
<!-- context:end -->

## Verdict

**promising.** Moving the trap level to the build's extreme (every new position under water) lifted the signal to +0.047 R (t 1.68), halves +0.070 / +0.026, +0.031 R with portfolio limits; shorts and volatility contraction win in both halves; found on the same data.

## What it teaches

- **"Wrong" means beyond the extreme of their entries, as the book says.** Same signals, only the level moved from the
  build's starting close to the build bars' extreme: net R went from +0.004 to +0.047, gross edge over the placebo from
  +0.017 to +0.061 R, and the expansion bucket stopped losing in both halves (+0.016 / −0.036, mixed). A crowd that is
  only partly under water does not have to exit.
- Registered map (side, volatility regime): shorts win in both halves (+0.041 / +0.057, t 2.37); longs are mixed
  (+0.109 / −0.018); contraction wins (+0.102 / +0.061), expansion mixed.
- Pages updated: [trapped traders](trapped-traders.md), [strength and weakness](strength-and-weakness.md).

## Next

- Round 2: [E027](exp-027-oi-trap-no-washed-shorts.md).

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [exp-025-oi-build-trap](exp-025-oi-build-trap.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
