# What each family needs to pass the promotion gate (evaluation, 7 Dec 2026)

Read-only analysis of the five backtested research families and `trend@1.0.0`. No strategy code changed, no
version registered. Every number below comes from a script in `scripts/` and a table in `tables/` (section 10).

## 1. Summary

- **trend is the only family near the gate, and the lever is the portfolio rules, not the signal.** The runner
  takes every signal at 0.5% risk with no position cap. Run through the risk engine's designed heat cap (3% per
  direction, so about 4 open alt positions, and at most 6 entries a day), trend@1.0.0 makes +0.18 R a trade
  instead of +0.10 R. Its annual Sharpe rises from 0.34 to 0.67. That passes DSR (median 0.953) in 57% of
  tie-break orders. It is not a new version and costs no trial, but it is a borderline pass, not a clear one.
- **Why the cap works:** the first breakouts of a market-wide move carry trend's edge. Longs entered with 0–3
  trend positions already open made +0.24 R a trade; shorts +0.26 R (t 3.0). Later entries made about 0.
- **One new trend version is worth a trial:** block new longs when more than 60% of perp_core closes above its
  EMA 200 (the "crowded market" gate). Losing longs in crowded markets is the most consistent pattern in the
  data: every family's longs lose there, in 5–6 of 6 years. trend@1.1.0 with the heat cap passed DSR at n_trials 2
  in 84% of tie-break orders, ci_low in 100%, and made +0.27 R a trade.
- **Two data defects distort the gate for every family; fix them first.**
  - BTCUSDT and ETHUSDT have no bars before 22 Jul 2025 and join perp_core only on 11 Aug 2025, so 2021–2025 ran
    without the two most liquid perps.
  - The alpha check's BTC benchmark has a return on only 500 of 2,164 days. On the other days it regresses on zero.
- **oi_spike does not have to wait for live OI.** Binance's public archive (`data.binance.vision`, already used by
  `archive.ts`) has daily `metrics` files with 5-minute open interest: from Sep 2020 for BTC, from Dec 2021 for
  alts. PROGRESS.md's "no backfill" note is wrong.
- **Retire or park the other four:**
  - pattern_4h: costs are 2.3× its gross edge.
  - confluence: loses before costs.
  - htf_candle: −42 R without one MYX trade.
  - dow: needs an annual Sharpe of 1.07 at its third trial; its best variant reaches 0.69.
- **Exits are not the lever for any family.** Twelve stop, trail, target, break-even and time-stop variants moved
  trend's annual Sharpe by at most +0.05.

**Ranked plan** (details in section 8):

| # | What | New trials | Why first |
|---|------|-----------|-----------|
| 1 | Backfill BTCUSDT and ETHUSDT 2021–2025 (bars, funding, perp_core membership); rerun trend@1.0.0 | 0 | Fixes the universe and the alpha benchmark for every family |
| 2 | Run trend@1.0.0's backtest through the risk engine (heat cap with real β, 6 entries a day, a fixed tie-break order, no volatility multiplier) | 0 | This is what paper and live will trade; today a borderline pass |
| 3 | Backtest `trend@1.1.0` = trend@1.0.0 + crowded-long gate, through the same risk engine | 1 | Strongest in-sample candidate; passes in 84% of tie-break orders at n_trials 2 |
| 4 | Backfill open interest from the archive for the top-30-by-market-cap list and backtest `oi_spike@1.0.0` as registered | 0 (already counted) | Cheapest new information; needs fixed-R targets in the runner |

## 2. Definitions, data and method

**The gate** (`packages/ledger/src/stats.ts`, `promotionGate`; every check must hold):

| Check | Passes when | What moves it |
|-------|-------------|---------------|
| ci_low | lower 95% CI of mean net R > 0 (bootstrap on calendar days) | mean per trade; independent trades (same-day trades count as one block) |
| placebo | real mean ≥ 95th percentile of random entries 1–30 bars after each signal | timing edge over the exits and drift |
| alpha | intercept of daily returns on BTC daily returns > 0 | return not explained by BTC |
| dsr | deflated Sharpe ≥ 0.95, on daily returns over all 2,164 days, N = n_trials | **portfolio** daily Sharpe; every trial raises the bar |
| costs_2x | mean net R > 0 with every cost doubled | gross edge vs costs per R |
| sample_size | n ≥ max(100, (2σ/μ)²) | mean and spread of trade R |

**Ground truth:** the runner's closed trades in each run's `backtest.db` / `trades.csv` and its `summary.json`.
Runs used: `trend_…034846`, `dow_…034846`, `htf_candle_…034846`, `pattern_4h_…120001`, `confluence_…101508`.

**Terms used below:**

- **R:** the trade's initial risk, the distance from entry to the stop.
- **Gross R:** the price move only. **Net R:** gross R minus fees, slippage and funding.
- **MFE / MAE:** the best and worst price reached between entry and exit (1h bars), in R.
- **Give-back:** MFE minus gross R. This is the profit given back before the exit.
- **Year:** the year of the signal. `summary.json`'s `byYear` groups differently, so its counts differ a little.
- **Liquidity:** every family trades only perp_core, so "perp_core vs the rest" cannot be split. I rank each
  traded symbol within that day's perp_core by 30-day median quote volume: rank 1–10, 11–20, 21–30. I also look at
  how long the symbol has been in perp_core and how long ago it listed.
- **Market regime:** BTC cannot label 2021–2025 (finding F0), so the market is the perp_core index.
  - Index: the equal-weight mean daily log return of that day's members.
  - Breadth: the share of members whose daily close is above their EMA 200 (engine `ema200DistAtr > 0`). Below 30%
    reads as bear, above 60% as crowded/bull.
  - Market volatility: the index's 30-day volatility, ranked within its trailing year.
  - Symbol volatility: the engine's `atrPctile180`.

**The simulator:** `scripts/sim.py` is a plain-number copy of `packages/backtest/src/runner.ts`. It uses the
runner's entry, stop, 1h stop fill, trail, funding, fees (0.05%) and slippage (7 bps a side), and replays the
stored signals with one position per symbol. Checked against the runner:

| Family | Trades matched | Net R within 0.02 R | Exit reason agrees | Sharpe, DSR |
|--------|---------------|---------------------|--------------------|-------------|
| trend | 982 / 982 | 99.9% | 100% | 0.341 / 0.795, identical |
| dow | 1,299 / 1,299 | 100% | 100% | identical |
| htf_candle | 1,255 / 1,255 | 100% | 100% | identical |
| confluence | 1,215 / 1,215 | 99.9% | 100% | identical |
| pattern_4h | 17,369 / 17,835 | 99.6% | 99.9% | the simulator has 20,420 trades: the runner skipped 9,385 signals as below minimum size after its equity fell 99.8%, which also changes which later signals are free |

My ports of the ledger's alpha (Newey–West) and DSR give the runner's values to 3 decimals. The bootstrap uses a
different random generator, so ci_low matches to about ±0.003.

## 3. Findings that affect every family

- **F0. BTC and ETH are missing for 4.6 years.**
  - `binance-usdm:BTCUSDT` and `ETHUSDT` have 503 daily bars, from 22 Jul 2025. Their perp_core rows start
    11 Aug 2025. On 1 Jan 2023 perp_core held 30 alts and neither of them.
  - Both are the cheapest perps to trade.
  - The likely cause: the live server watched BTC/ETH before the backfill ran, and the resumable backfill treated
    them as done. Not verified; check `pnpm backfill`'s resume rule.
- **F1. The alpha check is mostly blind.** The benchmark (`BTCUSDT` close to close) is 0 on 1,664 of 2,164 days.
  The reported alpha is the regression intercept with almost no regressor. With the perp_core index as benchmark,
  trend's alpha stays positive (8.4%/yr, t 0.97, β 0.00).
- **F2. The runner does not apply the risk engine** (open items 10 and 12): no heat cap, no turnover cap, no
  listing-age block, no volatility multiplier, no cost check. Paper and live will trade a different, smaller set
  of trades. For trend this is the biggest single effect in this report (section 5).
- **F3. One coin carries htf_candle.** MYXUSDT (Aug 2025, a short squeeze with extreme negative funding):
  - 2 htf_candle trades made +72 R, +31 R of it funding received.
  - In the "wider trail" variant one MYX trade makes +470 R, 272 R of it funding.
  - The risk engine's liquidity and leverage caps would have cut that size; treat it as an artifact.
  - Without MYX: htf_candle is −42 R, confluence −91 R, trend +80 R.
- **F4. Compounding sizing hides a losing family's later years.** pattern_4h's equity fell 99.8%, so the runner
  skipped 9,385 signals as below minimum size. My simulator sizes in R, so it takes them.
- **F5. The edge sits in the tail.** Without its top 1% of trades: trend +6 R, dow −86 R, htf_candle −236 R,
  confluence −230 R, pattern_4h −2,202 R. That is normal for trend following. It is also why ci_low and
  sample_size need a mean well above the costs.

