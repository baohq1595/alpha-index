---
title: E027 OI-build trap, no shorts in a washed-out market
type: experiment
summary: Dropping shorts when breadth200 < 0.05 removed 52 trades that lost -0.111 / -0.254 R and lifted the trap to +0.058 R (t 1.98), halves +0.084 / +0.034, +0.042 R and DSR 0.31 with portfolio limits; E024's washed-out rule holds on a second signal, in-sample.
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- open-interest
- breadth
- round-2
codability: codable
evidence: 'promising: net R 0.057949960413522204, halves 0.08372171558851445 / 0.03412324336494448'
sources:
- exp
updated: '2026-12-09'
id: E027
rule: E026, but no new SHORT when fewer than 5% of perp_core members close above their EMA 200 (breadth200 < 0.05, E024's rule)
hypothesis: When almost every coin is already below its EMA 200 the shorts are the crowded, late side; shorting a failed long build there joins the trapped crowd instead of fading it
idea_from:
- trapped-traders
- exp-024-washed-out-shorts
- exp-026-oi-trap-build-extreme
stage: research
status: done
verdict: promising
family: oi_trap
trials: 1
registered: '2026-12-09'
metrics:
  n: 918
  net_r: 0.057949960413522204
  gross_r: 0.07299201300998971
  placebo_gross_r: 0.010094351239830893
  edge_vs_placebo: 0.06289766177015882
  cost_r: 0.015042052596467499
  ci_lo: -0.005846743674816244
  ci_hi: 0.1320307935157944
  t: 1.9837278472874957
  first_half: 0.08372171558851445
  second_half: 0.03412324336494448
  split: '2024-06-07'
  period: 2021-12-10 to 2026-12-04
  advance: true
  base_net_r: 0.047348584823015884
  dropped_n: 52
  dropped_net_r: -0.1523382562952205
  capped_n: 749
  capped_net_r: 0.0424
  capped_dsr: 0.31
run: data/evaluation/edge-research/E027.json
---

# E027 OI-build trap, no shorts in a washed-out market

**When almost every coin is already below its EMA 200 the shorts are the crowded, late side; shorting a failed long build there joins the trapped crowd instead of fading it**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When almost every coin is already below its EMA 200 the shorts are the crowded, late side; shorting a failed long build there joins the trapped crowd instead of fading it
- Idea from: [trapped-traders](trapped-traders.md), [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md), [exp-026-oi-trap-build-extreme](exp-026-oi-trap-build-extreme.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 2 of the [E025](exp-025-oi-build-trap.md) loop,
on top of [E026](exp-026-oi-trap-build-extreme.md).

**Attribution (E026, both halves).** The losing bucket with the same sign in both halves and a market story: shorts when
breadth200 is in its bottom quintile (< 0.1): −0.098 / −0.088 R, n 126, t −2.4. Longs in breadth 0.33-0.57 also lose in
both halves (−0.157 / −0.219, n 74) but have no market reason we can name: not acted on.

**Root cause (market reason).** In a washed-out market (almost no coin above its EMA 200) the crowded side is the
shorts. A long build that fails there is a small group of bottom-fishers; our short joins the much larger crowd that
is already short and paying for it, the late, trapped side ([E024](exp-024-washed-out-shorts.md),
[trapped traders](trapped-traders.md) crypto notes).

**The one change.** No new short when breadth200 < 0.05 (E024's rule and cut; no new number). Everything else as E026.

**Judging (filter check, as E024, 1 trial).** Base = E026's signals; kept = without the washed-out shorts; dropped =
those shorts alone. Progress = dropped net R < 0 in both halves and kept net R > base net R in both halves. No context
map for this round (it would add trials); the kept set gets the capped portfolio replica next to the relaxed result.

## Test

- Stage: research. Family line `oi_trap`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e025_rounds.py E027`, then
  `edge.py record E027 --check data/evaluation/edge-research/E027.json`.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2021-12-10 to 2026-12-04, result file `data/evaluation/edge-research/E027.json`.

- Filter check. Without the filter: net +0.047 (halves +0.070 / +0.026). Dropped signals traded alone: n 52, net -0.152 (t -2.61; halves -0.111 / -0.254). The lines below are the kept signals.
- Signals 918; gross R +0.073 vs placebo +0.010: edge before costs +0.063 R.
- Costs 0.015 R; net R +0.058 (t 1.98); 95% CI -0.006 to +0.132.
- Halves (split 2024-06-07): net +0.084 / +0.034; edge vs placebo +0.093 / +0.036.
- Advance to a family backtest: **yes** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 749, net +0.042 (halves +0.054 / +0.035), annual Sharpe 0.63, DSR 0.310 at N 28. Without limits: annual Sharpe 0.81, DSR 0.469.
<!-- results:end -->

## Verdict

**promising.** Dropping shorts when breadth200 < 0.05 removed 52 trades that lost -0.111 / -0.254 R and lifted the trap to +0.058 R (t 1.98), halves +0.084 / +0.034, +0.042 R and DSR 0.31 with portfolio limits; E024's washed-out rule holds on a second signal, in-sample.

## What it teaches

- **E024's washed-out rule holds on a second, independent signal.** Shorts opened when breadth200 < 0.05 lost again
  (−0.111 / −0.254 R, n 52) here, on a positioning signal with a 7-day hold rather than a trend breakout. When almost
  every coin is below its EMA 200, the shorts are the crowded, late side whatever the entry reason.
- Best version of the OI-build trap: +0.058 R (t 1.98, CI −0.006 to +0.132), halves +0.084 / +0.034; with portfolio
  limits +0.042 R, halves +0.054 / +0.035, Sharpe 0.63, DSR 0.31 at N 28. Shorts carry it (+0.063 / +0.074, t 3.2);
  longs are mixed (+0.106 / −0.018).
- Pages updated: [trapped traders](trapped-traders.md), [crypto backtest evidence](crypto-backtest-evidence.md),
  [E024](exp-024-washed-out-shorts.md) (Next).

## Next

- Round 3: [E028](exp-028-oi-trap-no-young-longs.md) (not adopted).
- Not a family yet. A runner backtest needs the OI archive in market.db (the `open_interest` table starts 2026-12-04)
  and the 3-day OI change as a worker feature. Forward evidence, for example shadow-logging the signal on paper, is
  the owner's call.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md): where the idea came from.
- [exp-026-oi-trap-build-extreme](exp-026-oi-trap-build-extreme.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
