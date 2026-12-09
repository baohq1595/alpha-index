---
name: edge-research
description: >-
  Run one loop of edge research on the alpha-index bot: read the price action wiki, find where the bot loses money,
  pick one idea, pre-register it as an experiment page, test it (research check, then family backtest), record the
  numbers and the verdict, and write what was learned back into the wiki. Use when asked to find a new trading
  edge, test a price-action idea, improve a signal family, grow the wiki, or under /loop.
---

# edge-research

One call = one experiment = one hypothesis. All state is in git-tracked files, so a loop can stop anywhere and the
next session picks up from `edge.py status`. Run from the repo root (`~/workspace/alpha-index`).

```bash
PY=/opt/miniconda3/envs/falcon/bin/python
E="$PY knowledge/price-action/tools/edge.py"
```

## What lives where

| Thing | Path |
|---|---|
| Wiki rules (page format, experiment pages, verdicts) | `knowledge/price-action/CLAUDE.md` |
| Background knowledge | `knowledge/price-action/wiki/` (start: `overview`, `signal-builder-guide`, `crypto-backtest-evidence`) |
| Every rule tested, by verdict, and the trial ledger | `knowledge/price-action/wiki/rulebook.md` (generated) |
| One page per experiment | `knowledge/price-action/wiki/exp-NNN-*.md` |
| Signal scripts for research checks | `docs/evaluation/edge-research/scripts/eNNN_*.py` (committed) |
| Their outputs | `data/evaluation/edge-research/` (git-ignored) |
| Families | `packages/signals/src/families/*.ts` |

## Ground rules

- **Read before building.** Every idea cites the wiki pages it came from (`--idea-from`). If the wiki says the idea
  was already tested (rulebook, `crypto-backtest-evidence`), do not test it again unless the change is real and
  named.
- **Principles check at every stage** (owner rule, 9 Dec 2026; list of pages in the repo `CLAUDE.md`). Step 3
  names the principle pages the hypothesis rests on and any it conflicts with; step 5 checks the family's stops,
  targets, entries and sizing against them (deviations marked **our choice**); step 6 says whether the result agrees
  with the principles, and step 7 files any contradiction into the page it contradicts.
- **Pre-register, then look.** Write and commit the experiment page (rule, every number, half split) before any
  result exists. A changed number after seeing results is a new experiment and a new trial.
- **Every trial counts.** Failed experiments stay in the rulebook. Its trial ledger is the N for the deflated Sharpe.
- **Context before candles.** On 4h/1d alts candles carried no information and the book's setups lost
  (`crypto-backtest-evidence`). Prefer ideas from the top of the book's stack: crowding, who is trapped, positioning,
  heat, ranked zones, the R:R skip rule.
- **Costs decide the timeframe.** Below 4h, costs eat 0.2-0.3 R a trade; a research check below 4h needs gross edge
  well above that.
- **Read-only on the live desk.** The paper desk writes `data/market.db`. Research checks open it read-only.
  Backtests run on a snapshot (step 5), never on the live file, and never stop the desk without the owner's OK.
- **Money.** No LLM calls that cost money without the owner's OK. No live trading changes: a new family version goes
  to paper only through the owner.
- **Indicators** come from the analysis worker's stored frames (`ta_frames`), never computed in TypeScript. A
  research script may compute in Python, but a family that needs a new indicator needs a worker change first.

## Loop

1. **Orient.** `$E status`: experiments, verdicts, trial ledger, open ideas from the last wiki lint. Read
   `wiki/rulebook.md`, `wiki/signal-builder-guide.md` (the ranked candidates) and the `Next` section of the latest
   experiments.

2. **Find the loss.** Plan from where money is lost, not from the next idea on a list:
   - `$E attribute data/backtests/<latest run of each paper family>`: net R by side, year, exit reason and quintiles
     of every signal feature, with both halves. Losing buckets with the same sign in both halves are candidate
     filters.
   - Paper trades: `docs/PROGRESS.md` and the desk's ledger for live misses (late fills, skipped signals).
   - Wiki gaps: the open ideas in `log.md`'s latest lint, and `Pitfalls` sections that name an untested failure.

3. **Pick one hypothesis.** Rank candidates by expected gain per cost: size of the losing bucket, sign in both
   halves, a story for **who is trapped or forced** (see `trapped-traders`, `order-flow-and-urgency`), and how many
   new parameters it needs (each is a trial). Write it down as: who is wrong, why their exit moves price, which
   metric moves.

