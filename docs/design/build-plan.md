
# Build plan
## Work packages
Each work package (WP) is one pull request, or a short stack of them, that leaves `main` green. They are listed in build order; "Depends on" names the WPs that must be merged first. Feature IDs (F1–F11) refer to the product brief.
### R0 Foundations
| WP | Work | Depends on | Done when | | WP-01 | Repo scaffold: pnpm workspace, TS strict, ESLint with import-boundary rules, Vitest, CI | — | CI green; a test import from `llm` to `broker` fails lint | | WP-02 | `core`: Zod config, `Clock`, prefixed ULIDs, Decimal helpers, pino logger with redaction, every port interface in core/ports | 01 | Invalid env stops startup; secrets never appear in logs (test) | | WP-03 | `db`: migration runner, `0001_init` for market and trading DBs, repositories | 02 | Migrations apply on empty files; newer-DB guard refuses to start | | WP-04 | VenueData port implemented by the Binance adapter (REST, per-venue rate limiter) | 03 | 10-minute soak stays under 70% weight; simulated 429 pauses data calls only | | WP-05 | Market and user-data streams, reconnect, freshness flags | 04 | Network cut of 30 s raises then clears `stale` flags; reconnect triggers a hook | | WP-06 | `tools/backfill`: klines 1h/4h/1d since 2021, funding, listings, point-in-time universe | 04 | < 0.1% missing bars on `perp_core`; delisted symbols present | | WP-07 | `snapshot()` and renderer v1 (plan, triage, brief), level IDs, hash | 05, 06 | Same inputs give the same hash; golden render files match | | WP-08 | Venue-neutral TradeBroker, paper execution on any VenueData, cost model, `fee_schedule` seed | 07 | Paper VWAP equals a hand book-walk on fixtures; oversize orders rejected | | WP-09 | Notifier port and Telegram adapter: `/status`, alert queue, owner and group permissions (F9) | 02 | Non-owner write commands ignored; pacing test passes | | WP-10 | Web skeleton: `/api/health`, candles, chart with levels, `/stream` | 07 | Chart renders levels from the snapshot; SSE reconnects | | WP-38 | Port contract suites in tools/contract-tests (VenueData, VenueExecution, LlmProvider, ContextSource, ChartRenderer, Notifier); lint rules that ban SDK imports and venue or provider names outside adapters/ | 01, 02 | A test adapter that leaks an SDK import or a venue name fails CI; the Binance and paper adapters pass their suites | ### R1 Paper desk
| WP | Work | Depends on | Done when | | WP-11 | Signal family framework, family versions, lookahead CI check (F5) | 07 | A deliberately leaky test family fails CI | | WP-47 | `apps/analysis-worker` scaffold: Python 3.12 and `uv.lock` with pinned TA-Lib 0.8.3 (`ta-lib-python` 0.8.3.post1), `smartmoneyconcepts`, `marketprofile`; the JSON-lines protocol; `tools/ta-fixtures` records fixtures from recorded Binance bars and cross-checks indicators with `pandas-ta-classic` (F13) | 38 | The worker installs from wheels with no build step on the target host and answers a window request; fixtures are committed with the library versions in each file; the cross-check passes after warm-up | | WP-48 | `Analysis``E``ngine` port and the `analysis-talib-py` adapter: spawn, JSON lines, restart, 5 s timeout, `STALE` fail-safe; indicators and `CDL*` patterns via TA-Lib on the last 1,000 closed bars; `ta_frames`, `analysis_versions`; the same requests for backfill (F13) | 07, 38, 47, S16 | Fixtures match; the same window gives the same `frame_hash`; killing the worker restarts it and blocks new entries while it is down; `versions()` is stored in `analysis_versions` | | WP-49 | Structure in the worker: `smartmoneyconcepts` on the same window; append-only `structure_events`, `finalAt` = the first close at which an event was reported; levels builder: swing clusters, previous day/week high and low, session open, prior-session POC/VAH/VAL from `market``profile` (F13) | 48, S15 | No-future test passes: a leaky adapter given bars after t fails CI; replaying 2 years bar by bar gives the same events and `finalAt` as the live path | | WP-50 | Snapshot, render and chart on the engine: `MtfRow`, `levels`, `structure` block, `render_v=4`; `ExitTemplate` resolves ATR and levels from it; chart overlays with the same IDs; cost model re-run (F13) | 48, 49 | Render golden files updated; `plan`-view token count measured and recorded; the chart shows the same L and E IDs as the render | | WP-12 | `trend@1.0.0` and the backtest runner on the paper broker with a simulated clock | 08, 11, 48 | Backtest of `perp_core` 2021–now runs in < 10 min with costs | | WP-13 | Port HTF, Dow, 4h pattern, OI spike and confluence as families (one PR each), reading only engine features | 11, 49 | Each emits signals on fixtures; each has `n_trials` recorded; none computes its own indicator | | WP-14 | Risk engine: check order, multipliers, trading states, `risk_config` (F2) | 07 | Property tests hold; every rejection has a code | | WP-15 | Event-risk rules, listings and delisting fetcher, unlock import (F4) | 06, 14 | Listing-age, delisting and unlock blocks appear on cards | | WP-16 | Plan builder, plan cards, paper auto-execution, Telegram paper approvals (F6) | 12, 14, 50 | A signal becomes a paper trade end to end; card TTL and drift refusal tested | | WP-17 | Guardian rules, events, cooldowns, alerts (F7), including level-break and sweep events from `structure_events` | 16, 49 | Each event kind fires on a fixture; protective actions never wait on the LLM | | WP-18 | Ledger: cost decomposition, stats, bootstrap, placebo, beta alpha, DSR, gate and kill jobs, Ledger screen, `/scorecard` (F1) | 16 | 20 trades hand-checked; DSR matches the paper's worked example | | WP-19 | Python sidecar recomputes family stats from the DB | 18 | Matches within rounding | | WP-20 | Journal: MAE/MFE, plan adherence, delay cost, `/pnl` | 18 | Delay cost computed from `approvals.latency_ms` | | WP-39 | ContextSource registry, context_blocks, and the first sources (fear-greed; coinalyze optional) | 07, 38 | Swapping a source in CONTEXT_SOURCES changes no snapshot field or render golden file except its src tag | | WP-40 | ChartRenderer canvas adapter: candles, levels and the plan layer to PNG for Telegram | 07, 38 | Golden PNGs match within a pixel tolerance; a card in Telegram shows its chart | ### R2 Copilot
| WP | Work | Depends on | Done when | | WP-21 | `llm` package with the Gemini adapter (default), model map of provider:model entries, `llm_prices`, call log, budgets and caps (F10) | 03 | Cap blocks a call and returns the template; costs match a hand calculation | | WP-22 | Schema validation, number checker, templates | 21 | Planted wrong number is caught; `finish_reason=length` treated as failure | | WP-23 | Quarantined news reader, `news_items`, `get_news_digest` | 21 | An injected instruction in a news fixture never reaches a tool-enabled prompt | | WP-24 | Guardian LLM annotations: batched, event-gated, memo | 17, 22 | One call per tick for all fired setups; memo hit on unchanged input | | WP-25 | Chat copilot with 6 tools, notes compaction, web chat dock (F8) | 22, 23 | No tool can place or cancel orders; plan-card numbers come from the engine | | WP-26 | Audits: bull, bear, judge; `/audit` | 22 | Bull and bear calls share no history; judge on a different model | | WP-27 | LLM briefs at 07:05 and 19:05 ICT | 22 | Falls back to the template at cap or failure | | WP-28 | `tools/replay-eval`: replay set, seeds, gates, report | 24–27 | Baseline report stored; gates computed | | WP-41 | OpenAI-compatible LLM adapter driven by provider profiles: Fireworks first, then Z.ai, DeepSeek and Qwen (profiles filled from docs; S14 confirms them live) (cache hint, usage mapping, JSON mode, thinking switch) | 21, 28 | The replay eval runs on Gemini and on each profile by changing only the model map; adding a profile is a config change with no code; all reports are stored | ### R3 Live perps
| WP | Work | Depends on | Done when | | WP-29 | `binance-usdm VenueExecution`: account setup, GTX entry, algo stop, targets, stop move, close (F3) | 14, 16 | All flows pass on testnet | | WP-30 | Reconciler, user-data handling, restart recovery | 29 | `kill -9` during each trade state recovers to a protected position | | WP-31 | `/panic`, `/halt`, `/resume`, emergency exit paths | 29 | Panic flattens testnet positions in < 5 s | | WP-32 | Nightly testnet contract suite in CI | 29–31 | Every order type and error path in the Integrations tab is covered | | WP-33 | Live-mode guard: `LIVE_CONFIRM`, separate DB, API key check | 29 | Startup refuses live if the key can withdraw (`GET /sapi/v1/account/apiRestrictions`) | ### R4 Spot and Alpha watch
| WP | Work | Depends on | Done when | | WP-34 | `binance-spot VenueExecution` with OTOCO and the WebSocket user-data subscription | 30 | Spot flows pass on testnet; base-asset fee remainder handled | | WP-35 | Alpha watch: Alpha data adapter, graduations, alerts (F11) | 15 | Alerts on a recorded graduation fixture | | WP-36 | Chart vision for uploads, with level reconciliation | 22 | Prices read off a chart are checked against levels; mismatches flagged | | WP-37 | GMGN and DexScreener holder and liquidity checks | 35 | Holder warning appears in the Alpha snapshot | | WP-51 | Candle patterns on the chart and in the render: TA-Lib `CDL*` names from the frame, with a per-version allow-list (F13) | 48 | Pattern names match the fixtures; no family's `evaluate` reads them unless that family version lists them | ### R5 Second venue: Hyperliquid (optional)
R5 can start after the R3 exit, alongside R4. Its rule: no file outside `adapters/venue-hyperliquid`, config and seed rows changes, apart from fixes to shared code that a contract test proves were bugs.
| WP | Work | Depends on | Done when | | WP-42 | Hyperliquid `VenueData`: `metaAndAssetCtxs`, candles, book, funding, streams with ping; instruments with asset index and rounding rules | 38 | VenueData contract suite green on recorded fixtures; 30 days of our own candles stored | | WP-43 | Hyperliquid `VenueExecution`: agent-wallet signing, nonce counter, cloid mapping, `Alo` entries, protective `Ioc` exits, `positionTpsl` stops, `modify`, user streams | 42, 29 | Every flow in the Hyperliquid perp sequence passes on testnet | | WP-44 | Reconciler and rate budget for Hyperliquid: WebSocket-first state, 60 s REST reconcile, address-budget alert | 43 | `kill -9` recovery in each trade state on testnet; the address budget never drops below 20% in a 7-day soak | | WP-45 | Paper trading on Hyperliquid data; ledger per venue; heat across venues by canonical asset | 42 | Paper fills use Hyperliquid fees and hourly funding; a BTC position on each venue counts twice toward heat | | WP-46 | Live guard for Hyperliquid: `EXECUTION_VENUES`, agent key check, worst-case stop gap in the risk engine | 43, 44 | Startup refuses live with the master key; stop risk includes the 10% trigger tolerance | ## Definition of done and release checklists
### Every work package
- 
Typecheck, lint (including import boundaries) and tests pass in CI.
- 
New logic has unit tests. Anything that touches money, size or stops also has property tests.
- 
Schema changes ship as a numbered migration, and the migration test passes on a copy of the previous schema.
- 
New config keys are in the Zod schema and `.env.example`, with a safe default or a hard failure.
- 
New external calls go through the rate limiter, have a timeout, and log `{venue, endpoint, status, latency_ms}`.
- 
New LLM calls go through `llm.call()`: they have a task name, a model from the model map, a schema, a cap and a template fallback.
- 
Every decision, rejection and error a user could ask "why" about writes a row with a reason code.
- 
The design doc is updated in the same PR if the WP changed an interface, table or endpoint.
### R0 exit: Foundations
- 
Backfill complete for `perp_core`. Gap report < 0.1%. Delisted symbols present.
- 
Streams ran for 72 hours with no unrecovered gap. Every reconnect was logged.
- 
Snapshot golden files are committed and checked in CI.
- 
Paper fills match a hand book-walk on 10 fixtures.
- 
`/status` answers in Telegram. The web chart shows levels.
### R1 exit: Paper desk
- 
`trend@1.0.0` backtest report is stored: net R, CI, placebo percentile, DSR and the 2× cost run.
- 
Paper desk ran for 4 weeks with no manual DB edits.
- 
At least 100 paper trades for trend, or a written decision to extend the paper window.
- 
Ledger numbers match the Python sidecar.
- 
Every risk rejection code fired at least once in tests. Daily and weekly stops tested end to end.
- 
Guardian alerts reach Telegram with cooldowns working.
- 
`analysis@1.0.0` is frozen: fixtures, cross-check, no-future and worker-contract tests are green, and every family version names the analysis version it uses.
### R2 exit: Copilot
- 
Replay eval passes every gate in Testing strategy.
- 
LLM spend over 14 days is ≤ $20 per month projected. No cap breach caused a missing alert.
- 
Prompt-injection fixtures in news never reach a tool-enabled prompt.
- 
Every number in 200 sampled LLM outputs traces back to a snapshot field or level ID.
### R3 exit: first real money
Go-live needs every box ticked and the owner's sign-off written to `audit``_log`.
- 
Testnet contract suite green for 7 nights in a row.
- 
`kill -9` recovery tested in each trade state. Each ended with a protected or flat position.
- 
`/panic` flattened testnet positions in < 5 s, three times.
- 
API key: trade only, no withdrawals, IP allow-list on. Startup check passes.
- 
Live DB is separate. `LIVE_CONFIRM` is set. Starting capital is set in `risk_config`.
- 
Trend family is promoted by the gate, not by hand. It starts at `live_half`.
- 
Daily stop, weekly stop and the drawdown ladder were tested on testnet with real orders.
- 
Runbook covers: restart, stuck order, stale stream, exchange outage, key rotation, `/panic`.
### R4 exit: Spot and Alpha watch
- 
Spot OTOCO flows pass on testnet, including the base-asset fee remainder.
- 
Alpha watch sends alerts only. No Alpha order path exists in code.
- 
Chart vision flags every price that does not match a level within tolerance.
### R5 exit: Hyperliquid
- 
Hyperliquid contract suite green for 7 nights in a row on testnet.
- 
Spike S12 answered: agent wallet cannot withdraw; `positionTpsl` stop closes the whole position after partial fills; margin behaviour of triggers known.
- 
A family passed the promotion gate on Hyperliquid paper trades before any live order there.
- 
The R5 diff touches only the adapter, config and seed rows (or contract-proven fixes).
- 
Ledger shows each family per venue; heat and loss limits count both venues.
## Open technical questions and spikes
Each spike is time-boxed. It ends with a short note in `docs/spikes/` and, if needed, an update to this design. A spike blocks only the WPs listed next to it.
| # | Question | Time box | Blocks | How to answer | | S1 | Which USDT-M testnet or demo base URL supports the Algo Order API today? | 0.5 day | WP-29 | Place, query and cancel one conditional order on each candidate host | | S2 | Exact endpoints to query and cancel algo orders, and how algo updates arrive on the user-data stream | 1 day | WP-29, WP-30 | Read the current changelog; capture real responses and events into fixtures | | S3 | Does CCXT 4.x send futures stops to `/fapi/v1/algoOrder`? | 0.5 day | WP-29 | Run its stop-order path against testnet with request logging. If not, use the official connector for stops (the current default) | | S4 | Binance Alpha data: stable paths for token list, klines and graduation events | 1 day | WP-35 | Record responses for a week; plan for breakage because these paths are not documented | | S5 | Listing and delisting announcements: official feed or HTML parsing? | 0.5 day | WP-15 | Compare announcement timing to the first kline for 20 past listings | | S6 | Token unlock data: which provider, what it costs, how far ahead it shows | 0.5 day | WP-15 | Check 2–3 providers against 10 known unlocks. Manual CSV import is the fallback | | S7 | Fireworks: do our prompts hit the cache? (Cached tokens are reported in usage.prompt_tokens_details.cached_tokens.) | 0.5 day | WP-21 | Send the same prefix twice and compare the usage fields and bills | | S8 | Gemini caching: do guardian and brief prompts reach the 4,096-token implicit-cache minimum, and does an explicit cache on a 3.x model pay off for briefs? | 0.5 day | WP-27 | Measure on real brief prompts; keep implicit caching if the saving is < 20% | | S9 | Time sync: how far does the host clock drift, and what `recvWindow` do we need? | 0.5 day | WP-04 | Log the offset against `/fapi/v1/time` for 24 hours | | S10 | Hosting: home machine or a small VPS near Binance (Tokyo)? | 0.5 day | WP-33 | Measure order round-trip latency and stream gaps from both for 48 hours | | S11 | Hyperliquid client: CCXT 4.5.x or @nktkas/hyperliquid for signing, triggers and streams? | 1 day | WP-42, WP-43 | Run the perp sequence on testnet with each; pick the one that exposes cloid, grouping and modify without workarounds | | S12 | Hyperliquid gaps in the docs: can an agent wallet withdraw; does a positionTpsl stop cover partial fills and adds; do triggers reserve margin; do userFills and userEvents repeat a fill? | 1 day | WP-43, WP-46 | Test each on testnet and record the responses as fixtures | | S13 | Gemini tool calls: do thought signatures round-trip through providerState across a 6-turn chat, and does the replay eval pass with gemini-3.5-flash-lite? | 0.5 day | WP-25 | Scripted chat with all 6 tools; compare against the replay baseline | | S14 | Confirm the Z.ai, DeepSeek and Qwen profiles live. The docs part was done on 4 Dec 2026 (research_notes/Venue and provider adapters/zai_deepseek_qwen_facts.md). Still open: Qwen json_schema in Singapore, DeepSeek price columns, Z.ai reasoning-token billing, rate limits and the data-use policy of all three | 0.25 day | WP-41 (those profiles only) | Send one JSON call, one tool call and one repeated-prefix call per provider and record the usage objects as fixtures | | S15 | How stable are `smartmoneyconcepts` events on a causal window? Which swings, breaks and gaps survive from one bar to the next, how late each is reported, and which `swing_length` fits each timeframe? | 1 day | WP-49 | Run the worker bar by bar on 2 years of BTC and ETH 1h bars; count events that appear and then vanish. If a kind is too unstable, leave it out of analysis@1.0.0 | | S16 | Can one worker keep up when every timeframe closes at once for 100 instruments (the daily close also closes 15m, 1h and 4h)? | 0.5 day | WP-48 | Time 400 window requests on the target host. Over 60 s: run 2 workers or cache the indicator part; never drop features silently | | S17 | Closed on 4 Dec 2026: no native Node build is needed, because TA-Lib runs in the Python worker. Node 24 stays as the server runtime (D1) | 0.5 day | — | Nothing left | ### Decisions the owner must make
These are not technical spikes. They need an answer before the release shown.
- 
Starting capital for R3. It sets the absolute size of 0.5% risk, and with it whether minimum order sizes fit the stop distances. Needed before WP-33.
- 
Paper window length if trend has < 100 trades after 4 weeks. Extend paper, or go live at `live_half` with a smaller risk cap. Needed at the R1 exit.
- 
Group chat write access. Can anyone besides the owner approve trades? The default is no. Needed before WP-16.
