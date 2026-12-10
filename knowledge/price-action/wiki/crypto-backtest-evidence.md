---
title: Crypto backtest evidence
type: synthesis
summary: What our backtests on Binance perps measured for each price-action idea (candles, the five setups, routing, limit entries, crowding, positioning), with the numbers and where they live.
chapter: ''
pages: n/a
tags:
- evidence
- backtest
- crypto
- setups
- candles
codability: n/a
evidence: fg §5, §6, §11-15 (7 Dec 2026); E024-E038 (9 Dec 2026); E039-E043 (10 Dec 2026)
sources:
- fg
updated: '2026-12-10'
---

# Crypto backtest evidence

**On 4h and daily altcoin perps, the book's lower layers (candles, mechanical setups, wholesale limit entries)
measured at or below zero. The context layers it ranks highest (market-wide crowding, how many correlated trades are
already open) were where the money was.**

All numbers are from the [family-gate evaluation](source-alpha-index-family-gate-2026-12.md), 7 Dec 2026. R = the
trade's initial risk. Net R includes about 0.24% round-trip costs and funding.

## 1. Candles carry almost no information

**A candle at a level** (the old pattern_4h family: wick through a level, body back; 72,255 signals on 4h; fg §11.3):

| Cut | Excess move 1 day later | 95% CI | Round-trip cost |
|---|---|---|---|
| All signals | +0.002 ATR | −0.026 to +0.030 | 0.072 ATR |
| Book-like subset: big wick, close in top quarter, with trend, at a 1d/1w level (longs) | +0.047 ATR | −0.085 to +0.171 | about 0.07 ATR |

- A nicer-looking candle did not help. Trend side mattered more than the candle: longs against the EMA50/200 trend
  lost −0.227 ATR after 3 days, longs with it made +0.139 (fg §11.3).

**Textbook patterns, textbook execution** (stop 0.1 ATR beyond the bar, 2 R target or time exit; fg §11.4):

| TF | Pattern | Entry | Net R | Net 95% CI |
|---|---|---|---|---|
| 1d | engulfing | stop order ("confirm") | +0.065 | −0.011 to +0.144 |
| 1d | engulfing | market | +0.045 | −0.026 to +0.120 |
| 4h | engulfing | confirm | −0.032 | −0.062 to −0.002 |
| 4h | pin bar | confirm | −0.059 | −0.095 to −0.024 |
| 1d | pin bar | market | −0.103 | −0.176 to −0.022 |

- Pin bars lost on both timeframes, worse than a random entry on 1d: a long wick at a 20-bar low more often starts a
  breakdown than a rejection.
- Daily engulfing is the one faint lead, and part of it is trend drift the trend family already earns.
- Stop-order confirmation helped by about +0.02 R; about 30% of those orders never filled.

This matches the book: a candle is the last, least important layer (see [candle classification](candle-classification.md)
and [lower-timeframe triggers](lower-timeframe-triggers.md)).

## 2. Costs decide the timeframe

Cost of one round trip for a stop of 1 ATR of the trading timeframe, top-30 coins, 2024-26 (fg §12.1):

| Trading TF | ATR, % of price | Taker cost | All-maker cost |
|---|---|---|---|
| 15m | 0.72% | 0.33 R | 0.06 R |
| 1h | 1.16% | 0.21 R | 0.03 R |
| 4h | 2.39% | 0.10 R | 0.02 R |
| 1d | 6.28% | 0.04 R | 0.01 R |

Every candle edge measured was 0 to 0.06 R gross, so only 1d leaves room. The book makes the same argument about
swing size versus costs (see [other markets and timeframes](other-markets-and-timeframes.md)).

## 3. The five setups, coded on daily alts

Each setup traded only in the situation the book assigns it. Trading TF 1d, fills on 1h, rules fixed from the book
before any run, two halves, T1 from structure, skip when reward to T1 is under 1 R (fg §12.2-12.3).

| Setup | Situation | Net R 2021-23 (n) | Net R 2024-26 (n) | Gross R 2024-26 |
|---|---|---|---|---|
| [pb](setup-pb.md) | with trend | −0.174 (1,028) | −0.105 (1,988) | −0.080 |
| [tst](setup-tst.md) | range | −0.117 (795) | −0.080 (1,445) | −0.046 |
| [bof](setup-bof.md) | with trend | −0.191 (192) | −0.016 (395) | +0.007 |
| [bof](setup-bof.md) | range | +0.020 (436) | +0.020 (828) | +0.053 |
| [bpb](setup-bpb.md) | with trend | +0.018 (371) | +0.058 (366) | +0.085 |
| [bpb](setup-bpb.md) | range | +0.045 (301) | −0.252 (289) | −0.230 |
| [cpb](setup-cpb.md) | — | not tested | not tested | — |

