---
title: Effective vs ineffective strategies
type: concept
summary: Why Beggs says indicator and pattern systems fail (they trade the effect, late, without context), what an effective strategy needs, and his fair caveat that a proven mechanical system must be traded exactly as tested.
chapter: "1, 2, 3, 4"
pages: "p.12, p.50-59, p.62-63, p.299-302, p.494, p.622"
tags: [concept, foundations, systems, indicators, backtesting, mechanical]
codability: n/a
evidence: "Our pattern families lost for five reasons (fg §11.5); the book's setups made mechanical lose on daily alts (fg §12.3, §12.5)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Effective vs ineffective strategies

**A strategy works only if it says why other traders will act after you, where they will act, and whether the context leaves room for the move; a signal that just reports past movement does not.**

## What the book says

**Why simple systems fail** (p.12).
- Simple "buy on trigger A, sell on trigger B" systems do not work, however much we want them to.
- Forum systems follow a cycle: excitement, then inconsistent results, then filter after filter until the system has become something else.
- The root cause: they rest on a false picture of the market and of the trading game.

**What an effective strategy is** (p.50).
- It analyses supply and demand and how that will shape other traders' decisions.
- That lets you mark areas where, if price gets there, many traders will be trapped and forced to act. See [trapped traders](trapped-traders.md).
- Effective analysis gives three things: higher-probability setups with low risk if wrong; a basis for active management (hold while others react as expected, exit early when they do not); and targets at places where opposing flow will arrive.
- His example: a break below support that runs into higher support within a larger uptrend. Instead of joining the breakout shorts, he plans to buy their failure, with a partial target at the next level (p.50-51).

**Indicators** (p.51-55).
- A trend indicator such as a moving-average cross only shows that price has already moved a certain distance. The distance depends on the formula and its settings (p.51-52).
- More confirmation means more risk and less profit potential, because the entry moves away from where the move began and toward where it ends (p.52).
- No context: the cross may fire straight into resistance or support. There is no check of higher-timeframe structure, room to the next barrier, or reward to risk (p.53).
- All indicators lag. They are derivatives of price and cannot predict (p.53).
- A backtest only shows the signal worked often enough in that sample. **Probabilities change between samples**, so the future is unlikely to match the test (p.53-54).
- Oscillators flag a change in momentum, but slowing is not a reversal (p.54). The simplest failure is an oscillator signal against a strong trend (p.54-55).
- **Survivorship in the eye.** People remember patterns that worked and filter out those that failed. Every big move contains an MA cross, but most MA crosses do not lead to big moves (p.55).

**Patterns** (p.55-56).
- Better than indicators, because a clear pattern break should bring some order flow with it.
- But many pattern breaks fail; false breakouts are common. Taking every break leaves you exposed (p.55). His breakout-failure setup feeds on exactly these (see [BOF](setup-bof.md)).

**When indicator or pattern signals do work** (p.56).
- When the signal happens to sit where trader decisions bring real order flow.
- With-trend signals do better because they line up with pullbacks in a trend, which attract new with-trend flow.

**His test for any strategy, including your own** (p.56):
- Does it explain why it should work?
- Does it find the places where other traders are likely to decide?
- Does it check context, above all whether the higher-timeframe structure and trend support the trade or will supply opposing flow?

He says most strategies on offer fail these questions (p.56). An effective one finds where traders will turn net bullish or bearish and enters before them, rather than recognising a move after the fact (p.56-57).

**Principles of his effective strategy** (p.57-58), restated:
- Profit needs price movement, so a trade must anticipate movement before it happens.
- Movement is supply/demand change, which follows changes in participants' sentiment. See [order flow and urgency](order-flow-and-urgency.md).
- Single decisions are unpredictable; decisions under stress, especially in a losing trade, are fairly predictable.
- So finding where many traders will be under stress finds higher-probability setups.
- No one wins every trade. Profit must come over a series of trades, after losses and costs.
- That needs four things together: analysis able to find the stress areas; the focus and discipline to take the low-risk entries there; planned position size and risk for the many losers; and enough experience to manage trades well.

**Objective rules and their limits** (p.62-63).
- Trader decisions cannot be captured by fixed rules, so price cannot be either. Fixed rules give an approximation that fails at the moments that matter (p.62).
- Adding rules for the exceptions does not help, because the exceptions themselves change (p.63).
- He asks traders to accept subjectivity, as long as it is an open read of the market and not a fixed bias (p.63).

**The fair caveat: mechanical systems** (p.299-302).
- A mechanical trader whose extensive backtest shows an edge over a large sample should use no discretion at all. Manage the trade exactly as tested: hold to stop or target, or follow the fixed stop rules (p.299-300).
- That works for some people; it does not work for him. His reasons (p.300-301):
  - he trades a small sample each day and cannot sit through month-long drawdowns that are normal for a system;
  - he believes the probabilities themselves shift, so a mathematical model is only an approximation;
  - his entry is a read of the market, not a pattern, so his edge lasts only while his premise holds.
