---
title: Wholesale vs retail entries
type: concept
summary: Enter early in the swing, at or before the Last Wholesale Price, for less risk and more room; confirmed late entries are retail and pay for it - but on crypto breakouts resting limits picked the losers.
chapter: 2, 4
pages: p.26-28, p.52, p.57, p.216-217, p.270-282, p.291-298
tags:
- concept
- entry
- risk-reward
- limit-orders
- execution
codability: codable
evidence: 'Limit (wholesale) entries on trend breakouts: fills are the losers, no variant beats market (fg §13); stop-order confirmation +0.02 R, ~30% unfilled (fg §11.4)'
sources:
- ytc
- fg
updated: '2026-12-09'
---

# Wholesale vs retail entries

**Buy early in the swing, where the trapped traders have not yet bailed out, and never chase past the point where they do.**

## What the book says

**The idea in Chapter 2.**
- Trading the effect means entering after the move has shown itself and hoping it has room left. Trading the cause allows an earlier entry (p.26-28).
- The more confirmation a signal needs, the further the entry is from where the move began and from the natural stop. Risk goes up and the remaining profit goes down (p.52).
- His aim: enter with the professionals, well before the retail public, and hold until price reaches where others will make the opposite decision (p.57).

**Why early entries help expectancy** (p.216-217).
- Win rate: an early entry is more likely to bank a profit before the swing ends.
- Win/loss size: each swing only has so much room, so entering early cuts risk and raises potential reward. See [expectancy](expectancy.md).

**Wholesale vs retail (Chapter 4).**
- He borrows the term from Don Miller and notes his meaning may differ (p.272). The business rule: buy wholesale, sell retail.
- Each trading-timeframe swing has limited room before it reverses. That room is all there is to get in and take a profit (p.272-273).
- *Wholesale prices* sit early in a swing, where professionals enter. *Retail prices* sit late, where the public enters on a TA trigger such as a swing break or moving-average cross. Professionals are often taking profit against them (p.273).
- He wants to enter as early as possible. To the charge of picking tops and bottoms he says yes: that is where risk is lowest and potential highest (p.273).
- His figures contrast a break-of-swing-low entry (more risk, less reward) with an earlier entry (less risk, more reward) (p.273-274).

**Last Wholesale Price (LWP)** (p.275-277).
- The setups find weakness into S/R, into swing highs/lows, or in pullbacks. Late entrants get trapped there and must exit (p.275).
- The LWP is the breakout of the reversal pattern or congestion in the setup area on the trading timeframe. At that point the trapped traders' stops start to fill (p.275, p.277).
- At or before the LWP is wholesale; after it is retail (p.275).
- **Never chase past the LWP.** If missed, wait for a second-chance retest or the next setup (p.275, p.277, p.295).
- The LWP is the last acceptable price, not the target price. He uses the lower timeframe to try to do better (p.275).
- Examples across all five setups: the low of a low-close range bar on a BPB retest; the high of the last low-close bear bar on a second-chance BOF; the low of a sudden low-close bear bar at resistance on a TST; above a rejecting bar or two-bar reversal in a PB or CPB (p.275-276).

**Last R:R Price (LRP) and the entry zone** (p.278-280).
- He rejects the common habit of entry → stop → fixed 2-3R target without checking whether structure allows it (p.278).
- Start from the stop and the first target (T1), then find the last price that still gives the wanted reward to risk (p.279).
- He uses 1:1 to T1 for the first half, so the LRP is halfway between stop and T1 (p.280). He accepts 1:1 because active management cuts most losers before the stop, and the second half runs further (p.280).
- **Entry zone** = from the stop to whichever of LWP and LRP is closer to the stop (p.280).
- Do not compute these to the tick; eyeball them and just do not chase beyond the nearer one (p.281).

**Which order type** (p.270-272, p.282, p.291).
- Whether a stop order (breakout style) or a limit order (pullback style) is better cannot be known until the trade is over (p.270, p.272).
- His four figure cases cover both ways: a stop entry catches a runaway a limit would miss; a limit gives a cushion a stop entry lacks; and a limit can fill on a reversal that a stop order would never have entered (p.270-271).
- Smooth, flowing markets lean toward stop entries; choppy, overlapping ones toward limits. Not always (p.271).
- **Simplified entry:** a stop-entry order at the LWP, only when R:R to T1 is at least 1:1. Move it if a better LWP forms; cancel it if the setup breaks (p.282). He calls it valid and suited to learners.
- **His own preference:** a limit order worked on the lower timeframe, with care not to chase beyond the LWP or LRP (p.291). See [entry methods](entry-methods.md).
- **No market orders**, because of slippage (p.291).
- A classic double-bottom entry on the neckline break was refused because it lay beyond the LWP, even though it would have worked (p.292).

**His warning on early limit entries** (p.298).
- A limit at a lovely wholesale price can be stopped out before price ever reaches the LWP.
- Earlier entries lack the trapped order flow that starts at the LWP. They lean on the level behind them instead. Manage them tightly and be ready to scratch.

## Why it works

