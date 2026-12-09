---
title: Trade management
type: process
summary: Two parts entered together and exited apart; stay in while the premise holds; exit early on invalidation, no progress or doubt; breakeven when you would not want to be in at entry; tighten as R:R decays; extend or trail part 2 in trends; re-enter only on fresh triggers, at most two full losses per area.
chapter: "4"
pages: "p.232, p.295, p.298-318, p.358-360, p.422-425, p.462-463"
tags: [management, exits, breakeven, scratch, trailing, re-entry]
codability: proxy
evidence: "Two halves + breakeven after T1 + 10-bar time stop used in the setup tests, not isolated (fg §12.2-12.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Trade management

**Hold while the premise is valid, and only while it is valid: the stop and targets are the outer bounds, and most
exits are worked earlier from the bar-by-bar read.**

## What the book says

**Active vs passive** (p.299-302). A mechanical trader with a tested edge should manage exactly as tested, with no
discretion: hold to stop or target, or follow fixed stop rules (p.299-300). He is discretionary instead. He trades a
small daily sample, not the long run, and believes probabilities themselves shift with context and psychology
(p.300-301). His entry rests on a read of the market, so "My edge exists only while my original trade premise is
valid." (p.301). When the read changes, he exits; this is not fear, it is a new estimate of order flow (p.301).

**The position** (p.295, p.302). Two parts, entered all at once, scaled out. Part 1 exits at T1. Part 2 exits at T2,
or later on a trailing stop. See [targets](targets.md).

**When to exit before a target** (p.302-303). Only for one of three reasons:
1. Bar-by-bar reading shows a sentiment change that **invalidates** the premise: exit and move on.
2. Price has **not moved your way** after a reasonable time; the premise is not disproved, just not proved, so the
   odds have fallen: exit and reassess. A soft time stop, with no number given.
3. You are **unsure** what the market is doing: exit and reassess.
Otherwise hold. Pre-plan what you will do if price goes up, down or stalls (p.303).

**Which chart** (p.303-304). Managing on the LTF whips you in and out. He watches the LTF near the entry zone and moves
to the TTF as soon as he trusts it; after T1, part 2 is managed on the TTF regardless (p.304).

**Drawdown right after entry is normal** (p.304-305). Since the best entry is unknowable, many trades go against you
first. Decide in advance how a valid trade would look while it retests, and how a failing one would look. He counters
his own urge to over-manage with a short routine of reminders: be patient, trust the plan, ask where strength and
weakness are, hold while the premise is valid (p.305).

**Scratching and working an exit** (p.305-308). Exiting before T1 is a scratch. Being flat restores objective
analysis (p.305). Two ways (p.306-307):
- urgent threat: close the position at once;
- doubt without threat: work the exit by pulling the target in to the nearest limit on price, and the stop up to
  where you would want out, both from the LTF.
If the premise is clearly invalid, scratch both parts at once. If only doubtful, manage the parts separately: squeeze
part 1 hard and leave part 2's orders in place in case the doubt is wrong (p.307). In his pre-NFP example he tightened
the stop under a strong-closing candle, pulled the target in twice as bear candles appeared, moved part 1 to
breakeven, and exited part 1 flat and part 2 a few pips up before the release (p.307-308).

**Breakeven and beyond** (p.311-313). Breakeven too early gives a free trade with no profit potential, because normal
noise takes it out (p.311). The rule reuses the stop logic: move to breakeven once you would no longer want to be in
the trade if price came back to entry; move further once you would no longer want to be in if price came back to the
new level (p.311). Good places: beyond new swing highs/lows, or beyond large candles that make new extremes in the
trend direction (p.311). Parts can differ: part 1 tighter, part 2 given room (p.311, p.314). In his PB example part 1
went to breakeven after a surge and a sharp pullback, then trailed under the last push down, then tightened again near
T1 purely for R:R (p.312).

**Tighten when R:R decays** (p.312-313). Keep re-asking how much is at risk to the stop versus how much is left to the
target. With 4 pips left and 16 at risk, he tightened; with price stalling a couple of pips short, just take it. Treat
targets as zones (p.313).

**Erroneous entries** (p.313). An emotional or accidental entry need not be dumped at once: check the LTF for any
reason it could still pay; if so, manage it very aggressively; if not, get out fast.

**Part 2** (p.314-318). Same rules with more room, read on the TTF. When T1 fills, part 2 goes to breakeven and
trails behind TTF candles (p.315). Adapt to the environment (p.316): in trends, let part 2 run; in ranges, take T2 or
put both targets at T1. Near a likely high or low of the day, give more room, even back to breakeven. **Extend T2**
when strength builds: remove it and trail behind swing lows and large trend candles, accepting that it sometimes
costs (p.316-317). His example ran part 2 to about four times part 1's gain (p.318).

**Re-entry and the loss limit** (p.309-310). Re-enter after a scratch, after part 1 has banked T1, or after a stop-out,
but only on a trigger that would be valid as a first entry. Entries per area are unlimited; full losses are not: at
most two full-size losses per setup area (or smaller losses adding up to that), then let the area go (p.309). His BPB
example scratched for 2 pips on a warning candle and re-entered lower on the next break (p.310).

