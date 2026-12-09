# Trade hypothesis and early exits (thesis@1.0.0), 9 Dec 2026

You asked for every trade to carry a hypothesis: what it bets on, what "going well" looks like, and which candle proves it wrong, so the desk can tell you when to leave before the stop. This replaces the fade check (fade@1.0.0) I built earlier the same day. I first researched how people do this (`docs/research/early-exit-2026-12/report.md`), then built it, then replayed it over the desk's own history before deciding which parts are allowed to alert.

## What I built

Every open trade now has a hypothesis, computed by `packages/guardian/src/thesis.ts`:

- **Setup and timeframe.** A trade from a signal family takes its family's template. A ticket trade takes the setup you pick on the ticket. There are four setups: event run (1h), breakout, pullback and level rejection (all 4h). If you don't pick one, a 1h idea counts as an event run.
- **Because.** What the trade bets on: your words from the ticket's new "Why" field, the chat model's thesis, or the template's sentence.
- **Working test.** The best price reaches +1R (+0.5R for retail_ls and oi_spike) within a number of bars. For an event run that's 24 hourly bars.
- **Six checks.** Each is its own rule with its own record:

| Check | Fires when | Kind |
|---|---|---|
| origin_lost | a close beyond the base the trade started from (the low of the last few bars before entry, for a long) | hard: the idea is wrong |
| not_working | the working test has not passed by the deadline | time budget |
| swing_broken | a close beyond the last swing the trade made in its favour | soft |
| gave_back | gave back 60% of a +1R gain, or a +0.5R gain back under the entry | soft (hard for event runs) |
| trend_turned | the next timeframe up closed on the wrong side of a 20-EMA that slopes against the trade | soft (hard for event runs) |
| radar_late | a long on a coin the radar now calls late or avoid | soft |

- **One function for live and history.** It replays the trade bar by bar on its own timeframe and uses only bars that had closed at each step. The live guardian and the history replay call the same function.
- **Status:** On plan → Working → At risk (tighten, with a suggested stop at the last swing) → Hypothesis broken (close).
- **Nothing closes a trade by itself.** It alerts you on Telegram and on the web inbox. A hard check sends a "Hypothesis broken: consider closing" alert; a soft one sends "At risk", once per check per trade.
- **The web Trade tab:**
  - Each trade shows its hypothesis: the status chip, the because line, the working test, what fired, the rules still standing, and the checks that are recorded only.
  - The tab label counts trades to close, and the browser tab title shows it too.

I removed the fade points table. A summed score hides which part carries the information, and every point weight is another untested choice. The checks above are the fade check's parts, split apart and tested one by one.

## How I tested it

The question for each check: when it fires, is it better to leave at the next hourly open than to hold to the real exit (the stop, trail or time exit)?

- **Trades:**
  - The latest backtests of six families, 2021–2026: trend@1.1.0, dow, htf_candle, confluence, pattern_4h and retail_ls.
  - An event-run proxy for your radar trades, which have no backtest:
    - The trigger is every hourly "pop" on all 711 perps since 2021: quote volume at least 5× its 7-day hourly mean, up at least 4% in the hour, and closing above the prior 24h high. That gives 17,271 pops.
    - The trade is a long at the next open, with a stop 3 × ATR below, held to the stop or 72 hours.
- **ΔR:** R from leaving at the next 1h open after the check first fires, minus R from the real exit.
  - The entry is the same and both exits are market orders, so fees and slippage cancel. I credit the funding you would not have paid.
  - Positive ΔR means leaving early was better.
- **Confidence interval:** a 95% interval from a block bootstrap over calendar weeks, because firings cluster on market-wide moves.
- **Random control:** each firing is paired with a random other trade of the same family that was still open at the same hour offset, exited there. If a check can't beat that, its "gain" just means shorter holding paid, not that the check knows anything.
- **Periods:** 2021–23 and 2024–26 separately. Funding's sign flipped around 2024, and altcoin liquidity changed after Oct 2025.
- **Promotion rule:** a check alerts only if ΔR's lower bound is above 0, it beats at least 95% of random exits, and it is positive in 2024–26.
- **Trial count:** I ran 35 tests (7 sets × 5 checks), so one marginal pass is expected by chance.

Script: `apps/server/scripts/thesis-shadow.ts`. Tables: `tables/checks.csv`, `tables/fixed_exit.csv` and `tables/budget_curve.csv`. Per-firing rows: `data/evaluation/thesis-2026-12/`.

## What came out

**Signal families: no check earned an alert.** Across 30 family × check tests, none passed the promotion rule. These are the best five by mean ΔR:

