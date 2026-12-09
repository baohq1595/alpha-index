---
title: E025 Trapped crowd after an open-interest build that fails
type: experiment
summary: 'Fading a failed 3-day OI build at the build''s starting close earns about zero: +0.004 R (t 0.29), halves +0.002 / +0.006, and with portfolio limits the halves flip (-0.002 / +0.009); it loses in volatility expansion, thin coins and washed-out markets.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- open-interest
- trapped-traders
- context-map
codability: proxy
evidence: 'inconclusive: net R 0.004281846790291046, halves 0.0022521970217457793 / 0.00615083826581163'
sources:
- exp
updated: '2026-12-09'
id: E025
rule: Long when a 3-day short build (close below the close 3 days earlier, open interest up >= 5%) is reclaimed by a daily close above that starting close within 3 days; short on the mirror (long build lost); 3 ATR(20) stop, exit at the 7th daily close
hypothesis: Traders who opened positions during a 3-day open-interest build are all losing once price closes back beyond where the build started; their stop-outs, liquidations and give-up exits are forced flow in our direction
idea_from:
- trapped-traders
- order-flow-and-urgency
- six-principles-of-future-direction
- strength-and-weakness
- crypto-adaptation
- crypto-backtest-evidence
stage: research
status: done
verdict: inconclusive
family: oi_trap
trials: 22
registered: '2026-12-09'
metrics:
  n: 1456
  net_r: 0.004281846790291046
  gross_r: 0.017406978570523104
  placebo_gross_r: 0.00022812798838382783
  edge_vs_placebo: 0.017178850582139277
  cost_r: 0.013125131780232049
  ci_lo: -0.03533986944692663
  ci_hi: 0.04425719864538108
  t: 0.29316287292314197
  first_half: 0.0022521970217457793
  second_half: 0.00615083826581163
  split: '2024-06-06'
  period: 2021-12-08 to 2026-12-04
  advance: true
  capped_n: 1071
  capped_net_r: 0.0036
  capped_dsr: 0.042
run: data/evaluation/edge-research/E025.json
contexts:
- name: side
  col: side
  values:
  - long
  - short
- name: breadth200
  col: breadth200
  cuts:
  - 0.05
  - 0.6
  labels:
  - washed_out
  - middle
  - crowded
- name: coin ATR percentile (180 d)
  col: atr_pctile
  cuts:
  - 50
  labels:
  - low
  - high
- name: volatility regime (BB width percentile)
  col: bbw_pctile
  cuts:
  - 50
  labels:
  - contraction
  - expansion
- name: daily swing trend vs trade side
  col: trend_rel
  values:
  - with
  - against
  - range
- name: trapped side pays the most funding
  col: funding_trapped
  values:
  - 'yes'
  - 'no'
- name: retail long/short z vs trade side
  col: retail_rel
  values:
  - with_trapped
  - neutral
  - with_us
- name: size band (30 d quote volume rank)
  col: size_band
  values:
  - top10
  - rest
- name: listing age
  col: age_days
  cuts:
  - 365
  labels:
  - under_1y
  - over_1y