- **pb and tst lose before costs.** 58% of pb trades hit the full stop; stops just under a daily alt pullback are
  too tight (fg §12.3).
- **Only bof in a range and bpb with the trend are positive in both periods**, and neither has t above 1.
- **Picking cells from 2021-23 did not carry forward:** of six positive cells, three turned negative in 2024-26.

## 4. Routing setups by situation made the portfolio worse

One position per coin, heat cap K = 4 open positions (fg §12.4):

| Portfolio | Cap | R/trade 2021-23 | R/trade 2024-26 | Annual Sharpe |
|---|---|---|---|---|
| trend + crowded gate | K 4 | +0.176 | +0.335 | 0.86 |
| trend@1.0.0 | K 4 | +0.120 | +0.218 | 0.63 |
| book routing + trend, crowded gate | K 4 | −0.055 | +0.036 | −0.07 |
| book routing, all setups | none | −0.118 | −0.055 | −0.41 |

The setups lose on their own and take the slot a trend trade would have used. See
[setup environment map](setup-environment-map.md).

## 5. Wholesale limit entries pick the losers on breakouts

Same trend signals, entries as resting limits below the signal close (fg §13.1):

| Variant | Fill rate | Filled signals, R if entered at market | Missed signals, R if entered at market |
|---|---|---|---|
| limit at close − 0.25 ATR, 1 day | 71% | −0.073 | +0.197 |
| limit at close − 0.5 ATR, 1 day | 49% | −0.145 | +0.154 |
| limit at the broken level, 3 days | 67% | −0.180 | +0.382 |

A limit fills when the breakout comes back, and those are the failures. The book's wholesale entry suits fading
trapped traders, not breakouts (see [wholesale vs retail entries](wholesale-vs-retail-entries.md)).

## 6. Context is where the edge was

- **Crowded markets:** when more than 60% of perp_core closes above its EMA 200, every family's longs lost, in 5-6
  of 6 years (fg §6). Blocking new longs then is the trend@1.1.0 gate (fg §5).
- **Washed-out markets:** the mirror of the crowded gate. When fewer than 5% of perp_core coins are above their EMA
  200, trend shorts lost −0.234 R a trade in both halves; dropping them lifted trend@1.1.0 from +0.166 to +0.211 R
  ([E024](exp-024-washed-out-shorts.md), promising: found on the same data).
- **Heat cap:** the first breakouts of a market-wide move carry the edge. Longs entered with 0-3 trend positions
  already open made +0.24 R a trade; later ones about 0 (fg §1).
- **Positioning without price:** the retail long/short account ratio at a 90-day z-score of −1 or lower (retail
  unusually short), long for 7 days: +0.045 R a trade over 1,219 trades, t 2.1, gate fail (fg §15). It is the
  book's "fade the trapped crowd" idea measured from positioning data instead of inferred from candles.
- **Exits are not the lever:** twelve stop, trail, target, breakeven and time-stop variants moved trend's Sharpe by
  at most +0.05 (fg §1).

## 7. A measured crowd that fails: the OI-build trap (E025-E028)

Signal: a 3-day open-interest build of 5%+ on a top-30 coin, then a daily close back beyond the build within 3 days;
fade the crowd that built (7-day hold, 3 ATR stop). 1d bars, 2021-12 to 2026-12, research replica of the runner.

| Version | n | Net R | Halves | With portfolio limits (K 4, 6 a day) |
|---|---|---|---|---|
| [E025](exp-025-oi-build-trap.md) level = build's starting close | 1,456 | +0.004 | +0.002 / +0.006 | +0.004 (−0.002 / +0.009) |
| [E026](exp-026-oi-trap-build-extreme.md) level = build's extreme | 960 | +0.047 | +0.070 / +0.026 | +0.031 (+0.041 / +0.023) |
| [E027](exp-027-oi-trap-no-washed-shorts.md) + no shorts when breadth200 < 0.05 | 918 | +0.058 | +0.084 / +0.034 | +0.042 (+0.054 / +0.035), DSR 0.31 at N 28 |
| [E028](exp-028-oi-trap-no-young-longs.md) + no longs on coins < 730 days (not adopted) | 849 | +0.072 | +0.103 / +0.045 | failed its drop test |

- **Where it wins:** shorts (fading failed long builds, +0.063 / +0.074 R, t 3.2), volatility contraction, the most
  liquid coins. **Where it loses:** volatility expansion, washed-out markets for shorts, thin coins (E025 map).
- The trap must put the whole crowd under water: the level change alone moved gross edge over the placebo from
  +0.017 to +0.061 R.
- Costs were 0.013-0.015 R a trade on 1d. All in-sample: promising at best.

## 8. A funding crowd caught by a 3-day break (E029-E032)