**Early entries and BOF reversal.** A trade filled before the LWP lacks the trapped order flow, so manage it
aggressively and scratch if price fails to carry through the LWP (p.298, p.422). A BOF entered before price is back
across the level must prove itself at once; be ready to scratch and reverse into a [BPB](setup-bpb.md) (p.232). In one
example he placed the reverse BPB orders at the BOF's point of failure while still in the BOF (p.358-360).

**News, session opens, holidays.**
- No new trade shortly before a medium or high-impact release unless it should be done or well in profit by then;
  close or tighten open trades before it (p.463). After a news spike, wait until price moves at a normal pace again
  (p.230).
- Treat a session open like a freshly broken S/R level: watch the first minutes for strength or weakness before
  committing to a direction (p.462-463).
- On a US or UK holiday he trades only the other session, and only a near-perfect setup (p.425).

## Why it works

- The order flow that pays the trade comes from losers exiting at the LWP and beyond. If it does not show up in a
  reasonable time, the trapped traders were not there, and the trade is a coin flip with costs.
- Scaling out balances the two levers of [expectancy](expectancy.md): part 1 at a near target lifts the win rate;
  part 2 trailing in trends lifts the average win.

## As a rule (for signal builders)

His mechanical-trader caveat (p.299-300) is the spec: every management rule must be in the backtest and executed
exactly live. All thresholds below are **our choice** unless cited.

```
on each TTF bar close (decisions take effect from the next bar):
  # 1. premise invalidation (proxy): a TTF close beyond the setup's point of failure,
  #    or a strong opposite candle (e.g. low-close bear bar with range >= 1.5 ATR in a long)
  # 2. time stop: bars_in_trade >= N and MFE < m*R  -> exit at next open       (fg: N = 10 bars, fg §12.2)
  # 3. "unsure" (proxy): regime flag flipped (trend <-> range) since entry -> work the exit
  # early entry: if filled before LWP traded and LWP not traded within k bars -> scratch
  breakeven(part p): after a confirmed swing in favour beyond entry, or a large trend candle closing
                     at a new extreme; part 2 also at T1 fill
  trail(part p): stop -> beyond the latest confirmed swing (part 1 on LTF, part 2 on TTF) - buffer
  R:R decay: if (target - close) < c * (close - stop): tighten stop to last bar's extreme, or exit  (c = 0.5)
  zone exit: within z of target and no new extreme for 2 bars -> take it
  regime: RANGE -> T2 = T1 ; TREND with strength flag -> T2 = None, trail part 2
per (coin, zone): losses_R += loss ; block new entries in that zone when losses_R >= 2.0 (book p.309)
```

Execution and lookahead traps:
- **Same-bar events.** T1 fill and part 2's breakeven move can happen in the same bar; the move applies from the
  next bar unless an LTF path shows the order. A bar spanning both stop and target: stop first.
- **Trailing from closed bars only.** A trail computed from the current bar's low before it closes is lookahead.
- **Scratches are not free.** Every early exit pays a taker exit plus slippage; count it in R. The book's +1 pip
  scratches were losses on spot FX after spread (p.424).
- **Two parts, two exits.** Each partial exit is a separate fill with its own slippage; model both.
- **Time stop vs swing lag.** If pivots confirm 2 bars late, a 10-bar time stop leaves about 8 bars of real wait.
- **Reverse orders.** A BOF-to-BPB reversal needs the BPB's own stop, T1 and zone; treat it as a new trade for the
  per-zone loss counter.

## Crypto notes

- The setup tests used two halves, half 2 to breakeven at T1, and a 10-bar time stop; pb still hit the full stop 58%
  of the time (fg §12.2-12.3). Management did not rescue setups that lost before costs.
- **Desk mapping.** The heat cap is the portfolio form of his correlated-risk limit; the per-zone two-loss limit is
  not on the desk yet. Correlated alts in the same zone-type trade are one bet.
- **No sessions.** Crypto has no session open; the nearest clocks are the 00:00 UTC daily open and funding times
  (our inference, not tested).
- **News.** On 4h/1d, trades last days, so "done before the release" rarely holds. A faithful port either skips or
  tightens around CPI, FOMC and large token unlocks, or declares the omission (our inference).
- **Holidays.** The analogue is thin weekend and holiday liquidity, not a closed market (our inference).
- **Funding** is a carrying cost on multi-day part 2 trails; include it in the R of long-held runners.

## Pitfalls

- Over-managing on the LTF near entry and scratching good trades (p.303-305).
- Breakeven too early: a free trade with no upside (p.311).
- Holding for the last tick while far more is at risk (p.313).
- Letting part 2 run in a range (p.316).
- Re-entering without a fresh valid trigger, or past two full losses in one area (p.309).
- Discretionary overrides live on a system tested without them (p.299-300).

## Related

- [Stop placement](stop-placement.md): breakeven and trail moves reuse its logic.
- [Targets](targets.md): T1, T2, zones, no-next-level trailing.
- [Entry methods](entry-methods.md): early entries and the LWP that decides how aggressive to be.
- [Ongoing market analysis](ongoing-market-analysis.md): the bar-by-bar read behind every exit.
- [Money management](money-management.md): risk per part and correlated positions.
- [Trading process](trading-process.md): where management sits in the whole loop.
