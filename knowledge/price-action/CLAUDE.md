# Price action wiki: schema

This folder is an LLM-maintained wiki (Karpathy's "LLM Wiki" pattern) on price action trading. Its job is to help
people and agents design **better trading signals** for the alpha-index desk. Read this file before you add, change
or answer from any page. It is also the AGENTS.md for this folder.

## Layers

| Layer | Path | Who writes it |
|---|---|---|
| Raw sources | `raw/` | People drop sources here. Read only: never edit a source. Book files are git-ignored (copyright); `raw/README.md` lists what each source is and how to rebuild its text. |
| Wiki | `wiki/*.md` | The LLM. People read it. |
| Index and log | `index.md`, `log.md` | The LLM, on every ingest, filed query and lint. |
| Schema | `CLAUDE.md` (this file) | People and the LLM together. |
| HTML site | `site/` (built, git-ignored) | `tools/build.py`. Never edit by hand. |

## Sources ingested

| Id | Source | Page |
|---|---|---|
| `ytc` | Lance Beggs, *The YTC Price Action Trader* (2010), 6 volumes, 624 PDF pages | [source-ytc-price-action-trader](wiki/source-ytc-price-action-trader.md) |
| `fg` | alpha-index family-gate evaluation, Dec 2026 (`docs/evaluation/family-gate-2026-12/`): our crypto backtests of candle patterns and the book's setups | [source-alpha-index-family-gate-2026-12](wiki/source-alpha-index-family-gate-2026-12.md) |

## Page format

File name = slug: lowercase words joined by `-`, `.md`. Every page starts with YAML frontmatter:

```yaml
---
title: Breakout failure (BOF)
type: setup            # source | concept | setup | process | guide | synthesis | glossary
summary: One sentence that says what the page teaches.   # shown in the index and on hover
chapter: "4"            # book chapter(s), "" when not from the book
pages: "p.229-232, p.250-262"   # PDF page numbers of the book (not the book's own page numbers)
tags: [setup, reversal, range]
codability: proxy       # codable | proxy | judgement | n/a  (how far a rule can reproduce it)
evidence: "Tested on daily alts: +0.02 R in ranges, both periods, t<1 (fg §12.3)"   # or "untested"
sources: [ytc, fg]
updated: 2026-12-09
---
```

Body sections, in this order. Drop a section only when it has nothing to say:

1. `# Title`, then one line in bold: the idea in one sentence.
2. `## What the book says`: the author's idea in plain words, with page references like `(p.229)`.
3. `## Why it works`: the order-flow reason (who is trapped, who must act). Skip for non-market pages.
4. `## As a rule (for signal builders)`: how to turn it into code: inputs, definitions, thresholds, lookahead
   traps. Mark every number that the book does not give as **our choice** (a free parameter, an overfitting risk).
5. `## Crypto notes`: what changes on 4h/1d crypto perps (24/7, fees, funding, correlation) and what our backtests
   showed, citing `fg` with the report section, for example `(fg §12.3)`.
6. `## Pitfalls`: the mistakes the book warns about, and the ones our data showed.
7. `## Related`: links to other pages, one line each saying why.

## Writing rules

- **Paraphrase. Never copy the book.** At most one direct quote per page, under 15 words, in quotation marks with
  its page. No reproduced checklists, tables or figure text: restate them in your own structure and words.
- Plain words, short sentences, bullets over long paragraphs. Define a term the first time a page uses it, or link
  the page that defines it.
- Every claim from the book carries a PDF page reference. Every number from our data carries an `fg §` reference.
- Separate what the author says from what we infer. Our inferences go under "As a rule" or "Crypto notes" and say so.
- Links: relative markdown links to the slug, `[breakout failure](setup-bof.md)`. Link only to slugs in the registry
  below. A concept with no page yet: plain text, and add it to the lint list in `log.md`.
- Keep one idea per page. A page over about 250 lines should be split.

## Page registry

Every page that exists or is planned. Add a row before creating a page.

| Slug | Type | Covers |
|---|---|---|
| overview | synthesis | The whole method on one page: the order of importance, from structure to trigger |
| signal-builder-guide | guide | How to turn the book into signals that can work on crypto; what failed and why; checklist |
| codability-map | synthesis | Every element of the method: codable, proxy, or judgement; with the rule sketch page |
| crypto-adaptation | guide | Moving the method from 3-min FX futures to 4h/1d crypto perps: timeframes, costs, 24/7, funding, correlation |
| crypto-backtest-evidence | synthesis | Our measured results: candle patterns, the five setups by situation, routing, limit entries |
| glossary | glossary | Every term and abbreviation with a one-line meaning and its page |
| source-ytc-price-action-trader | source | The book: identity, structure, thesis, what each volume covers |
| source-alpha-index-family-gate-2026-12 | source | Our evaluation: what was tested, data, method, where the numbers live |
| order-flow-and-urgency | concept | What price is, how price moves: urgency and order-flow imbalance, not "more buyers" |
| trapped-traders | concept | The edge: find traders who are wrong and enter where their exits start |
| wholesale-vs-retail-entries | concept | Entering early at the wholesale price vs late confirmed (retail) entries |
| effective-vs-ineffective-strategies | concept | Why indicator and pattern systems fail; what an effective strategy needs; the mechanical caveat |
| support-and-resistance-zones | concept | S/R as zones from higher-TF swings; best levels; polarity flip; age |
| multiple-timeframe-analysis | concept | Higher, trading and lower timeframe roles; ratios; alternative sets |
| swing-points | concept | The swing high/low definition, confirmation lag, pruning |
| market-structure | concept | The S/R framework; price moves between levels; structure principles |
| trend-definition | concept | Up, down and sideways trends from swings; when a trend ends; acceptance |
| strength-and-weakness | concept | Momentum, projection, depth, climax, failure to continue: all relative |
| six-principles-of-future-direction | concept | The six principles for the expected path, and what follows when S/R holds |
| candle-classification | concept | The nine candle types (close position x close comparison) and how to read them in context |
| initial-market-analysis | process | The pre-session analysis process: structure, trend, strength, future path, setup areas |
| ongoing-market-analysis | process | Bar-by-bar reading: sentiment, context, does it support the premise |
| expectancy | concept | The expectancy formula, win rate vs win/loss size ratio, why both levers matter |
| setup-locations | concept | The two building blocks (fading weakness, fading trapped traders) and why setups sit where they do |
| setup-tst | setup | Test of S/R expected to hold |
| setup-bof | setup | Breakout failure |
| setup-bpb | setup | Breakout pullback |
| setup-pb | setup | Simple pullback in a trend |
| setup-cpb | setup | Complex pullback |
| setup-environment-map | synthesis | Which setup suits which expected environment; counter-trend rules |
| stop-placement | concept | Where the initial stop goes and why; buffer; worst case only |
| targets | concept | T1 and T2 from structure; ranges; why fixed R targets are rejected |
| entry-methods | concept | Entry zone, Last Wholesale Price (LWP), Last R:R Price (LRP), simplified vs active entry, stall, bracketing, no market orders |
| lower-timeframe-triggers | concept | The lower-TF entry patterns: reversal candles, spike and ledge, micro double top, spring/upthrust, micro 3-swing, 123, test of breakout point |
| trade-management | process | Two-part position, scale-out, breakeven, early exits, scratches, time stop, tightening, re-entry, news, session opens |
| trading-process | process | The full process from analysis to exit as one loop |
| trade-examples | synthesis | Lessons from the ten worked trade examples |
| other-markets-and-timeframes | concept | Adapting to forex, index futures, stocks; swing size vs costs; timeframe sets |
| money-management | concept | Risk per trade and per part, session and business stops, scaling size, correlated positions |
| contingency-management | concept | What can go wrong (platform, data, connectivity, stops) and the prepared responses |
| goals-and-targets | concept | What win rate and win/loss ratio to aim for; stats to keep; consistency targets |
| trading-psychology | concept | Survival, process focus, peak-performance mindset, physical condition |
| trading-plan-and-procedures | process | Platform setup, trading plan, procedures manual, journals and logs |
| trader-development | process | The journey, deliberate practice, trade-record-review-improve, market replay, development stages |

## Workflows

**Ingest a source.** Put it in `raw/` (or note in `raw/README.md` where it lives). Read it in order. Discuss the key
points with the owner. Write its `source-*` page. Update or create every concept page it touches (one source can
touch 10-15 pages); where it contradicts a page, keep both claims, cite both, and say which is newer. Update
`index.md`. Append to `log.md`. Rebuild the site.

**Answer a query.** Read `index.md` first, then the pages it points to; go to `raw/` only for what pages lack.
Answer with page links. If the answer is reusable (a comparison, a rule design, a test result), file it as a new
page, add it to the registry and the index, and log it.

**Lint.** Check and fix: broken links, pages missing from the index or registry, orphan pages (no inbound links),
claims without page or `fg §` references, contradictions between pages, stale evidence (a newer `fg` section
supersedes an older number), terms used without a definition. `python tools/build.py --check` does the mechanical
part. Log the pass.

**Log entries** start with `## [YYYY-MM-DD] <ingest|query|lint|build> | <title>` so
`grep "^## \[" log.md | tail -5` lists the latest.

**Build.** `/opt/miniconda3/envs/falcon/bin/python knowledge/price-action/tools/build.py` writes `site/` (one HTML
page per wiki page, the index, the log, a search box over titles, summaries and tags). Needs `markdown` and `pyyaml`.