## 4. Per family

### 4.1 trend@1.0.0 (paper): daily 50-day Donchian breakout, 3 ATR stop, 3 ATR trail

| Gate check | Value | Needs | Pass |
|------------|-------|-------|------|
| ci_low | −0.008 | > 0 | no |
| placebo | 100 | ≥ 95 | yes |
| alpha | +5.9%/yr (t 0.66; benchmark blind, F1) | > 0 | yes |
| dsr | 0.795 (annual Sharpe 0.34, N 1) | ≥ 0.95 (Sharpe 0.69) | no |
| costs_2x | +0.054 | > 0 | yes |
| sample_size | 982 | ≥ 908 | yes (barely) |

Decomposition (runner trades; full table `tables/decomp_trend.csv`):

| Cut | n | Net R | R/trade | t | Years positive |
|-----|---|-------|---------|---|----------------|
| all | 982 | +96.6 | +0.098 | 2.1 | 4 / 6 |
| short | 448 | +53.4 | +0.119 | 3.1 | 3 / 6 (2026: +48) |
| long | 534 | +43.2 | +0.081 | 1.0 | 3 / 6 |
| long, breadth ≤ 60% | 364 | +81.3 | +0.223 | 2.2 | 4 / 6 |
| long, breadth > 60% (crowded) | 170 | −38.0 | −0.224 | −1.8 | 1 / 5 |
| long, index 50 d down | 195 | +62.0 | +0.318 | 2.2 | 5 / 6 |
| long, index 50 d up | 339 | −18.7 | −0.055 | −0.6 | 2 / 6 |
| liquidity rank 1–10 | 323 | +2.1 | +0.007 | 0.1 | — |
| liquidity rank 11–30 | 659 | +94.5 | +0.143 | 2.3 | — |
| exit: trail | 867 | +135.0 | +0.156 | 3.0 | — |
| exit: stop | 80 | −81.5 | −1.02 | — | — |
| held > 30 days | 336 | +256.4 | +0.763 | 10.5 | — |
| held 3–10 days | 219 | −104.9 | −0.479 | −4.4 | — |

- **By year:** +9, −6, +43, −23, +9, +64 R (2021→2026). 2026 is 66% of the total. Per trade, 2021–23 and
  2024–26 are equal (+0.094 vs +0.102 R).
- **Costs:** 0.016 R a trade (fees 0.004, slippage 0.006, funding 0.005), 14% of the gross 0.114 R. Costs are not
  trend's problem.
- **MAE/MFE:**
  - Only 14.7% of losers were ever +1 R, and 0.5% were ever +2 R, so profit given back is not the problem.
  - Only 5.2% of winners came within 0.3 R of their stop, so the stop is not too tight.
  - Winners give back a median 1.0 R, which is the trail distance, by construction.
- **Exit what-ifs** (`tables/exit_whatifs.csv`): 3 R target annual Sharpe 0.386; stop 2.5 ATR 0.361; time stop
  10 days 0.366; base 0.341. Every wider trail lowers it (0.13–0.15).
- **Needs:** a portfolio Sharpe about 2× higher. Exits cannot give that; the heat cap and the crowded gate can
  (section 5).

### 4.2 dow@1.0.0: daily Dow structure change, 2.5 ATR stop, 3 ATR trail (n_trials 2)

| Gate check | Value | Needs | Pass |
|------------|-------|-------|------|
| ci_low | −0.070 | > 0 | no |
| placebo | 99.9 | ≥ 95 | yes |
| alpha | +1.1%/yr (t 0.10) | > 0 | yes |
| dsr | 0.360 (Sharpe 0.07, N 2) | Sharpe 0.92 (N 2), 1.07 (N 3) | no |
| costs_2x | −0.030 | > 0 | no |
| sample_size | 1,299 | ≥ 29,646 | no |

| Cut | n | Net R | R/trade | t | Years positive |
|-----|---|-------|---------|---|----------------|
| short | 560 | +60.1 | +0.107 | 2.5 | 4 / 6 |
| long | 739 | −39.4 | −0.053 | −0.9 | 3 / 6 |
| long, crowded (breadth > 60%) | 210 | −51.8 | −0.247 | −2.8 | 1 / 6 |
| long, market vol high | 129 | −34.5 | −0.267 | −3.3 | 1 / 6 |
| short, market vol low/mid | 392 | +75.3 | +0.192 | 3.6 | 5 / 6 |
| held > 30 days | 434 | +357.0 | +0.823 | 10.8 | — |
| held 10–30 days | 606 | −143.7 | −0.237 | −6.0 | — |

- **Costs:** 0.028 R a trade, 63% of the gross 0.044 R. Funding is the largest term (0.016 R), paid by longs:
  0.032 R a long trade.
- **MAE/MFE:** 16.5% of losers were +1 R first; 18% of trades are full stops.
- **Exit what-ifs:** a 10-day time stop gives the best annual Sharpe (0.30) but cuts the long holds that make the
  money.
- **Best candidate tried:** crowded + market-vol gate on longs + 10-day time stop. Annual Sharpe 0.69, DSR 0.81 at
  N 3. The heat cap makes dow worse (−14 R).
- **Verdict: park.** At its third trial dow needs an annual Sharpe of 1.07. Nothing here comes close, and its
  sample-size requirement is 23× its trade count.

### 4.3 htf_candle@1.0.0: weekly power-green / wick-reversal, long only, 2 ATR stop, 4 ATR trail

| Gate check | Value | Needs | Pass |
|------------|-------|-------|------|
| ci_low | −0.230 | > 0 | no |
| placebo | 97.5 | ≥ 95 | yes |
| alpha | +9.1%/yr (t 0.39, β 0.46) | > 0 | yes |
| dsr | 0.543 (Sharpe 0.04) | Sharpe 0.70 (N 1) | no |
| costs_2x | −0.075 | > 0 | no |
| sample_size | 1,255 | ≥ 56,021 | no |

| Cut | n | Net R | R/trade | t | Years positive |
|-----|---|-------|---------|---|----------------|
| all | 1,255 | +31.4 | +0.025 | 0.3 | 3 / 6 |
| all without MYX | 1,252 | −41.6 | −0.033 | −0.5 | 3 / 6 |
| symbol ATR percentile > 67 | 295 | −101.0 | −0.342 | −3.9 | **0 / 6** |
| market vol high | 361 | −99.2 | −0.275 | −2.6 | 1 / 6 |
| market vol low/mid | 894 | +130.6 | +0.146 | 1.3 | 4 / 6 |
| exit: stop | 642 | −657.7 | −1.02 | — | — |

- **By year:** +42, −120, +120, −41, −1, +31 R (2021→2026). 2022 and 2023 swing ±120 R.
- **Costs:** 0.035 R a trade, 58% of the gross 0.060 R. Funding is 0.020 R; in 2021 it was 0.21 R a trade.
- **MAE/MFE:** 53% of trades are full stops. 27% of losers were +1 R first. Winners give back a median 3.2 R
  (the trail is 2 R wide).
- **Exit what-ifs:** a 1.5 ATR stop gives the best real gain, Sharpe 0.13. Targets lose (Sharpe −0.33 to −0.44).
  The wide-trail result (+0.40 R) is the MYX artifact (F3).
- **Best candidate tried:** symbol-vol + market-vol gate. +0.18 R a trade, annual Sharpe 0.25, DSR 0.53 at N 2.
  The heat cap is very bad here (−78 R): every signal fires at the same Sunday close.
- **Verdict: park.** Without MYX there is no edge to protect. The one robust finding (high-vol coins lose in all
  6 years) is worth keeping as a rule for other long families.

### 4.4 pattern_4h@1.0.0: 4h level rejection gated by the daily Dow state, 1.5 ATR(4h) stop, 2 ATR trail

| Gate check | Value | Needs | Pass |
|------------|-------|-------|------|
| ci_low | −0.071 | > 0 | no |
| placebo | 0, **invalid**: the placebo simulator takes daily bars only | ≥ 95 | no |
| alpha | −62%/yr | > 0 | no |
| dsr | 0.136 | Sharpe 0.66 | no |
| costs_2x | −0.100 | > 0 | no |
| sample_size | 17,835; undefined (mean < 0) | — | no |

- **Costs are the whole story.** Gross +0.026 R a trade, costs 0.059 R: fees 0.023, slippage 0.032, funding
  0.004. The stop is 1.5 × a 4h ATR, so a fixed 24 bps round trip is a large share of 1 R.
- **Sides:** longs −637 R (−0.091 R a trade, t −4.4); shorts +51 R. Longs in a crowded market lose −394 R and are
  negative in 0 of 6 years; longs in high-vol coins −398 R, 0 of 6.
