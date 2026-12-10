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

## [2026-12-09] experiment | E025 results recorded

- Source: `data/evaluation/edge-research/E025.json`.
- net R 0.004281846790291046, halves 0.0022521970217457793 / 0.00615083826581163, gate —, edge vs placebo 0.017178850582139277.

## [2026-12-09] experiment | E025 context map

- 21 buckets tested (each a trial); table `data/evaluation/edge-research/E025.context.csv`.
- Wins in both halves: breadth200=middle (+0.036 / +0.007, n 1067), coin ATR percentile (180 d)=low (+0.018 / +0.007, n 884), volatility regime (BB width percentile)=contraction (+0.029 / +0.030, n 821), trapped side pays the most funding=yes (+0.011 / +0.021, n 460), retail long/short z vs trade side=with_trapped (+0.030 / +0.021, n 329), size band (30 d quote volume rank)=top10 (+0.047 / +0.024, n 678), listing age=over_1y (+0.003 / +0.008, n 1377).
- Loses in both halves: breadth200=washed_out (-0.063 / -0.293, n 115), coin ATR percentile (180 d)=high (-0.022 / -0.005, n 526), volatility regime (BB width percentile)=expansion (-0.031 / -0.035, n 588), trapped side pays the most funding=no (-0.002 / -0.007, n 977), retail long/short z vs trade side=with_us (-0.045 / -0.021, n 203), size band (30 d quote volume rank)=rest (-0.052 / -0.007, n 773), listing age=under_1y (-0.007 / -0.036, n 79).

## [2026-12-09] experiment | E026 registered: OI-build trap, level at the build's extreme

- Rule: E025, but the trap springs only on a daily close beyond the build's extreme (long: above the highest high of the 3 build bars; short: below their lowest low) within 3 days
- Family `oi_trap`, stage research, trials 5.
- Page: `wiki/exp-026-oi-trap-build-extreme.md`. Commit it before running anything.

## [2026-12-09] experiment | E026 results recorded

- Source: `data/evaluation/edge-research/E026.json`.
- net R 0.047348584823015884, halves 0.07018349026637685 / 0.025536831965711812, gate —, edge vs placebo 0.06079999440601647.

## [2026-12-09] experiment | E026 context map

- 4 buckets tested (each a trial); table `data/evaluation/edge-research/E026.context.csv`.
- Wins in both halves: side=short (+0.041 / +0.057, n 549), volatility regime (BB width percentile)=contraction (+0.102 / +0.061, n 572).
- Loses in both halves: none.

## [2026-12-09] experiment | E027 registered: OI-build trap, no shorts in a washed-out market

