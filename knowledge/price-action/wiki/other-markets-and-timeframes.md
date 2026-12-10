---
title: Other markets and timeframes
type: concept
summary: What must hold for the method to move to another market or timeframe (liquidity, swing size against costs, volatility-to-spread ratio), the timeframe sets the book shows for forex, index futures and stocks, each market's session, news and gap rules, and how this maps to 4h/1d crypto perps.
chapter: "5, 6"
pages: "p.361, p.424, p.451, p.452-476"
tags: [timeframes, markets, costs, liquidity, forex, futures, stocks, sessions, news, gaps]
codability: codable
evidence: "Cost per trade with a 1-ATR stop on top-30 perps: 15m 0.33 R, 1h 0.21 R, 4h 0.10 R, 1d 0.04 R (fg §12.1); 1h forced-flow fade and prior-day BOF both failed after costs (E042, E043)"
sources: [ytc, fg]
updated: '2026-12-10'
---

# Other markets and timeframes

**The method moves to any liquid market and any timeframe, as long as the trading timeframe's swings are large
compared with the cost of a round trip; the higher the cost, the higher the timeframe you must trade.**

## What the book says

**Why the chapter exists (p.453).**
- His own style needs half to a whole session at the screen and averages about one trade per hour. Many readers want
  slower or faster trading, or other markets than his 6B, YM and TF (pound FX futures, mini Dow, mini Russell).
- He claims the strategy adapts to any market and timeframe, given two conditions.

**Condition 1: liquidity (p.453).**
- Avoid illiquid markets. You can spot them on the chart: many gaps in the data where no trade took place.

**Condition 2: swing size against costs (p.454).**
- The trading timeframe must offer swings big enough to profit after costs.
- His contrast: a 15 min EUR/USD chart swings about 30 pips against a 2 pip spread, which is fine. A 1 min chart of the
  same pair swings about 6 pips, so 2 pips go just to break even and only 4 are left to win. He calls that a poor
  long-term business.
- Higher costs demand a higher timeframe.

**Spread versus commission (p.361, p.424, p.451, p.461).**
- Spot forex is sold as free of commission, but the broker earns a wider retail spread. You must buy at the ask and
  sell at the bid, so every trade starts behind by the spread (p.461).
- On FX futures you pay a commission under one pip per round turn and can use limit orders to buy at the bid or sell at
  the ask (p.451, p.461).
- In the worked examples, small scratches of +1 or +2 pips on futures would have been small losses on spot with a 3 pip
  spread (p.361, p.424). See [trade examples](trade-examples.md).
- He does not call futures better in general. At very low timeframes their low cost wins, if you can afford the larger
  contract size. At higher timeframes the fixed spread matters less (p.461). CFDs have the same spread problem (p.461).

**Volatility-to-spread ratio (p.461).**
- For spot forex he would trade no lower than 60/30 min structure, 5/3 min trading and 1 min triggers, and only on
  pairs with a high ratio of volatility to spread.
- He has traded only GBP/USD that low (with a spread of 3 pips at most) and suspects EUR/JPY might also work. Other pairs
  need higher timeframes.

**Timeframe sets he shows.** Each set is higher (structure) / trading (trend and setups) / lower (entry triggers);
see [multiple-timeframe analysis](multiple-timeframe-analysis.md). Step sizes are our arithmetic.

| Market | Higher / trading / lower | Step up, step down | Notes | Pages |
|---|---|---|---|---|
| 6B (pound FX futures), the book's default | 30m / 3m / 1m | 10x, 3x | His own set; one trade an hour | p.326, p.453 |
| YM (mini Dow) | 30m / 3m / 1m | 10x, 3x | Same set as 6B | p.464-465 |
| GBP/USD spot, his set until mid-2009 | 60m or 30m / 5m / 1m | 6-12x, 5x | Same BPB as example 1 | p.456 |
| GBP/USD spot | 60m / 15m / 5m | 4x, 3x | Five setups after a news release | p.457 |
| ES (mini S&P), TF (mini Russell) | 30m / 5m / 1m | 6x, 5x | | p.465-467 |
| TF scalping | 5m / 1m / 20-tick | 5x, n/a | Out of scope; points to a separate scalping book | p.467-468, p.470 |
| SPY, SBUX, OSX (day trading) | 1h / 5m / 1m | 12x, 5x | | p.473-474 |
| EUR/USD | 1d / 4h / 1h | 6x, 4x | Change to downtrend, three PBs and one TST | p.458-459 |
| EUR/JPY | 1w / 1d / 4h | about 5x, 6x | For people trading around a job | p.460 |
| SPY, WDC (swing trading) | 1w / 1d / 1h | about 5x, 7x or more | Structure from the weekly chart | p.471-472 |

- The sets are demonstrations that the setups appear on every timeframe, not recommendations. Pick yours by your own
  testing, to fit your lifestyle and temperament (p.476).