- **Holds:** 35% of trades exit within a day at −0.96 R. The median MFE is reached after 15 hours.
- **Exit what-ifs:** only a much wider stop changes the sign. 4 ATR stop with a 6 ATR trail: +0.030 R a trade,
  annual Sharpe 0.23, costs_2x still −0.015. Tighter exits are worse.
- **Verdict: retire @1.0.0.**
  - Any 4h family must clear about 0.06 R a trade in costs at a 1.5 ATR stop; this one makes 0.026 R gross.
  - A `pattern_4h@2.0.0` (backlog item 9) is worth a trial only with a stop of at least 3 ATR(4h), shorts and
    longs gated as in section 6, and the 4h placebo built first.

### 4.5 confluence@1.0.0: 0–100 daily score, long at 70+, 2 ATR stop, 3 ATR trail

| Gate check | Value | Needs | Pass |
|------------|-------|-------|------|
| ci_low | −0.178 | > 0 | no |
| placebo | 97.4 | ≥ 95 | yes; its random entries lose even more (−0.119 R) |
| alpha | −0.9%/yr | > 0 | no |
| dsr | 0.385 | Sharpe 0.70 | no |
| costs_2x | −0.124 | > 0 | no |
| sample_size | 1,215; undefined (mean < 0) | — | no |

- **Loses before costs:** gross −0.011 R a trade.
- **Its losses sit where its score is highest:** a crowded market −124.5 R (t −4.8, 1 of 6 years positive), high
  market vol −70.8 R, high-vol coins −70.5 R. A score that rewards "everything is already bullish" buys late.
- **Best candidate tried:** crowded + market-vol gate. +0.13 R a trade, annual Sharpe 0.27, DSR 0.56 at N 2.
- **Verdict: retire.** Its useful parts (Dow state, weekly shape) are already families. Its one robust lesson is
  the crowded-long gate.

## 5. trend under the risk engine (zero trials) and the crowded gate (one trial)

`scripts/06_candidates.py` and `07_trend_overlay.py` replay trend's 2,724 stored signals in time order. A signal
the heat cap rejects frees the symbol for its next signal, as the desk would. The cap is K open positions per
direction plus at most 6 entries a UTC day. The design's 3% heat at 0.5% risk gives K = 6 for β ≤ 1, and about
4 for alts at β 1.3–1.5. Signals at the same close compete for slots. The desk's order there is not alphabetical,
so each setting is run under 50 random orders plus alphabetical (51 orders).

Results over the 51 orders (median, with the 10th–90th percentile range):

| Setting | Trades | R/trade | Annual Sharpe | ci_low > 0 | DSR ≥ 0.95 | n ≥ n_req |
|---------|-------|---------|---------------|-----------|-----------|-----------|
| trend@1.0.0, no cap (runner) | 982 | +0.098 | 0.34 | 0% | 0% (0.795) | yes |
| trend@1.0.0, K 6 | 449 | +0.142 | 0.56 [0.48–0.66] | 57% | 10% (median 0.915) | 51% |
| trend@1.0.0, K 4 | 331 | +0.183 | 0.67 [0.57–0.74] | 75% | **57%** (median 0.953) | 67% |
| trend@1.0.0, K 3 | 262 | +0.210 | 0.71 | 80% | 80% | 57% |
| trend@1.1.0 crowded gate, no cap (N 2) | 815 | +0.167 | 0.55 | 100% | 0% (0.790) | yes |
| trend@1.1.0, K 6 (N 2) | 379 | +0.209 | 0.77 | 100% | 0% (0.916) | 100% |
| trend@1.1.0, K 4 (N 2) | 281 | +0.267 | 0.90 [0.85–0.95] | 100% | **84%** (median 0.960) | 100% |

Full gate on the median-DSR order (`tables/trend_overlay_gate.csv`):

| Setting | Placebo | Alpha, BTC benchmark | Alpha, perp_core index | costs_2x |
|---------|---------|----------------------|------------------------|----------|
| trend@1.0.0, K 4 | 100 | +5.2%/yr (t 1.7) | +5.9%/yr (t 2.0) | +0.143 |
| trend@1.1.0, K 4 | 100 | +6.3%/yr (t 2.2) | +6.8%/yr (t 2.4) | +0.229 |

- **The volatility multiplier hurts trend.** The design's min(1, 25% / 90-day vol) weighting at K 4 lowers the
  annual Sharpe from 0.76 to 0.59 and DSR from 0.97 to 0.93. trend's stop is already in ATR, so the multiplier
  sizes risk down a second time on the coins that trend best. Recommend the owner turn it off for trend before the
  risk-engine run, or accept a fail.
- **trend@1.1.0 holds up across time:** 5 of 6 years positive, and +0.24 R in 2021–23 vs +0.33 R in 2024–26
  (K 4, alphabetical). Without the cap it fails DSR (0.79), so the cap is required.
- **Honest limit: I found the crowded gate on the same 2021–2026 data.** Its backtest is not out-of-sample. The
  case for it rests on three things:
  - it holds in every family's longs (section 6);
  - it has a reason: a market already above its EMA 200 is crowded long and pays the most funding, and the
    breakouts there are late;
  - it is one rule with one round threshold.

## 6. Patterns across families

| Pattern | trend | dow | htf_candle | pattern_4h | confluence |
|---------|-------|-----|------------|------------|------------|
| Longs, crowded market (breadth > 60%), R | −38 (1/5 yrs) | −52 (1/6) | −5 (2/5) | −394 (0/6) | −125 (1/6) |
| Longs, high-vol coin (ATR pct > 67), R | +7 (3/6) | −41 (2/6) | −101 (0/6) | −398 (0/6) | −71 (1/6) |
| Longs, high market vol, R | +11 (2/6) | −34 (1/6) | −99 (1/6) | −284 (1/6) | −71 (1/6) |
| Shorts vs longs, R | +53 vs +43 | +60 vs −39 | long only | +51 vs −637 | long only |
| Longs pay funding, R a trade | 0.007 | 0.032 | 0.020 | 0.015 | 0.022 |

These families trade the same coins over the same years, so the rows are not independent evidence. Each is
consistent across years within a family, though. The crowded-long gate is the one worth a trial. The other two
rows are kept as candidates for later versions, not for now: each extra rule is another trial.

## 7. Levers per gate check, ranked

Impact is the in-sample change for trend unless noted. "Trials" is what the lever adds to n_trials.

| Check | Lever | Impact | Trials | Notes |
|-------|-------|--------|--------|-------|
| dsr | Heat cap K 4 + 6 entries a day (risk engine as designed) | Sharpe 0.34 → 0.67; DSR 0.80 → 0.95 (median) | 0 | Needs real β; F0 blocks β before 2025 |
| dsr | Turn off the volatility multiplier for trend | keeps 0.76 instead of 0.59 at K 4 | 0 | Owner decision on a risk rule |
| dsr | Crowded-long gate | Sharpe 0.67 → 0.90 at K 4 | 1 | Needs a breadth feature (analysis@1.1.0) |
| dsr | Exit changes (stop, trail, target, time) | ≤ +0.05 Sharpe | 1 each | Not worth a trial |
| ci_low | Heat cap (drops late cluster entries) | +0.098 → +0.183 R | 0 | Fewer trades, but more independent days |
| ci_low | Crowded-long gate | +0.098 → +0.167 R (no cap) | 1 | |
| alpha | Fix the BTC benchmark (F0) | measures the check at all | 0 | Today 500 of 2,164 days |
| costs_2x | trend: already passes | — | — | Costs are 14% of gross |
| costs_2x | pattern_4h: stop ≥ 3–4 ATR(4h) | −0.089 → −0.015 R | 1 | Still fails; family-level problem |
| costs_2x | dow / htf: gate longs, cut funding | dow +0.055 R at 2× (crowded + market vol + 10-day time stop) | 1–2 | Fails DSR anyway |
| sample_size | Raise the mean (above); add BTC/ETH (F0) | trend n_req 908 → 241–294 at K 4 | 0 | Cap cuts n but cuts n_req more |
| placebo | Build a 4h placebo (open item 11) | pattern_4h only | 0 | Engineering |

## 8. Plan: what to run first and what result justifies paper

**Data scope for backfills (owner decision, 7 Dec 2026):** fetch backtest data only for the top 30 coins by market
cap as of now; extend later if needed. The list is frozen in `tables/backtest_universe_top30_mcap_2026-12-07.csv`
(`scripts/09_top30_mcap.py`, from a saved CoinGecko snapshot).

- **Left out:** stablecoins, wrapped and staked copies, gold tokens, and coins with no Binance USDT-M perp
  (LEO, CRO, OKB and others).
- **History:** 28 of the 30 already have bars and funding in market.db from 2021 or from their listing. Only
  BTCUSDT and ETHUSDT are missing (F0).
