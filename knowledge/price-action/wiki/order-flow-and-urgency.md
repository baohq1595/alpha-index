---
title: Order flow and urgency
type: concept
summary: Price is two traders agreeing; it moves when one side needs to trade more urgently than the other, and a market is traders making decisions, not the chart.
chapter: '2'
pages: p.23-46, p.69-70, p.606
tags:
- concept
- foundations
- order-flow
- supply-demand
- sentiment
codability: proxy
evidence: 'Positioning: retail long/short ratio informative (fg §14.3), and strongest with price proof (E033, E035 under the risk engine); OI build plus a close beyond the build''s extreme +0.058 R (E027); funding alone (E020) and with price proof (E029) no price edge; taker ratio mixed alone (fg §14.3) and nothing with price proof (E036); 1h forced-flow rebound faded after 2024 (E042)'
sources:
- ytc
- fg
updated: '2026-12-10'
---

# Order flow and urgency

**Price moves when one side must trade more urgently than the other; the chart is the shadow of those decisions, not the market itself.**

## What the book says

**Charts are effects, not causes.**
- He borrows Plato's cave: prisoners take shadows on a wall for reality. Most traders take patterns and indicators for the market and trade the shadows (p.23-25).
- Seen as cause and effect: price movement and the signals built on it are the effect. Traders who watch only the effect can only react late and hope the move has room left (p.26-28).
- Knowing the cause lets you spot a move before or as it starts, enter earlier, and judge when it should continue or end (p.28). His example: pattern and indicator traders shorting a head-and-shoulders break late, where reading the cause gave an earlier entry with a clear scratch option (p.26-27).

**What price is.**
- Price is the amount a buyer and a seller agree on for one transaction (p.29).
- He asks you to see it differently: each price is two traders each making a decision, one to buy and one to sell (p.29).

**How price moves.**
- Supply is what sellers want to sell at a price; demand is what buyers want to buy at a price. Price moves when either changes (p.30).
- House auctions show it: many keen buyers bid a single house up until only one is left (p.30-31). Two desperate sellers and one buyer push price down (p.31).
- **The key point: urgency, not numbers.** A single desperate seller can push price down against several buyers who will not chase (p.31). Imbalance means imbalance in desperation (p.31, p.48).
- Exchanges run a **dual auction**: many buyers and many sellers compete at once (p.31). On a depth-of-market screen, bids are demand ("bullish pressure") and offers are supply ("bearish pressure") (p.32-33).
- No trade happens while the best bid sits below the best offer. A trade needs someone to cross the spread: raise a bid, lower an offer, or send a market order (p.33).
- When buyers are the more desperate side, they take each offer level in turn and price steps up. Some sellers pull their offers and re-post higher (p.33).
- A rally stops when buyers will not pay more, or when higher prices draw enough new supply, including profit-taking from earlier buyers (p.33). Then sellers must cut their price and the auction runs the other way (p.34).
- His one-line summary: movement comes from a supply/demand imbalance, and the imbalance comes from traders' sense of urgency (p.34, p.606).

**On a chart.**
- Each bar is the auction inside that bar's time; each swing is the auction over the swing's duration (p.35).
- A news gap is the auction too: supply vanished after bullish news, so the first willing seller set the next open about 10 pips higher (p.35-36).
- Net sentiment across all traders is bullish, bearish or neutral. These give rising price, falling price, or narrow sideways action (p.36).
- Price wiggles inside swings because traders on different timeframes, with different reasons, keep competing. Price follows whichever crowd most needs to act (p.36).

**Not fundamentals, not technicals: decisions.**
- Fundamentals, technicals and even lunar cycles only matter as inputs to people's decisions (p.37).
- A fundamentally strong stock still falls if the crowd does not want it. A textbook bearish pattern still fails if the crowd turns bullish (p.37).
- **Terms he uses** (p.38):
  - *Bullish pressure*: all demand in the market, the forces pushing price up.
  - *Bearish pressure*: all supply, the forces pushing price down.
  - *Net order flow (NOF)*: the result of the two. Bullish when price is rising, bearish when it is falling.

**What markets are.**
- A market is traders making trading decisions. Price movement is what results (p.39-40).
- Read a chart as people deciding to buy, sell or stand aside, under fear, greed and bias. Look for when they are in pain (p.40, p.44).
- He walks through two charts this way:
  - A breakout below support: eager breakout shorts; longs from support stopping out; early profit-taking at the low; late shorts on the pullback; failed bottom-pickers panicking out (p.40-41).
  - A pullback in a downtrend: hopeful reversal buyers, with-trend sellers at the pullback high, then the reversal buyers bailing out (p.42-43).
- Support and resistance form the same way. Traders anchor on prices that caused regret or trapped them, and expectation of a level becomes order flow that defends it (p.69-70). See [support and resistance zones](support-and-resistance-zones.md).

**What follows for profit.**
- Profit needs price to move after your entry. For a long, other traders must be buying with you and after you (p.45-46). This leads straight to [trapped traders](trapped-traders.md).

## Why it works

This page is the "why" for every other page. A move needs a side that must trade now and will cross the spread to do it. Patient interest just waits on the book. The question for any setup is therefore: who here has to act, and which way?

## As a rule (for signal builders)