Signal: the coin's 3-day funding in the market's top decile (positive) or bottom decile (negative) at the previous close,
then a close beyond the prior 3 days' extreme against that crowd; fade it for 7 days (3 ATR stop). ~160 perp_core coins,
1d, 2021-02 to 2026-12.

| Version | n | Net R | Halves | With portfolio limits (K 4, 6 a day) |
|---|---|---|---|---|
| [E029](exp-029-funding-crowd-break.md) as registered | 2,847 | +0.020 | +0.025 / +0.018 | +0.043 (+0.032 / +0.048) |
| [E030](exp-030-funding-crowd-with-trend.md) + not against the daily swing trend | 2,437 | +0.034 | +0.047 / +0.028 | +0.053 (+0.039 / +0.061) |
| [E031](exp-031-funding-crowd-no-washed-shorts.md) + no shorts when breadth200 < 0.05 | 2,268 | +0.042 | +0.065 / +0.031 | +0.056 (+0.045 / +0.059), Sharpe 1.04, DSR 0.75 at N 23 |
| [E032](exp-032-funding-crowd-premium.md) + shorts need funding above the default (not adopted) | 1,680 | +0.065 | +0.112 / +0.043 | failed its drop test |

- No price edge as registered (gross equal to the placebo, below a plain 3-day break); the net was funding collected.
- **Where it wins:** longs that fade negative-funding crowds (+0.138 / +0.081 R in E031), trades with the daily swing
  trend. **Where it loses:** against the trend, washed-out markets for shorts. Shorts are flat.
- In-sample: promising at best.

## 9. The retail crowd caught by a 3-day break (E033-E034)

Signal: the coin's all-account long/short ratio at least 1 SD below (above) its 90-day mean at the previous close, then a
close above the prior 3 days' high (below their low); trade against retail for 7 days (3 ATR stop). 29 top-mcap coins,
1d, 2022-04 to 2026-12.

| Version | n | Net R | Halves | With portfolio limits (K 4, 6 a day) |
|---|---|---|---|---|
| retail_ls@1.0.0 entries, same engine (replica) | 1,769 | +0.076 | +0.099 / +0.059 | +0.079 (+0.080 / +0.077), Sharpe 0.97 |
| Plain 3-day break, same coins | 3,798 | +0.024 | edge +0.055 / −0.002 | n/a |
| [E033](exp-033-retail-crowd-break.md) retail crowd + 3-day break, both sides | 1,434 | +0.077 | +0.098 / +0.061 | +0.105 (+0.129 / +0.081), Sharpe 1.57, DSR 0.95 at N 26 |
| E033 longs only | 721 | +0.109 | +0.155 / +0.073 | +0.146 (+0.183 / +0.100), Sharpe 1.25 |
| [E034](exp-034-retail-crowd-quiet-shorts.md) + no shorts on high-volatility coins (not adopted) | 1,134 | +0.100 | +0.125 / +0.078 | +0.117, Sharpe 1.55 |

**Under the risk engine** ([E035](exp-035-retail-ls-1-1-runner.md); same snapshot, the paper desk's risk config v1,
perp_core coins with long/short data, 2022-03 to 2026-12):

| Version | n | Net R (CI) | Halves | Sharpe | DSR at N 27 | Corr. with trend |
|---|---|---|---|---|---|---|
| retail_ls@1.0.0 (on paper) | 893 | +0.029 (−0.024 to +0.085) | +0.079 / +0.001 | 0.37 | 0.05 | 0.02 |
| retail_ls@1.1.0 (research) | 705 | +0.081 (+0.018 to +0.147) | +0.098 / +0.068 | 1.13 | 0.72 (0.53 on 1.0.0's basis) | 0.33 |

- The crowd carries it (a plain break has no second-half edge); the proof improves on the paper family's entries.
- **Where it wins:** nearly every bucket. **Where it loses:** the washed-out market. Shorts carried 2025-26.
- The runner number for E003 was 0.03 R below its research replica; expect the same haircut. In-sample: promising.

## 10. Aggressive takers caught by a 3-day break (E036-E037)

Signal: 3 days of taker-buy share at least 1 SD above (below) its 90-day norm, then a close below (above) those days'
far extreme; fade for 7 days (3 ATR stop). 160 perp_core coins, 1d, 2021-04 to 2026-12.

| Version | n | Net R | Edge over placebo (halves) | Plain 3-day break, same filter | With portfolio limits |
|---|---|---|---|---|---|
| [E036](exp-036-taker-crowd-break.md) as registered | 4,245 | +0.006 | −0.000 / +0.026 | +0.020 / +0.005 | −0.019, Sharpe −0.38 |
| [E037](exp-037-taker-crowd-no-washed-shorts.md) + no washed-out shorts | 3,955 | +0.015 | +0.009 / +0.032 | +0.032 / +0.010 | −0.011, Sharpe −0.22 |

- Fails: the taker condition adds nothing over the plain break. The washed-out-short filter helps both.

## 11. The desk before and after the two new versions (E035, E038)

Runner backtests under the risk engine with the paper desk's risk config, on one snapshot; desk view = daily
marked-to-market R of trend plus retail (retail dropped when trend holds the coin), 2022-03 to 2026-12.

| Desk | Sharpe (halves) | Total R |
|---|---|---|
| Today: trend@1.1.0 (+0.181 R/trade) + retail_ls@1.0.0 (+0.029) | 0.67 (0.59 / 0.76) | 107 |
| Proposed: trend@1.2.0 (+0.226) + retail_ls@1.1.0 (+0.081) | 0.90 (0.70 / 1.10) | 140 |

- Both new versions passed pre-registered replacement tests. Both rules were found in-sample: promising, not proven.

## 12. Three filters on trend's breakouts (E039-E041)

Both re-trade trend@1.2.0's 1,769 stored signals (research runner, 1d, trend's exits), split 2024-01-20.

