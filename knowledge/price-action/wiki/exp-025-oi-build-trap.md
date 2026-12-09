---
title: E025 Trapped crowd after an open-interest build that fails
type: experiment
summary: 'Registered 2026-12-09: positions opened during a 3-day open-interest build are trapped once price closes back beyond where the build started; fade them on 1d, judged context by context.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- open-interest
- trapped-traders
- context-map
codability: proxy
evidence: pending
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
status: planned
verdict: pending
family: oi_trap
trials: 22
registered: '2026-12-09'
metrics: {}
run: ''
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
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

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
