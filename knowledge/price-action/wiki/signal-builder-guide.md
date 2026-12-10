---
title: Signal builder guide
type: guide
summary: How to turn this price-action knowledge into a signal family that can pass the desk's gate. What to build, what not to build, a build checklist, red flags, and ranked candidate ideas.
chapter: 2-7
pages: p.21-488
tags:
- signals
- guide
- checklist
- overfitting
- crypto
codability: n/a
evidence: Built on fg §1, §5-6, §11-15
sources:
- ytc
- fg
updated: '2026-12-10'
---

# Signal builder guide

**Code the layers the book ranks highest (structure, trend, strength into a level, crowd positioning), not the one
it ranks lowest (the candle). Pre-register every number. Price costs before you look at results.**

## The lesson in five lines

1. The book's edge is finding traders who are wrong and entering where their exits begin
   ([trapped traders](trapped-traders.md)). Candles are only the last step that times the entry.
2. Coded as "a candle at a level", price action measured about zero on 4h/1d alts (fg §11).
3. Coded as the book's five setups by situation, it lost or was flat on daily alts (fg §12.3).
4. What made money was context: no new longs in crowded markets, a cap on correlated open trades, and measured
   crowd positioning (fg §1, §5, §15).
5. So the useful transfer is the book's *reasoning* about crowds and context, measured with data crypto has and FX
   futures did not.

## The layers, and what to build from each

| Layer (book's order) | Book page | What our data said | Build this |
|---|---|---|---|
| 1. Higher-TF S/R structure | [support and resistance zones](support-and-resistance-zones.md) | Unranked levels add nothing; 1w levels slightly better for longs (fg §11.3) | A ranked zone feature (few levels, ranked by departure speed), as an input, not a signal |
| 2. Trend from swings | [trend definition](trend-definition.md) | Trend side moves results more than any candle (fg §11.3) | Swing-based trend state with confirmation lag; use it to gate sides |
| 3. Strength and weakness | [strength and weakness](strength-and-weakness.md) | Not tested directly | Relative features: slope, projection, depth vs the previous swing; test as filters on an existing family |
| 4. Expected path, setup type | [six principles](six-principles-of-future-direction.md), [setup environment map](setup-environment-map.md) | Situation routing by single-coin swings did not help (fg §12.4) | Route by *market* context (breadth, open risk) instead |
| 5. Setup location | [setup locations](setup-locations.md) | bof in ranges and bpb with trend: small, positive, unproven (fg §12.3) | Only as one pre-registered family, see candidate B |
| 6. Candle sentiment | [candle classification](candle-classification.md) | ~0 information (fg §11.3-11.4) | Do not build a candle family |
| 7. Lower-TF trigger | [lower-timeframe triggers](lower-timeframe-triggers.md) | 1h costs 0.21 R a trade (fg §12.1) | Use 1h only to time fills of a 1d signal |

## Build checklist

Before the first run:
- [ ] **Write the hypothesis as the book would:** who is trapped or wrong, where their exits sit, why price must go
      your way. If you cannot name the losers, it is not this method.
- [ ] **Pick the timeframe by cost.** Cost per trade in R = round-trip cost ÷ stop distance. Keep it under about a
      third of the gross edge you expect. On our venue that means 1d, or 4h with wide stops (fg §12.1).
- [ ] **Fix every number before looking at results**, from the book or from a separate dataset. List which are the
      book's and which are **our choice** ([codability map](codability-map.md)). Each is a DSR trial.
- [ ] **No lookahead:** swings usable only after their confirming bars; daily features only after the close;
      positioning samples by their arrival time, not their timestamp.

Design:
- [ ] **Location and weakness together.** A setup needs both a structural location and weakness shown there
      ([setup locations](setup-locations.md)).
- [ ] **Entry type matches the edge.** Fading trapped traders: stop order at the Last Wholesale Price, or a limit
      at a stall. Breakouts: market or stop entry; resting limits fill on the failures (fg §13)
      ([entry methods](entry-methods.md)).
- [ ] **Structure stops and targets.** Stop beyond the structure plus an ATR buffer; T1 the next swing; skip when
      reward to T1 is under risk ([stop placement](stop-placement.md), [targets](targets.md)). No fixed 2R/3R.
- [ ] **Management the book would recognise:** two parts, breakeven after T1, a time stop for no progress
      ([trade management](trade-management.md)). Do not expect exits to rescue a weak entry (fg §1).
- [ ] **Portfolio rules:** risk per trade, heat cap on correlated alts, crowded-long gate
      ([money management](money-management.md)).

Validation:
- [ ] Full costs on every exit, scratches included, plus funding ([crypto adaptation](crypto-adaptation.md)).
- [ ] Results split into two periods (2021-23, 2024-26); a cell that only works in one does not count (fg §12.3).
- [ ] Placebo: random entries with the same exits; the gross edge over the placebo is the real signal.
- [ ] Count trials honestly, including every variant you looked at.

## Red flags that a "price action" signal is not this method

- A candle shape anywhere, with no structural location required.
- Trend from a moving-average cross instead of swings (the book uses the MA as a visual aid only).
- Fixed R-multiple targets instead of structure targets.
- Entries after confirmation, past the point where the trapped traders already exited ("retail" entries).
- No skip rule when reward to the first target is under 1 R.
- Hold to stop or target with no time stop or breakeven logic.
- Fading strength into a level instead of weakness (the author's own losing example 7, see
  [trade examples](trade-examples.md)).

## Candidate ideas, ranked

**A. Measure the trapped crowd instead of inferring it.** The book infers trapped traders from bars; crypto
publishes positioning. The retail long/short ratio contrarian stream made +0.045 R a trade, t 2.1, just short of
the gate (fg §15). Next steps: combine with location (a positioning extreme *at* a ranked daily zone), or with
funding extremes. One trial each.
  Done for open interest (E025-E028): fading a 3-day OI build after a close beyond the build's extreme made +0.058 R
  in both halves, +0.042 R with portfolio limits ([E027](exp-027-oi-trap-no-washed-shorts.md), promising, in-sample;
  [crypto backtest evidence](crypto-backtest-evidence.md) §7). Next for it: the OI history in market.db and a family,
  then forward evidence. Judge by context: shorts and volatility contraction carry it.
  Done for funding (E029-E032): funding plus price proof had no price edge, but with the book's trend filter and no
  washed-out shorts it made +0.042 R in both halves, +0.056 R and Sharpe 1.04 with portfolio limits, mostly from longs
  that fade negative-funding crowds and collect their carry ([E031](exp-031-funding-crowd-no-washed-shorts.md),
  promising, in-sample; [crypto backtest evidence](crypto-backtest-evidence.md) §8).
  Done for the retail ratio itself (E033-E034): waiting for a close beyond the prior 3 days' extreme, both sides, made
  +0.077 R in both halves and beat retail_ls's own entries; +0.105 R and Sharpe 1.57 with portfolio limits
  ([E033](exp-033-retail-crowd-break.md), promising, in-sample; [crypto backtest evidence](crypto-backtest-evidence.md)
  §9). The strongest candidate of the three. Built as retail_ls@1.1.0 (research) and run under the risk engine
  ([E035](exp-035-retail-ls-1-1-runner.md)): +0.081 R, Sharpe 1.13, CI above zero, against +0.029 R and Sharpe 0.37 for
  retail_ls@1.0.0 on the same setup; gate fails on DSR only. Paper is the owner's call.
  Done for aggressive taker volume (E036-E037): fails; it adds nothing over a plain 3-day break. Positioning measures
  (who holds the trade) work, volume measures (who traded urgently) do not.
  As a gate on trend ([E040](exp-040-trend-no-retail-crowd.md)): too few to judge. Retail is crowded with only 8% of trend's breakouts on the top-30
  coins; it is against 46% of them.

**B. One fair test of the book's top layers (`ytc_lite`).** From fg §11.6, all numbers fixed before any run:
structure on 1d, trade on 4h; 2-bar swings used 2 bars late; top 3-5 daily zones ranked by departure speed; swing
trend state; only TST and BOF; stop entry past the trigger bar; stop beyond the zone; T1 = next 4h swing, skip under
1 R; half off at T1, trail the rest; heat cap and crowded gate on. Cheaper first: measure the two setups' gross edge
at ranked zones over a placebo; if it is under 0.08 R gross on 4h, do not build it.

**C. Strength and weakness as filters on trend.** Projection and depth ratios versus the previous swing, as a
filter on the existing trend family's entries (for example, skip breakouts whose last extension projected less
than the one before). It reuses a family with an edge, so the test is cheap. One trial per filter.
  Done for the climax form ([E039](exp-039-trend-no-climax.md)): fails. Breakouts that close far beyond EMA 20 on
  heavy volume were trend's best trades (+0.242 R, both halves), so skipping them cost net R.
  Done for projection ([E041](exp-041-trend-no-falling-projection.md)): fails. Breakouts after a falling projection
  had less edge but still earned (+0.115 / +0.160 R), so skipping them cut net R. Candidate C is closed for trend:
  its 50-day breakout already selects strength, and filters that remove winners lose.