| Filter | Dropped trades | Dropped net R (halves) | Kept vs base, both halves | Verdict |
|---|---|---|---|---|
| [E039](exp-039-trend-no-climax.md) no climax bars (close >= 2 ATR beyond EMA 20, volume >= 2x) | 318 | +0.248 / +0.236 | lower in both | fails |
| [E040](exp-040-trend-no-retail-crowd.md) no breakouts retail is crowded into (z >= 1 on the trade's side) | 36 | −0.539 / +0.112 | mixed | inconclusive, too few |
| [E041](exp-041-trend-no-falling-projection.md) no breakouts after a falling projection (last push < 0.8x the one before) | 360 | +0.115 / +0.160 | lower in both | fails |

- Base: +0.224 / +0.199 R; with portfolio limits (capped replica) +0.346 R, Sharpe 1.11.
- **Strong breakout bars are trend's best trades,** not exhaustion: climax longs made +0.44 R in both halves.
- **Retail is usually on the wrong side of trend's breakouts already** (against 46%, with 8%), so a retail gate has
  little to remove.
- **Weakness before a breakout lowers its edge but it still earns** (E041), so skipping it costs net R. Trend's
  simple breakout rule beat all three filters, with and without portfolio limits.

## 13. Two 1h ideas (E042-E043)

The owner asked whether 15m or 1h trading could work. 1h was tested first: 28 top-30 coins (BTC and ETH lack 1h
history in the snapshot), 2021-03 to 2026-12, 2 ATR(14) stop, exit after 24 hours, taker costs.

| Idea | Trades | Gross vs random entries (halves) | Net R (halves) | Limit orders in and out | Verdict |
|---|---|---|---|---|---|
| [E042](exp-042-liquidation-flush-1h.md) fade a 2 ATR hour with OI falling 3 SD | 1,368 | +0.143 / −0.041 | +0.038 / −0.126 | +0.107 / −0.044 | fails |
| [E043](exp-043-pdh-pdl-failed-break-1h.md) fade a failed hourly break of yesterday's high or low | 18,384 | −0.002 / −0.057 | −0.104 / −0.159 | −0.016 / −0.062 | fails |

- Costs were 0.09-0.11 R a trade at a 2 ATR stop. Cost per trade at a 1 ATR stop, 2025-26: 15m 0.31 R, 1h 0.20 R,
  4h 0.10 R, 1d 0.04 R (taker); 0.05 / 0.03 / 0.02 / 0.01 R with limit orders in and out.
- 15m was not tested: the snapshot holds 10 days of 15m candles. Public monthly 15m files for the 28 coins are about
  200-250 MB. The owner chose to skip 15m (10 Dec 2026); the desk stays on daily bars.

## What this means for a signal builder

- Do not build another candle-shape family. The information is not there on 4h/1d.
- Spend parameters on context the strategy does not already have: breadth, open positions, positioning, funding.
- Positioning works as a trigger only with a price that makes the crowd wrong: the OI-build trap (§7).
- If you test the book again, test its top layers (ranked zones, swing trend, strength into the zone, the R:R skip
  rule) as one pre-registered family; see [signal builder guide](signal-builder-guide.md).

## Related

- [Rulebook](rulebook.md): each of these results as an experiment page with its verdict (E001-E043).
- [Source: family-gate evaluation](source-alpha-index-family-gate-2026-12.md): data, costs, gate checks.
- [Signal builder guide](signal-builder-guide.md): what to build next and how.
- [Codability map](codability-map.md): which parts of the method a rule can reproduce at all.
- [Crypto adaptation](crypto-adaptation.md): the assumptions that change on crypto perps.
