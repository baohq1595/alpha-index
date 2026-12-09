---
title: "Source: alpha-index family-gate evaluation (Dec 2026)"
type: source
summary: Our own backtests on Binance USDT-M perps that test candle patterns, the book's five setups, limit entries and positioning streams; every crypto number in this wiki comes from here.
chapter: ""
pages: "n/a"
tags: [source, backtest, crypto, evidence]
codability: n/a
evidence: "This is the evidence source; cited across the wiki as fg §N"
sources: [fg]
updated: 2026-12-09
---

# Source: alpha-index family-gate evaluation (Dec 2026)

**Our own read-only evaluation of what makes a signal family pass the desk's promotion gate. It is the second
source of this wiki: where the book says what a trader should do, this says what happened when we coded it on
crypto perps.**

## What it is

- Report: `docs/evaluation/family-gate-2026-12/report.md` in the alpha-index repo, written 7 Dec 2026, sections 1-16.
- Every number in it comes from a script in `scripts/` and a table in `tables/` next to the report. The report's
  section 10 maps each table to its script.
- In this wiki it is cited as `fg §N`, where N is the report section. Example: `(fg §12.3)`.

## Data and setting

- **Market:** Binance USDT-M perpetual futures, the `perp_core` universe (about 30 liquid coins, point in time).
- **Period:** 2021 to early Dec 2026. Results are split into 2021-23 and 2024-26 to see whether they hold out of
  sample (fg §12.3).
- **Known data defect:** BTC and ETH had no bars before 22 Jul 2025 in the database at the time, so most of the
  history is altcoins only (fg §3, F0).
- **Costs:** taker fee 0.05% a side and 7 bps slippage a side, so about 0.24% a round trip; funding paid or received
  on open positions (fg §2).
- **Units:** results are in R, the trade's initial risk (entry to stop). Gross R is the price move; net R subtracts
  fees, slippage and funding (fg §2).

## The promotion gate it measures against

A family reaches paper trading only if every check holds (fg §2):

| Check | Passes when |
|---|---|
| ci_low | the lower 95% bootstrap bound of mean net R per trade is above 0 |
| placebo | the real mean beats 95% of random entries 1-30 bars after each signal |
| alpha | the intercept of daily returns on the benchmark is above 0 |
| dsr | deflated Sharpe at least 0.95, where every trial tried raises the bar |
| costs_2x | mean net R stays above 0 with all costs doubled |
| sample_size | enough trades for the observed mean and spread |

The DSR check is why this wiki marks invented thresholds as **our choice**: each new parameter is a trial.

## What it tested that matters for price action

| Section | Question | One-line answer |
|---|---|---|
| fg §11.3 | Does a candle at a level predict the next day? | No: +0.002 ATR excess move over 72,255 signals, costs 0.07 ATR |
| fg §11.4 | Do textbook pin bars and engulfing bars make money? | Pin bars lose on 4h and 1d; daily engulfing is a faint lead that overlaps with trend drift |
| fg §11.5 | Why do our candle families lose? | They test the book's last layer only; candles carry ~no information; costs on 4h exceed the edge |
| fg §12.1 | Which timeframe can pay the costs? | 1d (0.04 R a trade for a 1-ATR stop); 1h costs 0.21 R |
| fg §12.3 | Do the book's five setups work on daily alts? | pb and tst lose before costs; bof in ranges and bpb with the trend are slightly positive, not proven |
| fg §12.4 | Does routing setups by situation beat the trend family? | No: adding them makes the portfolio worse |
| fg §13 | Are resting limit ("wholesale") entries better for breakouts? | No: limits fill mostly on the breakouts that fail |
| fg §6, §5 | What context matters? | Crowded markets (breadth above 60%) hurt every family's longs; the heat cap helps trend |
| fg §14-15 | Does crowd positioning work as a signal? | Retail long/short ratio contrarian: +0.045 R a trade, t 2.1, gate fail (ci_low just below 0) |

## How this wiki uses it

- The [crypto backtest evidence](crypto-backtest-evidence.md) page collects the numbers in one place.
- Each concept or setup page has a `Crypto notes` section and an `evidence` field in its frontmatter that cites
  the relevant section.
- The [signal builder guide](signal-builder-guide.md) turns the results into rules for the next family.

## Limits

- One coding of each idea. The book says its edge is judgement, so a mechanical loss does not disprove the book,
  and a fitted win would not prove it (fg §11.5, §12.5).
- Altcoin-heavy history, one venue, daily and 4h bars. Lower timeframes were priced but not traded (fg §12.1).
- Numbers are as of 7 Dec 2026. A later evaluation supersedes them: when you ingest one, update the pages and keep
  both numbers with their dates.

## Related

- [Source: The YTC Price Action Trader](source-ytc-price-action-trader.md): the book this evaluation tested.
- [Crypto backtest evidence](crypto-backtest-evidence.md): the results, organised by idea.
- [Crypto adaptation](crypto-adaptation.md): what changes when moving the method to crypto perps.