- **Short histories:** five listed their perp in 2025–26 (JST, HYPE, CC, BTW, GRAM), so they add little history.
  Five more listed in 2022–24 (QNT, SUI, PEPE, ENA, TAO).
- **What this scope means:** it decides what to download. It does not change the families' universe, which stays
  perp_core.
- **If it becomes a backtest universe:** today's top 30 are survivors. Coins that fell out or delisted (LUNA, FTT
  and others) are missing, which flatters long results.

1. **Backfill BTCUSDT and ETHUSDT** (1h/4h/1d bars, funding, perp_core rows from 2021). Under the top-30 scope
   this is the whole candle backfill. Rerun trend@1.0.0 with the
   runner as it is. Expect a few more trades on the two cheapest perps and a real alpha check. 0 trials.
2. **Run trend@1.0.0 through the risk engine.** Size and reject through `checkDraft` (open item 12): heat 3% with
   60-day β, 6 entries a day, listing age, cost check. Use a pre-registered tie-break at the same close (most
   liquid first is my suggestion; it is also the cheapest to trade). Volatility multiplier off for trend. 0 trials.
   - **Justifies keeping it on paper and starting the clock to live_half:** all six checks pass at N 1 on this run,
     with ci_low > 0 in both 2021–23 and 2024–26.
   - **If DSR lands at 0.93–0.95** (my median is 0.953): keep paper, do not register more versions to chase it, go
     to step 3.
3. **Register and backtest `trend@1.1.0`** = trend@1.0.0 + no new long when > 60% of that day's perp_core closes
   above its EMA 200. Needs the breadth value as an engine output (analysis@1.1.0); families do not compute
   indicators. Run it through the same risk engine. 1 trial (N 2).
   - **Justifies paper:** all six checks at N 2; DSR ≥ 0.95 under the pre-registered order; the gain over @1.0.0
     present in both halves; 4 of 6 years positive or better.
   - It then trades on paper next to @1.0.0. The paper period is its only clean out-of-sample test, because the
     gate was found on the full sample.
4. **Backfill open interest and backtest `oi_spike@1.0.0` as registered** (n_trials already 1).
   - **Data:** `data/futures/um/daily/metrics/<SYMBOL>/<SYMBOL>-metrics-<YYYY-MM-DD>.zip` on data.binance.vision.
     Columns `create_time, sum_open_interest` (contracts), `sum_open_interest_value` (USD), plus top-trader and
     taker long/short ratios. 288 five-minute rows a day; some 5-minute gaps (the family accepts samples up to
     30 minutes old).
   - **Coverage:** BTCUSDT from 2020-09-01, alts from 2021-12-01. Daily files only, about 11 KB each.
   - **Scope:** the top-30-by-market-cap list only: about 45,000 files, about 0.5 GB. For comparison, perp_all would
     be at most about 1 million files, roughly 10 GB.
   - **What the scope costs oi_spike:** the family is designed for perp_all and low caps. On 30 large coins it
     will fire less and test a different market, so treat that backtest as a first look, not the verdict.
   - **Runner work:** fixed-R targets (oi_spike has a 2 R target; open item 10) and the 1h placebo.
   - **Without the archive:** live collection runs only since 4 Dec 2026 on 30 instruments. The family would need
     about 3–4 years of live OI to reach a few hundred signals.
   - **Justifies paper:** the same six checks at N 1 on Dec 2021 – Dec 2026.
5. **Park dow and htf_candle, retire confluence and pattern_4h@1.0.0.** No new versions for them now.
   - pattern_4h@2.0.0 only with a stop of at least 3 ATR(4h), after the CDL backfill and the 4h placebo.
   - Write each verdict into PROGRESS.md's evaluation backlog.

**Trial budget:** steps 1, 2 and 4 add nothing; step 3 adds one. If trend@1.1.0 fails, stop. A third trend
version needs an annual Sharpe of 1.06 (N 3), and nothing in this data reaches it.

## 9. Caveats

- **In-sample:** every filter and cap here was evaluated on the same 2021–2026 window it is reported on. I tried
  80 variants and filter combinations across five families (`tables/exit_whatifs.csv`,
  `tables/candidates.csv`). Treat the improvement sizes as optimistic.
- **The heat cap is an approximation:** a position count per direction with β fixed at 1 (K 6) or about 1.4
  (K 4). The real cap weights by each symbol's 60-day β to BTC, which F0 prevents before 2025.
- **Liquidity is not modelled:** the simulator ignores the risk engine's liquidity, leverage and listing-age
  checks, which would trim the thin squeeze trades (F3) that both help and hurt.
- **Ordering decides borderline passes:** for trend@1.0.0 at K 4, 57% of tie-break orders pass DSR. The order at a
  close must be fixed before the risk-engine run, not chosen after seeing results.
- **Bootstrap seed:** ci_low uses a different random generator from the ledger; it matches to about ±0.003.

## 10. Evidence and how to reproduce

All scripts are read-only on `data/market.db` (`mode=ro`) and the backtest folders. Run them with the falcon conda
Python (3.12, pandas, scipy) from `scripts/`, in order:

