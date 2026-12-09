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