4. **Pre-register.**
   ```bash
   $E new --title "No trend shorts when the market is washed out" \
     --rule "trend@1.1.0, but no new SHORT when breadth200 < 0.05" \
     --hypothesis "When almost every coin is already below its EMA 200, late shorts are the trapped side" \
     --idea-from crypto-backtest-evidence,trapped-traders --family trend@1.2.0 --trials 1 --stage research
   ```
   Then fill in the page's `Pre-registered rule` (every number: book with page, or **our choice**), universe,
   timeframe, period and half split. Rebuild (`$PY knowledge/price-action/tools/build.py`) and commit the page alone:
   `git commit -m "Edge research: register E0NN <title>"`.

5. **Test**, cheapest first. Stop at the first stage that fails.
   - **Research check** (minutes, read-only). Write `docs/evaluation/edge-research/scripts/e0NN_<slug>.py` that
     builds the signals (instrument, bar_close_time, side) from `market.db` read-only (reuse
     `docs/evaluation/family-gate-2026-12/scripts/common.py` loaders) and calls
     `edgecheck.check(signals, tf, atr, Exit(...), out="data/evaluation/edge-research/E0NN.json")`.
     A **filter** on an existing family is checked by re-trading that family's stored signals
     (`backtest.db` table `signals`) with and without the filter. Then `$E record E0NN --check <json>`.
     It advances only if `advance` is true (n >= 100, net R > 0 and edge over placebo > 0 in both halves).
     Research reads a snapshot, never the desk's file: `sqlite3 "file:data/market.db?mode=ro" ".backup data/research/market.db"`,
     then run scripts with `ALPHA_MARKET_DB=data/research/market.db` (read by the fg `common.py` loaders and edgecheck).
   - **Context map** (owner rule, 9 Dec 2026: judge by market context, never by the overall average). Pre-register
     the context buckets in the page's frontmatter (`contexts:` list of `{name, col, values}` or `{name, col, cuts,
     labels}`), count every bucket as a trial, have the script write a features parquet (instrument,
     bar_close_time, side, one column per context), then `$E context E0NN --check <json> --features <parquet>`.
     A bucket counts only with n >= 50 and the same sign in both halves; the deliverable is "trade it only in X" or
     "it fails everywhere". Report the result with the portfolio limits (K 4 per side, 6 entries a day) next to the
     relaxed one: add a `capped` block to the check json and `record` prints both.
   - **Family backtest** (needs a family). Add the version in `packages/signals/src/families/` (new file, new
     version, `designTrials` = the trials from the rulebook's ledger for that line), register it, `pnpm check`. Then
     run it on a snapshot so the paper desk keeps its database:
     ```bash
     mkdir -p data/research && sqlite3 data/market.db ".backup data/research/market.db"
     pnpm backtest -- --family <id@ver> --from 2021-03-01 --data-dir ./data/research
     $E record E0NN --run data/research/backtests/<run> --stage backtest
     ```
   - **Paper** is the owner's call: propose it in the experiment's `Next` and in `docs/PROGRESS.md`.

6. **Judge.** `$E verdict E0NN works|promising|inconclusive|fails --why "one sentence"`, using the table in the wiki
   CLAUDE.md. Look at the numbers, not the story: a positive net R with a negative half is inconclusive.

7. **Teach the wiki.** This is what makes the next loop smarter:
   - Fill `What it teaches` and `Next` on the experiment page.
   - For every page in `idea_from`, and any concept page the result touches, add a line to its `Crypto notes` (or
     `Pitfalls`) with the result and a link to the experiment page; update its `evidence` field.
   - If the result changes a recommendation, update `signal-builder-guide` (candidates) and
     `crypto-backtest-evidence`.
   - A new concept the experiment needed (a feature, a failure mode) gets its own page and a registry row in
     CLAUDE.md.
   - `$PY knowledge/price-action/tools/build.py` (writes index, rulebook, site; must show 0 errors), then commit:
     `git commit -m "Edge research: E0NN <verdict>"`. Stage only your own files.

8. **Report** in two or three lines: the hypothesis, the verdict with net R per half, what changed in the wiki, and
   the next experiment.

## Stop and escalate

Stop and tell the owner when: a result says `works` (promotion to paper is theirs); the same idea fails three times
in a row in different forms; a test needs a data download, a worker change, a desk restart or paid LLM calls; or the
trial ledger for a family line passes 30 (the DSR bar is then out of reach without forward evidence).
