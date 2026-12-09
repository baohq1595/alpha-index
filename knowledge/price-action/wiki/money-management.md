---
title: Money management
type: concept
summary: How much to risk per trade, per session and per business, when size may grow, and why correlated positions are one trade.
chapter: "7"
pages: "p.478-488"
tags: [risk, sizing, drawdown, correlation, survival]
codability: codable
evidence: "Heat cap K 4 lifts trend from +0.10 to +0.18 R a trade; with the crowded gate +0.18 / +0.34 R in 2021-23 / 2024-26 (fg §5, §12.4)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Money management

**Survival comes first: cap the loss of each trade, each session and the whole business, so no single bad
stretch can force you to stop.**

## What the book says

**Why it matters.** The only way to fail is to quit or be forced to quit (p.479). Survival has a financial part
(this page and [contingency management](contingency-management.md)) and a personal part
([trading psychology](trading-psychology.md)). A big loss hurts twice: it costs money, and it makes the trader so
risk averse that recovery gets harder (p.479).

**Five risks to control** (p.479-480):
- one trade that loses too much;
- one session that loses too much;
- a long run of losses (business drawdown);
- larger size that the trader cannot handle mentally;
- needing trading income to live, which forces withdrawals.

The author's limits are deliberately very conservative. The aim during learning is to keep capital, not grow it
(p.480, p.488).

**Per trade** (p.481-482):
- Size each trade so a full stop-out loses at most **1% of equity**. Most educators say 2%; he finds that too much
  while learning, because five full losses in a row (which will happen) cost 10% (p.482).
- With a two-part position (see [trade management](trade-management.md)), each part risks at most 0.5% (p.482).
- Never let a trade run past its stop. A hit stop means the idea or the timing was wrong (p.482).
- A stop is not a guaranteed loss limit. A triggered stop becomes a market order, and in a panic there may be no
  one on the other side. He cites the flash crash of 6 May 2010. Know how your broker handles stops (p.482).

**Per session** (p.483-484):
- The threat here is the trader, not the market: overtrading and revenge trading to win back a bad start. Fear
  makes the read worse, so trying to recover a session rarely works (p.483).
- **Timeout at 2%** drawdown: take a break, review the session, and continue only if the trades followed the plan
  or the errors are found and fixed (p.483). Two percent is often more than two trades, because actively managed
  losers are usually smaller than a full stop (p.483).
- **Session stop at 3%**: stop for the day (p.483). If you loosen these, go no higher than a 3% timeout and a 5%
  stop, and only after you are consistently profitable (p.483).
- Both limits **trail the session's equity high**, so a good start is not given back (p.483-484).
- A session profit target is optional; he does not use one (p.484).
- Work in fixed money amounts, not percentages: each weekend, turn last week's closing equity into dollar limits
  for the trade, the timeout and the stop (p.481, p.484).

**Per business** (p.484-485):
- **Stop trading at 20% drawdown**; never go past 30%, because deeper losses are much harder to win back (p.484).
- Then review the plan and the trades with hindsight, go back to the simulator until profitable again, and refill
  the account from other income before trading live again (p.484-485).

**Growing size** (p.485):
- Size grows only when the % rule allows it.
- Each increase needs a profitable month at the current size, then a profitable week at the new size in a
  simulator (market replay can speed this up).
- One session stop at the new size: think about stepping back. Two session stops with no new equity high in
  between: you must step back.

**Income** (p.485-486): do not plan on "12 months of savings". Arrange your life so trading profits are not needed
to live until you are consistently profitable; trade part-time or on longer timeframes if you must keep a job.

**Many positions at once** (p.486-487):
- Traders on higher timeframes hold several positions, so one shock can stop them all out at once.
- Keep **total open risk at or below 3%**. That can be six positions at 0.5% each. You may add positions once older
  ones have stops at breakeven or better, since those no longer risk the account.
- Correlated positions are one trade. Long GBP/USD and long EUR/USD at 1% each is really one 2% short-USD trade;
  the same holds for two US index futures (p.487). Unless you watch correlation actively, avoid it.
- For trades that last longer than a day, redefine "session", for example as a week (p.487).

**Keep it simple** (p.487-488):
- There is a big gap between a 3% session stop and a 20% business stop. A weekly or monthly limit can fill it; he
  does not use one himself (p.487).
- Too little capital for 1% risk? Do not take more risk. Keep simulating, save, or trade a smaller contract (p.487).
- No sizing formulas: "Avoid all the mathematical models such as Optimal f or the Kelly Criterion" (p.487).

## As a rule (for signal builders)

These limits map almost one to one onto a desk risk engine. Our reading:

- **Size from the stop.** Units = risk amount / (entry - stop). Include fees and expected stop slippage in the
  distance so the loss at the stop really is the risk amount (our choice; the book only says the stop sets risk).
- **Risk per part.** If a family scales out (see [targets](targets.md)), split the trade's risk across parts. The
  per-trade cap is what the engine checks.
