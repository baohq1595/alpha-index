# Log

Append-only. Each entry starts with `## [YYYY-MM-DD] <ingest|query|lint|build> | <title>`;
`grep "^## \[" log.md | tail -5` lists the latest.

## [2026-12-09] ingest | Lance Beggs, The YTC Price Action Trader (2010)

- Wiki created from the full book (624 PDF pages), read by seven agents in slices: ch1-2 (p.1-59), ch3 first half
  (p.60-118), ch3 second half (p.119-213), ch4 setups (p.214-255), ch4 execution (p.256-324), ch5-6 (p.325-477),
  ch7-18 (p.478-624). One page per concept, setup and process, each tied to a rule sketch for signal builders.
- Schema, registry and page format: `CLAUDE.md`. Source page: `wiki/source-ytc-price-action-trader.md`.

## [2026-12-09] ingest | alpha-index family-gate evaluation (Dec 2026)

- Our backtests of candle patterns, the five setups by situation, routing, limit entries, crowding and positioning
  on Binance USDT-M perps, cited as `fg §N`. Collected in `wiki/crypto-backtest-evidence.md`; each page's Crypto
  notes cite the relevant section.
- Synthesis pages written from both sources: overview, signal-builder-guide, codability-map, crypto-adaptation.

## [2026-12-09] lint | First pass after the ingest

- `tools/build.py --check`: 44 pages, 0 errors, 0 warnings (no broken links, no orphans, every page in the registry).
- Quotes: every direct book quote is under 15 words; page references on every book page (17-65 per page).
- Glossary built from the terms each page defines (127 terms).
- **Pages worth adding** (concepts several pages lean on but none owns), most useful first:
  1. `price-acceptance-and-rejection`: one definition and code proxy shared by trend changes, BOF, BPB and zone breaks.
  2. `swing-leg-features`: one spec for leg speed, projection, depth and acceleration with lookahead rules
     (strength-and-weakness, setup-pb, setup-tst, setup-bpb all need it).
  3. `fill-models-and-intrabar-order`: stop and limit fills, trade-through vs touch, gap-through stops, stop-vs-target
     order inside a bar (repeated on four pages).
  4. `crypto-positioning-signals`: funding, open interest, long/short ratios, liquidations as measured "who is
     trapped" data (fg §14-15).
  5. `regime-labeller`: steady / weakening / range states plus "strength into level"; our setup test lacked the
     weakening state.
  6. `premise-state-machine`: the premise object and the bar-by-bar NORMAL / ALERT / REBUILD loop, as an exit reason.
  7. `bof-bpb-fork`: the scratch-and-reverse decision after a break.
  8. `scratch-and-re-entry`: prove-it-or-scratch, point-of-failure stops, re-entry, the two-loss limit.
  9. `backtest-hygiene`: pre-registration, trial counting, placebo, period splits, scoring missed fills.
  10. `news-sessions-and-holidays`: the book's release, open and holiday rules and their crypto stand-ins.
  11. `family-lifecycle-and-promotion-gate`, `sample-size-and-noise`, `correlation-and-heat`,
      `congestion-and-trading-ranges`, `counter-trend-trading`, `second-chance-entries`.
- Known differences to keep visible: our live analysis engine uses swing length 3 (5 on 1d), not the book's 2
  (swing-points); our setup test's trend label has no anchor rule, so a complex pullback reads as "range"
  (trend-definition); our range TST split T1/T2 where the book sets T1 = T2 (targets).

## [2026-12-09] build | First HTML site

- `tools/build.py` wrote `index.md` and `site/` (one page per wiki page, index, log, search over titles, summaries,
  tags and text).

## [2026-12-09] experiment | E024 registered: No trend shorts in a washed-out market

- Rule: trend@1.1.0, but no new SHORT when fewer than 5% of perp_core members close above their EMA 200 (breadth200 < 0.05)
- Family `trend@1.2.0`, stage research, trials 1.
- Page: `wiki/exp-024-washed-out-shorts.md`. Commit it before running anything.

## [2026-12-09] experiment | Edge-research workflow and rulebook seeded

- New: experiment pages (`wiki/exp-NNN-*.md`), the generated `wiki/rulebook.md` with a trial ledger,
  `tools/edge.py` (new, record, verdict, status, attribute), `tools/edgecheck.py` (research check against a placebo)
  and the `edge-research` skill at the repo root.
- Seeded E001-E007 from the families' backtest run folders (numbers read by `edge.py record --run`) and E008-E023
  from the family-gate report (retro-registered, numbers copied from fg §1, §5, §11-14).
- Verdicts: 1 works (heat cap), 6 promising, 5 inconclusive, 11 fails, 1 pending (E024).
- `edgecheck.py` reproduces fg §14.4's retail stream (1,769 trades, +0.076 R, t 3.9 against 1,777, +0.071, t 3.7).
- Registered E024 (no trend shorts in a washed-out market) from `edge.py attribute` on trend@1.1.0: shorts with
  breadth200 below 0.033 lost −0.266 R a trade (n 91, t −3.8, negative in both halves).

## [2026-12-09] experiment | E024 results recorded

- Source: `data/evaluation/edge-research/E024.json`.
- net R 0.21086523413043076, halves 0.2238580300489547 / 0.19859617485458317, gate —, edge vs placebo 0.1063864337934892.

## [2026-12-09] experiment | E024 verdict: promising

- Dropping trend shorts in a washed-out market (breadth200 < 0.05) removed 192 losing trades (−0.137 / −0.370 R) and lifted trend@1.1.0 from +0.166 to +0.211 R in both halves; found on the same data, so promising, not proven.
- Update the Crypto notes / evidence of: `crypto-backtest-evidence`, `trapped-traders`, `strength-and-weakness`, then rebuild.

## [2026-12-09] experiment | E024 results recorded

- Source: `data/evaluation/edge-research/E024.json`.
- net R 0.21086523413043076, halves 0.2238580300489547 / 0.19859617485458317, gate —, edge vs placebo 0.1063864337934892.

## [2026-12-09] experiment | E025 registered: Trapped crowd after an open-interest build that fails

- Rule: Long when a 3-day short build (close below the close 3 days earlier, open interest up >= 5%) is reclaimed by a daily close above that starting close within 3 days; short on the mirror (long build lost); 3 ATR(20) stop, exit at the 7th daily close
- Family `oi_trap`, stage research, trials 22.
- Page: `wiki/exp-025-oi-build-trap.md`. Commit it before running anything.