- Rule: E026, but no new SHORT when fewer than 5% of perp_core members close above their EMA 200 (breadth200 < 0.05, E024's rule)
- Family `oi_trap`, stage research, trials 1.
- Page: `wiki/exp-027-oi-trap-no-washed-shorts.md`. Commit it before running anything.

## [2026-12-09] experiment | E027 results recorded

- Source: `data/evaluation/edge-research/E027.json`.
- net R 0.057949960413522204, halves 0.08372171558851445 / 0.03412324336494448, gate —, edge vs placebo 0.06289766177015882.

## [2026-12-09] experiment | E028 registered: OI-build trap, no longs on young coins

- Rule: E027, but no new LONG on a coin listed on Binance USD-M perps less than 730 days before the signal
- Family `oi_trap`, stage research, trials 1.
- Page: `wiki/exp-028-oi-trap-no-young-longs.md`. Commit it before running anything.

## [2026-12-09] experiment | E028 results recorded

- Source: `data/evaluation/edge-research/E028.json`.
- net R 0.07202309696096396, halves 0.10289470224591912 / 0.04490799231908963, gate —, edge vs placebo 0.08209823509988191.

## [2026-12-09] experiment | E025 verdict: inconclusive

- Fading a failed 3-day OI build at the build's starting close earns about zero: +0.004 R (t 0.29), halves +0.002 / +0.006, and with portfolio limits the halves flip (-0.002 / +0.009); it loses in volatility expansion, thin coins and washed-out markets.
- Update the Crypto notes / evidence of: `trapped-traders`, `order-flow-and-urgency`, `six-principles-of-future-direction`, `strength-and-weakness`, `crypto-adaptation`, `crypto-backtest-evidence`, then rebuild.

## [2026-12-09] experiment | E026 verdict: promising

- Moving the trap level to the build's extreme (every new position under water) lifted the signal to +0.047 R (t 1.68), halves +0.070 / +0.026, +0.031 R with portfolio limits; shorts and volatility contraction win in both halves; found on the same data.
- Update the Crypto notes / evidence of: `trapped-traders`, `strength-and-weakness`, `exp-025-oi-build-trap`, then rebuild.

## [2026-12-09] experiment | E027 verdict: promising

- Dropping shorts when breadth200 < 0.05 removed 52 trades that lost -0.111 / -0.254 R and lifted the trap to +0.058 R (t 1.98), halves +0.084 / +0.034, +0.042 R and DSR 0.31 with portfolio limits; E024's washed-out rule holds on a second signal, in-sample.
- Update the Crypto notes / evidence of: `trapped-traders`, `exp-024-washed-out-shorts`, `exp-026-oi-trap-build-extreme`, then rebuild.

## [2026-12-09] experiment | E028 verdict: inconclusive

- No longs on coins listed under 730 days failed its pre-registered test: the dropped longs traded alone made +0.006 / -0.065 R, so the kept set's rise to +0.072 R came from freed slots, not removed losers; not adopted.
- Update the Crypto notes / evidence of: `trapped-traders`, `crypto-adaptation`, `exp-027-oi-trap-no-washed-shorts`, then rebuild.

## [2026-12-09] lint | E025-E028 OI-build trap filed into the wiki

- Verdicts: E025 inconclusive, E026 promising, E027 promising (best version), E028 inconclusive (not adopted).
- Crypto notes and evidence updated: trapped-traders, order-flow-and-urgency, six-principles-of-future-direction,
  strength-and-weakness, crypto-adaptation, market-structure; crypto-backtest-evidence §7; signal-builder-guide
  candidate A; E024 Next (replicated on a second signal).
- New tooling: `edge.py context` (pre-registered context map, n >= 50, same sign in both halves) and `edge.py attribute`
  on research checks; research reads the snapshot via ALPHA_MARKET_DB.
- `build.py --check`: 73 pages, 0 errors, 0 warnings.

## [2026-12-09] experiment | E029 registered: Funding crowd caught by a 3-day break

- Rule: Short when a coin's 3-day funding was in the market's top decile (and positive) at the previous close and it closes below the lowest low of the prior 3 days; long on the mirror (bottom decile, negative funding, close above the prior 3 days' highest high); 3 ATR(20) stop, exit at the 7th daily close
- Family `funding_trap`, stage research, trials 21.
- Page: `wiki/exp-029-funding-crowd-break.md`. Commit it before running anything.

## [2026-12-09] experiment | E029 results recorded

- Source: `data/evaluation/edge-research/E029.json`.
- net R 0.020154998721873527, halves 0.02493361666276054 / 0.017689354001575595, gate —, edge vs placebo 0.00044939173845624444.

## [2026-12-09] experiment | E029 context map

- 19 buckets tested (each a trial); table `data/evaluation/edge-research/E029.context.csv`.
- Wins in both halves: side=long (+0.112 / +0.047, n 1023), breadth200=middle (+0.049 / +0.019, n 2072), coin ATR percentile (180 d)=low (+0.023 / +0.019, n 1650), volatility regime (BB width percentile)=contraction (+0.022 / +0.015, n 1282), daily swing trend vs trade side=with (+0.053 / +0.070, n 847), daily swing trend vs trade side=range (+0.043 / +0.004, n 1491), retail long/short z vs trade side=with_trapped (+0.376 / +0.058, n 105), size band (30 d quote volume rank)=top10 (+0.068 / +0.096, n 267), size band (30 d quote volume rank)=rest (+0.019 / +0.011, n 2563), listing age=under_1y (+0.040 / +0.045, n 861), listing age=over_1y (+0.019 / +0.005, n 1986).
- Loses in both halves: breadth200=washed_out (-0.032 / -0.129, n 235), daily swing trend vs trade side=against (-0.064 / -0.035, n 507).

## [2026-12-09] experiment | E030 registered: Funding crowd break, not against the daily trend

- Rule: E029, but skip signals that run against the daily swing trend (short in a swing uptrend, long in a swing downtrend)
- Family `funding_trap`, stage research, trials 1.
- Page: `wiki/exp-030-funding-crowd-with-trend.md`. Commit it before running anything.

## [2026-12-09] experiment | E030 results recorded

- Source: `data/evaluation/edge-research/E030.json`.
- net R 0.03436254292643476, halves 0.047429260366416204 / 0.027772723081703372, gate —, edge vs placebo 0.015293414077691261.

## [2026-12-09] experiment | E031 registered: Funding crowd break, no washed-out shorts

- Rule: E030, but no new SHORT when breadth200 < 0.05 (E024's rule)
- Family `funding_trap`, stage research, trials 1.
- Page: `wiki/exp-031-funding-crowd-no-washed-shorts.md`. Commit it before running anything.

## [2026-12-09] experiment | E031 results recorded

- Source: `data/evaluation/edge-research/E031.json`.
- net R 0.04166518188072243, halves 0.06524687818786014 / 0.031137638886464522, gate —, edge vs placebo 0.022786888633414243.

## [2026-12-09] experiment | E032 registered: Funding crowd break, longs must pay a premium

- Rule: E031, but a crowded-long (short) signal also needs 3-day funding above the exchange default (f3d > 9 x 0.01% = 0.0009)
- Family `funding_trap`, stage research, trials 1.
- Page: `wiki/exp-032-funding-crowd-premium.md`. Commit it before running anything.

## [2026-12-09] experiment | E032 results recorded

- Source: `data/evaluation/edge-research/E032.json`.
- net R 0.06466782313522507, halves 0.1117219547336872 / 0.04286224995544992, gate —, edge vs placebo 0.03783551086120183.

## [2026-12-09] experiment | E029 verdict: fails

- The funding crowd caught by a 3-day break has no price edge: gross +0.008 R against +0.008 for random entries and below a plain 3-day break; its +0.020 R net is funding collected, and against-trend and washed-out signals lose in both halves.
- Update the Crypto notes / evidence of: `trapped-traders`, `order-flow-and-urgency`, `strength-and-weakness`, `crypto-adaptation`, `crypto-backtest-evidence`, `exp-020-funding-fade`, `exp-027-oi-trap-no-washed-shorts`, then rebuild.

## [2026-12-09] experiment | E030 verdict: promising

- Skipping traps against the daily swing trend (book p.223) dropped 520 signals that lost -0.047 / -0.034 R and lifted the signal to +0.034 R (t 2.37), halves +0.047 / +0.028, +0.053 R with portfolio limits; in-sample.
- Update the Crypto notes / evidence of: `trapped-traders`, `setup-bof`, `exp-029-funding-crowd-break`, then rebuild.

## [2026-12-09] experiment | E031 verdict: promising

- No shorts when breadth200 < 0.05 dropped 219 signals that lost -0.083 R in both halves (third signal where E024's rule holds) and lifted the trap to +0.042 R (t 2.72), halves +0.065 / +0.031; +0.056 R, Sharpe 1.04, DSR 0.75 at N 23 with portfolio limits; in-sample.
- Update the Crypto notes / evidence of: `trapped-traders`, `exp-024-washed-out-shorts`, `exp-027-oi-trap-no-washed-shorts`, `exp-030-funding-crowd-with-trend`, then rebuild.

## [2026-12-09] experiment | E032 verdict: inconclusive

- Requiring crowded longs to pay above the default funding failed its drop test: the dropped shorts made -0.069 / +0.005 R; the kept set rose to +0.065 R (Sharpe 1.19 capped) by shedding flat trades, not losers; not adopted.
- Update the Crypto notes / evidence of: `trapped-traders`, `crypto-adaptation`, `exp-031-funding-crowd-no-washed-shorts`, then rebuild.

## [2026-12-09] lint | E029-E032 funding-crowd trap filed into the wiki

- Verdicts: E029 fails (no price edge; net is carry), E030 promising, E031 promising (best version), E032 inconclusive.
- Crypto notes / evidence updated: trapped-traders, order-flow-and-urgency, strength-and-weakness, crypto-adaptation,
  setup-bof; crypto-backtest-evidence §8; signal-builder-guide candidate A; E020 and E024 Next.

## [2026-12-09] experiment | E033 registered: Retail crowd caught by a 3-day break

- Rule: Long when a coin's all-account long/short z was <= -1 at the previous close and it closes above the highest high of the prior 3 days; short on the mirror (z >= +1, close below the prior 3 days' lowest low); 3 ATR(20) stop, exit at the 7th daily close
- Family `retail_ls`, stage research, trials 22.
- Page: `wiki/exp-033-retail-crowd-break.md`. Commit it before running anything.

## [2026-12-09] experiment | E033 results recorded

- Source: `data/evaluation/edge-research/E033.json`.
- net R 0.07730233852760673, halves 0.09785629147906767 / 0.060688109218796554, gate —, edge vs placebo 0.08003237124977382.

## [2026-12-09] experiment | E033 context map

- 20 buckets tested (each a trial); table `data/evaluation/edge-research/E033.context.csv`.
- Wins in both halves: side=long (+0.155 / +0.073, n 721), side=short (+0.044 / +0.047, n 713), breadth200=middle (+0.088 / +0.070, n 1000), breadth200=crowded (+0.231 / +0.059, n 309), coin ATR percentile (180 d)=low (+0.116 / +0.058, n 839), coin ATR percentile (180 d)=high (+0.075 / +0.070, n 562), volatility regime (BB width percentile)=contraction (+0.060 / +0.069, n 765), volatility regime (BB width percentile)=expansion (+0.146 / +0.055, n 635), daily swing trend vs trade side=with (+0.045 / +0.112, n 412), daily swing trend vs trade side=against (+0.125 / +0.034, n 241), daily swing trend vs trade side=range (+0.122 / +0.046, n 781), funding paid by the trapped side=yes (+0.101 / +0.049, n 340), funding paid by the trapped side=no (+0.097 / +0.063, n 1060), OI build over 3 days (>= +5%)=no_build (+0.112 / +0.016, n 920), OI build over 3 days (>= +5%)=build (+0.077 / +0.152, n 514), size band (30 d quote volume rank)=top10 (+0.092 / +0.055, n 504), size band (30 d quote volume rank)=rest (+0.101 / +0.064, n 930), listing age=over_1y (+0.079 / +0.069, n 1375).
- Loses in both halves: breadth200=washed_out (-0.022 / -0.260, n 125).

## [2026-12-09] experiment | E034 registered: Retail crowd break, no shorts in high volatility

- Rule: E033, but no short when the coin's worker atrPctile180 >= 50
- Family `retail_ls`, stage research, trials 1.
- Page: `wiki/exp-034-retail-crowd-quiet-shorts.md`. Commit it before running anything.

## [2026-12-09] experiment | E034 results recorded

- Source: `data/evaluation/edge-research/E034.json`.
- net R 0.09966410219792657, halves 0.12495629782460718 / 0.07824400166718729, gate —, edge vs placebo 0.10008354553177957.

## [2026-12-09] experiment | E033 verdict: promising

- Fading the retail crowd only after a close beyond the prior 3 days' extreme made +0.077 R (t 3.5), +0.098 / +0.061 in both halves, beat a plain 3-day break and the paper family's own entries (longs +0.155 / +0.073 vs +0.099 / +0.059); +0.105 R, Sharpe 1.57, DSR 0.95 at N 26 with portfolio limits; in-sample.
- Update the Crypto notes / evidence of: `trapped-traders`, `exp-003-retail-contrarian`, `exp-026-oi-trap-build-extreme`, `wholesale-vs-retail-entries`, `strength-and-weakness`, then rebuild.

## [2026-12-09] experiment | E034 verdict: inconclusive

- Dropping shorts on high-volatility coins failed its drop test: the dropped shorts made -0.024 / +0.000 R; the kept set rose per trade but the capped Sharpe did not (1.55 vs 1.57); not adopted.
- Update the Crypto notes / evidence of: `trapped-traders`, `order-flow-and-urgency`, `exp-025-oi-build-trap`, `exp-033-retail-crowd-break`, then rebuild.

## [2026-12-09] lint | E033-E034 retail-crowd trap filed into the wiki

- Verdicts: E033 promising (best measured trap so far; beat retail_ls's own entries), E034 inconclusive (loop stopped).
- Crypto notes / evidence updated: trapped-traders, order-flow-and-urgency, wholesale-vs-retail-entries,
  strength-and-weakness; crypto-backtest-evidence §9; signal-builder-guide candidate A; E003 Next.

## [2026-12-09] experiment | E035 registered: retail_ls@1.1.0 under the risk engine

- Rule: E033 as a family version (retail_ls@1.1.0): z of the day before <= -1 and a close above the prior 3 days' high -> long; z >= +1 and a close below their low -> short; 3 ATR(20) stop, exit after 7 days; runner backtest with the paper desk's risk config
- Family `retail_ls`, stage backtest, trials 0.
- Page: `wiki/exp-035-retail-ls-1-1-runner.md`. Commit it before running anything.

## [2026-12-09] experiment | E035 results recorded

- Source: `data/research/backtests/retail_ls_1.1.0_2022-03-01_2026-12-04_2026-12-09T091540`.
- net R 0.0808, halves 0.0888 / 0.0746, gate fail, edge vs placebo —.

## [2026-12-09] experiment | E035 verdict: promising

- Under the risk engine retail_ls@1.1.0 made +0.081 R a trade (CI +0.018 to +0.147), halves +0.098 / +0.068, Sharpe 1.13, and passed the pre-registered replacement test against retail_ls@1.0.0 on the same snapshot (+0.029 R, Sharpe 0.37); gate fails only on DSR (0.72, or 0.53 with the across-version variance, at N 27). The rule was found in-sample.
- Update the Crypto notes / evidence of: `exp-033-retail-crowd-break`, `exp-003-retail-contrarian`, `trapped-traders`, then rebuild.

## [2026-12-09] lint | E035 retail_ls@1.1.0 under the risk engine

- retail_ls@1.1.0 built (research status), runner backtest on the research snapshot with a copy of the paper risk config.
- Verdict: promising; replacement test against retail_ls@1.0.0 passed; gate fails on DSR only.
- Updated: E003 Next (1.0.0 re-run under today's risk engine: +0.029 R, Sharpe 0.37), E033 Next, trapped-traders,
  crypto-backtest-evidence §9, signal-builder-guide candidate A.

## [2026-12-09] experiment | E036 registered: Aggressive takers caught by a 3-day break

- Rule: Short when a coin's 3-day taker-buy share of volume was >= 1 SD above its 90-day norm at the previous close and it closes below the lowest low of those 3 days; long on the mirror (share >= 1 SD below, close above their highest high); 3 ATR(20) stop, exit at the 7th daily close
- Family `taker_trap`, stage research, trials 23.
- Page: `wiki/exp-036-taker-crowd-break.md`. Commit it before running anything.

## [2026-12-09] experiment | E036 results recorded

- Source: `data/evaluation/edge-research/E036.json`.
- net R 0.0064700656997674945, halves -0.015466743940221909 / 0.018054406859545916, gate —, edge vs placebo 0.016744706528792626.

## [2026-12-09] experiment | E036 context map

- 21 buckets tested (each a trial); table `data/evaluation/edge-research/E036.context.csv`.
- Wins in both halves: breadth200=middle (+0.036 / +0.017, n 2845), daily swing trend vs trade side=with (+0.038 / +0.028, n 1710), retail long/short z vs trade side=with_trapped (+0.099 / +0.265, n 106), retail long/short z vs trade side=neutral (+0.009 / +0.027, n 441), funding paid by the trapped side=no (+0.011 / +0.009, n 2888).
- Loses in both halves: breadth200=washed_out (-0.089 / -0.117, n 329), daily swing trend vs trade side=against (-0.060 / -0.009, n 587), retail long/short z vs trade side=with_us (-0.136 / -0.024, n 131), size band (30 d quote volume rank)=top10 (-0.037 / -0.022, n 330), listing age=under_1y (-0.038 / -0.017, n 569).

## [2026-12-09] experiment | E037 registered: Taker crowd break, no washed-out shorts

- Rule: E036, but no new SHORT when breadth200 < 0.05 (E024's rule)
- Family `taker_trap`, stage research, trials 1.
- Page: `wiki/exp-037-taker-crowd-no-washed-shorts.md`. Commit it before running anything.

## [2026-12-09] experiment | E037 results recorded

- Source: `data/evaluation/edge-research/E037.json`.
- net R 0.015409611545288466, halves -0.007231733744283009 / 0.026855255452616574, gate —, edge vs placebo 0.024589189338346158.

## [2026-12-09] experiment | E036 verdict: fails

- Aggressive taker volume with price proof adds nothing over a plain 3-day break: net -0.015 / +0.018 R, edge over random entries -0.000 / +0.026 against the plain break's +0.020 / +0.005; -0.019 R and Sharpe -0.38 with portfolio limits.
- Update the Crypto notes / evidence of: `order-flow-and-urgency`, `trapped-traders`, `strength-and-weakness`, `exp-033-retail-crowd-break`, `exp-029-funding-crowd-break`, then rebuild.

## [2026-12-09] experiment | E037 verdict: fails

- No shorts when breadth200 < 0.05 passed its drop test (the dropped shorts lost -0.109 / -0.135 R, t -6.4, a fourth replication of E024), but the kept set still lost in the first half (-0.007) and did no better than the plain 3-day break with the same filter; the taker measure adds nothing.
- Update the Crypto notes / evidence of: `trapped-traders`, `exp-024-washed-out-shorts`, `exp-036-taker-crowd-break`, then rebuild.

## [2026-12-09] lint | E036-E037 taker-crowd trap filed into the wiki

- Verdicts: E036 fails (no edge over a plain 3-day break), E037 fails (filter works, signal does not); line closed.
- Updated: order-flow-and-urgency, trapped-traders (crowd ranking; washed-out shorts on five entries), E024 Next,
  crypto-backtest-evidence §10, signal-builder-guide candidate A.

## [2026-12-09] experiment | E038 registered: trend@1.2.0 under the risk engine

- Rule: E024 as a family version (trend@1.2.0): trend@1.1.0 with no new short when breadth200 < 0.05; runner backtest with the paper desk's risk config
- Family `trend`, stage backtest, trials 0.
- Page: `wiki/exp-038-trend-1-2-runner.md`. Commit it before running anything.

## [2026-12-09] experiment | E038 results recorded

- Source: `data/research/backtests/trend_1.2.0_2021-03-01_2026-12-04_2026-12-09T135605`.
- net R 0.2257, halves 0.2528 / 0.2001, gate fail, edge vs placebo —.

## [2026-12-09] experiment | E038 verdict: promising

- Under the risk engine trend@1.2.0 made +0.226 R a trade (CI +0.074 to +0.380), halves +0.253 / +0.200, Sharpe 0.68, and passed the pre-registered replacement test against trend@1.1.0 on the same setup (+0.181 R, Sharpe 0.57); with retail_ls@1.1.0 the desk view goes from Sharpe 0.67 and 107 R to 0.90 and 140 R; gate fails on DSR (0.38 at N 21). The gate was found in-sample.
- Update the Crypto notes / evidence of: `exp-024-washed-out-shorts`, `exp-002-crowded-gate`, `trapped-traders`, then rebuild.

## [2026-12-09] lint | E038 trend@1.2.0 under the risk engine

- trend@1.2.0 built (research status), runner backtest on the research snapshot with a copy of the paper risk config.
- Verdict: promising; replacement test against trend@1.1.0 passed; desk view today vs proposed in crypto-backtest-evidence §11.
- Updated: E024 Next, E002 Next, trapped-traders.

## [2026-12-10] experiment | E039 registered: Trend without climax breakouts

- Rule: trend@1.2.0, but no new trade when the signal bar is a climax: close at least 2 ATR(14) beyond EMA 20 in the trade's direction (worker ema20DistAtr) and volume at least 2x its 20-day average (worker volXAvg)
- Family `trend`, stage research, trials 1.
- Page: `wiki/exp-039-trend-no-climax.md`. Commit it before running anything.

## [2026-12-10] experiment | E039 results recorded

- Source: `data/evaluation/edge-research/E039.json`.
- net R 0.16178135861337878, halves 0.1879155542807537 / 0.1377213054592876, gate —, edge vs placebo 0.07870952486140313.

## [2026-12-10] experiment | E039 verdict: fails

- Climax breakouts are trend's best trades, not traps: the dropped signals made +0.248 / +0.236 R (climax longs +0.44 R, n 177), so the filter lowered net R in both halves (kept +0.188 / +0.138 against base +0.224 / +0.199)
- Update the Crypto notes / evidence of: `strength-and-weakness`, `trapped-traders`, `signal-builder-guide`, then rebuild.

## [2026-12-10] lint | E039 climax filter on trend filed into the wiki

- Verdict: fails. Climax breakouts (close >= 2 ATR beyond EMA 20, volume >= 2x) were trend's best trades.
- Updated: strength-and-weakness (Crypto notes, Pitfalls, evidence), trapped-traders, signal-builder-guide candidate C.

## [2026-12-10] experiment | E040 registered: Trend without retail-crowded breakouts

- Rule: trend@1.2.0, but no new trade when retail is crowded on the trade's side: the all-account long/short z (90 d) at the previous close >= +1 for a long breakout, <= -1 for a short
- Family `trend`, stage research, trials 1.
- Page: `wiki/exp-040-trend-no-retail-crowd.md`. Commit it before running anything.

## [2026-12-10] experiment | E040 results recorded

- Source: `data/evaluation/edge-research/E040.json`.
- net R 0.20606985585612647, halves 0.2259922306712652 / 0.1867988938414827, gate —, edge vs placebo 0.1244132774232806.

## [2026-12-10] experiment | E040 verdict: inconclusive

- Too few to judge: retail was crowded on the trade's side for only 36 trend trades (under the pre-registered 50), which lost in the first half and won in the second (-0.539 / +0.112), and the kept set did not beat the base in the second half (+0.187 against +0.199)
- Update the Crypto notes / evidence of: `trapped-traders`, `exp-033-retail-crowd-break`, `exp-002-crowded-gate`, `signal-builder-guide`, then rebuild.

## [2026-12-10] lint | E040 retail-crowd gate on trend filed into the wiki

- Verdict: inconclusive, too few (36 crowded breakouts). Retail is against 46% of trend's breakouts, with 8%.
- Updated: trapped-traders, E033 Next, E002 Next, signal-builder-guide candidate A, crypto-backtest-evidence §12 (new).

## [2026-12-10] experiment | E041 registered: Trend without breakouts after a falling projection

- Rule: trend@1.2.0, but no new trade when the last completed extension in the trade's direction projected less than 0.8x the one before it (confirmed 2-bar swings): projection = (new extreme - previous extreme) / the extension's length
- Family `trend`, stage research, trials 1.
- Page: `wiki/exp-041-trend-no-falling-projection.md`. Commit it before running anything.

## [2026-12-10] experiment | E041 results recorded

- Source: `data/evaluation/edge-research/E041.json`.
- net R 0.18933328766276178, halves 0.20095753471028407 / 0.17797025965001523, gate —, edge vs placebo 0.126012722055303.

## [2026-12-10] experiment | E041 verdict: fails

- Breakouts after a falling projection were weaker but still profitable (+0.115 / +0.160 R, edge over random entries +0.038 against +0.126 for the rest), so skipping them cut net R in both halves (kept +0.201 / +0.178 against base +0.224 / +0.199) and with portfolio limits (+0.262 R, Sharpe 0.84, against +0.346 R, Sharpe 1.11)
- Update the Crypto notes / evidence of: `strength-and-weakness`, `trapped-traders`, `signal-builder-guide`, `swing-points`, then rebuild.

## [2026-12-10] lint | E041 projection filter on trend filed into the wiki

- Verdict: fails. Breakouts after a falling projection had less edge but still earned; skipping them cut net R.
- Candidate C closed for trend (E039, E041). Updated: strength-and-weakness, swing-points, trapped-traders,
  signal-builder-guide, crypto-backtest-evidence §12.

## [2026-12-10] experiment | E042 registered: Liquidation flush fade on 1h

- Rule: 1h, 28 top-30 coins: long at the next open when a 1h close is at least 2 ATR(14) below the previous close and the hour's open-interest change is at least 3 SD below its last 720 hours; short on the mirror (2 ATR up, OI down); 2 ATR stop, exit at the 24th close
- Family `intraday`, stage research, trials 6.
- Page: `wiki/exp-042-liquidation-flush-1h.md`. Commit it before running anything.

## [2026-12-10] experiment | E043 registered: Prior-day high or low failed break on 1h

- Rule: 1h, 28 top-30 coins: short at the next open when the day's first 1h bar to trade above the prior UTC day's high closes back below it; long on the mirror at the prior day's low; 2 ATR(14) stop, exit at the 24th close
- Family `intraday`, stage research, trials 6.
- Page: `wiki/exp-043-pdh-pdl-failed-break-1h.md`. Commit it before running anything.

## [2026-12-10] experiment | E042 results recorded

- Source: `data/evaluation/edge-research/E042.json`.
- net R -0.03799895175102676, halves 0.0383553882026076 / -0.12587847509388891, gate —, edge vs placebo 0.05446447075454097.

## [2026-12-10] experiment | E042 context map

- 5 buckets tested (each a trial); table `data/evaluation/edge-research/E042.context.csv`.
- Wins in both halves: none.
- Loses in both halves: none.

## [2026-12-10] experiment | E043 results recorded

- Source: `data/evaluation/edge-research/E043.json`.
- net R -0.1349469484748038, halves -0.1043084099270543 / -0.1585096120692624, gate —, edge vs placebo -0.03315889832190962.

## [2026-12-10] experiment | E043 context map

- 5 buckets tested (each a trial); table `data/evaluation/edge-research/E043.context.csv`.
- Wins in both halves: none.
- Loses in both halves: side=long (-0.136 / -0.159, n 9396), side=short (-0.072 / -0.158, n 8988), breadth200 (previous day)=washed_out (-0.170 / -0.142, n 1152), breadth200 (previous day)=middle (-0.098 / -0.179, n 12189), breadth200 (previous day)=crowded (-0.124 / -0.101, n 4031).

## [2026-12-10] experiment | E042 verdict: fails

- Forced-flow fades had an edge over random entries only in the first half (+0.143 R, then -0.041); after 0.09 R of costs net R was +0.038 / -0.126, the limit-order bound also lost in the second half (-0.044), and no side or breadth context held in both halves
- Update the Crypto notes / evidence of: `trapped-traders`, `strength-and-weakness`, `order-flow-and-urgency`, `other-markets-and-timeframes`, then rebuild.

## [2026-12-10] experiment | E043 verdict: fails

- Fading the first failed hourly break of the prior day's high or low lost everywhere: -0.135 R a trade (t -13.6), gross R below random entries, both sides and every breadth regime negative in both halves, and -0.042 R even with limit orders in and out
- Update the Crypto notes / evidence of: `setup-bof`, `trapped-traders`, `multiple-timeframe-analysis`, `lower-timeframe-triggers`, `other-markets-and-timeframes`, then rebuild.

## [2026-12-10] lint | E042-E043 intraday (1h) filed into the wiki

- Owner asked for 15m / 1h research. Cost table refreshed (`intraday_costs.json`); two 1h ideas tested, both fail.
- Updated: other-markets-and-timeframes, setup-bof, lower-timeframe-triggers, multiple-timeframe-analysis,
  order-flow-and-urgency, trapped-traders, strength-and-weakness, signal-builder-guide, crypto-backtest-evidence §13.
- Report: `docs/evaluation/intraday-2026-12/report.md`. 15m not tested: needs about 250 MB of public 15m klines.