context_map:
  side=long:
    n: 592
    h1: 0.0104
    h2: -0.0241
    status: mixed
  side=short:
    n: 864
    h1: -0.0034
    h2: 0.0268
    status: mixed
  breadth200=washed_out:
    n: 115
    h1: -0.0634
    h2: -0.2928
    status: loses in both halves
  breadth200=middle:
    n: 1067
    h1: 0.0361
    h2: 0.0069
    status: wins in both halves
  breadth200=crowded:
    n: 274
    h1: -0.0723
    h2: 0.0357
    status: mixed
  coin ATR percentile (180 d)=low:
    n: 884
    h1: 0.0183
    h2: 0.0073
    status: wins in both halves
  coin ATR percentile (180 d)=high:
    n: 526
    h1: -0.0224
    h2: -0.005
    status: loses in both halves
  volatility regime (BB width percentile)=contraction:
    n: 821
    h1: 0.0286
    h2: 0.0302
    status: wins in both halves
  volatility regime (BB width percentile)=expansion:
    n: 588
    h1: -0.0314
    h2: -0.0347
    status: loses in both halves
  daily swing trend vs trade side=with:
    n: 306
    h1: -0.0362
    h2: 0.0777
    status: mixed
  daily swing trend vs trade side=against:
    n: 516
    h1: -0.0565
    h2: 0.0201
    status: mixed
  daily swing trend vs trade side=range:
    n: 634
    h1: 0.0677
    h2: -0.0397
    status: mixed
  trapped side pays the most funding=yes:
    n: 460
    h1: 0.0111
    h2: 0.0207
    status: wins in both halves
  trapped side pays the most funding=no:
    n: 977
    h1: -0.002
    h2: -0.0067
    status: loses in both halves
  retail long/short z vs trade side=with_trapped:
    n: 329
    h1: 0.0296
    h2: 0.0215
    status: wins in both halves
  retail long/short z vs trade side=neutral:
    n: 788
    h1: -0.006
    h2: 0.0046
    status: mixed
  retail long/short z vs trade side=with_us:
    n: 203
    h1: -0.0452
    h2: -0.0207
    status: loses in both halves
  size band (30 d quote volume rank)=top10:
    n: 678
    h1: 0.0469
    h2: 0.0241
    status: wins in both halves
  size band (30 d quote volume rank)=rest:
    n: 773
    h1: -0.0517
    h2: -0.0069
    status: loses in both halves
  listing age=under_1y:
    n: 79
    h1: -0.0067
    h2: -0.0358
    status: loses in both halves
  listing age=over_1y:
    n: 1377
    h1: 0.0028
    h2: 0.0082
    status: wins in both halves
---

# E025 Trapped crowd after an open-interest build that fails

**Traders who opened positions during a 3-day open-interest build are all losing once price closes back beyond where the build started; their stop-outs, liquidations and give-up exits are forced flow in our direction**

## Hypothesis

- **Who is trapped.** During a 3-day open-interest (OI) build, new positions open on one side: price falls while OI
  rises (shorts adding), or price rises while OI rises (longs adding). We measure that crowd instead of inferring it
  from bars ([trapped traders](trapped-traders.md), "measurable proxies").
- **Where they are wrong.** The close 3 days before the build bar is where the build started. Once a daily close is back
  beyond it, most positions opened in the build are losing. The trap is only known at that close, not before
  ([trapped traders](trapped-traders.md), lookahead traps).
- **Why their exit moves price.** Their stops, liquidations and give-up exits are market orders in our direction:
  forced flow ([order-flow-and-urgency](order-flow-and-urgency.md)). On perps the exchange closes losers for them.
- **Evidence it might work.** Trend breakouts on a 3-day OI build of more than 5% were the weakest (−0.145 / +0.071 R
  against +0.333 / +0.329 R with flat OI; E023, fg §14.3): crowded entries fail. This rule fades that crowd after it fails.
- **What is new against the rulebook.** E012/E013 (price-only breakout failure at a swing level, no positioning);
  E022 (OI surge on 1h, no failure condition, lost to 1h costs); E020 (funding decile fade); E003 (retail ratio). None
  measured a crowd that entered and then saw price return through its entry area, on daily bars.
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs), by context.

## Pre-registered rule

Frozen on 2026-12-09, before any result was seen. Only signal counts were looked at (970 long and 1,340 short
candidate reclaim bars before the one-position rule), to check the sample is large enough. A changed number is a new
experiment.

**Signal (daily bars, decided at the 00:00 UTC close).**
- Build bar b: `log(OI_b / OI_(b-3)) >= log(1.05)`. The 3-day window and the 5% cut are reused from fg §14.3 and E023
  (originally **our choice**; no new number).
- Direction of the build: `close_b < close_(b-3)` is a short build (we go long); `close_b > close_(b-3)` is a long build
  (we go short). Sign only, no threshold.
- Trap sprung: the first daily close q in b+1 .. b+3 beyond the build's starting close: `close_q > close_(b-3)` (long) or
  `close_q < close_(b-3)` (short). 3 bars: the book says a breakout failure rarely takes more than 3-5 bars, the
  quicker the better (p.229); E013 used 3.
- The level is the build's starting close: **our choice**. It is where the trapped crowd's entries sit, measured from
  OI, not a higher-timeframe swing zone.
- Several build bars that lead to the same reclaim close make one signal. If both sides fire on the same coin and
  bar, both are skipped.
- No lookahead: OI at bar b is the last archive sample of that UTC day, known at b's close; the decision is at q >= b+1,
  so positioning is lagged at least one bar ([order flow](order-flow-and-urgency.md)).