- **Daily limits in R, not in %.** The book's 1% risk makes its timeout 2 R and its stop 3 R. In R the rule survives
  any change of base risk.
- **Two daily states, not one.** A timeout (block new entries until a review clears it) and a stop (no new entries
  until the next period). Exits and stop moves toward safety must always stay allowed.
- **Trail the daily limit from the period's equity high**, as the book does, or the desk can give back a good day
  in full (the trailing part is the book's; whether the desk trails is to be checked).
- **A business stop ends the version, not the day.** It should move the desk or the family to a reduced state that
  needs an owner review to leave.
- **Size changes are earned, not scheduled.** Step up only after a clean period at the current size; step down
  automatically after repeated loss stops with no new equity high. This is what a family lifecycle with a half-size
  stage does (see [trader development](trader-development.md)).
- **Heat, not position count.** Cap the summed open risk, and weight each position by its correlation (beta) to the
  main driver. Positions with stops past breakeven may count as zero risk, as the book allows; whether to do so is
  **our choice** and raises exposure to gaps.
- **No Kelly, no optimal-f.** Fixed fractional risk is the book's rule. Kelly on a backtest edge that is in-sample
  will oversize (our inference).
- **Lookahead trap:** compute equity, heat and limits from fills and marks known at decision time only.

## Crypto notes

The desk's limits next to the book's (desk values from the risk engine; R = 0.5% of equity on the desk):

| Limit | Book (p.481-487) | Desk | In R |
|---|---|---|---|
| Risk per trade | ≤ 1% (0.5% per part) | 0.5% | book 1 R = 1%; desk 1 R = 0.5% |
| Session / day stop | 3%, trailing from session high | 3 R a day | both 3 R |
| Session timeout | 2%, trailing | none | book 2 R |
| Week | optional (p.487) | 6 R a week | desk only |
| Business stop | 20% (max 30%) | drawdown -10% from peak moves the desk to reducing (desk design) | both about 20 R |
| Total open risk | ≤ 3%, correlation counted | 3% heat per direction, beta-weighted; about 6 trades at beta 1, about 4 for alts | book 3 R; desk 6 R |
| New entries | not limited | 6 a day | desk only |
| Positions per instrument | not stated | 1 | desk only |

- **The desk is more cautious per trade and per day, and looser on heat in R.** Six open trades at 0.5% equals the
  book's own example of six positions at 0.5% (p.486).
- **Correlation is the main crypto risk.** Altcoins move with BTC, so five alt longs are mostly one long-BTC trade,
  exactly the book's EUR/GBP point (p.487). The desk's beta weighting is the coded form of that warning.
- **The cap earned money in our tests, not only safety.** Through a heat cap of about 4 alt positions, trend made
  +0.18 R a trade instead of +0.10 R. The first breakouts of a market-wide move carry the edge; later entries made
  about 0 (fg §1, §5).
- **The one situation rule that held in both periods** was the heat cap (K = 4) plus a "crowded market" gate on new
  longs: +0.18 R in 2021-23 and +0.34 R in 2024-26 (fg §12.4). The gate blocks new longs when more than 60% of the
  core perps close above their EMA 200 (fg §5). Its threshold was found in-sample (fg §5, §9).
- **"Session" is a UTC day or week.** Crypto trades 24/7, so the book's own advice to redefine the session applies
  (p.487).
- **Stops slip more in crypto.** Liquidation cascades and thin books can gap a stop far past its price, the flash
  crash case (p.482). Model a stop-slippage tail in backtests, not a fixed fill at the stop (our choice).
- **The tie-break matters at the cap.** When several signals compete for the last slot, the order decides the
  result; fix it before testing (fg §9).

## Pitfalls

- Revenge trading after a bad start; the session limits exist for this (p.483).
- Giving back a winning session because the limit does not trail (p.483-484).
- Raising size before it is proven, then freezing at the bigger dollar loss (p.485).
- Treating correlated positions as separate risks (p.487). In our data, extra alt longs added after the first few
  made about 0 R (fg §5).
- Trusting the stop price as the worst case (p.482).
- Raising % risk because the account is small; use smaller contracts instead (p.487).
- Using the volatility multiplier on top of an ATR stop sized trend down twice and cut its Sharpe (fg §5).

## Related

- [Expectancy](expectancy.md): why small fixed risk is enough when the edge is positive.
- [Stop placement](stop-placement.md): the stop sets the distance that sizing divides by.
- [Trade management](trade-management.md): the two-part position behind the 0.5% per-part rule.
- [Contingency management](contingency-management.md): what to do when a limit is hit or a stop fails.
- [Goals and targets](goals-and-targets.md): the stats that tell you size may grow.
- [Trader development](trader-development.md): the stage plan that gates size increases.
- [Crypto adaptation](crypto-adaptation.md): costs, 24/7 trading and correlation on perps.
- [Crypto backtest evidence](crypto-backtest-evidence.md): the heat-cap and crowded-gate results.