| Family · check | Fired | Mean ΔR | 95% CI | Beats random | 2024–26 |
|---|---|---|---|---|---|
| confluence · gave_back | 584 | +0.15R | +0.01 to +0.30 | 90% | +0.25R |
| confluence · origin_lost | 366 | +0.11R | −0.02 to +0.23 | 75% | +0.18R |
| confluence · trend_turned | 738 | +0.10R | −0.04 to +0.23 | 77% | +0.07R |
| htf_candle · origin_lost | 864 | +0.08R | −0.10 to +0.24 | 89% | −0.04R |
| htf_candle · trend_turned | 965 | +0.08R | −0.10 to +0.24 | 78% | +0.10R |

- Confluence's gave_back is the closest, but it doesn't beat random exits at 95%.
- Confluence loses money held to its plan (−0.05R a trade), so almost any exit helps it. That's not information.
- On pattern_4h, its wick base (origin_lost) cost R, with the interval below zero (−0.04R, −0.08 to −0.002). That's why the level-rejection setup only records it.
- This matches the earlier family-gate finding that exits are not the lever. Leaving trend@1.1.0 at any fixed hour costs 0.05–0.18R per trade, because its edge is the few long runs.

**Event runs (the radar-trade proxy): leave early.**
- Held to the stop or 72 hours, the 17,271 pops lost 0.06R each.
- Leaving at hour 1, 2 or 4 does about +0.08R better, with the interval above zero.
- For trades not yet working, the R still to come is negative at every bar.

| Check | Fired | Mean ΔR | 95% CI | Beats random | 2021–23 / 2024–26 |
|---|---|---|---|---|---|
| gave_back | 10,827 | +0.11R | +0.02 to +0.19 | 90% | +0.06R / +0.12R |
| trend_turned | 5,008 | +0.07R | +0.01 to +0.14 | 77% | +0.01R / +0.09R |
| swing_broken | 11,244 | +0.04R | −0.04 to +0.11 | 40% | −0.03R / +0.06R |
| not_working | 3,837 | +0.03R | −0.03 to +0.09 | 74% | +0.03R / +0.03R |
| origin_lost | 380 | −0.01R | −0.08 to +0.06 | 30% | +0.09R / −0.04R |

- gave_back and trend_turned beat holding in both periods, with intervals above zero. Neither beats random exits at 95%.
- So the honest reading is that attention runs fade, holding them is what costs you, and these two checks mark sensible moments to leave. They are not signals that know something extra.
- origin_lost is neutral on average. I kept it alerting because it is the hypothesis' own definition of "wrong", and on average it costs nothing.

## What is live (the modes)

- **Family trades:** every check is in shadow. They're shown on the trade under "Recorded only" but never set the status or alert. The plan of record stays the family's stop, trail and time exit, and the guardian's structure-break alerts are unchanged.
- **Event-run tickets (your radar trades):**
  - Close alerts: origin_lost, gave_back and trend_turned.
  - Warnings: not_working (+1R not reached in 24h) and radar_late.
  - swing_broken is recorded only.
- **Breakout and pullback tickets:** origin_lost and radar_late alert; the rest is recorded. There's no direct history for these; the nearest families (trend, htf_candle, dow) were mixed to neutral.
- **Level-rejection tickets:** recorded only, except radar_late, because the wick base cost R on pattern_4h.

## What this says about your trades

On your closed paper trades from 7–9 Dec:

- **VANA:** the hypothesis would have said "broken: was +0.8R, closed back under the entry" at 01:00 on 9 Dec. You closed it at 07:10 for −0.22R.
- **MARSCOIN:** stayed "on plan". Its swing break at 01:00 was recorded only.
- **The retail_ls longs and the BCH trend short:** showed their checks as recorded only, as the replay says they should.

## Limits and what's next

- **The event proxy is not your radar.** There's no market-cap band and no funding cost. The stop and the 72h hold are mine, not yours. The radar only has data since 7 Dec. When there are a few weeks of radar trades, I'll rerun the replay on those.
- **Nothing acts.** No check earned "act" (closing the trade automatically), so I did not add a per-bar exit hook to the backtest runner. If a check ever passes, that hook comes first.
- **The bigger lever for radar trades is selection, not exits.** The research's open question: can you tell at entry which pops continue, for example by turnover plus funding or an OI build? That's for the radar replay once two weeks of data exist. It's already in the backlog.
- **Fixed before the replay, never tuned:** the templates' bar counts and bases, and the swing definition (2 bars each side). Tuning them now would be more untracked trials.