- If a systems approach works for you, keep it; a passive style needs thorough testing (p.302).
- Systems traders can set win-rate targets from their tests. Discretionary traders cannot, because results depend on the trader (p.494).
- He does not say mechanical trading is impossible, only that it is not his edge.

**Simple to define, hard to trade.** His whole method reduces to fading weakness at S/R and in pullbacks. The difficulty is acting well under uncertainty, which is why the development volume exists (p.622).

## Why it works

A signal earns only if other traders buy (or sell) after it fires. A rule that just says "price has moved" holds no information about who still has to act. A rule tied to a place where a group must act does (p.45-46, p.50). Context decides whether that flow gets room to run or meets opposing flow at the next level (p.53).

## As a rule (for signal builders)

His three questions become a design review that every signal must pass before it is coded. The wording is ours.
1. **Mechanism.** Name the group that must trade after entry and why: trapped, stopped, liquidated, or with-trend joiners on a pullback. "It backtested well" is not a mechanism.
2. **Location.** The signal fires at a place where that group decides: a real zone, a swing, a range edge. Not "anywhere the pattern appears".
3. **Context.** Read the higher-timeframe structure and trend, and the room to the next opposing level, before the trigger. Skip trades whose reward to T1 is below 1R (p.280). See [targets](targets.md).

Then the honest-testing side, which his caveat demands:
- **Fix every parameter before the run**, and count each configuration tried as a trial. This is our version of his "filters pile up" warning (p.12); our gate uses the deflated Sharpe for it (fg §2).
- **Split by period.** He says probabilities drift between samples (p.53-54). Require the edge in each period, not just in the pooled result.
- **Beat a placebo.** Compare against random entries with the same side, stop and exits on the same coin. That separates the timing edge from drift.
- **Trade it exactly as tested** (p.300). No live overrides, scratches or "feel" unless they are coded and tested as rules too.
- **Do not claim a mechanical result tests his method.** A rule-based version is one reading of it, with many free parameters (fg §11.5).

**Lookahead traps** specific to indicator-style signals:
- Indicators with warm-up periods: drop bars before the indicator is stable.
- A cross "on the bar" is known only at the close; enter on the next bar.
- Context filters (trend state, zones) must use only bars closed before the signal.

## Crypto notes

**Why our pattern families lost: five reasons** (fg §11.5).
1. We never tested his method. Both families were "a candle near a level", the last and least important layer. The layers that carry the edge were missing: chosen zones, swing trend, strength into the zone, setup type, stop entry, structure targets, and the R:R skip rule.
2. A candle alone carries close to no information on 4h/1d altcoin perps. Measured three ways, all about zero (fg §11.3-11.4). That matches his claim.
3. On 4h, costs need more edge than candles give. A structural stop is 3-4% of price, so costs are 0.06-0.08 R a trade, while candles earn 0-0.03 R gross.
4. The part that may hold an edge is judgement: level pruning, stall reading, scratch exits. A mechanical version is a different strategy with many free parameters.
5. What does show up in our data is context, not candles: trend side, crowded breadth, coin volatility (fg §6). That is his ordering again.

**The book's setups made mechanical** (fg §12.3-12.5).
- They lose before costs on daily alts. Simple pullbacks lost −0.08 to −0.15 R gross, with 58% hitting the full stop (fg §12.3).
- Cells chosen from 2021-23 did not carry forward: three of six turned negative out of sample (fg §12.3). That is his "probabilities shift" warning in our data.
- **A switch between strategies must use information the strategies lack.** Market breadth and the count of open correlated positions worked; single-coin swing structure did not (fg §12.5).
- Our reading: the test is consistent with his claim that the edge is the trader's read, and cannot settle it either way (fg §12.5).

**His caveat holds for us too.** The one family that comes close to our gate, trend, is a plain mechanical breakout with a context rule (crowded gate) and a position cap (fg §1, §12.4). It earns by being traded exactly as tested.

## Pitfalls

- **Filter creep.** Each added filter is another trial; enough of them fit noise (p.12).
- **Remembering the winners.** Judge a pattern by all its occurrences, not the memorable ones (p.55).
- **Confirmation as safety.** More confirmation is a later, costlier entry, not a safer one (p.52). See [wholesale vs retail entries](wholesale-vs-retail-entries.md).
- **Ignoring context.** A good signal into a barrier is a bad trade (p.53).
- **Discretion on top of a tested system.** It breaks the edge the test measured (p.300).
- **Treating a mechanical failure as a verdict on the book**, or a fitted success as proof (fg §11.5).

## Related

- [Order flow and urgency](order-flow-and-urgency.md): the market model his test rests on.
- [Trapped traders](trapped-traders.md): the mechanism an effective strategy needs.
- [Wholesale vs retail entries](wholesale-vs-retail-entries.md): why confirmed entries are late.
- [Codability map](codability-map.md): which parts of the method can be coded at all.
- [Signal builder guide](signal-builder-guide.md): the checklist for building a signal that can work.
- [Crypto backtest evidence](crypto-backtest-evidence.md): our measured results in one place.