The trapped traders' stops sit just beyond the reversal pattern. An entry at or before that point is in place when their exits arrive (p.275). An entry after it buys from them, at a worse price, with less room left in the swing (p.273). A wholesale entry is cheaper only if the order flow then comes. If price never reaches the LWP, the early entry was simply wrong (p.298).

## As a rule (for signal builders)

**Definitions.**
- `LWP` = the far extreme (high for a long, low for a short) of the last 1-3 trading-timeframe bars of the reversal or congestion inside the setup area, plus one tick. The 1-3 bar window is **our choice**; the book identifies it by eye (p.275, p.281).
- `T1` = just inside the next trading-timeframe swing high/low or zone in the trade direction. See [targets](targets.md).
- `stop` = beyond the structure plus a buffer. See [stop placement](stop-placement.md).
- `LRP = stop + (T1 − stop) / 2` for a long, mirrored for a short (p.280).
- `entry_limit = min(LWP, LRP)` for a long (the one closer to the stop). Skip when `LWP > LRP` and you use only a stop order: a stop order there would breach 1:1 (p.282, p.295).

**Order variants to test** (each a trial):
1. Stop-entry at LWP, valid for N bars, **our choice**. Cancel if the setup is invalidated or a better LWP forms (p.282).
2. Resting limit inside the entry zone, cancelled once price trades through the LWP without a fill (his "never chase").
3. Bracket: limit plus stop at LWP, one-cancels-other. See [entry methods](entry-methods.md).

**Fill model.**
- A limit fills only when the next bars trade through it by a margin. A touch is not a fill. fg used 5 bps on 1h bars (fg §13).
- A stop-entry fills at the trigger plus slippage, and gaps fill at the next traded price.
- Resolve intrabar order conservatively. If a bar touches both the stop and the target, assume the stop came first, unless you have lower-timeframe bars.

**Always score the misses.**
- Score every signal with a market entry as well. Then compare the result on filled signals with the result on missed ones (the fg §13.1 method).
- If missed signals do much better than filled ones, the order is adversely selected and the cheaper fill is a false saving.

**Lookahead traps.**
- LWP, LRP and T1 must come from bars closed before the order is placed. A pivot used for T1 needs its 2 confirming bars.
- Moving the LWP to a "better" level uses only bars closed so far.
- Order validity windows and cancel rules must be fixed before the run, **our choice**, not tuned on results.

## Crypto notes

- **On breakouts, resting limits pick the losers** (fg §13.1).
  - A limit below a breakout fills when price comes back, and those are mostly the breakouts that fail. The breakouts that never come back are the winners, and the limit misses them.
  - Filled signals scored at market made −0.073 to −0.261 R. Missed ones made +0.077 to +0.382 R.
- **No limit variant beat market entries for the trend family** over the whole period, plain or under the crowded gate and heat cap. Limits looked better in 2021-23 and failed in 2024-26, the stronger trend period (fg §13.2).
- **The cost saving is too small on daily bars**: 0.004 R a trade (fg §13.1). Decision: keep market entries for trend (fg §13.2).
- **Our reading:** his wholesale entry is designed for fading trapped traders, where the price coming back is the setup. It does not fit a breakout strategy, whose edge is the moves that do not come back (fg §13.2).
- **Waiting for a stop-order confirmation helped a little.** On candle patterns, a stop order past the pattern bar beat market entry by about +0.02 R net in three of four rows. About 30% of stop orders never filled (fg §11.4). That is the retail-side order type, used at the LWP, which matches his simplified entry.
- **Lower timeframes need limits for cost reasons.** All-maker execution cuts 1h costs from 0.21 R to 0.03 R (fg §12.1). But limits bring the same adverse selection, which only pays for a signal that already has an edge before costs (fg §13.2).
- **For a measured crowd, waiting for confirmation paid.** Buying after a close above the prior 3 days' high beat buying
  the moment retail turned unusually short: +0.155 / +0.073 R against +0.099 / +0.059, with fewer trades
  ([E033](exp-033-retail-crowd-break.md)). Same direction as the stop-order result above, larger.

## Pitfalls

- **Calling any limit order "wholesale".** In the book it means early in a swing at a setup with trapped traders behind it (p.275). A limit under a momentum breakout is a different bet.
- **Scoring only the fills.** Missed trades are part of the result (fg §13.1).
- **Chasing.** Entering past the LWP turns a wholesale trade into retail; he never does it (p.275, p.295).
- **Fixed R targets.** The LRP must come from the structure target, not a 2R or 3R line (p.278).
- **Early entries with no management.** Before the LWP there is no trapped flow; plan a scratch rule (p.298).
- **Market orders.** He rejects them for slippage (p.291). On crypto alt perps, slippage on stop-market exits in liquidation wicks is worse than average. Model it.

## Related

- [Trapped traders](trapped-traders.md): whose exits the LWP waits for.
- [Entry methods](entry-methods.md): simplified vs active entry, stalls, bracketing.
- [Expectancy](expectancy.md): how early entries raise both win rate and win/loss size.
- [Targets](targets.md) and [stop placement](stop-placement.md): the two ends the LRP is built from.
- [Lower-timeframe triggers](lower-timeframe-triggers.md): how he works a price better than the LWP.
- [Crypto backtest evidence](crypto-backtest-evidence.md): the limit-entry study in context.
