---
title: Expectancy
type: concept
summary: The expectancy formula, the two levers it hides (win rate and win/loss size ratio), and how the book's setups, entries and management pull on both.
chapter: "4, 9"
pages: "p.215-217, p.280, p.494-496"
tags: [expectancy, win-rate, wlsr, risk-reward, statistics]
codability: codable
evidence: "Mechanical pb on daily alts: 58% full stops, 27% reach T1, about -0.2 R a trade (fg §12.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Expectancy

**A strategy makes money only if win rate times average win beats loss rate times average loss, so you must work on
both how often you win and how big the wins are compared with the losses.**

## What the book says

**The formula (p.215).**
- Expectancy = (Win% x average win) - (Loss% x average loss).
- It measures the edge over a series of trades. Above zero over the sample means the strategy made money; below zero
  means it lost.
- Consistent success needs a positive expectancy.

**Two ratios to maximise (p.215-216).**
- **Win%**: winning trades divided by all trades in the sample. Raising it also lowers Loss%, the share of losers.
- **Win/loss size ratio (WLSR)**: average win divided by average loss. You want the average win larger than the
  average loss.
- Most traders put all their effort into Win% and almost none into WLSR. A professional watches both at all times
  (p.216).

**How the method works on Win% (p.216).**
- Setups are placed where order flow from other traders' emotions and decisions should move price at once in the
  trade direction. See [setup locations](setup-locations.md).
- Entries come early in the swing, so a profit can be taken before the swing reverses. See
  [entry methods](entry-methods.md).
- Active management keeps profits instead of giving them back when the bias changes. See
  [trade management](trade-management.md).

**How the method works on WLSR (p.217).**
- Each swing has only so much room. An early entry inside that room cuts the risk and leaves more of the move as
  reward, so reward-to-risk goes up.
- Active management lets profits run where it can and cuts risk where it must.

**Why he accepts 1:1 to the first target (p.280).**
- He sets the Last R:R Price (LRP) so that part one of a two-part position has exactly 1:1 reward to T1.
- 1:1 looks thin, but active management exits most losers before the full stop, which shrinks the real average loss.
- Part two runs to a further target or a trailing stop, which raises the real average win.
- So the planned R:R is not the realised WLSR. Management changes both sides.

**What numbers to expect (p.494-495).**
- For a discretionary method, Win% and WLSR come from two things: the strategy's ability to find good setups, and the
  trader's own skill at reading, entering and managing. The second part usually dominates (p.494).
- If you must have a target: about 65% winners with WLSR 1.5, counted after removing breakeven trades (p.495).
- The two ratios trade off: when one rises the other tends to fall. Any pair with positive expectancy is a fine
  target (p.495).
- Keep stats per setup (TST, BOF, BPB, PB, CPB), per instrument and per session, with more than 20 trades in each
  sample (p.495-496).
- Low Win%: look at setup quality. Is the trade with strength or against weakness, and is someone trapped? Low WLSR:
  look at late entries and at exits that cut parts one or two short (p.496).

## Why it works

- Expectancy is arithmetic, not a market effect. The market story sits in the inputs:
  - **Win%** comes from location and timing: entering where [trapped traders](trapped-traders.md) must exit, so price
    moves your way soon after entry.
  - **WLSR** comes from entry price and exits: a [wholesale entry](wholesale-vs-retail-entries.md) near the stop makes
    the loss small; structure [targets](targets.md) and a running second part make the win large.
- A late (retail) entry hurts both at once. The stop is further away, so the loss grows, and less of the swing is left,
  so the win shrinks and the target is reached less often.

## As a rule (for signal builders)

**Compute it in R.**
- R = the planned risk of a trade: |entry - initial stop| times size. Express every outcome as net R.
- Expectancy per trade = mean net R. Then Win% = share of trades with net R > 0, and WLSR = mean R of winners divided by
  |mean R of losers|.
- Check the identity: mean R = Win% x avg win - (1 - Win%) x avg loss. If your reported numbers do not satisfy it, the
  buckets are wrong (usually scratches counted in one place and not the other).

**Report the decomposition, not only the mean.**
- For each setup x situation x period: n, mean net R, t, gross R, cost R, Win%, WLSR, the share that hit the full stop,
  the share that reached T1, the share closed by time stop. Our table already has n, mean, t, gross, cost, win and
  t1_rate (fg §12.3).