**How many instruments (p.462, p.475-476).**
- On 30/3/1 he can follow only one instrument, perhaps two. Watch a wider basket if you like, but pick one or two per
  session that look likely to give your preferred environment, trending or ranging (p.462).
- Higher timeframes leave time to follow more instruments (p.462, p.475).
- Forex has a small universe; he suggests the majors and other liquid pairs (p.462). Stocks have a huge universe, so
  build a watchlist: scan for trending names above a minimum volume, keep the best 20-30 smooth trenders, refresh it
  weekly. Or use a published most-active list (p.475).
- More instruments on higher timeframes means several open positions, so total exposure needs a cap; see
  [money management](money-management.md) (p.476).

**Session opens (forex and futures, p.462-463, p.469).**
- A session open (Asian, UK, US) can bring a volume surge and a change of direction.
- He keeps his pre-session read but treats the open like an S/R level that has just broken: watch the first minutes for
  strength or weakness, then expect the move to go with strength and against weakness.
- Do not hurry. Sometimes the bias is clear at once; sometimes it takes a while.

**News releases (all markets, p.463, p.470, p.476).**
- Know the times of scheduled economic releases; low timeframes are hit hardest by them.
- Do not open a trade just before a release likely to move price (medium or high impact), unless the trade should be
  finished or well in profit by then.
- If a trade is open at release time, close it first or tighten the stop, as your analysis says.
- US index futures see some releases inside the session, notably at 10:00 ET (p.470). Stocks add company, sector and
  market news, which you must research yourself (p.476).

**Gap opens (index futures and stocks, p.469-470, p.475).**
- He has no fixed gap rules and judges each open on its merits.
- For futures, structure comes first from the day-session chart, which shows the daily gaps, plus only significant
  overnight levels. The pre-open read uses pre-session data, then the open is handled like any session open (p.469).
- For stocks, watch the opening bars on the lower timeframe for strength and weakness before choosing a bias (p.475).

## Why it works

Our reading of his argument:
- The edge is a slice of one swing: entry near where [trapped traders](trapped-traders.md) must exit, exit at the next
  structure. Costs are a fixed price amount per round trip. Shrink the swing and costs eat a growing share of that slice
  (p.454).
- A spread forces you to cross it on entry, which removes part of the [wholesale entry](wholesale-vs-retail-entries.md)
  advantage. Limit orders keep it (p.461).
- The trapped-trader order flow needs other traders present. In an illiquid market, stops gap through empty prices
  instead of feeding a move.

## As a rule (for signal builders)

A transfer check to run before building any setup on a new market or timeframe:
- **Liquidity gate.** Share of trading-timeframe and lower-timeframe bars with zero volume or a missing print, and a
  minimum traded volume. Both thresholds are **our choice**.
- **Swing-to-cost ratio.** Median swing size on the trading timeframe divided by the full round-trip cost (fees, spread,
  slippage). The book's viable case is about 15 (30 pips over 2); its failing case is about 3 (6 over 2) (p.454). Any
  cut-off between them is **our choice**.
- **Volatility-to-spread ratio.** ATR of the trading timeframe divided by round-trip cost. For a stop of 1 ATR, cost
  per trade in R is just 1 over this ratio. Swings are usually larger than 1 ATR, so this is the stricter of the two.
- **Timeframe set.** Keep one higher and one lower timeframe around the trading one, at a step of roughly 3-12x as in
  his table. The exact step is **our choice**.
- **Calendar filter.** No new entries within a window before scheduled high- or medium-impact events; tighten or close
  open trades. Window length is **our choice**.
- **Open handling.** Where a market has a real open, the first bars after it are a fresh breakout to read, not a signal
  to act on. Delay entries by M bars (**our choice**) or apply the [BOF](setup-bof.md) and [BPB](setup-bpb.md) logic
  to the open's range.
- **Exposure.** With many instruments, cap total open risk and count correlated instruments as one position.

## Crypto notes

Our inference unless it cites `fg`. Costs on top-30 coin perps, 2024-26, one round trip at taker fees plus slippage of
0.24% (fg §12.1):

| Trading TF | ATR(14), % of price | Cost per trade, 1-ATR stop | All-maker (limit in and out) | ATR / cost (our arithmetic) |
|---|---|---|---|---|
| 15m | 0.72% | 0.33 R | 0.06 R | 3 |
| 1h | 1.16% | 0.21 R | 0.03 R | 5 |
| 4h | 2.39% | 0.10 R | 0.02 R | 10 |
| 1d | 6.28% | 0.04 R | 0.01 R | 26 |

