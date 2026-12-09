---
title: E031 Funding crowd break, no washed-out shorts
type: experiment
summary: No shorts when breadth200 < 0.05 dropped 219 signals that lost -0.083 R in both halves (third signal where E024's rule holds) and lifted the trap to +0.042 R (t 2.72), halves +0.065 / +0.031; +0.056 R, Sharpe 1.04, DSR 0.75 at N 23 with portfolio limits; in-sample.
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- funding
- breadth
- round-2
codability: codable
evidence: 'promising: net R 0.04166518188072243, halves 0.06524687818786014 / 0.031137638886464522'
sources:
- exp
updated: '2026-12-09'
id: E031
rule: E030, but no new SHORT when breadth200 < 0.05 (E024's rule)
hypothesis: When almost every coin is below its EMA 200 the shorts are the crowded, late side; shorting a top-funding coin's breakdown there joins them instead of fading anyone
idea_from:
- trapped-traders
- exp-024-washed-out-shorts
- exp-027-oi-trap-no-washed-shorts
- exp-030-funding-crowd-with-trend
stage: research
status: done
verdict: promising
family: funding_trap
trials: 1
registered: '2026-12-09'
metrics:
  n: 2268
  net_r: 0.04166518188072243
  gross_r: 0.026768664197984713
  placebo_gross_r: 0.003981775564570472
  edge_vs_placebo: 0.022786888633414243
  cost_r: -0.014896517682737719
  ci_lo: 0.005781862142708567
  ci_hi: 0.07911903466375048
  t: 2.7154429677986007
  first_half: 0.06524687818786014
  second_half: 0.031137638886464522
  split: '2024-01-04'
  period: 2021-02-02 to 2026-12-05
  advance: true
  base_net_r: 0.03436254292643476
  dropped_n: 219
  dropped_net_r: -0.08289042204437248
  capped_n: 1270
  capped_net_r: 0.0556
  capped_dsr: 0.753
run: data/evaluation/edge-research/E031.json
---

# E031 Funding crowd break, no washed-out shorts

**When almost every coin is below its EMA 200 the shorts are the crowded, late side; shorting a top-funding coin's breakdown there joins them instead of fading anyone**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When almost every coin is below its EMA 200 the shorts are the crowded, late side; shorting a top-funding coin's breakdown there joins them instead of fading anyone
- Idea from: [trapped-traders](trapped-traders.md), [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md), [exp-027-oi-trap-no-washed-shorts](exp-027-oi-trap-no-washed-shorts.md), [exp-030-funding-crowd-with-trend](exp-030-funding-crowd-with-trend.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 2 of the [E029](exp-029-funding-crowd-break.md)
loop, on top of [E030](exp-030-funding-crowd-with-trend.md).

**Attribution (E030 kept, both halves).** Longs carry the signal (+0.138 / +0.081 R, t 2.79); shorts are flat
(−0.003 / +0.001, n 1,607). Among shorts, the washed-out market loses in both halves (−0.059 / −0.082 R, n 181), and the
bottom breadth quintile (< 0.1) too (−0.042 / −0.044, t −2.2).

**Root cause (market reason).** As in [E024](exp-024-washed-out-shorts.md) and [E027](exp-027-oi-trap-no-washed-shorts.md):
in a washed-out market the shorts are the crowded, late side, so a new short joins the trapped crowd. Even a coin
with top-decile funding is not the crowded side when the whole market has already sold off.

**The one change.** No new short when breadth200 < 0.05 (E024's rule and cut). Everything else as E030.

**Judging (filter check, 1 trial).** Base = E030's kept signals; kept = without washed-out shorts; dropped = those alone.
Progress = dropped net R < 0 in both halves and kept > base in both halves. Capped replica next to it.

## Test

- Stage: research. Family line `funding_trap`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e029_rounds.py E031`, then
  `edge.py record E031 --check data/evaluation/edge-research/E031.json`.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2021-02-02 to 2026-12-05, result file `data/evaluation/edge-research/E031.json`.

- Filter check. Without the filter: net +0.034 (halves +0.047 / +0.028). Dropped signals traded alone: n 219, net -0.083 (t -3.00; halves -0.083 / -0.083). The lines below are the kept signals.
- Signals 2268; gross R +0.027 vs placebo +0.004: edge before costs +0.023 R.
- Costs -0.015 R; net R +0.042 (t 2.72); 95% CI +0.006 to +0.079.
- Halves (split 2024-01-04): net +0.065 / +0.031; edge vs placebo +0.048 / +0.012.
- Advance to a family backtest: **yes** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 1270, net +0.056 (halves +0.045 / +0.059), annual Sharpe 1.04, DSR 0.753 at N 23. Without limits: annual Sharpe 0.86, DSR 0.555.
<!-- results:end -->

## Verdict

**promising.** No shorts when breadth200 < 0.05 dropped 219 signals that lost -0.083 R in both halves (third signal where E024's rule holds) and lifted the trap to +0.042 R (t 2.72), halves +0.065 / +0.031; +0.056 R, Sharpe 1.04, DSR 0.75 at N 23 with portfolio limits; in-sample.

## What it teaches

- **E024's washed-out rule holds on a third signal.** Shorts opened when breadth200 < 0.05 lost −0.083 R in both halves
  (t −3.0, n 219) on the funding trap, after trend breakouts (E024) and OI-build traps (E027).
- Best version of the funding trap: +0.042 R (t 2.72), halves +0.065 / +0.031; with portfolio limits +0.056 R, halves
  +0.045 / +0.059, Sharpe 1.04, DSR 0.75 at N 23. Longs carry it (+0.138 / +0.081 R, about 0.05 R of it funding
  collected); shorts are flat (+0.013 / +0.005).
- Pages updated: [trapped traders](trapped-traders.md), [E024](exp-024-washed-out-shorts.md),
  [crypto backtest evidence](crypto-backtest-evidence.md).

## Next

- Round 3: [E032](exp-032-funding-crowd-premium.md) (not adopted).
- Not a family yet: it needs the cross-sectional 3-day funding percentile and the daily swing trend as analysis-worker
  features, then a runner backtest under the real risk engine and a check of its correlation with trend@1.1.0.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md): where the idea came from.
- [exp-027-oi-trap-no-washed-shorts](exp-027-oi-trap-no-washed-shorts.md): where the idea came from.
- [exp-030-funding-crowd-with-trend](exp-030-funding-crowd-with-trend.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
