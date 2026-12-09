---
title: Trader development
type: process
summary: Most traders fail by quitting before skill arrives; the book's answer is deliberate practice through a trade-record-review-improve loop and four staged gates from study to simulator to minimum size to larger size.
chapter: "15, 16, 17, 18"
pages: "p.575-603, p.621-623"
tags: [process, learning, review, stages, promotion]
codability: proxy
evidence: "Book stage gates untested; our paper checkpoint rules and sample sizes in fg §16"
sources: [ytc, fg]
updated: 2026-12-09
---

# Trader development

**Learning to trade is not learning a setup; it is a long process of practice with feedback, passed through
staged gates, and most people fail because they quit before the end.**

## What the book says

### Why most fail (ch. 15)

- The industry's quoted failure rate is 80-95%, maybe worse; he expects most readers to fail too (p.577).
- The method is simple to state: fade weakness at S/R and in pullbacks. It is hard to trade because every case
  differs. A test of resistance stops you out just before a breakout failure; a breakout holds long enough to look
  accepted, then reverses; a level grinds sideways and pays no one (p.577-578).
- Results depend on three skills: reading strength and weakness inside the higher-timeframe structure, timing
  entries and exits, and trusting yourself enough to act without hesitation (p.578-579). All three come only from
  experience: trading, erring, reviewing, improving (p.579).
- So most fail because they do not last the journey (p.579).

**The journey** (p.579-580). There is no holy grail to implement with discipline; you have to become a trader
(p.579). The skill is knowing when to take or skip a setup, when to use a limit or a breakout entry, when to
scratch, and being at ease with being wrong. It needs exposure: to markets, to decisions, to error (p.579-580).

### Deliberate practice (ch. 16)

- Reading price is dynamic, subjective and largely intuitive; mastering it takes **deliberate practice**: repeated,
  focused attempts with feedback on the gap between target and result (p.582). He draws on Coyle and Ericsson.
- A trainer's exercise he quotes: study hundreds of examples of S/R holding and failing until the variations feel
  familiar (p.583).

**Trade-Record-Review-Improve** (p.583-584), the daily loop for a whole career:
- **Trade** by the plan and procedures.
- **Record** in the logs and journals.
- **Review** with four questions: what did you expect, what happened, why the difference, what is the lesson?
- **Improve** through a process goal for the next session or a change to the plan or procedures.

**Tools for each step** (p.584-589):
- Documented procedures carry the Trade step; logs and journals the Record step (p.584). See
  [trading plan and procedures](trading-plan-and-procedures.md).
- The session review compares your performance with perfect performance in hindsight (p.585).
- **Market replay** plays the session again tick by tick in a simulator. You can re-trade it: first as you did, to
  feel the mistake, then with hindsight-perfect entries and management. His example re-trades a short he held
  against clear bullish pressure (p.585-588).
- Without replay: record your screen with spoken notes during trades, or step bar by bar through the charts. Weaker,
  but still deliberate practice (p.588).
- **Peer review:** a group of 4-6 traders who swap journals for feedback, after each session or weekly. He never
  found a group that worked, but rates it next best to a mentor (p.588-589).

### The development stages (ch. 17)

Four stages, each with a target to meet before moving on (p.591). No shortcuts, even for experienced traders (p.591).

| Stage | What you do | Target to move on |
|---|---|---|
| 1. Foundation (p.592-594) | Read the method; choose market and timeframe; write the plan, procedures and journals; set up the platform. Study 100 past sessions in hindsight, first for structure and setup areas, then for how each setup should have been traded. Follow live price in a simulator with no trades, then replay sessions and trade them | 100 sessions studied for structure, 100 for trades, 2 weeks of simulator watching, 2 weeks of replay trading; at least 50 sessions from your own market |
| 2. Simulator (p.595) | Trade as if live with all routines; the first week sets a benchmark; improve through review | Profit in each of 4 weeks in a row |
| 3. Live, minimum size (p.596) | Smallest size per part, full routines. Stop and go back to the simulator after losing 10% of funds | Profit in each of 4 weeks in a row; a size increase is allowed, never required |
| 4. Live, increasing size (p.597) | Prove each new size in the simulator for a profitable week (or a profitable two weeks combined, else stay) before trading it live; increase gradually | Profit in each of 4 weeks in a row at each size |

- A "week" means at least 20 trades; with fewer, merge it with the next (p.597).
- Survival at each level comes before moving up (p.597).
- A trader with a different strategy should first watch price until its behaviour is familiar, then look for the
  opportunity, then run the same four stages (p.598).