- **The book's test in our units.** His failing 1 min EUR/USD loses a third of each swing to cost, the same share as a
  15m perp trade (0.33 R). His viable 15 min EUR/USD loses about a fifteenth, between our 4h (0.10 R) and 1d (0.04 R).
  With taker fills, 15m matches his failing case, 1h sits closer to failing than passing, 4h is near his passing case
  and 1d passes easily.
- **Why 1d.** Every candle edge we measured was 0 to 0.06 R gross, below the 1h cost alone (fg §12.1). We chose 1d as
  the trading timeframe with fills and stops on the 1h path (fg §12.1). That is his weekly / daily / 1h set for SPY and
  WDC (p.471-472), and his daily / 4h / 1h set moved up one step for costs.
- **Limit orders are the crypto version of his futures advantage.** All-maker execution cuts 1h cost to 0.03 R
  (fg §12.1). But resting limits on breakouts filled mostly on the trades that came back and failed (fg §13.1), and on
  daily bars the saving was only 0.004 R a trade. Limits suit fading trapped traders, not breakouts.
- **No sessions.** Perps trade 24/7. The nearest fixed clocks are the 00:00 UTC daily candle open and the funding times
  (every 8 hours on most venues). Neither is an auction open with a volume surge, so his open rules have no direct
  analogue on a 1d trading timeframe. Thinner weekend trading may behave like a quiet or holiday session (compare
  example 9, p.425); untested.
- **No gaps, but jumps.** Perps do not gap between sessions. Price can still jump through a stop in a liquidation
  cascade, so model stop fills at the next traded price, not at the stop. See [contingency management](contingency-management.md).
- **News.** The crypto calendar is macro releases (CPI, FOMC) plus coin-specific events (token unlocks, listings and
  delistings, exchange incidents). On 1d holds a trade spans many releases, so his rule reduces to: no new entry just
  before a major release, tighten open stops. Untested.
- **Liquidity and universe.** Many alt perps fail his gappy-chart test at times. His stock watchlist method (scan,
  minimum volume, 20-30 names, weekly refresh, p.475) maps to a top-N-by-volume coin universe refreshed on a schedule.
  Keep delisted coins in the history to avoid survivorship bias.
- **Many instruments, one risk.** A 1d timeframe lets us follow dozens of coins (p.462), but alts move with BTC. A cap of
  four open positions plus a market-level crowded gate was the one routing rule that helped (fg §12.4).
- **Two 1h ideas tested on 28 top coins, 2021-2026, both failed** ([E042](exp-042-liquidation-flush-1h.md),
  [E043](exp-043-pdh-pdl-failed-break-1h.md)). Costs at a 2 ATR stop were 0.09-0.11 R a trade. A forced-flow fade had
  +0.14 R of edge over random entries in 2021-24 and none after; a failed break of yesterday's high or low had a
  negative edge before costs. Neither passed even with limit orders in and out. Refreshed cost table, 2025-26: 15m
  0.31 R, 1h 0.20 R, 4h 0.10 R, 1d 0.04 R at a 1 ATR stop with taker fills (`intraday_costs.json`).
- **1 min and 1 s, like the book's own trading, are out of reach** (our arithmetic): a 1-minute ATR on these coins is
  roughly 0.2% (scaling the 15m ATR by the square root of time), so a taker round trip of 0.24% costs more than 1 R.
  Sub-minute trading on crypto is market making: maker rebates, co-location and order-book data, a different business.

## Pitfalls

- Trading a timeframe where costs eat a large share of the swing (p.454). On perps that is 15m and 1h with taker fills
  (fg §12.1).
- Copying his timeframe sets as recommendations. He says they are demonstrations only (p.476).
- Trading an illiquid chart with gaps between prints (p.453).
- Opening a trade just before a scheduled release (p.463).
- Rushing the first bars after a session open or gap (p.463, p.469-470, p.475).
- Watching too many instruments on a low timeframe; he manages one or two (p.462).
- Ignoring the spread on small exits: scratches turn into losses (p.361, p.424).
- Counting correlated positions as separate risks (p.476).

## Related

- [multiple-timeframe analysis](multiple-timeframe-analysis.md): the roles of the three timeframes and their ratios.
- [crypto adaptation](crypto-adaptation.md): the full move from 3-min FX futures to 4h/1d perps.
- [trade examples](trade-examples.md): the futures-versus-spot scratches in examples 3 and 8.
- [entry methods](entry-methods.md): limit versus stop entries, which decide how much spread you pay.
- [wholesale vs retail entries](wholesale-vs-retail-entries.md): why crossing the spread costs part of the edge.
- [trade management](trade-management.md): his handling of news and session opens inside a trade.
- [money management](money-management.md): total exposure across many open positions.
- [expectancy](expectancy.md): how a fixed cost per trade cuts the win/loss ratio.
- [crypto backtest evidence](crypto-backtest-evidence.md): the measured results behind the cost table.
- [signal builder guide](signal-builder-guide.md): where the transfer check sits in building a signal.
