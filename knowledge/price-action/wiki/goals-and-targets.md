---
title: Goals and targets
type: concept
summary: Target expectancy through win rate and win/loss size ratio together, exclude breakevens the way the book does, keep stats per subset, and judge only on samples big enough to mean something.
chapter: "9"
pages: "p.493-499"
tags: [expectancy, statistics, win-rate, review, sample-size]
codability: codable
evidence: "Book targets untested; sample-size arithmetic from our paper checkpoint (fg §16)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Goals and targets

**Your own win rate and win/loss size ratio are the only numbers that matter; track them per subset, compare them
with your own history, and never judge on fewer trades than the noise allows.**

## What the book says

**Win rate alone is the wrong question** (p.494).
- [Expectancy](expectancy.md) depends on two numbers: win% and the **win/loss size ratio (WLSR)**, which is the
  average win divided by the average loss (p.494).
- For a mechanical system, the backtest gives the target numbers. For a discretionary trader, results depend on the
  strategy *and* on the trader's skill in reading and managing trades (p.494).
- So nobody can promise a win rate for a discretionary method. For most new traders, poor execution erases the
  edge, and the honest expectation is a loss (p.494).
- Comparing yourself with other traders is pointless; their skill is not yours. Measure your current numbers,
  improve them gradually, and do not trade live until they show a positive expectancy (p.494).

**If you insist on a target** (p.495):
- **65% winners and a WLSR of 1.5, after removing all breakeven trades.**
- Any pair with positive expectancy is fine. Win% and WLSR trade off: as one rises the other usually falls.
- Expectancy = win% x average win - loss% x average loss (p.495).
- Our arithmetic: at 65% and 1.5, expectancy is 0.65 x 1.5 - 0.35 x 1 = **+0.625 average losses per non-breakeven
  trade**.

**Counting breakevens.** The book takes breakeven trades (scratches, see
[trade management](trade-management.md)) out of both win% and WLSR before comparing with the target (p.495).

**Stats to keep** (p.495-496):
- Win% and WLSR for all trades, kept in a spreadsheet (p.495).
- The same two numbers per subset: per setup (TST, BOF, BPB, PB, CPB), per instrument, per session, per weekday,
  and any other split of interest (p.495).
- What they are for: when the numbers match your history, results are consistent; when they drift away, something
  is wrong (p.496).
- Review weekly and monthly, with **more than 20 trades per sample**. A week with fewer trades is merged with the
  next (p.496).

**Which lever to pull** (p.496):
- Low win%: look at setup quality. Is the trade with strength and against weakness, and is someone trapped? Drop
  the setups that do worst. The best are those where someone is badly caught, such as a pullback that broke a prior
  swing and reversed, or any BPB (see [trapped traders](trapped-traders.md)).
- Low WLSR: look at entries (too late?) and exits (cutting parts before their targets?). See
  [entry methods](entry-methods.md) and [targets](targets.md).
- Some spreadsheets label WLSR "profit factor" (p.496).

**Session targets, for the consistently profitable only** (p.496-499):
- Count sessions, not trades. His targets: **70% of days, 90% of weeks and 100% of months positive**; single trade
  results do not matter (p.497).
- This needs at least 5 trades a day and 20 a week; with fewer, merge periods (p.497).
- It lowers the pressure on each trade. With 70% winning days and equal-sized winning and losing days, equity still
  climbs; even 60% winning days climbs (p.498-499).
- Use it only once expectancy is positive and risk is under control; before that, track it alongside per-trade
  stats (p.497).

## As a rule (for signal builders)

- **Target expectancy in net R, not win%.** A signal family's goal is mean net R per trade above zero after costs,
  with both win% and WLSR reported as the drivers.
- **Count breakevens twice.** Report win% and WLSR without breakevens, as the book does, so the numbers compare.
  Report expectancy with them, at their net R. A scratch is never zero after fees (our rule).
- **Define "breakeven" by a band**, for example |net R| < 0.1 (**our choice**). Without a band, rounding decides
  what counts.
- **WLSR is not profit factor.** Profit factor is usually gross wins over gross losses, which equals
  (win% x average win) / (loss% x average loss). At the book's 65% and 1.5 it is about 2.8, not 1.5 (our note).
- **Keep stats per subset**, as the book does: per family and version, setup, symbol, direction, and market
  situation. Per-subset stats are also where overfitting starts: pick subsets before seeing results.
- **Compare with the family's own backtest**, the book's "your history" (p.496). A drift outside the backtest's
  range is the warning, not a single bad week.
- **Minimum sample.** The book's 20 trades is a floor for noticing drift, not for proving an edge (see Crypto notes).

## Crypto notes

- **Twenty trades says little.** One of our families has a net R standard deviation of 0.73 per trade. After 14
  trades its mean is known only to about ±0.19 R; after 90 trades to about ±0.08 R; a t of 2 on its +0.045 R edge
  needs about 1,000 trades (fg §16).
  - Our arithmetic at that spread: a 20-trade sample has a standard error of about 0.16 R, several times a typical
    crypto edge.
- **The promotion gate's sample rule scales with the noise:** n ≥ max(100, (2σ/μ)²) (fg §2). Small edges need
  hundreds of trades.
- **Trend families do not fit a 65% target.** Their edge sits in the tail: without its top 1% of trades, trend made
  +6 R in total (fg §3). Expect a low win% and a high WLSR; judge them on expectancy.
- **The 70/90/100 calendar targets need trade frequency the desk does not have.** The book assumes 5 trades a day.
  trend@1.1.0 opened a median of 4 trades in two weeks in backtest windows (fg §16), and the desk caps new
  entries at 6 a day. Daily win rates per family are mostly empty days; use blocks of N trades or months.
- **Weekday stats need seven days.** Crypto trades on weekends; split weekends from weekdays rather than Mon-Fri.
- **Use pre-set bands, not targets, for short windows.** Our two-week checkpoint compares the sum of R with the
  5th-95th percentile of past two-week windows; a result above the band promotes nothing (fg §16).

## Pitfalls

- Chasing a win% and forgetting WLSR, or the reverse (p.494-495).
- Copying another trader's numbers as your target (p.494).
- Judging on a handful of trades; the book's floor is 20, our data says far more for proof (p.496, fg §16).
- Calling a scratch "zero" when fees made it a loss.
- Adopting session targets before expectancy is positive (p.497).
- Cutting subsets after seeing results, then reporting the survivors as the strategy.

## Related

- [Expectancy](expectancy.md): the formula and the two levers.
- [Trade management](trade-management.md): where scratches and breakeven exits come from.
- [Trading plan and procedures](trading-plan-and-procedures.md): the spreadsheet and review routines that hold the
  stats.
- [Trader development](trader-development.md): stage gates built on four profitable weeks.
- [Money management](money-management.md): size increases that wait on these stats.
- [Crypto backtest evidence](crypto-backtest-evidence.md): our measured expectancy per family and situation.
