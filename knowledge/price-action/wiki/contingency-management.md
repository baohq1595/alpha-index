---
title: Contingency management
type: concept
summary: List what can go wrong before it happens, write the response down, and make the default response "get flat or protected, stop new trades, record it".
chapter: "8, 13"
pages: "p.489-492, p.533, p.561-563"
tags: [risk, operations, errors, outage, survival]
codability: codable
evidence: "untested"
sources: [ytc, fg]
updated: 2026-12-09
---

# Contingency management

**Every threat or error you can name gets a written response in advance, so that when it happens you act on the
plan instead of improvising under stress.**

## What the book says

**The method** (p.490). Financial survival needs a second layer beside
[money management](money-management.md): a plan for any error or outside threat that could hurt results. It comes
from aviation's Threat and Error Management (TEM). Two steps:
1. list the possible errors and threats;
2. for each, write a treatment that avoids it, or limits the damage if it happens.

The responses live in the procedures manual (p.490, p.561), see
[trading plan and procedures](trading-plan-and-procedures.md).

**The six cases he plans for** (p.490-492, repeated p.561-563), in our words:

| Case | First action | Then |
|---|---|---|
| Illness, stress or a negative mood is affecting decisions | Close open trades and cancel orders; or, if a trade is in profit, make sure its stop is at breakeven or better and its target is working, and walk away | Cancel working orders, write it down, consider a break or ending the session |
| An outside distraction that cannot be ignored | Same as above | Deal with it, write it down, consider a break before restarting |
| Wrong order entered, or a wrong fill | Cancel it if unfilled. If filled, judge fast: exit if the market could run against it; else set a tight stop and work the best exit | Write it down; call the broker if the broker made the error; consider a break |
| Connection lost (internet, computer or platform) while in a trade | Close trades and orders by the fastest route left: a backup computer, the broker's web platform, or phone or chat | Fix it and continue, or run the post-session routine |
| Session or business loss limit hit | Exit everything at once | Break or recovery, then the post-session routine |
| Breaking a rule of the plan | No new trades; close what should be closed; manage the rest to their exits | Write it down; consider a break |

**Common pattern.** Across all six: reduce exposure first (flat, or protected at breakeven), cancel pending orders,
record what happened for the review, and only then decide whether to continue.

**Two standing safeguards:**
- Every order goes in with a stop and a target attached, so a lost connection never leaves a naked position
  (p.492, p.563).
- Broker contact details and account numbers (never passwords) sit on the front page of the trading plan and the
  procedures manual, ready for an emergency (p.533).

## As a rule (for signal builders)

An automated desk has the same failure classes, with machines in place of the trader. Our mapping:

| Book case | Desk equivalent | Prepared response (our choice unless noted) |
|---|---|---|
| Illness or stress | Stale or broken inputs: price feed, candles, analysis worker | Block new entries on the affected symbols; keep exits and stops working |
| Distraction | Process restart, deploy, maintenance window | Stops live on the exchange; on restart, reconcile before any new order |
| Wrong order or fill | Rejected, duplicated, partial or mispriced order; fill far from model | Query the order by its client ID, never resend blindly; flatten what should not exist; log the cost gap |
| Lost connection | Exchange outage, API errors, stream disconnect, rate-limit ban | Reconnect, reconcile, and halt new entries until state matches the exchange |
| Loss limit hit | Daily, weekly or drawdown limit | Move to a state that rejects new entries but allows exits |
| Rule violation | Live signals differ from the tested rule; a family trades outside its spec | Stop the family's new entries; find the plumbing bug before any result counts |

Design rules that follow:
- **The exchange is the truth.** Reconcile local state against the exchange at start, on a timer, and after every
  reconnect. An unknown position on the exchange is an **orphan**: adopt it with a stop first, then decide.
- **No position without a working stop.** The book's "attach a stop to every order" (p.492) becomes an invariant
  plus an urgent alert when any position has no live stop for more than a few seconds.
- **Exits are always allowed.** Every halted or reducing state must still accept closes, reduce-only orders and
  stop moves toward safety, the book's "manage open trades to their exits" (p.492).
- **Every incident is logged with a code** for the review, the book's "record details" step.
- **Write the list before going live.** The book's method is to enumerate first. For a desk: one runbook line per
  failure class, with an owner action and a resume condition.
- **Resume only after a clean check.** The book continues only after it confirms the plan was followed (p.483). The
  desk version: resume only after a clean reconciliation.

## Crypto notes

- **Crypto adds failure classes the book never met:**
  - exchange-side outages and maintenance at any hour, since the market is 24/7;
  - rate-limit bans that block every request, closes included, for a period;
  - liquidation and auto-deleveraging (ADL) fills, which close positions without any order from us;
  - delistings and contract changes;
  - clock skew between server and exchange.
- **Stops should trigger on mark price, not last trade**, so a single wick on a thin book does not fire them. The
  desk's design does this; it still does not remove gap risk in a cascade (see
  [money management](money-management.md)).
- **The desk design already covers most of the table above:** reconcile at start, every 30 s and after reconnects;
  an unresolved mismatch for 5 minutes halts the desk; an unknown position is adopted with a stop; a 418 ban
  halts; orders that time out are queried by ID; a missing stop raises an urgent alert after 3 s (desk design).
- **Rule violation is the hardest case to see.** While preparing the paper start, we found a declared max-hold
  exit that the backtest runner, the paper exit manager and the placebo all ignored (fg §15). The two-week checkpoint therefore checks live signals
  against a replay of the same code before any P&L counts (fg §16).
- **Cost drift is a contingency too.** The checkpoint pauses trust in results if median entry slippage exceeds
  twice the model's 7 bps (fg §16).

## Pitfalls

- Improvising in the moment. The point of TEM is a written response (p.490).
- Trying to save a trade during an outage instead of getting flat or protected (p.492).
- Resending an order after a timeout without checking whether the first one filled (our inference; a duplicate
  doubles the risk).
- Halting in a way that also blocks exits.
- Treating a silent rule divergence as "bad luck" and letting results count (fg §15).

## Related

- [Money management](money-management.md): the loss limits whose breach is one of the six cases.
- [Trading plan and procedures](trading-plan-and-procedures.md): where the responses are written down.
- [Trading psychology](trading-psychology.md): the illness, stress and recovery cases.
- [Trade management](trade-management.md): breakeven stops, the protection used in the first response.
- [Crypto adaptation](crypto-adaptation.md): 24/7 markets, funding and venue risk.