Our inferences; the book gives no formula.
- **Order flow is not in OHLC data.** NOF as he defines it is descriptive: bullish when price rises (p.38). Defined that way, it cannot predict anything. Any signal needs a proxy measured before the decision.
- **Volume is not direction.** Every trade has a buyer and a seller. Volume says how much traded, not who was urgent. Urgency shows as who crossed the spread (aggressor side) and how far price had to move to find the other side.
- **Candidate urgency proxies** (each a free parameter set, **our choice**):
  - range of a bar against ATR (how far price travelled to find takers);
  - close location within the bar (who controlled the close);
  - gaps and one-sided runs of bars;
  - aggressor volume: taker buy volume minus taker sell volume;
  - forced flow: liquidations and stop clusters beyond obvious levels.
  Define each relative to the coin's own recent history, for example a z-score over a trailing window, never as an absolute number.
- **Who must act** is a location question, not a bar question. Tie any urgency proxy to a place where a group is under stress, such as just beyond a recent swing or zone. See [trapped traders](trapped-traders.md) and [setup locations](setup-locations.md).
- **Lookahead traps.**
  - A bar's range, close and taker ratio are known only at the bar's close. Act no earlier than the next bar.
  - Exchange metric files (open interest, long/short ratios) are published with a delay. Lag them at least one bar, **our choice**, and check the archive's timestamps.
  - A z-score window must end at the decision bar, not include it from the future.
  - "Imbalance" measured over a swing is only known once the swing has ended.

## Crypto notes

- **Perps make forced flow visible.** Leverage means a trader proven wrong can be closed by the exchange, not by their own decision. Liquidations are the crypto form of his stressed exits. Our inference; untested.
- **Aggressor data alone did not predict direction.** The taker buy/sell ratio gave mixed results across periods (fg §14.3).
- **Positioning did.** When the all-account (mostly retail) long/short ratio was unusually short, the coin rose over the next 7 days, in both periods and in every recent-price bucket (fg §14.3). That is a measure of who is leaning the wrong way, which fits his framing better than raw volume does.
- **Crowding drains a move.** Trend breakouts on a large open-interest build were the weakest (fg §14.3). Every family's longs lost in crowded markets (breadth above 60%) (fg §6). His view explains this: when everyone is already in, no one is left to buy after you.
- **Funding as a crowd signal did not work on its own.** Shorting the top funding decile and buying the bottom earned nothing (fg §14.1).
- **A squeeze shows his mechanism at its extreme.** One short squeeze with extreme negative funding (MYXUSDT, Aug 2025) carried a whole family's result (fg §3, F3). Treat it as an artifact, not an edge.
- **24/7 trading.** There is no session open to watch. The daily 00:00 UTC bar and funding times are the nearest clock. See [crypto adaptation](crypto-adaptation.md).
- **Open interest names the crowd; price says when it is forced.** A 3-day OI build alone predicted nothing (fg
  §14.3). The same build followed by a close beyond the build's extreme, which puts every new position under water,
  earned +0.058 R a trade in both halves on daily bars ([E027](exp-027-oi-trap-no-washed-shorts.md)). Forced flow
  needs both: who is positioned, and a price that makes them wrong. In-sample; promising.
- **Crowding on the trapped side helped a little.** In the context map of [E025](exp-025-oi-build-trap.md), signals
  where retail leaned with the trapped side (+0.030 / +0.021 R) or the trapped side paid the most funding
  (+0.011 / +0.021 R) beat the rest; a crowd leaning our way hurt. All effects under 0.05 R.
- **Funding with price proof added no price edge.** Fading the market's top/bottom funding decile after a close
  beyond the prior 3 days' extreme had gross R equal to random entries and below a plain 3-day break
  ([E029](exp-029-funding-crowd-break.md)). Unlike OI (E027), funding does not locate a crowd whose exits move price;
  its value was the carry the crowd pays.
- **Retail positioning plus price proof located forced exits best.** The same 3-day proof added edge with retail
  long/short (+0.105 / +0.060 R gross over the placebo, [E033](exp-033-retail-crowd-break.md)) and with OI (E027), not
  with funding (E029). Shorts on high-volatility coins were flat, not losing ([E034](exp-034-retail-crowd-quiet-shorts.md)):
  the "forced selling is already spent" story did not hold up in the second half.
- **Aggressor volume with price proof added nothing** ([E036](exp-036-taker-crowd-break.md)): fading 3 days of unusual
  taker buying (selling) after a close beyond the far side of those days did no better than the same close on any day.
  Urgency measured this way is not a crowd; positioning is.
- **Forced flow on 1h** ([E042](exp-042-liquidation-flush-1h.md)): a 2 ATR hour with open interest falling sharply
  (liquidations) rebounded by +0.14 R over random entries in 2021-24, not after, and never by more than the 0.09 R cost.

## Pitfalls

- **Trading the shadows.** Adding indicators or parameters to a price-only signal does not add order flow information (p.25).
- **Counting participants.** "More buyers than sellers" is wrong by construction: every trade has both. The book's point is urgency (p.31).
- **Using NOF as a feature.** Defined from price direction, it repeats price. Use a measured proxy.
- **Assuming fundamentals or patterns move price directly.** Both only matter through decisions (p.37).
- **Taking a quiet book for weakness.** No trade at a price can mean the gap between bid and ask, not lack of interest (p.31, p.33).

## Related

- [Trapped traders](trapped-traders.md): where urgency becomes predictable.
- [Effective vs ineffective strategies](effective-vs-ineffective-strategies.md): why systems built on the effect fail.
- [Support and resistance zones](support-and-resistance-zones.md): levels as remembered order flow.
- [Strength and weakness](strength-and-weakness.md): reading imbalance from swing slope, projection and depth.
- [Candle classification](candle-classification.md): reading each bar's auction outcome.
- [Source: YTC Price Action Trader](source-ytc-price-action-trader.md): the book and its thesis.