| Script | Produces | Report sections |
|--------|----------|-----------------|
| `common.py` | paths, run folders, exit templates, loaders, day-block bootstrap | — |
| `01_enrich.py` | `data/evaluation/family-gate-2026-12/trades_enriched.parquet` (MAE/MFE, regime, liquidity, listing age per trade), `market_daily.parquet` (index, breadth, vol) | 2, 4 |
| `sim.py` | runner replica, daily mark-to-market series, DSR, gate | 2, 4, 5 |
| `02_variants.py <family>` | simulator validation, exit what-ifs: `tables/variants_<family>.csv`, `tables/exit_whatifs.csv` | 2, 4 |
| `03_decompose.py` | `tables/decomp_<family>.csv`, `mae_mfe.csv`, `mfe_reach.csv`, `concentration.csv` | 3, 4 |
| `04_dsr_hurdle.py` | `tables/dsr_hurdle.csv` (Sharpe needed by N), `mean_hurdle.csv` | 1, 4, 8 |
| `05_crosstab.py` | `tables/crosstab.csv` (side × regime × year) | 4, 6 |
| `06_candidates.py` | `tables/candidates.csv` (filters, heat cap, volatility multiplier, all families) | 4, 5 |
| `07_trend_overlay.py` | `tables/trend_overlay.csv` (K × 51 orders), `trend_overlay_gate.csv` (placebo, alpha) | 5 |
| `08_concurrency.py` | `tables/concurrency.csv` (R by positions already open) | 1, 5 |
| `09_top30_mcap.py` | `tables/backtest_universe_top30_mcap_2026-12-07.csv` (backfill scope, what market.db holds per coin) | 8 |
| `10_combine.py` | `tables/combine_agreement.csv`, `combine_corr.csv`, `combine_blends.csv` (do families that agree make trend better?) | — |
| `11_price_action.py a` / `b` | `tables/pa_signal_info.csv`, `pa_signal_splits.csv` (what pattern_4h's signals predict), `pa_textbook.csv` (pin bar and engulfing, textbook execution, placebo) | 11 |
| `12_timeframe_costs.py` | `tables/timeframe_costs.csv` (ATR % and cost per R on 15m/1h/4h/1d) | 12 |
| `13_ytc_book.py` | `tables/ytc_setups.csv`, `ytc_portfolios.csv`, `data/evaluation/family-gate-2026-12/ytc_trades.parquet` (book setups by situation, routed portfolios) | 12 |
| `14_limit_entries.py` | `tables/limit_entries.csv` (fill rate, adverse selection), `limit_entries_portfolio.csv` | 13 |
| `15_oi_download.py download` / `parse` | `data/raw/binance_metrics/` (archive zips), `data/evaluation/family-gate-2026-12/oi_1h.parquet` | 14 |
| `16_funding.py` | `tables/funding_deciles.csv`, `funding_trend_filter.csv`, `funding_stream.csv` | 14 |
| `17_trend_funding_filter.py` | `tables/trend_funding_filter_portfolio.csv` | 14 |
| `18_oi.py` (`b` skips part A) | `tables/oi_spike_asregistered.csv`, `oi_information.csv`, `oi_trend_split.csv` | 14 |
| `19_retail_contrarian.py` | `tables/retail_contrarian.csv` | 14 |
| `20_backfill_long_short.py` | market.db `long_short_ratio` (writes the live DB; owner OK 7 Dec) | 15 |
| `21_retail_ls_parity.py` | `tables/retail_ls_parity.csv` | 15 |
| `22_two_week_review.py` | `tables/two_week_bands.csv`; the 21 Dec review | 16 |

Data facts quoted in section 3 can be checked with:

```sql
-- F0: BTC/ETH bars and perp_core membership (market.db, read-only)
SELECT instrument_id, tf, count(*), datetime(min(open_time)/1000,'unixepoch') FROM candles
 WHERE instrument_id IN ('binance-usdm:BTCUSDT','binance-usdm:ETHUSDT') AND tf='1d' GROUP BY 1,2;
SELECT instrument_id, datetime(valid_from/1000,'unixepoch') FROM universe_members
 WHERE universe='perp_core@binance-usdm' AND instrument_id IN ('binance-usdm:BTCUSDT','binance-usdm:ETHUSDT');
-- perp_core on 1 Jan 2023 (no BTC, no ETH)
SELECT group_concat(instrument_id, ' ') FROM universe_members WHERE universe='perp_core@binance-usdm'
 AND valid_from <= 1672531200000 AND (valid_to IS NULL OR valid_to > 1672531200000);
-- live OI collected so far
SELECT count(DISTINCT instrument_id), datetime(min(ts)/1000,'unixepoch') FROM open_interest;
```

## 11. Why the candle and price-action families lose (added 7 Dec 2026)

Question from the owner: price action and candle patterns are a strong method, so why do pattern_4h and htf_candle
fail? Two inputs:
- A study note on Lance Beggs, *The YTC Price Action Trader* (2010, 624 pages, read in full by a separate agent):
  `beggs_study_note.md` next to this report.
- `scripts/11_price_action.py`, diagnostic only (no family version, no gate trial).

### 11.1 What the book's method is

- Beggs never treats a candle pattern as a signal on its own. He says the meaning of a bar depends on where it is.
- His order of importance:
  1. Higher-timeframe support/resistance zones, few and chosen by hand.
  2. Trend from swing points (not moving averages).
  3. Strength or weakness of the latest move into the zone.
  4. One of five setups that fits that environment (test of a level, breakout failure, breakout pullback, simple or
     complex pullback).
  5. Only then a lower-timeframe candle as the entry trigger.
- Execution:
  - A stop order where the trapped side would have to get out. No market orders.
  - The stop goes beyond the structure.
  - First target is the next swing. Skip the trade when reward to that target is below 1 R.
  - Half the position exits at the first target; the rest trails behind swings.
- He gives no backtest statistics and says much of the edge is judgement (which levels matter, what is a stall).
- His markets are intraday GBP and index futures: 30 min for structure, 3 min to trade.

### 11.2 What our families actually test

| Book element | pattern_4h@1.0.0 | htf_candle@1.0.0 |
|--------------|------------------|------------------|
| Candle shape | None: CDL patterns are not stored, so the trigger is "wick through a level, body back above" | Weekly bar built from 7 daily bars: closes above last week's high, or reclaims last week's low |
| Higher-TF zones | Any of 8 level kinds on 3 timeframes, unranked; fires on 3.9 of every 100 4h bars | Last week's high/low only |
| Trend | Daily Dow state, used only to block one side | None |
| Strength/weakness of the approach | None | None |
| Setup type | None | None |
| Entry | Market at the next open | Market at the next open |
| Stop | 1.5 ATR, not the structure | 2 ATR |
| Target and management | No target; 2 ATR trail | No target; 4 ATR trail |

So neither family is the book's method. They test whether a candle at a level, plus a light trend filter, predicts
anything. The answer is no (below).

### 11.3 pattern_4h's own signals predict nothing before costs

Directional move from the next open to the close 6 bars (1 day) later, in ATR of the signal bar. The baseline is the
same move after every bar of the same coin. 72,255 signals (`tables/pa_signal_info.csv`, `pa_signal_splits.csv`).

| Cut | n | Excess move after 1 day | 95% CI | Round-trip cost |
|-----|---|-------------------------|--------|-----------------|
| All signals | 72,255 | +0.002 ATR | −0.026 to +0.030 | 0.072 ATR |
| Longs | 29,290 | −0.014 ATR | −0.069 to +0.041 | 0.068 ATR |
| Shorts | 42,965 | +0.012 ATR | −0.043 to +0.068 | 0.075 ATR |

- **The signal carries no information.** Costs are 0.07 ATR and the edge is about zero.
- **A nicer-looking candle does not help.** Longs with a 50–66% rejection wick are worse (−0.081 ATR). Closing in
  the top quarter of the bar changes nothing (−0.017).
- **Level quality barely matters.** 1w levels are best for longs (+0.129 ATR, n 1,001, CI −0.009 to +0.264); the rest
  are near zero.
- **Trend matters more than the candle.**
  - Longs against the trend (EMA50 < EMA200): −0.081 ATR after 1 day, −0.227 after 3 days.
  - Longs with the trend: +0.015 and +0.139.
  - The with-trend gain is mostly the trend family's own edge (momentum), not the rejection candle.
- **The book-like subset** (wick > 50%, close in the top quarter, with the trend, at a 1d/1w level): longs +0.047 ATR
  after 1 day, n 1,130, CI −0.085 to +0.171. Not distinguishable from zero.

### 11.4 Textbook candle patterns with textbook execution also lose

Pin bar and engulfing, defined the usual way, on every bar of the cached perp_core series (2021 to Dec 2026):
- **Stop:** 0.1 ATR beyond the pattern bar.
- **Exit:** target 2 R, else a time exit after 2 days (4h) or 10 days (1d).
- **Entry:** market at the next open, or a stop order past the pattern bar ("confirm").
- **Context:** at a 20-bar low or high, and with or against the EMA50/200 trend.
- **Placebo:** the same coin, side, stop distance and exits at a random bar.

Full table: `tables/pa_textbook.csv`.

| TF | Pattern | Entry | n | Gross R | Placebo gross R | Cost R | Net R | Net 95% CI |
|----|---------|-------|---|---------|-----------------|--------|-------|------------|
| 1d | engulfing | confirm | 10,859 | +0.090 | +0.030 | 0.025 | +0.065 | −0.011 to +0.144 |
| 1d | engulfing | market | 15,457 | +0.072 | +0.010 | 0.027 | +0.045 | −0.026 to +0.120 |
| 4h | engulfing | confirm | 123,258 | +0.030 | +0.002 | 0.062 | −0.032 | −0.062 to −0.002 |
| 4h | engulfing | market | 175,993 | +0.019 | +0.001 | 0.070 | −0.051 | −0.078 to −0.024 |
| 4h | pin bar | confirm | 70,547 | +0.007 | +0.004 | 0.066 | −0.059 | −0.095 to −0.024 |
| 4h | pin bar | market | 102,680 | −0.001 | −0.011 | 0.078 | −0.079 | −0.113 to −0.045 |
| 1d | pin bar | confirm | 5,562 | −0.068 | +0.014 | 0.029 | −0.097 | −0.179 to −0.015 |
| 1d | pin bar | market | 8,068 | −0.070 | +0.017 | 0.033 | −0.103 | −0.176 to −0.022 |

- **On 4h, costs are larger than the edge.**
  - Patterns beat the placebo by 0.00 to 0.03 R gross.
  - Costs are 0.06 to 0.08 R, because the pattern stop is only 3–4% of price.
  - Across the 16 combinations of pattern, entry and context on 4h, one is positive: engulfing, confirm, at a level,
    with the trend, +0.016 R (CI −0.071 to +0.106).
- **Pin bars lose on both timeframes**, worse than a random entry on 1d. A long wick at a 20-bar low is more often
  the start of a breakdown than a rejection.
- **Daily engulfing is the one faint lead.** +0.045 to +0.065 R net, CI touching zero.
  - With-trend placebos also make +0.065 to +0.086 R gross. So part of it is trend drift that the trend family
    already earns.
  - Its edge over the placebo is +0.06 R gross.
  - A big up bar that swallows the previous bar is close to a one-bar breakout, so it is likely to overlap with trend.
- **Waiting for confirmation helps slightly** (about +0.02 R net in three of the four rows, +0.006 for daily pin
  bars). The stop order does not fill on about 30% of signals. Beggs makes this point too: enter by stop order past
  the trapped traders, not at market.

### 11.5 Why we cannot make it work: the five reasons

1. **We never tested the method in the book.** Both families are "a candle shape near a level". In the book, that is
   the last and least important layer. The layers that carry his edge are missing: chosen zones, swing-based trend,
   strength into the zone, setup type, stop entry, structure targets and the R:R ≥ 1 skip rule.
2. **A candle alone carries close to no information on 4h/1d altcoin perps.** This was measured three ways, all at
   about zero: pattern_4h's signals, textbook pin bars, and engulfing beyond trend drift. That matches the book's own
   claim; it does not contradict it.
3. **On 4h, costs need more edge than candles give.**
   - A structural stop is 3–4% of price, so a 0.24% round trip is 0.06–0.08 R a trade before funding.
   - The candle signals earn 0–0.03 R gross.
   - On 1d the cost share falls to 0.02–0.04 R. That is why the only lead is daily.
4. **The part that may hold an edge is judgement.** The book's level pruning, stall reading and scratch exits have no
   thresholds. A mechanical version is a different strategy with many free parameters. Every parameter tried is a
   DSR trial. A mechanical failure would not disprove his method, and a fitted success would not prove it.
5. **What does show up in our data is context, not candles.** Trend side, crowded breadth and coin volatility move
   results in every family (section 6), much more than any candle shape. This is the book's ordering again.

### 11.6 If we test price action again: one fair attempt

Not a new version now (this evaluation registers none); a candidate for the plan, owner's call:
- **One new family, `ytc_lite@1.0.0`, parameters fixed from the book before any run.** One trial.
  - Structure on 1d, trades on 4h.
  - Swing points: 2 bars each side, used only from 2 bars later.
  - The top 3–5 daily S/R zones ranked by how fast price left them.
  - Trend state from swings.
  - Setups: test of the zone and breakout failure only.
  - Entry: stop order past the trigger bar.
  - Stop beyond the zone.
  - First target is the next 4h swing. Skip the trade when reward is below 1 R.
  - Half exits at the first target; the rest trails swings.
  - The risk engine's heat cap and crowded gate on.
- **Needs before it:**
  - The 4h placebo (open item 11).
  - A swing and zone engine feature. Today's levels are unranked and too many.
  - The BTC/ETH backfill from plan step 1.
- **Paper criteria:** same gate as section 8. The hurdle is the N = 1 DSR (annual Sharpe about 0.7) on its own
  daily returns, and correlation of daily R with trend below 0.5. Correlation must be low or it adds nothing to the
  book (`10_combine.py`).
- **Cheaper first check (zero trials, research only):** run 11_price_action with the book's two setups at ranked
  daily zones and measure gross edge over the placebo. If it does not clear 0.08 R gross on 4h, do not build the
  family.

## 12. The book's setups, each used in its own market situation (added 7 Dec 2026)

The owner asked for more than trend@1.0.0: several strategies, each traded only in the situation it suits, to make
more money. That is the book's own design. Beggs assigns each setup to an environment (p.250–255). Research only:
`scripts/12_timeframe_costs.py`, `scripts/13_ytc_book.py`. No version registered.

### 12.1 Why not 15m or 1h

A structural stop is about 1 ATR of the trading timeframe. One round trip costs 0.24% with taker fees and slippage
(`tables/timeframe_costs.csv`, top-30 coins, 2024–26):

| Trading TF | ATR(14), % of price | Cost per trade, 1-ATR stop | All-maker cost (limit in and out) |
|------------|---------------------|----------------------------|-----------------------------------|
| 15m (one week of data) | 0.72% | 0.33 R | 0.06 R |
| 1h | 1.16% | 0.21 R | 0.03 R |
| 4h | 2.39% | 0.10 R | 0.02 R |
| 1d | 6.28% | 0.04 R | 0.01 R |

- Every candle edge we measured is 0–0.06 R gross (section 11). On 1h, costs alone are 0.21 R.
- Beggs says the same: higher costs need higher timeframes. A 6-pip swing against a 2-pip spread is not a business
  (p.454).
- The weekly candle (htf_candle) has the opposite problem: few signals, all at the same Sunday close.
- **Trading TF chosen: 1d**, with fills and stops on the 1h path. That is the book's daily / 4h / 1h set moved up
  one step for costs.
- **The one lever for lower timeframes is limit orders.** Limits in and out cut 1h costs to 0.03 R. Beggs's own
  entries are limits at a stall. It needs a fill model that handles missed fills and adverse selection; not tested
  here.

### 12.2 What was built

All rules were fixed from the book before any run. The script's docstring has every number.
- **Situation**, from 2-bar swing pivots usable 2 bars later:
  - up = higher highs and higher lows;
  - down = the mirror;
  - range = anything else.
- **Setups**, each long and short:

| Setup | Situation it is allowed in (book) | Rule in brief |
|-------|-----------------------------------|---------------|
| breakout | any | trend@1.0.0 |
| bpb | with trend | first pullback after a trend@1.0.0 breakout; stop order at the high of the last down-close bar; stop under the pullback; trail 3 ATR |
| pb | with trend | pullback after the leg high that holds above the last swing low; stop order at the last down-close bar's high; T1 = leg high; skip if reward to T1 < risk |
| tst | range | weak approach into range support; stop order at the test bar's high; T1 = range middle, T2 = range top |
| bof | range, or uptrend at a swing low | close below the last swing low, back above within 3 bars; stop order at that bar's high; T1 = last swing high |

- **Management:** two halves. Half 1 exits at T1 and half 2 then moves to breakeven. Time stop after 10 bars without
  progress. Stop 0.25 ATR beyond the structure.
- **Validation:** the trade manager re-runs trend@1.0.0 exactly (982 trades, +0.098 R).

### 12.3 Results: each setup on its own, split by situation and period

Each candidate signal is scored alone, with no portfolio interaction (`tables/ytc_setups.csv`). Net R per trade:

| Setup | Situation | 2021–23 n | 2021–23 | 2024–26 n | 2024–26 | Gross R (2024–26) |
|-------|-----------|-----------|---------|-----------|---------|-------------------|
| pb | with trend | 1,028 | −0.174 (t −3.7) | 1,988 | −0.105 (t −2.5) | −0.080 |
| tst | range | 795 | −0.117 (t −2.5) | 1,445 | −0.080 (t −2.2) | −0.046 |
| bof | with trend | 192 | −0.191 (t −2.4) | 395 | −0.016 | +0.007 |
| bof | range | 436 | +0.020 | 828 | +0.020 | +0.053 |
| bpb | with trend | 371 | +0.018 | 366 | +0.058 (t 0.6) | +0.085 |
| bpb | range | 301 | +0.045 | 289 | −0.252 (t −2.9) | −0.230 |

- **The mechanical book loses before costs, not because of them.**
  - pb loses −0.08 to −0.15 R gross. Costs are only 0.025 R on daily.
  - 58% of pb trades hit the full stop and 27% reach T1, so expectancy is about −0.2 R.
  - Stops just under the pullback are too tight for daily altcoin pullbacks. Beggs notes 65–75% retracements are
    normal in volatile trends. Where the stop goes is a judgement call in the book, so this is the discretionary
    layer at work.
- **Only bpb with the trend and bof in a range are positive in both periods.** Both are under +0.06 R with t < 1:
  no proven edge.
- **Choosing cells from 2021–23 does not carry forward.**
  - Six cells were positive in 2021–23. Out of sample (2024–26), three of them turned negative.
  - The six together averaged −0.030 R a trade out of sample (candidate level, n weighted).

### 12.4 Results: routed portfolios against trend

One position per coin across setups; entries in fill order. K = 4 is the heat cap (median of 20 tie-break orders).
DSR uses N = 12, which counts every configuration scored in this section plus trend's two earlier trials
(`tables/ytc_portfolios.csv`).

| Portfolio | Cap | n | R per trade 2021–23 | R per trade 2024–26 | Annual Sharpe (all) |
|-----------|-----|---|---------------------|---------------------|---------------------|
| trend + crowded gate | K 4 | 280 | +0.176 | +0.335 | 0.86 |
| trend + crowded gate | none | 815 | +0.153 | +0.182 | 0.55 |
| trend@1.0.0 | K 4 | 330 | +0.120 | +0.218 | 0.63 |
| trend@1.0.0 | none | 982 | +0.094 | +0.102 | 0.34 |
| book routing + trend, crowded gate | K 4 | 1,088 | −0.055 | +0.036 | −0.07 |
| book routing + crowded gate | none | 4,793 | −0.109 | −0.001 | −0.21 |
| book routing, all setups | none | 5,477 | −0.118 | −0.055 | −0.41 |

- **Adding the book's setups to trend makes it worse.** They lose on their own. They also take the coin's slot, and
  under the heat cap they take a slot that a trend trade would have used.
- **The situation rule that does earn money is a market-level one:** no new longs when the market is crowded, plus
  the heat cap. It is positive in both periods, the best in 2024–26, and is the trend@1.1.0 candidate from section 8.

### 12.5 What this means for "different strategies for different situations"

- **The idea is right, but the switch has to use information the strategies don't already have.** What worked here:
  - market breadth (crowded or not);
  - how many correlated positions are already open.
  Single-coin swing structure did not.
- **Price-action setups made mechanical are a different, losing strategy on daily alts.** The book's claim is that
  the edge is the trader's read. This test is consistent with that claim and cannot settle it either way.
- **Next candidates with a real chance:**
  1. trend@1.1.0 (crowded gate + heat cap). Already planned.
  2. A second stream that is not price on the same coins: funding or open-interest positioning (oi_spike after the OI
     backfill).
  3. A limit-order execution study for trend entries: same signal, entries worked as limits for the next 1–2 days,
     the book's "wholesale" entry. Zero signal trials, only an execution change.

## 13. Limit-order ("wholesale") entries for trend@1.0.0 (added 7 Dec 2026)

The question: trend buys the breakout at the next open, which Beggs calls a late, retail entry. Do resting limit
orders do better? The same signals are used throughout; only the execution changes. Research only:
`scripts/14_limit_entries.py`.

**Variants**, all fixed before the run:
- Buy limit at the signal close minus 0.25, 0.5 or 1.0 ATR, valid 24 h, skipped if not filled.
- Buy limit at the broken channel level (the book's breakout-pullback entry), valid 72 h.
- Limit at 0.5 ATR, else market at the next open.

**Fill model:**
- A limit fills only when a 1h bar trades 5 bps through it; a touch is not a fill.
- Limit fills pay the maker fee with no slippage.
- Stop and trail are as trend@1.0.0, measured from the fill.

### 13.1 The fills pick the losers

Per signal (`tables/limit_entries.csv`). Every signal is also scored with a market entry, so the misses can be judged:

| Variant | Fill rate | Filled signals, R at market entry | Missed signals, R at market entry | Entry + exit cost |
|---------|-----------|-----------------------------------|-----------------------------------|-------------------|
| market | 100% | +0.006 | — | 0.010 R |
| limit at close − 0.25 ATR, 1 day | 71% | −0.073 | +0.197 | 0.006 R |
| limit at close − 0.5 ATR, 1 day | 49% | −0.145 | +0.154 | 0.006 R |
| limit at close − 1.0 ATR, 1 day | 21% | −0.261 | +0.077 | 0.007 R |
| limit at the broken level, 3 days | 67% | −0.180 | +0.382 | 0.006 R |

- **Strong adverse selection.** A limit fills when the breakout comes back, and those are the breakouts that fail.
  The breakouts that never come back are the winners, and a limit misses them.
- **On daily bars the cost saving is tiny:** 0.004 R a trade (0.010 → 0.006). It cannot pay for missing the
  runaways.
- The per-signal means are low because trend fires again every day it stays beyond the channel. The portfolio below
  takes one position per coin.

### 13.2 Portfolios

Net R per trade and annual Sharpe. The crowded gate + K 4 column is the trend@1.1.0 setting (median of 20 tie-break
orders). DSR uses N = 17 (`tables/limit_entries_portfolio.csv`).

| Variant | Plain: 2021–23 | Plain: 2024–26 | Plain: Sharpe | Crowded + K4: 2021–23 | Crowded + K4: 2024–26 | Crowded + K4: Sharpe |
|---------|----------------|----------------|---------------|-----------------------|-----------------------|----------------------|
| market (trend@1.0.0) | +0.094 | +0.102 | 0.34 | +0.177 | +0.348 | 0.86 |
| limit 0.25 ATR, 1 day | +0.117 | +0.015 | 0.23 | +0.288 | +0.210 | 0.84 |
| limit 0.5 ATR, 1 day | +0.221 | −0.001 | 0.33 | +0.258 | +0.164 | 0.69 |
| limit at the broken level, 3 days | +0.157 | −0.006 | 0.27 | +0.255 | +0.150 | 0.74 |
| limit 0.5 ATR, else market | +0.128 | +0.038 | 0.29 | +0.212 | +0.137 | 0.64 |
| limit 1.0 ATR, 1 day | +0.233 | +0.017 | 0.31 | +0.317 | −0.017 | 0.37 |

- **No limit variant beats market entries over the whole period**, plain or under trend@1.1.0's gate and cap.
- **Limits look better in 2021–23 and fail in 2024–26.** 2024–26 has been the stronger trend period, so missing
  the runaways cost the most there.
- **Decision: keep market entries for trend.** The book's wholesale entry fits fading trapped traders. It does not
  fit a breakout strategy, whose edge is the moves that never come back.
- **For 15m/1h trading:** limits cut costs to 0.03 R, but they bring the same adverse selection. That only helps a
  signal that has an edge before costs, and none of the candle signals tested in sections 11–12 does.

## 14. Funding and open-interest streams (added 7 Dec 2026)

Goal: a second money stream that does not read price on the same coins, so it diversifies trend. Research only.

**Data.**
- **Funding:** from market.db (perp_core, 2021–26).
- **Open interest and positioning:** downloaded from Binance's public archive for the frozen top-30 list
  (`scripts/15_oi_download.py`):
  - 44,882 daily files, 545 MB in `data/raw/binance_metrics`, git-ignored; nothing written to market.db;
  - 5-minute open interest, top-trader and all-account long/short ratios, and taker buy/sell ratio;
  - kept as hourly data in `oi_1h.parquet`;
  - coverage: alts from Dec 2021, BTC from 2021-01.
- **Trial count:** every configuration scored in sections 12–14 counts, so DSR uses N up to 20.

### 14.1 Funding (`scripts/16_funding.py`, `17_trend_funding_filter.py`)

- **Fading the crowd on funding has no edge.** Each day the stream shorted the top funding decile and bought the
  bottom one, holding 3 days: −0.002 R a trade in both periods (`tables/funding_stream.csv`).
- The funding deciles show no steady pattern. The top decile is below the market in 2021–23 and above it in 2024–26
  (`tables/funding_deciles.csv`).
- **As a trend filter, it helps.** Trend signals whose coin has 3-day funding in the market's top third earn about
  zero in both periods (`tables/funding_trend_filter.csv`):

| trend + crowded gate | 2021–23 | 2024–26 |
|----------------------|---------|---------|
| Top-third funding at signal | +0.018 R (n 108) | +0.082 R (n 90) |
| Other signals | +0.197 R (n 312) | +0.211 R (n 302) |

| Portfolio (K 4, median of 20 orders) | Annual Sharpe | R per trade | Sum R | DSR at N 19 |
|--------------------------------------|---------------|-------------|-------|-------------|
| trend + crowded gate | 0.86 | +0.255 | +71 | 0.61 |
| trend + crowded gate + funding filter | 1.05 | +0.331 | +83 | 0.75 |

- The filter was found on the same data it is scored on.
- Its story for shorts is weak: shorting a coin with high funding should be good, yet those shorts also earned
  about zero.
- Better used as a shadow log than as a new version now.

### 14.2 oi_spike@1.0.0 as registered (`scripts/18_oi.py`, part A)

1,153 trades on the top-30 coins, 1h bars, 2 ATR stop, 2 R target (`tables/oi_spike_asregistered.csv`):

| Regime | 2021–23 n | 2021–23 R/trade | 2024–26 n | 2024–26 R/trade |
|--------|-----------|-----------------|-----------|-----------------|
| spot_led_build (long) | 525 | −0.116 | 441 | −0.016 |
| short_squeeze_fuel (long) | 101 | −0.034 | 58 | +0.043 |
| crowded_long_trap (short) | 0 | — | 28 | −0.033 |
| all | 626 | −0.103 | 527 | −0.010 |

- **Gross edge is about zero (+0.002 R); costs are 0.062 R.** This is the 1h cost problem from section 12.1.
- **Verdict: retire oi_spike@1.0.0 on this universe.** It was designed for low caps (perp_all), which the owner's
  top-30 data scope leaves out. A low-cap test needs a wider download.

### 14.3 What positioning predicts (`scripts/18_oi.py`, parts B and C)

Each coin is compared with its own last 90 days. The table shows the directional move over the next 7 days, in
daily ATR (`tables/oi_information.csv`):

| Feature (quintile 1 → 5) | 2021–23 | 2024–26 | Consistent? |
|--------------------------|---------|---------|-------------|
| All-account long/short ratio (mostly retail) | +0.32 → −0.19 | +0.35 → +0.04 | **yes: when retail is unusually short the coin rises** |
| Top-trader position ratio | U-shaped | rises with the ratio | no |
| Taker buy/sell ratio | mixed | mixed | no |
| OI change over 3 days | flat | rises with OI | no |

- **The retail effect is not momentum in disguise.** It holds within every recent-price bucket in both periods.
  When retail is unusually short (z < −1), the next 7 days average +0.43 / +0.14 / +0.38 ATR in down / flat / up
  markets (2021–23) and +0.28 / +0.26 / +0.46 (2024–26). The normal level is −0.01 to +0.21.
- **Trend breakouts on a big OI build are the weakest.** trend@1.0.0 trades on the top-30 coins
  (`tables/oi_trend_split.csv`):
  - OI up > 5% over 3 days at the signal: −0.145 / +0.071 R (n 69 / 135).
  - OI flat: +0.333 / +0.329 R (n 46 / 94).
  - Small samples, but this is the same crowding story as funding and breadth.

### 14.4 Retail-contrarian stream (`scripts/19_retail_contrarian.py`, one trial)

**Rule**, fixed from 14.3 before the run:
- Long at the next open when the coin's all-account long/short ratio is more than 1 SD below its 90-day mean.
- 3 ATR stop; exit after 7 days; long only.
- Top-30 coins that have daily frames (27).

| Config | Period | n | R/trade | t | Annual Sharpe | DSR (N 20) |
|--------|--------|---|---------|---|---------------|------------|
| plain | 2022–23 | 514 | +0.111 | 2.9 | 1.05 | — |
| plain | 2024–26 | 1,263 | +0.055 | 2.5 | 0.79 | — |
| plain | all | 1,777 | +0.071 | 3.7 | 0.86 | 0.59 |
| K 4 | all | 862 | +0.070 | 2.4 | 0.76 | 0.50 |

- **By year:** −6, +63, +62, +7 and +0 R (2022–2026). **The edge was in 2023–24 and has faded to about zero in
  2025–26.**
- **Broad, not one coin:** 20 of 27 coins are positive. The largest is XLM at +18 R.
- **It diversifies trend.** Correlation of daily returns with trend + crowded gate + K 4 is 0.17. The two combined
  at equal risk per trade (from Mar 2022, when the ratio's z-score exists):

| Period | trend + crowded + K4 Sharpe | retail K4 Sharpe | Combined Sharpe | Combined DSR (N 20) |
|--------|-----------------------------|------------------|-----------------|---------------------|
| 2022–23 | 1.18 | 1.19 | 1.49 | 0.53 |
| 2024–26 | 1.15 | 0.75 | 1.23 | 0.64 |
| all | 1.16 | 0.86 | **1.32** | 0.86 |

### 14.5 Verdict and plan

| Item | Verdict |
|------|---------|
| Funding fade stream | Drop: no edge |
| oi_spike@1.0.0 | Retire on top-30; a low-cap test needs a perp_all OI download |
| Funding top-third filter on trend | Shadow-log on paper; no version yet |
| OI build at breakout as a trend filter | Shadow-log; samples too small |
| Retail-contrarian stream | The best diversifier found. Positive in both periods and broad across coins, but it faded to zero in 2025–26. Paper or shadow first |
| trend@1.1.0 (crowded gate + heat cap) | Still the first thing to promote |

- **None of these passes DSR at the honest trial count.** The combined trend + retail portfolio reaches 0.86. A
  higher in-sample Sharpe will not fix this; forward evidence will.
- **Proposed next step:**
  1. Run trend@1.1.0 on paper.
  2. Run the retail-contrarian rule as a paper family, `retail_ls@1.0.0`, with the parameters above. It is its own
     family, so its ledger N is 1, but this report's N of 20 is the honest count.
  3. Log the two trend filters (funding top third, OI build > 5%) as shadow fields on every trend signal.
  4. Judge all three after 3 months on paper.

## 15. retail_ls@1.0.0 as built, and the paper start (added 7 Dec 2026)

The plan in §14.5 is now running:
- trend@1.1.0 has been on paper since 08:28 UTC; trend@1.0.0 is paused.
- retail_ls@1.0.0 is built and goes on paper next.
- The shadow fields ride on every trend@1.1.0 signal.

This section checks that retail_ls as built is the rule §14.4 tested.

**Data.**
- The long/short ratio is now stored in market.db: table `long_short_ratio`, migration 0006.
- `scripts/20_backfill_long_short.py` loaded 1.10 M hourly samples for 40 coins from the archive, covering 2021-12 to
  2026-12-06. Only the last 150 days were downloaded for the 10 perp_core coins outside the top-30 list.
- The live sync tops it up every 5 minutes.
- Archive and API agree:
  - same timestamps, with zero shift; ±5 minutes is 20 times worse;
  - median difference 0.0004, because the API rounds to 4 decimals.

**Parity with the research rule** (`scripts/21_retail_ls_parity.py`, `tables/retail_ls_parity.csv`):
- On 4,866 coin-days, the z-score from the TypeScript snapshot equals the research `gls_z` to 2e-12.
- Every research signal day on a perp_core coin is a runner signal.
- There are 21 extra runner signals. They fall on 1–5 Dec (past the research data) or on BTC in early October 2025,
  where the research needed 90 days of candles first.

**Backtest** (`pnpm backtest -- --family retail_ls@1.0.0 --from 2022-03-01 --to 2026-12-06`, point-in-time perp_core):

| Year | Trades | Mean net R |
|------|-------:|-----------:|
| 2022 | 157 | −0.039 |
| 2023 | 175 | +0.211 |
| 2024 | 184 | +0.109 |
| 2025 | 334 | −0.003 |
| 2026 | 369 | +0.012 |
| All | 1,219 | +0.045 (t 2.1) |

- **The promotion gate fails:**
  - ci_low −0.004;
  - DSR 0.584 at n_trials 4. `designTrials` is 4 because four positioning features were looked at.
- **What passes:** placebo, alpha (+9.7% a year, β 0.22) and 2× costs.
- **The fade seen in §14.4 is there:** 2025–26 is flat.

**A defect found on the way.** `exitTemplate.maxHoldBars` was declared but ignored by the backtest runner, the paper
exit manager and the placebo simulator.
- All three now exit at the close of the n-th bar, counting the entry bar.
- Before the fix, the placebo held random entries until the stop: placebo mean −0.85 R, a meaningless pass.
- After the fix, the placebo mean is −0.011 R, and the real mean still ranks first.
- No earlier family used `maxHoldBars`, so no earlier result changes.

**Live timing.**
- Binance publishes each 5-minute sample 10–15 minutes after its timestamp.
- So the scan at 00:00:15 sees 23 of the day's 24 hourly samples. The research used all 24.
- The effect on a 90-day z-score is small, but it is not zero.

**Judge after 3 months on paper:** trend@1.1.0, retail_ls@1.0.0, and the shadow filters.

## 16. Two-week checkpoint, 21 Dec 2026 (owner, 7 Dec: results in 2 weeks, not 3 months)

**What two weeks can and cannot show.**
- retail_ls makes about 14 trades in two weeks. Its net R per trade has a standard deviation of 0.73, so after 14
  trades the mean is known to about ±0.19 R. The edge being tested is +0.045 R.
- Three months (about 90 trades) gives ±0.08 R, which is not enough either. A t of 2 at +0.045 R needs about 1,000
  trades.
- So neither checkpoint can prove an edge. Two weeks can show whether paper behaves like the backtest. The rules below
  are fixed now, before any paper trade.

**Bands** (`scripts/22_two_week_review.py bands`, `tables/two_week_bands.csv`):
- One window per start day from 2024-01-01: the trades opened in the window, valued at its last daily close. Open
  trades are marked to that close, net of entry costs.
- Source runs:
  - retail_ls: §15.
  - trend@1.1.0: `pnpm backtest -- --family trend@1.1.0 --from 2021-03-01 --to 2026-12-06`. 813 trades, +0.174 R,
    95% CI of the mean +0.058 to +0.298, Sharpe 0.58. The gate fails on DSR: 0.805 at n_trials 2.

| Family | Measure | 5th pct | Median | 95th pct |
|--------|---------|--------:|-------:|---------:|
| retail_ls@1.0.0 | trades opened | 2 | 11 | 23 |
| retail_ls@1.0.0 | sum of R | −5.4 | −0.1 | +6.9 |
| trend@1.1.0 | trades opened | 0 | 4 | 16 |
| trend@1.1.0 | sum of R | −2.9 | 0.0 | +7.2 |

- The backtests ignore the risk engine. Live, both families share these limits:
  - 0.5% risk per trade;
  - a 3% heat cap, about 6 open trades;
  - 6 new entries a day;
  - loss stops at 3 R a day and 6 R a week.
- So paper will take fewer trades than the bands show. A trade count below the band is expected, not a failure.

**The review on 21 Dec:**
1. Replay the window on stored data with the same code:

       pnpm backtest -- --family <version> --from 2026-12-07 --to 2026-12-21

2. Run the review against that replay:

       python 22_two_week_review.py review <version> <paper start> 2026-12-21 <replay run dir>

   The paper starts are trend@1.1.0 2026-12-07T08:28 and retail_ls@1.0.0 2026-12-07T09:02.

**Rules, per family.**

| Check | Pass | If it fails |
|-------|------|-------------|
| Signal parity: live signals vs the replay's | Equal | A plumbing bug. Find and fix it before anything else counts. Allowed difference: retail_ls days with z within 0.05 of −1, because the live scan sees 23 of 24 hours (§15). |
| Entry slippage, median | ≤ 14 bps (2× the 7 bps model) | The backtest costs are too low. Re-cost before trusting any result. |
| Sum of R | ≥ the 5th percentile | Pause the family and look for what differs from the backtest. |

- A sum above the 95th percentile promotes nothing. The promotion gate still needs DSR ≥ 0.95, and only more trades
  can give that.
- Smoke test on 7 Dec, using trend@1.0.0's open BCH short: −0.15 R at the 6 Dec close, and 1.2 bps entry slippage
  against the 7 bps model.