**D. Market-level situation switching.** The idea "different setups for different situations" was right, but the
switch must use information the strategies lack: breadth and open correlated risk worked; single-coin swing state did
not (fg §12.5).

**Lower timeframes (15m, 1h).** Tested at the owner's request ([E042](exp-042-liquidation-flush-1h.md),
[E043](exp-043-pdh-pdl-failed-break-1h.md), [crypto backtest evidence](crypto-backtest-evidence.md) §13): both 1h ideas
failed after 0.09-0.11 R of costs, and neither passed with limit orders. A 1h idea needs a gross edge over random entries
well above its cost in both halves (our rule of thumb: 0.15 R at a 2 ATR stop) before it is worth a family; none
found so far.

## Testing an idea on the bot

Use the `edge-research` skill (`.claude/skills/edge-research/SKILL.md` at the repo root). It finds where the bot loses
money (`tools/edge.py attribute`), pre-registers the rule as an experiment page, runs a cheap research check against
a placebo (`tools/edgecheck.py`), then a family backtest, and files the verdict into the [rulebook](rulebook.md) and
back into the pages the idea came from. Check the rulebook first: a rule already tested is not a new idea.

## Where this plugs into alpha-index

- Families live in `packages/signals/src/families/`; each is a frozen definition with an exit template and a version.
- Indicators and price-action features come from the analysis worker libraries (TA-Lib, smartmoneyconcepts); do not
  compute them in TypeScript (repo `CLAUDE.md`). Swings, structure breaks and sweeps already come from
  smartmoneyconcepts with a `finalAt` time.
- Backtest with `pnpm backtest -- --family <id@version>`; the gate and placebo come with it.

## Related

- [Overview](overview.md): the method in one page.
- [Crypto backtest evidence](crypto-backtest-evidence.md): the numbers behind every claim here.
- [Rulebook](rulebook.md): every rule tested on the bot, by verdict.
- [Codability map](codability-map.md): what can be a rule at all.
- [Crypto adaptation](crypto-adaptation.md): the assumptions to re-derive.
- [Effective vs ineffective strategies](effective-vs-ineffective-strategies.md): the author's case against naive systems.