**When stuck** (p.599-603):
- **Reduce size**, down to the minimum, or back to the simulator (p.599).
- **Simplify:** keep the setups and environments that work, drop the rest for now, for example with-trend trades
  only or breakout failures only (p.599-600).
- Drop the lower timeframe and enter on the trading timeframe (p.600).
- Keep the trading timeframe central, to avoid low-quality setups found on the lower timeframe (p.600-601).
- Make only "good trades" by your own written criteria (p.601).
- If fear stops you placing a limit order, place it far from price and work it closer (p.601-602).
- Split the job into roles: analyst, risk manager, order clerk who may not second-guess, manager, compliance,
  coach (p.602-603).

**The target** (p.603): you have made it when results meet your reasons why. The loop continues anyway.

**Conclusion** (p.621-623): the method is simple to define and hard to trade. The procedures look complex only
while learning; they shrink to a short checklist and then to habit.

## As a rule (for signal builders)

A signal family goes through the same stages as a trader. Our parallel:

| Book stage | Family stage | Evidence to require (our choice unless cited) |
|---|---|---|
| 1. Foundation: hindsight study | Research: backtest | Lookahead-free code; all six promotion-gate checks at the honest trial count (fg §2); the edge present in both halves of history (fg §8) |
| 2. Simulator | Paper | Live signals equal a replay of the same code; median slippage within 2x the model; sum of R not below the 5th percentile of past windows (fg §16) |
| 3. Live, minimum size | Live at half risk | A fixed number of trades at half risk, with kill rules clear (the desk design uses 30) |
| 4. Live, increasing size | Live | Kill rules checked daily; risk halved when live Sharpe falls below half the backtest (desk design) |

- **Write the gates before the stage starts**, as the book sets targets before each stage (p.591). Our checkpoint
  rules were fixed before the first paper trade (fg §16).
- **Step down as well as up.** The book returns to the simulator after a 10% loss (p.596) and to the previous size
  after repeated session stops (p.485). The desk's kill and pause rules are the same idea.
- **Four profitable weeks is weak proof.** With zero edge and independent, symmetric weeks, four positive weeks in a
  row still happens 1 time in 16 (0.5^4, our arithmetic). Use the gate's statistics, not streaks.
- **Count trades, not weeks.** The book's 20-trade week takes a slow family months. trend@1.1.0 opened a median of
  4 trades per two weeks in backtest windows (fg §16); 20 trades is about 10 weeks, and four such blocks most of a
  year (our arithmetic).
- **Replay is the market-replay tool.** Re-running the backtest code on the live window is how the desk compares
  "what we did" with "what the rule says" (fg §16).
- **Simplify by test, not by hindsight.** Dropping losing setups is the book's advice (p.599); do it with
  pre-registered splits, and count each kept variant as a trial.
- **Peer review is an independent re-run** of the numbers by someone who did not build the family.

## Crypto notes

- **Simplification worked in our data.** Adding the book's setups to trend made the portfolio worse; trend alone
  plus the crowded gate and heat cap was best (fg §12.4).
- **Paper cannot prove a small edge quickly.** One family's edge of +0.045 R needs about 1,000 trades for a t of 2;
  two weeks of paper can only check that paper behaves like the backtest (fg §16).
- **Half size is a cost test as well as a nerve test.** On perps, the gap between paper and live is mostly fills,
  slippage and funding; the stage should compare live costs with the model (our inference).

## Pitfalls

- Searching for a better system instead of building skill (p.580).
- Skipping stages, or jumping size instead of stepping it (p.591, p.597).
- Treating a short winning streak as proof (our arithmetic above; fg §16).
- Reviewing only what happened, not what should have happened (p.585).
- Changing a family mid-stage; a change restarts the stage as a new version (our rule).

## Related

- [Trading plan and procedures](trading-plan-and-procedures.md): the documents the Record and Review steps use.
- [Goals and targets](goals-and-targets.md): the stats and sample sizes behind each gate.
- [Money management](money-management.md): size steps and the business stop.
- [Trading psychology](trading-psychology.md): realistic expectations for a long journey.
- [Effective vs ineffective strategies](effective-vs-ineffective-strategies.md): why rules alone are not his edge.
- [Signal builder guide](signal-builder-guide.md): how to turn the method into testable families.
- [Crypto backtest evidence](crypto-backtest-evidence.md): what our tests showed per setup and situation.