**Trade.**
- Entry at the next daily open, at market: **our choice**. The book fades trapped traders with a stop order at the
  Last Wholesale Price ([entry methods](entry-methods.md)); market entry keeps the edgecheck placebo and runner parity.
  A stop entry is a candidate round if fills turn out to be the cause.
- Exit: 3 ATR(20) stop, exit at the 7th daily close. This is retail_ls@1.0.0's frozen template (E003), reused so the
  test adds no exit numbers. **Our choice** against [stop placement](stop-placement.md) (stop beyond the trap's
  extreme) and [targets](targets.md) (T1 from structure); twelve exit variants did not matter on trend (E019).
- One position per coin (runner rule). Costs as the runner: taker 0.05% + 7 bps a side, funding charged.

**Universe, data, period.**
- The 30 coins of `docs/evaluation/family-gate-2026-12/tables/backtest_universe_top30_mcap_2026-12-07.csv` (top 30 by
  market cap on 7 Dec 2026: picked with today's ranks, a survivorship bias shared with E003/E023). BTC and ETH have
  daily candles only from 2025-07-22.
- OI: `data/evaluation/family-gate-2026-12/oi_daily.parquet` (fg script 18 from the Binance metrics archive, 2021-12-01 to
  2026-12-04). Candles, ATR(20), funding and worker frames: the market.db snapshot `data/research/market.db` (9 Dec).
- Period: every signal from the first usable OI build to 2026-12-04. Halves split at the midpoint of the signal times
  (edgecheck default).

**Judging.**
- Research check (`edgecheck`): every signal traded, no portfolio limits (relaxed). Advances if n >= 100, net R > 0 and
  edge over the placebo > 0 in both halves.
- Next to it, the same trades under the risk engine's portfolio limits (research replica of E018: at most 4 open per
  side and 6 entries a day, median of 20 tie-break orders), with DSR at this line's N.
