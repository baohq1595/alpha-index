---
title: Trading process
type: process
summary: The whole loop from analysis to post-trade as one process (prepare, enter, manage and exit, review), restated as a state machine with the checks a signal or desk must run at each step.
chapter: "4"
pages: "p.256, p.319-324"
tags: [process, checklist, state-machine, execution]
codability: proxy
evidence: untested
sources: [ytc]
updated: 2026-12-09
---

# Trading process

**Analysis says where to look; the trading process turns one setup area into one or more managed trades in four
steps (prepare, enter, manage and exit, review), and loops back to analysis.**

## What the book says

- **Between setup areas, do nothing.** With his timeframes he expects one or two setups an hour. If that is too slow,
  drop to lower timeframes with the same method; never invent trades between setup areas (p.256).
- **Entering a setup area is not a trade.** It is a signal to drop distractions and follow every bar, watching for a
  stop location, targets and an entry point (p.256).
- **Four steps** (figure 4.81 and its checklist, p.319-322). In our own structure:
  1. **Prepare**, as price nears the area. Check the price behaviour matches what the analysis expected; if not, go
     back to the analysis and its assumptions. Set the [stop](stop-placement.md), T1 and T2 ([targets](targets.md)),
     the entry zone from LWP and LRP ([entry methods](entry-methods.md)), and the order plan (stop order, limit, or
     both). Last check: this setup suits the current environment and price action supports the premise (p.320).
  2. **Enter.** Keep reading each bar: candle sentiment, context, does it support the premise. If bracketing, place
     the LWP stop order as soon as the LWP is known; if working an entry, place the limit (stall) or the limit/stop
     (pattern trigger) as soon as the decision is made. Check the order before it goes: price, side, size, attached
     stop and targets. On a fill: cancel the orders no longer needed, check whether the fill is full or partial, then
     run a gross error check (how does the entry feel, is the setup still valid, does price support the premise)
     (p.320-321).
  3. **Manage and exit.** Keep the bar-by-bar read. For each part: while the premise holds, breakeven and trail by the
     rule of moving the stop to where you would no longer want to be in if price came back there; when it is threatened, close at once if urgent,
     otherwise tighten stop and target from the LTF. For part 2 only: when strength grows, extend T2 or swap it for a
     trailing stop. Check each partial fill; on the final exit, confirm you are flat (p.321-322). See
     [trade management](trade-management.md).
  4. **Review.** Reset the order screens. After a loss, decide whether you need a recovery routine. First look for a
     re-entry or the next setup, and put the log off until there is time. Then log the trade and note what you saw in
     the market, in your process, and in your own physical and mental state (p.322).
- **Practice.** Before charting live, work through the ten worked examples of chapter 5 (p.323). See
  [trade examples](trade-examples.md).
- **The conclusion** (p.323-324). The plan is simple: buy pullbacks in uptrends, sell them in downtrends, buy tests
  of support, sell tests of resistance. The depth is in why it works: find the group of traders who are wrong and
  trade their exit order flow. Entries come from a zone, exits from structure or a trail in trends, and the trade
  stays open only while the premise holds (p.323-324).

## As a rule (for signal builders)

The checklist maps onto a state machine per (coin, setup area). States and the checks that move between them:

| State | Enter when | Work done in the state | Leave when |
|---|---|---|---|
| IDLE | no active setup area | nothing; no trades between areas (p.256) | price within d of a ranked zone or pullback area (**our choice** d, e.g. 1 ATR) |
| ARMED | price near/in the area | re-check expected behaviour each closed bar; compute stop, T1, T2, LWP, LRP, zone | plan valid and R:R >= 1 possible -> PLANNED; behaviour contradicts analysis -> IDLE |
| PLANNED | stop, targets, zone defined | place orders: stop at LWP (bracket/simplified) and/or limit | fill -> IN_TRADE; invalidated, zone passed, or TTL -> IDLE (log a miss) |
| IN_TRADE (2 parts) | fill | cancel the other bracket leg; verify size and attached orders; manage both parts | T1 -> PART2_ONLY; scratch/stop -> REVIEW |
| PART2_ONLY | T1 filled | part 2 to breakeven, TTF trail, extend if strong | exit -> REVIEW |
| REVIEW | flat | add loss to the area's loss counter; check re-entry | fresh valid trigger and area losses < 2 R -> PLANNED; else IDLE (area locked) |

- **Evaluation order inside one bar** (backtests and live engines). This order prevents most lookahead and
  double-count bugs:
  1. Fill checks for resting orders, from the bar's path (stop vs target vs entry; stop first when ambiguous).
  2. State updates from the fills (OCO cancels, partial exits).
  3. Structure updates from the newly closed bar (pivots that confirm now, zones from completed HTF bars).
  4. Management decisions for open trades; new or modified orders.
  5. New setup scans.
  Anything decided in steps 3-5 acts from the next bar.
- **The gross error check is reconciliation.** For a system: after every fill, assert position size, side, and that
  a protective stop exists at the planned price; alert and flatten on mismatch (**our choice**). The book's version is
  a human sanity check (p.321).
- **Log every transition** with the inputs used (zone id, stop, T1, LWP, LRP, fill price, reason for exit). Missed
  trades count too: the book journals them for review (p.295), and a signal needs them to measure fill rate and the
  adverse selection of its entry orders.
- **The per-area loss counter** lives in REVIEW, keyed on the area, not on the trade (p.309).
- **Desk mapping.** The desk's card is the PLANNED state: its 10-minute TTL is the pending-order lifetime and its
  0.25 R drift refusal is the "price past zone_top" cancel. The heat cap is a gate on PLANNED -> IN_TRADE. The desk
  enters at market at the mark, so a fade signal that wants a stop entry at the LWP must either carry its trigger
  price on the card or accept a different fill model.

## Crypto notes

- The book's rhythm (one or two setups an hour on one instrument) becomes a few per month per coin on 4h/1d, so the
  process runs across many coins at once, and correlated alts in the same direction are one bet for the heat cap
  (our inference; see [crypto adaptation](crypto-adaptation.md)).
- Bar-by-bar reading every 3 minutes becomes a decision at each 4h or daily close, with fills on the 1h path. Steps
  1-3 are the same; their cadence changes.
- Post-trade "recovery" and the trader's own state have no direct system analogue; the system analogue is the
  journal and the review of misses, scratches and full stops by reason.

## Pitfalls

- Hunting for trades between setup areas because the session is slow (p.256).
- Skipping the order check and the post-fill check: double fills from brackets, missing stops (p.321).
- Logging before scanning for the re-entry: the next opportunity often comes straight after an exit (p.322).
- Treating the checklist as the method. He presents it as a structured version of a process that becomes intuitive
  with practice (p.323-324).

## Related

- [Initial market analysis](initial-market-analysis.md) and [ongoing market analysis](ongoing-market-analysis.md): what
  feeds step 1.
- [Setup locations](setup-locations.md): where the IDLE -> ARMED transition happens.
- [Entry methods](entry-methods.md), [stop placement](stop-placement.md), [targets](targets.md): the parameters set
  in step 1.
- [Trade management](trade-management.md): step 3 in detail.
- [Trading plan and procedures](trading-plan-and-procedures.md): the checklist goes into the procedures manual.
- [Trader development](trader-development.md): practice and review after the session.