- A mean near zero can hide two very different setups: a high Win% one with small wins, or a low Win% one that lives on
  a few runners. They need different fixes.

**Scratches and breakevens.**
- The book's 65% / 1.5 target excludes breakeven trades (p.495). On crypto perps a "breakeven" exit still pays fees and
  slippage, so it is a small loss. **Our choice:** keep every scratch in the sample with full costs, and also report
  Win% with scratches excluded so it can be compared with the book.
- Define a scratch in code, for example |net R| < 0.1 (**our choice**).

**Planned R:R is a filter, realised WLSR is a result.**
- The LRP rule (skip unless reward to T1 >= risk, p.280) is a pre-trade filter. Code it as
  `skip if (T1 - entry) < (entry - stop)` for a long.
- Realised WLSR depends on management (breakeven moves, time stops, trailing). Never infer it from the planned R:R.

**Lookahead traps.**
- R must use the stop known at entry, not a stop moved later.
- If the stop is placed "beyond the pullback low", that low must be the low printed before the fill, not the lowest low
  of the trade.
- When both stop and target sit inside one bar, assume the stop hit first unless a lower-timeframe path says otherwise.

**Worked numbers (illustration, not data).**
- 65% winners at WLSR 1.5: 0.65 x 1.5 - 0.35 x 1.0 = +0.625 R per trade.
- 40% winners at WLSR 1.5: 0.40 x 1.5 - 0.60 x 1.0 = 0.0 R. Same WLSR, no edge.
- 30% winners at WLSR 3.0: 0.30 x 3.0 - 0.70 x 1.0 = +0.20 R. A trend-follower's profile.

## Crypto notes

- **Costs come straight off the average win and onto the average loss.** On daily bars a 1-ATR stop costs about
  0.04 R per round trip; on 1h about 0.21 R (fg §12.1). A setup whose gross edge is under that cost cannot be saved by
  better Win%.
- **Our mechanical setups failed on the gross line, not the cost line.**
  - pb lost -0.08 to -0.15 R gross a trade; costs were only about 0.025 R (fg §12.3).
  - About 58% of pb trades hit the full stop and only about 27% reached T1, giving roughly -0.2 R per trade
    (fg §12.3). That is the opposite of the book's profile: Win% collapsed, and the stop was too tight to let
    management cut losers early.
- **bpb in our coding has no T1 and trails 3 ATR**, so it is a low Win% setup by design: about 24-33% winners (ytc_setups.csv
  via fg §12.3). That is a trend-follower's profile, not the book's high-Win% one.
- **Wholesale limit entries changed the mix the wrong way for trend.** Limits filled mostly on breakouts that came back,
  which are the losers, and missed the runaways (fg §13.1). Better entry price did not raise expectancy because it
  changed which trades were taken.

## Pitfalls

- Chasing Win% alone. The book's main warning on this topic (p.216).
- Treating a fixed 2:1 or 3:1 target as a WLSR plan. The realised ratio comes from structure and management, and the
  book rejects fixed multiples (p.264).
- Calling WLSR "profit factor". The book notes some spreadsheets do (p.496), but profit factor is gross wins divided by
  gross losses, which also depends on Win%. Keep the two apart in code.
- Judging with fewer than about 20 trades per sample (p.496). On daily crypto, one coin gives few setups a month, so pool
  coins and periods, and test out of sample.
- Picking the cells with the best past expectancy. Six cells were positive in 2021-23; three turned negative in
  2024-26, and the six together averaged -0.030 R out of sample (fg §12.3).
- Reading a mechanical result as the book's expectancy. He says personal skill drives Win% and WLSR (p.494); our tests
  measure one rule-based reading of the method.

## Related

- [goals-and-targets](goals-and-targets.md): the Win% and WLSR targets and the stats to keep.
- [setup-locations](setup-locations.md): where Win% comes from.
- [wholesale-vs-retail-entries](wholesale-vs-retail-entries.md): why early entries raise both levers.
- [entry-methods](entry-methods.md): LWP, LRP and the 1:1 rule to T1.
- [trade-management](trade-management.md): how management changes the realised ratios.
- [targets](targets.md): structure targets instead of fixed R multiples.
- [crypto-backtest-evidence](crypto-backtest-evidence.md): all our measured expectancies in one place.