- **Context map, fixed here** (frontmatter `contexts`; 21 buckets, each a trial, so trials = 22). A bucket counts only
  with n >= 50 and the same sign in both halves; under 50 is "too few".
  - side: long / short.
  - breadth200 (share of perp_core above EMA 200, fg market_daily): < 0.05 washed out / 0.05-0.60 / >= 0.60 crowded
    (cuts from E024 and E002).
  - coin volatility: worker `atrPctile180` < 50 / >= 50; volatility regime: worker `bbWidthPctile` < 50 contraction / >= 50
    expansion.
  - daily swing trend relative to the trade (2-bar pivots usable 2 bars late, fg script 13 / E013): with / against / range.
  - funding: the trapped side pays the most (long: the coin's 3-day funding in the market's bottom third; short: top
    third; E021's cross-section) yes / no.
  - retail all-account long/short z (90 d, Binance metrics archive): with the trapped side (long: z <= −1; short: z >= +1)
    / neutral / with us (the other extreme).
  - size band: top 10 vs the rest by trailing 30-day quote volume that day. Proxy: market.db has no market-cap history
    (table starts 2026-12-07).
  - listing age: under / over 365 days since the Binance perp onboard date.
  - **BTC regime: not tested, data missing** (BTC daily candles start 2025-07-22).

**Principles check (brainstorm and build).**
- Agrees: [trapped traders](trapped-traders.md) (who entered, where they are wrong, decide after the failure);
  [order flow and urgency](order-flow-and-urgency.md) (measured positioning, lagged; funding only as a context because
  alone it failed, E020); [six principles](six-principles-of-future-direction.md) (principle 6: a weak breakout becomes a
  breakout failure); [strength and weakness](strength-and-weakness.md) (failure to continue: the build leg is fully
  retraced within 3 bars); [crypto adaptation](crypto-adaptation.md) (1d bars for costs, funding in R).
- Conflicts: [market structure](market-structure.md) and [trapped traders](trapped-traders.md) ask for a real level
  (a higher-timeframe swing zone). Here the level is the crowd's measured entry area. If the map shows the signal
  working only when the level is also a swing zone, that is a lesson for those pages. Entry, stop and target deviate
  from the book as marked above.

## Test

- Stage: research. Family line: `oi_trap` (no family version). Trials added: 22 (the rule + 21 context buckets).
- Script: `docs/evaluation/edge-research/scripts/e025_oi_build_trap.py`, run with
  `ALPHA_MARKET_DB=data/research/market.db`. Writes `data/evaluation/edge-research/E025.json` (+ `.trades.parquet`) and
  `E025_features.parquet`.
- Then `edge.py record E025 --check data/evaluation/edge-research/E025.json` and
  `edge.py context E025 --check data/evaluation/edge-research/E025.json --features data/evaluation/edge-research/E025_features.parquet`.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2021-12-08 to 2026-12-04, result file `data/evaluation/edge-research/E025.json`.

- Signals 1456; gross R +0.017 vs placebo +0.000: edge before costs +0.017 R.
- Costs 0.013 R; net R +0.004 (t 0.29); 95% CI -0.035 to +0.044.
- Halves (split 2024-06-06): net +0.002 / +0.006; edge vs placebo +0.028 / +0.009.
- Advance to a family backtest: **yes** (n >= 100, net R > 0 in both halves, edge vs placebo > 0 in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 1071, net +0.004 (halves -0.002 / +0.009), annual Sharpe 0.09, DSR 0.042 at N 22. Without limits: annual Sharpe 0.10, DSR 0.043.
<!-- results:end -->

## Context map

<!-- context:start -->
Context map of the research check `data/evaluation/edge-research/E025.json`: every signal traded (no portfolio caps), 1456 trades, halves split 2024-06-06. Buckets were fixed at registration; a bucket counts only with n >= 50 and the same sign in both halves. 21 buckets tested, each a trial.

| Context | Bucket | n (h1 / h2) | Net R | Net R h1 / h2 | Gross R | t | Status |
|---|---|---|---|---|---|---|---|
| side | long | 592 (284 / 308) | -0.008 | +0.010 / -0.024 | +0.010 | -0.29 | mixed |
| side | short | 864 (414 / 450) | +0.012 | -0.003 / +0.027 | +0.022 | 0.72 | mixed |
| breadth200 | washed_out | 115 (99 / 16) | -0.095 | -0.063 / -0.293 | -0.087 | -1.98 | loses in both halves |
| breadth200 | middle | 1067 (472 / 595) | +0.020 | +0.036 / +0.007 | +0.034 | 1.17 | wins in both halves |
| breadth200 | crowded | 274 (127 / 147) | -0.014 | -0.072 / +0.036 | -0.004 | -0.41 | mixed |
| coin ATR percentile (180 d) | low | 884 (442 / 442) | +0.013 | +0.018 / +0.007 | +0.028 | 0.66 | wins in both halves |
| coin ATR percentile (180 d) | high | 526 (236 / 290) | -0.013 | -0.022 / -0.005 | -0.003 | -0.56 | loses in both halves |
| coin ATR percentile (180 d) | missing | 46 (20 / 26) | +0.037 | -0.060 / +0.111 | +0.046 | 0.56 | not tested (missing data) |
| volatility regime (BB width percentile) | contraction | 821 (402 / 419) | +0.029 | +0.029 / +0.030 | +0.044 | 1.38 | wins in both halves |
| volatility regime (BB width percentile) | expansion | 588 (275 / 313) | -0.033 | -0.031 / -0.035 | -0.022 | -1.66 | loses in both halves |
| volatility regime (BB width percentile) | missing | 47 (21 / 26) | +0.034 | -0.061 / +0.111 | +0.044 | 0.53 | not tested (missing data) |
| daily swing trend vs trade side | with | 306 (149 / 157) | +0.022 | -0.036 / +0.078 | +0.034 | 0.64 | mixed |
| daily swing trend vs trade side | against | 516 (243 / 273) | -0.016 | -0.057 / +0.020 | -0.003 | -0.69 | mixed |
| daily swing trend vs trade side | range | 634 (306 / 328) | +0.012 | +0.068 / -0.040 | +0.026 | 0.54 | mixed |
| trapped side pays the most funding | yes | 460 (225 / 235) | +0.016 | +0.011 / +0.021 | +0.026 | 0.57 | wins in both halves |
| trapped side pays the most funding | no | 977 (473 / 504) | -0.004 | -0.002 / -0.007 | +0.010 | -0.26 | loses in both halves |
| trapped side pays the most funding | missing | 19 (0 / 19) | +0.166 | — / +0.166 | +0.186 | 1.74 | not tested (missing data) |
| retail long/short z vs trade side | with_trapped | 329 (128 / 201) | +0.025 | +0.030 / +0.021 | +0.035 | 0.84 | wins in both halves |
| retail long/short z vs trade side | neutral | 788 (353 / 435) | -0.000 | -0.006 / +0.005 | +0.013 | -0.01 | mixed |
| retail long/short z vs trade side | with_us | 203 (92 / 111) | -0.032 | -0.045 / -0.021 | -0.014 | -0.73 | loses in both halves |
| retail long/short z vs trade side | missing | 136 (125 / 11) | +0.035 | +0.033 / +0.060 | +0.047 | 0.79 | not tested (missing data) |
| size band (30 d quote volume rank) | top10 | 678 (382 / 296) | +0.037 | +0.047 / +0.024 | +0.049 | 1.69 | wins in both halves |
| size band (30 d quote volume rank) | rest | 773 (313 / 460) | -0.025 | -0.052 / -0.007 | -0.011 | -1.27 | loses in both halves |
| size band (30 d quote volume rank) | missing | 5 (3 / 2) | +0.113 | -0.054 / +0.364 | +0.126 | 0.74 | not tested (missing data) |
| listing age | under_1y | 79 (43 / 36) | -0.020 | -0.007 / -0.036 | -0.014 | -0.40 | loses in both halves |
| listing age | over_1y | 1377 (655 / 722) | +0.006 | +0.003 / +0.008 | +0.019 | 0.37 | wins in both halves |
<!-- context:end -->

## Verdict

**inconclusive.** Fading a failed 3-day OI build at the build's starting close earns about zero: +0.004 R (t 0.29), halves +0.002 / +0.006, and with portfolio limits the halves flip (-0.002 / +0.009); it loses in volatility expansion, thin coins and washed-out markets.

## What it teaches

- **Measured crowd, wrong level.** A failed OI build is not a trap when the level is the build's starting close: +0.004 R,
  t 0.29. In volatile builds that close sits inside the range where the crowd entered, so many of them are still in
  profit. Round 1 ([E026](exp-026-oi-trap-build-extreme.md)) moved the level to the build's extreme and the edge appeared.
- **The context map (21 buckets, fixed at registration, n >= 50, same sign in both halves).** Wins in both halves:
  volatility contraction (+0.029 / +0.030), the 10 most liquid coins (+0.047 / +0.024), retail leaning with the trapped
  side (+0.030 / +0.021), the trapped side paying the most funding (+0.011 / +0.021), breadth 0.05-0.60. Loses in both
  halves: volatility expansion (−0.031 / −0.035), thinner coins (−0.052 / −0.007), retail leaning our way, washed-out
  market (−0.063 / −0.293, only 16 trades in the second half), coins under a year old (too few). Every effect is under
  0.05 R and t < 2: on this rule no context makes money worth trading.
- The mechanism-consistent buckets point the right way: more measured crowding on the trapped side (retail z, funding)
  helps a little; a crowd on our side hurts.
- Pages updated: [trapped traders](trapped-traders.md), [order flow and urgency](order-flow-and-urgency.md),
  [six principles](six-principles-of-future-direction.md), [strength and weakness](strength-and-weakness.md),
  [crypto adaptation](crypto-adaptation.md), [crypto backtest evidence](crypto-backtest-evidence.md),
  [market structure](market-structure.md), [signal builder guide](signal-builder-guide.md).

## Next

- Improvement loop (stopped after round 3): [E026](exp-026-oi-trap-build-extreme.md) level at the build's extreme
  (promising), [E027](exp-027-oi-trap-no-washed-shorts.md) no washed-out shorts (promising, the best version),
  [E028](exp-028-oi-trap-no-young-longs.md) no young-coin longs (inconclusive, not adopted).
- Stopped because round 3 failed its own test, the next candidate (shorts only) is already known to fail a drop test
  (E027's longs made +0.106 R in the first half), and the `oi_trap` line reached 29 trials.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [six-principles-of-future-direction](six-principles-of-future-direction.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [crypto-backtest-evidence](crypto-backtest-evidence.md): where the idea came from.
- [market-structure](market-structure.md): the 'real level' rule this experiment departs from.
- [E023](exp-023-oi-build-filter.md): OI builds weaken trend breakouts; this fades the build after it fails.
- [E013](exp-013-setup-bof-range.md): the price-only breakout failure.
- [Rulebook](rulebook.md): every rule tested so far.
