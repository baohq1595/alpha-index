
# Alpha Index — Technical Design
 · 
## Summary and key decisions
Alpha Index is one Node.js 24 TypeScript service with SQLite storage, a React web app and a Telegram bot, plus a small Python worker that runs TA-Lib and the price-action libraries. All trading decisions run through deterministic modules: market data, `snapshot()`, signal families, the risk engine and the broker. The LLM layer sits beside them as a read-only annotator. It can read snapshots and draft text, but it has no path to the broker. This document is the build reference for the product brief; feature IDs (F1–F13) and release IDs (R0–R5) match it.
| # | Decision | Why | Alternative rejected | | D1 | Single Node 24 process, modular monolith, SQLite (WAL), plus one supervised Python analysis worker that has no network or DB access | One owner, one account; fewer failure modes. The worker only computes, so SQLite keeps one writer | Microservices, Postgres, Redis | | D2 | One `snapshot(symbol, t)` feeds rules, risk engine and LLM | Both consumers see the same facts; one place for rounding and staleness | Separate feature code per consumer | | D3 | Paper and live share one `Broker` interface; separate DB files | Same code path tested in paper; no mixed reports | A separate simulator | | D4 | Exchange is the source of truth; reconcile at start and every 30 s | Stops and fills survive restarts and outages | Trusting local state | | D5 | USDT-M stops via `POST /fapi/v1/algoOrder` with `workingType=MARK_PRICE` | Required since 9 Dec 2025; avoids wick triggers | Legacy `/fapi/v1/order` conditional orders (rejected, error -4120) | | D6 | The LLM never sets trigger, size, leverage or stop; cards carry level IDs | LLM agents show no alpha; numbers must be code-checked | LLM-generated trade parameters | | D7 | Event-gated, batched guardian; fixed model per task | Polling is 87% of a naive LLM bill; routers don't beat a fixed map | 5-minute LLM polling; learned router | | D8 | Reuse CCXT + official Binance USDT-M connector; build policy layer | No mature TS engine; venue plumbing is commodity | Embedding freqtrade or Nautilus live | | D9 | Research/backtests may run in an offline Python sidecar reading SQLite | Python has the stats tooling; never trades | Two live engines on one account | | D10 | Every money value is a decimal string in DB and `Decimal` in code | Float errors on tiny Alpha prices | JS `number` for prices | | D11 | Every outside system sits behind a port; config picks the adapters | Switch LLM, venue, data, chart or chat platform without touching core code | SDK calls inside modules; CCXT as the only abstraction | | D12 | Gemini (native API) is the default LLM provider; model map entries are provider:model | One key to start, cheap fast tier, vision built in; Fireworks stays a config switch | One provider's SDK wired into features | | D13 | One venue-neutral TradeBroker driven by declared capabilities; paper runs on any venue's data | A new venue such as Hyperliquid gets paper trading and the ledger on day one | A broker class per venue with copied bracket logic | | D14 | Technical and price-action analysis runs on TA-Lib (`ta-lib-python`), `smartmoneyconcepts` and `marketprofile` in a Python worker; the LLM only reads the results | TA-Lib is the most used and tested TA library; the same number every time, zero tokens, one source for rules, chart and LLM | Hand-written indicators; less-used JS ports (trading-signals, node-talib) as the live engine; an LLM reading candles or charts | | D15 | The worker only gets bars up to t; every structure output carries `finalAt` and is append-only; consumers see it only once `finalAt ≤ t` | Most price-action code reads future bars, which makes backtests look better than live trading | Timestamping swings and gaps at the bar where they are drawn | ## Architecture
The deterministic path runs left to right and down: market data → snapshot → signal families → risk engine → broker → ledger. The LLM layer sits off that path. It receives guardian events and snapshots and sends text to the owner, and it has no import path to the broker.
## Ports and adapters
Every outside system sits behind a port: a TypeScript interface in `packages/core/ports`. The deterministic modules (snapshot, signals, risk, broker, ledger, guardian) and the LLM layer import ports only, never an SDK. Each provider or venue is an adapter package that implements one or more ports, and config decides at startup which adapters run.
So switching Gemini to Fireworks, adding Hyperliquid, or replacing a news source means editing config and one adapter package. Core code does not change.
| Port | Job | Adapters built in R0–R4 | Ready to add | Chosen by | | `LlmProvider` | One model call: messages, tools, JSON schema, image; returns text, tool calls and usage in one shape | `gemini` (native API, the default) | `fireworks`, Z.ai (GLM), DeepSeek, Alibaba Qwen: profiles of one OpenAI-compatible adapter, which also covers OpenRouter, Together or a local vLLM | Model map: `provider:model` per feature | | `VenueData` | Instruments, candles, mark price, funding, open interest, order book, market streams | `binance-usdm`, `binance-spot`, `binance-alpha` (read only) | `hyperliquid` (R5); Bybit or OKX through CCXT | `VENUES` | | `VenueExecution` | Orders, positions, fills and the user-data stream for one account | `paper` (runs on any `VenueData`), `binance-usdm`, `binance-spot` | `hyperliquid` (R5) | `EXECUTION_VENUES` and `MODE` | | `AnalysisEngine` | Indicators, candlestick patterns and market structure (swings, structure breaks, fair value gaps, sweeps, each with `finalAt`) for one closed-bar window | `analysis-talib-py`: the Python worker running TA-Lib, `smartmoneyconcepts` and `marketprofile` | An in-process adapter on the official TA-Lib TypeScript port once it is on npm, or on `trading-signals`; it must pass the same fixtures and no-future test | `ANALYSIS_VERSION` (each version names its adapter and library versions) | | `ContextSource` | One typed block for the snapshot: derivatives aggregates, news, on-chain, unlocks, sentiment | `coinalyze`, `announcements`, `unlocks`, `fear-greed`, `gmgn`, `dexscreener` | Any new feed with the same block schema | `CONTEXT_SOURCES` | | `ChartRenderer` | Server-side PNG of candles and levels, for Telegram and chart vision | `canvas` (our drawing on `@napi-rs/canvas`) | A hosted chart image API | `CHART_RENDERER` | | `Notifier` | Send alerts and cards; receive commands and button taps | `telegram` | Discord, Slack | `NOTIFIERS` | | `ChartView` (web) | The chart component in the web app | Vela | TradingView Lightweight Charts | `VITE_CHART` at build time | ### Port interfaces
```
// packages/core/ports/llm.ts
interface LlmProvider {
  id: string;                                   // 'gemini', 'fireworks', 'openai-compat:<name>'
  supports: { tools: boolean; jsonSchema: 'native' | 'prompt'; images: boolean; explicitCache: boolean; reasoningControl: boolean };
  call(req: LlmRequest, signal: AbortSignal): Promise<LlmResponse>;
}
interface LlmRequest {
  model: string; system: string; messages: Msg[]; tools?: ToolSpec[];
  output?: { jsonSchema: JsonSchema };          // made from the feature's Zod schema
  reasoning: 'off' | 'low' | 'medium' | 'high'; // each adapter maps this to its own control
  maxOutputTokens: number; temperature?: number; // Gemini 3.6+ ignores sampling settings
  cacheKey?: string;                            // stable prefix name; the adapter maps it to its cache feature
}
interface LlmResponse {
  text: string; toolCalls: ToolCall[];
  finish: 'stop' | 'length' | 'tool' | 'safety' | 'error';
  usage: { input: number; cachedInput: number; output: number; reasoning: number };
  providerState?: unknown;                      // opaque data the provider needs back next turn (Gemini thought signatures)
  raw: unknown;                                 // provider response, kept in the call log
}

// packages/core/ports/venue.ts
type VenueId = 'paper' | 'binance-usdm' | 'binance-spot' | 'binance-alpha' | 'hyperliquid' | (string & {});
type InstrumentId = `${VenueId}:${string}`;     // 'binance-usdm:BTCUSDT', 'hyperliquid:BTC'

interface Instrument {
  id: InstrumentId; venue: VenueId; market: 'perp' | 'spot' | 'alpha';
  canonical: string;                            // 'BTC': joins the same asset across venues
  base: string; quote: string; settle: string;  // settle = collateral asset (USDT, USDC)
  tickSize: Decimal; stepSize: Decimal; minNotional: Decimal; maxLeverage: number;
  priceRule?: { maxSigFigs: number; maxDecimals: number }; // venues that round by significant figures
}

interface VenueCapabilities {
  stopTrigger: Array<'mark' | 'last' | 'oracle'>;
  serverSideStops: boolean;      // the stop lives on the venue and survives our outage
  atomicBracket: boolean;        // entry, stop and target accepted in one request
  modifyTrigger: boolean;        // a working stop can be changed in place
  postOnly: boolean; reduceOnly: boolean; closePositionStop: boolean;
  marketOrders: boolean;         // false on Hyperliquid: every exit carries a protective limit price
  maxOpenOrders: number;         // venue cap; the risk engine counts working orders against it
  clientId: { maxLen: number; pattern: string };  // the adapter maps our ID to this
  fundingIntervalH: number;
  deadManSwitch: boolean;        // venue cancels our orders if we stop sending heartbeats
  marginModes: Array<'isolated' | 'cross'>;
}

interface VenueData {
  venue: VenueId;
  instruments(): Promise<Instrument[]>;
  candles(i: InstrumentId, tf: Tf, from: number, to: number): Promise<Candle[]>;
  funding(i: InstrumentId, from: number, to: number): Promise<FundingRow[]>;
  openInterest(i: InstrumentId): Promise<OiRow>;
  book(i: InstrumentId, depth: number): Promise<Book>;
  subscribe(topics: MarketTopic[], onEvent: (e: MarketEvent) => void): Unsubscribe;
}

// Bulk history for instruments the live API no longer lists (backfill only; removes survivorship bias)
interface VenueArchive {
  venue: VenueId;
  missingInstruments(known: ReadonlySet<string>, quote: string, since: number): Promise<Instrument[]>; // all 'delisted'
  candles(i: InstrumentId, tf: Tf, from: number, to: number): Promise<Candle[]>;
  funding(i: InstrumentId, from: number, to: number): Promise<FundingRow[]>;
}

interface VenueExecution {
  venue: VenueId; capabilities: VenueCapabilities;
  prepare(i: Instrument, leverage: number, margin: 'isolated' | 'cross'): Promise<void>;
  place(o: OrderIntent): Promise<OrderAck>;     // entry, stop, target or close; idempotent on clientId
  cancel(clientId: string): Promise<void>;
  query(clientId: string): Promise<OrderState | null>;
  positions(): Promise<PositionState[]>;
  openOrders(): Promise<OrderState[]>;          // includes trigger orders
  fills(since: number): Promise<Fill[]>;
  userStream(onEvent: (e: VenueEvent) => void): Unsubscribe; // order, fill, position, funding, liquidation
}

// packages/core/ports/context.ts
interface ContextSource<B> {
  id: string; block: 'deriv_agg' | 'news' | 'onchain' | 'unlocks' | 'sentiment';
  schema: ZodType<B>;                           // the block shape is fixed per block kind, not per source
  fetch(canonical: string, t: number): Promise<Block<B> | null>;
  maxAgeMs: number;
}
```

### Rules that keep switching cheap
- 
One shape per port. Adapters translate everything into the port's types: instrument IDs, decimal strings, UTC milliseconds, normalised order states and usage counts. Nothing venue- or provider-shaped leaves an adapter.
- 
Capabilities, not names. Core code reads `VenueCapabilities` and `LlmProvider.supports`. A lint rule bans venue and provider names as string literals outside `adapters/` and config.
- 
SDKs stay inside adapters. A lint rule fails the build if anything outside `adapters/<name>` imports that adapter's SDK.
- 
The trade logic is written once. `TradeBroker` runs the same sequence on every venue: prepare, entry, stop after the first fill, confirm the stop, targets, then OPEN. It asks capabilities for the details: which trigger price, whether a stop can be modified or must be replaced, how client IDs are formatted.
- 
Paper works on any venue. Paper execution walks the order book from that venue's `VenueData` and applies that venue's fee schedule and capabilities. A new venue gets paper trading and ledger numbers before any real order.
- 
Costs and risk follow the venue. Fees come from `fee_schedule` by venue. Funding uses the venue's interval. The collateral check uses the instrument's `settle` asset. Heat sums positions across all venues, and beta is computed per `canonical` asset.
- 
The ledger reports per venue too. A family's statistics are shown in total and by venue, because costs differ. A family that passed the gate on Binance starts at `paper` on a new venue and needs that venue's own sample to go live there.
### Adding an adapter
- 
Create `adapters/<name>` and implement the port. Declare capabilities.
- 
Pass the port's shared contract suite in `tools/contract-tests`: recorded fixtures in CI, and for execution adapters the live testnet run every night.
- 
Add config keys and secrets, `fee_schedule` rows (venues) or `llm_prices` rows (LLM providers), and the symbol-to-`canonical` map.
- 
For a new LLM provider, run the replay eval for each feature you want to move. The model map changes only when that feature's gates pass. The fallback chain per feature is `[primary, fallback, template]`, and the primary and fallback can be any providers.
- 
For a new execution venue, follow the release path: paper on that venue, then testnet contract green, then `live_half` per family.
## Stack, repository layout and conventions
| Concern | Choice | | Runtime | Node ≥ 22.12 (required by `@binance/derivatives-trading-usds-futures`), TypeScript strict, ESM, `tsx` in dev | | HTTP | Express 5; SSE for live UI streams | | Storage | `node:sqlite` (built-in), WAL mode, one file per mode: `data/paper.db`, `data/live.db`, plus `data/market.db` for candles | | Decimals | `decimal.js` for every price, size and money value | | Validation | Zod for config, API inputs, LLM outputs and exchange payloads | | Exchange SDKs | CCXT 4.x for metadata, OHLCV and spot; `@binance/derivatives-trading-usds-futures` for USDT-M orders, Algo orders and user data | | Telegram | `grammy` with long polling | | LLM | `@google/genai` (native Gemini API, the default); `openai` SDK for Fireworks and any OpenAI-compatible provider. Each SDK lives only in its adapter. | | Web | React + Vite, Tailwind 4, shadcn/ui, `@luxalgo/vela` chart | | Tests | Vitest, `fast-check` for property tests, Binance testnet for contract tests | | Sidecar (optional) | Python 3.12 reading `market.db` and `paper.db` read-only for research stats | Repository layout (one pnpm workspace):
```
apps/
  server/              # the single process: wires ports to adapters from config, schedules jobs, HTTP + SSE
  web/                 # React app; charts go through a ChartView wrapper (Vela now)
  analysis-worker/     # Python 3.12 (uv.lock): TA-Lib 0.8.3 via ta-lib-python, smartmoneyconcepts, marketprofile;
                       # JSON lines over stdio; no network, keys or DB; spawned and supervised by the server
packages/
  core/                # types, Decimal helpers, clock, ids, errors, config (Zod), ports/ (every port interface)
  marketdata/          # candle store, freshness, rate budgets; reads venues only through VenueData
  analysis/            # calls AnalysisEngine per closed bar; window and finalAt rules; levels; writes ta_frames, structure_events
  snapshot/            # snapshot(), views, renderer, hashing
  signals/             # SignalFamily interface + families (trend, htf, dow, pattern, oi, confluence)
  risk/                # sizing, limits, trading state, event-risk rules
  broker/              # TradeBroker (venue-neutral), paper execution, reconciler
  ledger/              # trades, costs, stats, placebo, DSR, promotion/kill
  guardian/            # rule engine + event emitter
  llm/                 # llm.run(): model map, prompts, validators, quarantine, budgets, call log
  context/             # ContextSource registry; merges source blocks into the snapshot
  notify/              # Notifier registry, commands, cards, permissions
  db/                  # migrations, repositories
adapters/
  venue-binance/       # binance-usdm, binance-spot, binance-alpha: VenueData + VenueExecution
  venue-hyperliquid/   # hyperliquid: VenueData + VenueExecution (R5)
  llm-gemini/          # LlmProvider over @google/genai
  llm-openai-compat/   # LlmProvider for Fireworks and any OpenAI-compatible URL
  analysis-talib-py/   # AnalysisEngine: spawns apps/analysis-worker, JSON-lines client, restart, 5 s timeout
  ctx-coinalyze/  ctx-announcements/  ctx-unlocks/  ctx-fear-greed/  ctx-gmgn/  ctx-dexscreener/
  chart-canvas/        # ChartRenderer: candles + levels to PNG
  notify-telegram/     # Notifier over grammy
tools/
  replay-eval/         # LLM replay evaluation CLI
  backfill/            # historical candles, funding, OI, listings, from any VenueData
  contract-tests/      # shared suites every adapter of a port must pass
  ta-fixtures/         # Python (uv): records analysis fixtures; cross-checks indicators with pandas-ta-classic; CI only
```

Conventions
- 
Modules talk through typed interfaces in `packages/core`; no module imports another module's internals.
- 
All times are UTC epoch milliseconds (`number`); display converts to ICT.
- 
All IDs are ULIDs with a prefix: `pln_`, `trd_`, `ord_`, `sig_`, `evt_`, `llm_`.
- 
The clock is injected (`Clock` interface) so backtests, paper and live share code.
- 
No floating-point for money. Lint rule bans arithmetic on fields typed `Decimal`.
## Processes, schedules and event flow
Everything runs in one process with an in-memory event bus (`EventEmitter` wrapped in typed topics). Jobs are scheduled by a small cron module that uses the injected clock. Each job is idempotent and records its last successful run in `job_runs`.
The stream and sync rows below are the Binance adapters' settings. Every `VenueData` adapter declares its own streams, sync intervals and funding times, and the scheduler reads them from the adapter.
| Job | Trigger | Does | | Market streams | Always on | USDT-M `!markPrice@arr@1s`, spot `!miniTicker@arr`, `depth20@500ms` for symbols with an open plan or position | | User data streams | Always on | USDT-M `ORDER_TRADE_UPDATE`, `ALGO_UPDATE`, `ACCOUNT_UPDATE`; spot `executionReport` | | Candle sync | Each 1h / 4h / 1d close + 10 s | Fetch closed klines for the universe; write `candles` | | OI + funding sync | Every 5 min / every 8 h + 60 s | `openInterest` per universe symbol; `fundingRate` history | | Exchange info + listings | Every 15 min | Diff `exchangeInfo`; new symbols → `listings`; status changes → delisting flags | | Signal scan | Each bar close + 15 s | Every active family evaluates closed bars; writes `signals` | | Guardian tick | Every 5 min, and on any fill or `ALGO_UPDATE` | Rules emit `guardian_events`; R2 batches fired setups into one LLM call | | Reconciler | Startup, every 30 s, on stream reconnect | Exchange state vs local; fixes toward the exchange | | Briefs | 00:05 and 12:05 UTC (07:05, 19:05 ICT) | Brief job (template in R1, LLM in R2) | | Ledger stats | 00:10 UTC daily | Family stats, placebo, DSR, promotion and kill checks | | Backup | Hourly | `VACUUM INTO` copies of the three DBs | From a closed bar to an open trade
- 
A bar closes. The candle store writes it and invalidates cached snapshots for that symbol.
- 
Each family evaluates closed bars only and may emit a `Signal` (side, family, `signal_id`, `as_of`).
- 
The plan builder applies the family's exit template to produce entry, stop and targets as level IDs, then calls the risk engine.
- 
The risk engine returns a sized `PlanCard` or a rejection with reasons. Both are stored.
- 
Paper families execute automatically on the paper broker, so samples accumulate without the owner. Live families send the card to Telegram for one-tap approval with a 10-minute TTL.
- 
The broker places the entry; on the fill it places the stop (and targets), then marks the trade `OPEN`.
- 
The guardian watches the trade; exits come from exchange orders, rules or the owner.
- 
On close, the ledger computes net R and cost components, and the trade enters its family's statistics.
## Market data layer
Market data is stored point-in-time, so every backtest, paper fill and snapshot can be replayed exactly as it was known. Nothing is ever overwritten: corrections append a new row with a later `ingested_at`.
Universe
- 
`perp_core`: the 30 USDT-M perps with the highest 30-day median quote volume, recomputed weekly. The trend family trades only this set.
- 
`perp_all`: every `TRADING` USDT-M perp. Scanners scan it; the risk engine applies tighter limits outside `perp_core`.
- 
`spot_watch` and `alpha_watch`: owner-curated lists (R4).
- 
Universe membership is stored per date (`universe_members`), including symbols later delisted, so backtests avoid survivorship bias. Perps delisted before mid-2022 come from the venue archive (`VenueArchive`). Delisted symbols are history only: the live monitor and scanner cover pairs that are still trading.
Freshness rules (checked in code before any decision or prompt)
| Data | Max age on the decision path | On breach | | Mark price | 5 s | Block new entries on the symbol; guardian emits `stale_feed` | | Order book (symbols with plans) | 3 s | Block entry; cost model refuses to estimate slippage | | Funding, OI | 10 min | Snapshot marks the block `STALE`; plan cards show it | | Closed candles | One bar of their timeframe + 60 s | Family skips the symbol this bar | | User data stream | No event or keepalive for 60 s | Reconnect, then force a reconciliation | Rate limits
- 
Each venue adapter owns a limiter sized to that venue's limits. The Binance limiter reads `X-MBX-USED-WEIGHT-1M` and `X-MBX-ORDER-COUNT-*` headers and keeps usage under 70% of the limits in `exchangeInfo`.
- 
On HTTP 429 the limiter stops all non-order requests for the `Retry-After` period. On 418 it stops everything and raises a `HALTED`-level alert.
- 
Order, cancel and reduce-only requests get a reserved share and are never queued behind data requests.
Backfill. `tools/backfill` loads klines (1h, 4h, 1d) from 2021, funding history, OI history where available, and the listing and delisting calendar. Binance's public data dumps are the preferred source for bulk klines.
## Market analysis: technical and price action
A small Python worker, `apps/analysis-worker`, turns closed bars into indicators, candlestick patterns and market structure. TA-Lib and other established open-source libraries do the maths. Our code only feeds them bars, stores the results and enforces the timing rule below. The LLM never computes an indicator, a level or a pattern. It reads the results in the snapshot as one more source of information, next to derivatives, events and risk.
Why libraries, and not our own code or the LLM:
- 
Indicator maths is solved and tested elsewhere. Writing our own adds bugs and nothing else.
- 
An LLM reading candles costs tokens on every tick and can give a different answer each time. Rules and backtests need the same number every time.
- 
The same numbers must feed rules, backtests, the chart and the LLM (D2), and only a deterministic engine can do that.
Why a Python worker in a Node service: TA-Lib is the reference implementation of technical analysis. Its supported binding, `ta-lib-python`, is far more used and tested than any JavaScript library, and the main price-action libraries are Python too. The worker is small, has no network access, no keys and no database access, so it adds a process but no new risk to orders.
### Libraries
Checked on 4 Dec 2026 against the GitHub `technical-analysis` topic (2,724 repos) and the awesome-quant list. The evidence is in `research_notes/Venue and provider adapters/ta_indicator_libraries.md` and `price_action_libraries.md`.
| Job | Library (pinned) | Why this one | | Indicators: EMA, SMA, RSI, ATR, ADX, MACD, Bollinger, Donchian (MAX/MIN), and the rest of TA-Lib's 200+ functions | TA-Lib 0.8.3 C core (BSD-3) through `ta-lib-python` 0.8.3.post1 (BSD-2, ~12.5k stars, updated Nov 2026) | The industry reference for over 20 years; freqtrade and most Python desks use it. Its wheels include the C library, so installing needs no build step | | Candlestick patterns | The same TA-Lib, 61 `CDL*` functions | Comes with the indicator library, so there is no second dependency | | Market structure: swings, break of structure, change of character, fair value gaps, order blocks, liquidity, previous day/week high and low, sessions | `smartmoneyconcepts` (MIT, ~2.3k stars) | The most-used price-action library. On a full series it reads future bars, so the worker only ever gives it bars up to t (see the timing rule) | | Volume profile: point of control, value-area high and low | `marketprofile` (BSD) | Small and stable; causal when given only completed bars | | Session VWAP | TA-Lib has no VWAP; one pandas line (cumulative price × volume ÷ cumulative volume per session) | A definition, not an algorithm, so this is the one formula we write | | Independent cross-check in tests | `pandas-ta-classic` (MIT, maintained fork of pandas-ta) | A second implementation catches a wrong parameter or a wrong default | All Python versions, including numpy and pandas, are pinned in `uv.lock`. Upgrading any of them makes a new analysis version.
Checked and not chosen:
- 
`trading-signals` (TypeScript, ~1k stars): good, but much less used than TA-Lib, and it checks itself against Tulip, not TA-Lib. It is the fallback if we ever drop the worker.
- 
`node-talib`: bundles an old TA-Lib (0.6.0-dev) and needs a native build.
- 
`@trading-toolkit/smc`: its GitHub repo is gone, and it has not been audited.
- 
`technicalindicators` (no code since 2020), `finta` (archived), `tulind`/`tulipy` (stale), `bukosabino/ta` (slow releases), `talipp` (quiet): older or narrower than TA-Lib.
- 
pandas-ta: its GitHub repo is gone.
- 
freqtrade's `technical` and `stock-pattern`: GPL-3.0.
- 
`trendln`, `TradingPatternScanner`/`PatternPy`: they read future bars, and the latter has a non-commercial licence.
- 
New multi-language libraries on awesome-quant (Wickra, wickworks, QuantWave): far less used so far, and not checked in depth.
- 
The official TA-Lib TypeScript port (announced for Q4 2026, not on npm yet): if it ships, it could replace the worker for indicators and patterns behind the same port.
### Feature set `analysis@1.0.0`
Parameters are frozen; any change makes a new version. The worker computes 15m, 1h, 4h and 1d for every instrument in an active universe, plus 1w for levels.
| Group | Features | Source | Final at | Used by | | Trend | EMA 20/50/200 and the distance to each in ATR; EMA 50 slope; ADX 14 | TA-Lib | bar close | Regime multiplier, trend family, LLM | | Momentum | RSI 14; MACD 12/26/9 histogram | TA-Lib | bar close | Scanners, LLM | | Volatility | ATR 14 and 20, also as % of price; ATR percentile over 180 bars; Bollinger 20/2 width percentile (squeeze) | TA-Lib | bar close | Stops (`ExitTemplate`), sizing, regime, LLM | | Breakout | Donchian 20 and 50 high/low (`MAX`/`MIN`); position inside the channel | TA-Lib | bar close | `trend@1.0.0`, scanners | | Volume | Volume ÷ 20-bar average; session VWAP and the distance to it | TA-Lib, VWAP formula | bar close | Scanners, LLM | | Swings | Last confirmed swing high and low (`swing_length` 3, or 5 on 1d) | smartmoneyconcepts | pivot bar + swing length | Levels, stops, structure | | Structure | State `up` / `down` / `range`; break of structure and change of character on close | smartmoneyconcepts | the closing bar that breaks a swing confirmed before it | Filters, guardian invalidation, LLM | | Levels | Support/resistance zones: confirmed swings within 0.25 ATR of each other, with a touch count. Also previous day/week high and low, session open, and the prior session's POC, VAH and VAL | smartmoneyconcepts, marketprofile | swing confirmation; first bar of the next session | Level IDs, plan cards, guardian, chart, LLM | | Liquidity | Sweep: a wick through a known level that closes back inside | smartmoneyconcepts | the sweeping bar | Guardian events, LLM | | Gaps | Unfilled fair value gap near price (lowest priority) | smartmoneyconcepts | gap bar + 1 | Chart, LLM | | Candles | TA-Lib pattern names on the last closed bar | TA-Lib `CDL*` | bar close | Chart and LLM only, never a signal | Chart patterns, candlestick patterns, order-block strength and confluence scores are not signals on their own. Published tests find no stand-alone profit after costs for:
- 
chart patterns (Savin et al. 2007);
- 
candlesticks (Marshall, Young & Rose 2007);
- 
crypto TA rules out of sample (Hudson & Urquhart 2021).
SMC has no independent study at all. A family may still use these features, and it then earns its place in the ledger like any other.
### The timing rule (no repainting)
Most price-action code on GitHub marks a swing at the bar where the high was. But you only know it was a swing several bars later. A backtest that uses the swing at the bar where it is drawn sees the future, so it looks better than live trading ever will. For example, `smartmoneyconcepts` run on a whole series:
- 
confirms a swing with future bars (50 by default);
- 
deletes breaks of structure that a later bar invalidates;
- 
scales liquidity by the whole series' range.
The rule:
- 
The worker never sees the future. For bar t it receives only the last L closed bars ending at t (L = 1,000 per timeframe, part of the version). A library cannot read a bar it was never given, so even `smartmoneyconcepts` becomes causal. The same window rule runs in backtests, so a backtest and live trading compute identical numbers. This includes recursive indicators such as EMA, RSI and ADX, whose values depend on where the window starts.
- 
Events are append-only. An event's `finalAt` is the first bar close at which the worker reported it. If a later run stops reporting it, the stored event stays as it was. Only events drawn in the newer half of the window are accepted, so a window edge never invents one.
- 
Decisions use closed bars only. The forming bar feeds the chart and live price-vs-level checks, never a signal.
- 
Fills keep the existing t+1 rule.
### Engine
```
// packages/core/ports/analysis.ts
interface AnalysisEngine {                  // adapter: analysis-talib-py (default)
  compute(req: AnalysisRequest): Promise<AnalysisResult>;
  versions(): Promise<Record<string, string>>; // { 'TA-Lib': '0.8.3', 'ta-lib-python': '0.8.3.post1', smartmoneyconcepts: '...', ... }
}
interface AnalysisRequest {
  instrument: InstrumentId; tf: Tf;
  version: string;                          // 'analysis@1.0.0'
  bars: Bar[];                              // the last L closed bars, all with closeTime <= t
}
interface AnalysisResult { frame: AnalysisFrame; events: StructureEvent[]; patterns: string[] }

interface StructureEvent {
  id: string;                               // 'E' + stable hash(instrument, tf, kind, drawnAt)
  instrument: InstrumentId; tf: Tf;
  kind: 'swing_high'|'swing_low'|'bos_up'|'bos_down'|'choch_up'|'choch_down'
      | 'fvg_up'|'fvg_down'|'fvg_filled'|'sweep_high'|'sweep_low';
  drawnAt: number; finalAt: number;         // close times; consumers filter on finalAt
  price: Decimal; top?: Decimal; bottom?: Decimal; levelId?: string;
}
interface AnalysisFrame {                   // one per (instrument, tf, closeTime)
  instrument: InstrumentId; tf: Tf; closeTime: number;
  version: string;
  values: Record<string, number | null>;    // 'ema20', 'rsi14', 'atr14', 'atrPctile180', 'adx14', 'donchHi20', ...
  structure: 'up' | 'down' | 'range' | 'unknown';
  warm: boolean;                            // false until every indicator has enough bars
}
```

The adapter `analysis-talib-py` runs the worker:
- 
Process. The server spawns `apps/analysis-worker` as a child process and talks to it in JSON lines over stdin/stdout. Prices travel as decimal strings.
- 
Isolation. The worker has no network access, no keys and no database access. The server sends it bars and writes what it returns, so SQLite keeps one writer (D1).
- 
Supervision. A crashed worker is restarted. A request that takes over 5 s fails.
- 
Fail safe. If a closed bar has no frame one bar later, the snapshot marks the analysis block `STALE`, and the risk engine blocks new entries on that instrument. Open trades keep their exchange stops.
Flow:
- 
The market stream emits a bar close.
- 
The server batches every timeframe that closed for an instrument into one request and sends it to the worker.
- 
The worker runs TA-Lib, `smartmoneyconcepts` and `marketprofile` on the window and returns the frame, new events and pattern names.
- 
The server writes the frame to `ta_frames` and appends events to `structure_events`.
- 
Levels for that instrument are rebuilt, and the snapshot reads them.
Backfill and backtests send the same requests over history, so there is one code path. The Python research sidecar (D9) can also import the worker's module directly.
TA-Lib's C core takes microseconds per indicator. `smartmoneyconcepts` is pandas code and slower, so spike S16 measures the worst case: every timeframe closing at once for 100 instruments. Up to 60 s is fine, because decisions use closed bars and fill on the next bar.
A frame is pure given the bars and the version: the same window gives the same frame, byte for byte. Library versions are listed per version in `analysis_versions`. A frozen family keeps the analysis version it was tested on until it is re-run on a new one.
### How the results reach each consumer
- 
Families and the risk engine read frame values and structure events through the snapshot. A family never computes its own indicator.
- 
Exit templates. `ExitTemplate` resolves `atrMult` and `'level'` from the frame's ATR and the levels.
- 
Snapshot. The `mtf` rows, `levels`, the `structure` block and candle patterns come from the worker's results.
- 
LLM. The renderer prints those blocks as a few short lines. The LLM cites level IDs (`L…`) and event IDs (`E…`), the same way it uses numbers today. Its system prompt says the values are computed for it, so it must not derive its own. The number checker compares its answer against them.
- 
Chart. The chart draws the same frames and events: EMAs, levels, swings, structure breaks, fair value gaps and the value area. The owner sees what the rules and the LLM saw.
### Tests
These form the Analysis layer in the testing strategy.
- 
Regression fixtures. Frames and events for recorded Binance bars are committed for every `analysis@1.0.0` feature. Any change in output fails CI unless the analysis version changes too.
- 
Cross-check. Every indicator is compared with `pandas-ta-classic` after warm-up, with a per-indicator tolerance. A disagreement means a wrong parameter or default on one side.
- 
No-future test. The worker gets a window that ends at t. A deliberately leaky adapter, given bars after t, must fail CI. Replaying history bar by bar must give the same events, with the same `finalAt`, as the live path.
- 
Worker contract.
- 
The worker emits only valid JSON lines and handles an empty or short window.
- 
When killed mid-request it is restarted.
- 
While it is down, the snapshot shows `STALE` and new entries are blocked.
## Snapshot service and renderer
`snapshot(symbol, t)` is the single source of facts for scanners, the risk engine, plan cards and the LLM. It is pure given the stores and `t`: the same inputs always give the same object, so it can be replayed. The LLM never sees the object, only `render(snapshot, view, renderVersion)`.
```
type Market = 'perp' | 'spot' | 'alpha';      // VenueId, InstrumentId: see Ports and adapters
type Block<T> = T & { asOf: number; src: string; stale: boolean };

interface Snapshot {
  instrument: InstrumentId; venue: VenueId; market: Market; canonical: string; t: number; tickSize: Decimal; stepSize: Decimal;
  pxRef: Decimal;                          // mark price (perp) or last trade (spot/alpha)
  analysisVersion: string;                 // 'analysis@1.0.0': every mtf, levels and structure value below
  mtf: Block<{ rows: MtfRow[] }>;          // one row per timeframe: 15m, 1h, 4h, 1d (closed bars only)
  levels: Block<{ items: Level[] }>;       // stable IDs, sorted by distance from pxRef
  structure: Block<{ recent: StructureEvent[] }>; // last 3 events per tf with finalAt <= t
  candles?: Block<{ items: { tf: Tf; patterns: string[] }[] }>; // R4; context only
  deriv?: Block<{ funding8h: Decimal; fundingPctile30d: number; oiChg24hPct: number; basisPct: number }>;
  liquidity: Block<{ spreadBps: number; depth1PctUsd: Decimal; depth2PctUsd: Decimal }>;
  events: Block<{ listingAgeDays: number; delistNotice: boolean; nextUnlock?: { at: number; pctSupply: number; kind: 'team'|'investor'|'other' } }>;
  risk: { state: 'ACTIVE'|'REDUCING'|'HALTED'; heatPct: number; heatCapPct: number; newEntry: 'ALLOWED' | { blocked: string[] } };
  position?: PositionView;                 // entry/stop/targets as level IDs, rOpen, liqDistPct, riskPct
  plan?: PlanView;                         // invalidation text + level ID
}

interface MtfRow {                         // every field from the AnalysisFrame of the last closed bar
  tf: '15m'|'1h'|'4h'|'1d'; chgPct: number; rsi14: number;
  ema20DistAtr: number; ema50SlopePct: number; adx14: number;
  atrPct: number; atrPctile180: number; bbWidthPctile: number; donchPos20: number; // 0 = channel low, 1 = high
  volXAvg: number; structure: 'up'|'down'|'range'|'unknown'; warm: boolean;
}
interface Level {
  id: string;
  kind: 'sup'|'res'|'swing_h'|'swing_l'|'pdh'|'pdl'|'pwh'|'pwl'|'sess_open'|'poc'|'vah'|'val'|'fvg'|'entry'|'stop'|'target';
  price: Decimal; distPct: number; distAtr: number; tf: string; touches: number;
  sourceEventId?: string;                  // the StructureEvent that created it
}
```

Level IDs. `L` + a stable hash of `(symbol, kind, tf, price bucket)`, so the same level keeps its ID across ticks. Plan cards, guardian rules and LLM outputs refer to levels only by ID.
Views. Each consumer asks for a named view, so no prompt ever gets everything.
| View | Used by | Contains | | `plan` | Plan builder, chat, audits | pxRef, mtf, levels (≤ 8 nearest), deriv, liquidity, events, risk | | `triage` | Guardian | position, plan invalidation, levels touching the plan, deriv, events, risk | | `delta` | Guardian after its first call on a setup | What changed since the last LLM call, the fired event, position and invalidation lines | | `brief` | Briefs | Portfolio roll-up, ledger changes, top scanner hits | Rendering rules (`renderVersion` bumps on any change)
- 
First line: `## SNAPSHOT <SYM> <venue> | render_v=<n> | as_of=<ISO> | age_s=<n> | src=<src>`.
- 
Scalars as `key=value`; uniform data as CSV with the order stated in the header (`rows oldest→newest`).
- 
Prices as signed % from `px_ref` with 3–4 significant figures; spreads in bps; money in k/M.
- 
One canonical name per quantity, from the glossary in the system prompt.
- 
Every block carries `as_of`; a stale block is printed as `STALE` with its age.
- 
Decisive state (position, invalidation) goes last, next to the question.
- 
Keys are serialised in a fixed order; the rendered text is hashed (`sha256`) for the memo key.
Example `triage` render:
```
## SNAPSHOT binance-usdm:XYZUSDT perp | render_v=4 | analysis=1.0.0 | as_of=2026-12-03T08:15:00Z | age_s=4 | src=binance.fapi
px_ref=0.0012345 ; all prices below are % from px_ref, + = above; computed by the analysis engine, do not recompute
mtf (rows oldest->newest timeframe; chg%,rsi14,ema20_dist_atr,adx14,atr%,atr_pctile,vol_x_avg,structure)
tf,chg,rsi,ema20,adx,atr,atr_p,vol,struct
15m,+0.4,58,+0.5,18,0.6,41,1.3x,range
1h,+1.8,63,+0.9,24,1.1,55,1.8x,up
4h,+5.2,66,+1.4,31,2.3,72,2.4x,up
1d,-3.1,49,-0.3,17,6.8,64,1.1x,down
levels: L1 res +2.4% (4h,3 touches) | L4 pdh +0.8% | L5 poc -0.7% (prev session) | L2 swing_l -1.9% (1h) | L3 sup -6.8% (1d,4)
structure: E7 bos_up 1h (2 bars ago) | E9 sweep_low 15m of L2, closed back above (1 bar ago) | 1d: E3 choch_down (6 bars ago)
deriv: funding_8h=+0.031% pctile_30d=88 | oi_chg_24h=+14% | basis=+0.05%   [as_of 08:14:58Z]
liq: spread=6bps depth_1pct=$41k depth_2pct=$95k                               [as_of 08:15:00Z]
events: listing_age_d=12 delist_notice=no unlock_30d=none
risk_engine: state=ACTIVE heat=1.8%/3.0% new_entry=BLOCKED(listing_age<30d)
position: P-0412 long entry=-1.1% stop=L2 tgt1=L1 R_open=+0.6 liq_dist=-14.5% risk=0.25%
invalidation: "1h close below L2"
```

Compared with render 3, the analysis lines add about 60 tokens to a `plan` view. That is an estimate; WP-50 re-runs the cost model on real renders. The `triage` and `delta` views carry only the levels and events that touch the plan, so the guardian's cost per tick barely changes.
## Signal families and edge ledger
A signal family is a frozen, versioned rule set. Any parameter change creates a new version and adds 1 to the family's `n_trials`, because every variant tried counts against the deflated Sharpe.
```
interface SignalFamily<P> {
  id: string;                    // 'trend', 'htf_candle', 'dow', 'pattern_4h', 'oi_spike', 'confluence', 'ai_chat', 'ai_audit', ...
  version: string;               // 'trend@1.0.0'
  description: string;
  universe: 'perp_core' | 'perp_all' | 'spot_watch' | 'alpha_watch';
  timeframes: Tf[];              // bars it evaluates on close
  analysisVersion: string;       // 'analysis@1.0.0': the only frames and events it reads
  params: P;                     // frozen with the version
  evaluate(s: Snapshot, closed: ClosedBars): SignalDraft | null;   // must read only bars with closeTime <= t
  exitTemplate: ExitTemplate;    // how stop/targets/time stop are chosen from levels
}
interface ClosedBars {           // every read clamped at t: candles and frames with closeTime <= t, events with finalAt <= t
  instrument: InstrumentId; tf: Tf; t: number;
  candles(tf: Tf, n: number): Candle[]; frames(tf: Tf, n: number): AnalysisFrame[]; events(tf: Tf, n?: number): StructureEvent[];
}
interface SignalDraft { side: Side; reason: string; levelIds?: string[]; eventIds?: string[]; features?: Record<string, number | null> }
interface ExitTemplate { stop: 'level' | { atrMult: number }; targets: Array<'level' | { r: number }>; trail?: { atrMult: number }; maxHoldBars?: number }
```

t+1 rule. `evaluate` runs at bar close and the earliest fill is the next bar's open (backtest) or the first fill after the signal (paper and live). A test in CI recomputes every signal with future bars removed and fails on any difference (lookahead check). Registering a family version stores its canonical definition (params, timeframes, universe, exit template, analysis version) in `family_versions.params_json` with `analysis_version`; a changed definition under an existing version is refused, and each new version adds 1 to `n_trials`. A signal's id is a hash of (family version, instrument, tf, bar close), and `signals.tf` records the timeframe (trading migration 0002).
trend@1.0.0 (the benchmark family). Universe `perp_core`, daily bars. Long when the close breaks the highest close of the last 50 days; short when it breaks the lowest close. Initial stop 3 × ATR(20); trailing stop at 3 × ATR(20) from the highest (or lowest) close since entry; no fixed target. Size from the risk engine with the volatility multiplier. Parameters are frozen before the first backtest.
Existing scanners (HTF candle, Dow, 4h pattern, OI spike regimes, A+ confluence) are ported as families with their own exit templates. AI calls (chat plan cards, audits, guardian verdicts) are families too, scored only on calls made after the model's training cutoff.
Families take indicators, levels and structure only from the analysis engine, and each family version pins the analysis version it was tested on (for example `trend@1.0.0` uses `analysis@1.0.0`'s Donchian 50 and ATR 20).
### Cost model
Every trade stores each cost term separately, in quote currency and in R.
```
\text{cost}_R = \frac{\text{fee}_{in} + \text{fee}_{out} + \text{slip}_{in} + \text{slip}_{out} + \sum \text{funding}}{\text{risk amount}}
```

- 
Fees = notional × rate from the `fee_schedule` table (venue, maker or taker, BNB discount, effective date). Defaults at VIP0: spot 0.100%, perps 0.020% maker and 0.050% taker, BNB discount 10% on perps.
- 
Slippage, live and paper = fill VWAP vs mid at decision time. Paper fills walk the latest `depth20` book; an order larger than the visible depth is rejected.
- 
Slippage, backtest = half spread + 5 bps on `perp_core`, + 25 bps elsewhere, until 200 real fills calibrate a per-bucket model (by symbol liquidity and order size ÷ 1-minute volume).
- 
Funding = position notional × rate at each settlement held, signed by side.
- 
Every report is also computed at 2× costs.
### Statistics per family
- 
n, mean, median, 10%-trimmed mean of net R; win rate; share of PnL from the top 5% of trades.
- 
95% CI of mean net R by block bootstrap on calendar days (10,000 resamples).
- 
Placebo baseline: for each real trade, draw a random entry time on the same symbol within ±30 days, same side, same exit template and costs. Repeat 1,000 times; report the real mean's percentile among placebo means.
- 
Beta-adjusted alpha: regress daily family returns on BTC daily returns; report the intercept, annualised, with a Newey–West t-stat.
- 
Deflated Sharpe Ratio with N = `n_trials`, T = number of daily returns, skew γ₃ and kurtosis γ₄ of returns, and γ ≈ 0.5772:
```
SR_0 = \sqrt{V[\widehat{SR}_n]}\left((1-\gamma)\,\Phi^{-1}\!\left(1-\tfrac{1}{N}\right)+\gamma\,\Phi^{-1}\!\left(1-\tfrac{1}{N e}\right)\right)
```

```
DSR = \Phi\!\left(\frac{(\widehat{SR}-SR_0)\sqrt{T-1}}{\sqrt{1-\gamma_3\widehat{SR}+\frac{\gamma_4-1}{4}\widehat{SR}^2}}\right)
```

### Family lifecycle
| Status | Meaning | Moves to | | `research` | Backtest only | `paper` by owner | | `paper` | Auto-trades on the paper broker | `live_half` when the promotion gate passes and the owner confirms | | `live_half` | Live at 50% of normal risk for the first 30 trades | `live` if kill rules stay clear | | `live` | Normal risk | `paused` or `killed` by kill rules; `paper` by owner | | `paused` | No new trades; open trades managed | `live_half` by owner after review | | `killed` | Permanently off for this version | — | Promotion gate (all must hold, computed on paper + out-of-sample backtest trades): lower 95% CI of mean net R > 0; placebo percentile ≥ 95; beta-adjusted alpha > 0; DSR ≥ 0.95; mean net R > 0 at 2× costs; n ≥ max(100, (2σ/μ)²).
Kill rules (checked daily on live trades): upper 95% CI of mean net R < 0 after 30 trades → `killed`; live Sharpe < 0.5× backtest → risk halved; < 0.25× → `killed`; drawdown beyond the 95th percentile of 1,000 reshuffled backtest equity curves → `paused`; median implementation shortfall > 50% of gross edge → `paused`.
## Risk engine
The risk engine is a pure function plus a small state store: `check(draft, snapshot, account, config) → PlanCard | Rejection`. It is the only code that produces size, leverage and R. Every rejection carries machine-readable codes (for example `RISK_HEAT_CAP`, `EVENT_LISTING_AGE`, `COST_TOO_HIGH`), shown on the card and logged.
Check order (first failure rejects; all failures are collected for the message)
- 
Trading state: `HALTED` rejects everything; `REDUCING` rejects new entries.
- 
Family status permits this broker (`paper` → paper broker only; `live_half`/`live` → live broker).
- 
Event-risk: long with listing age < 30 days; any side with a delisting notice; long with a team or investor unlock > 1% of supply within 30 days.
- 
Freshness of every block the card depends on (see the market data rules).
- 
Stop sanity: stop on the correct side of entry; distance ≥ 3 ticks and ≥ 0.3%.
- 
Cost: expected `cost_R` (fees + estimated slippage both ways + expected funding over the template's median hold) ≤ 0.15.
- 
Size: `qty = floor_to_step(equity × riskPct × multipliers ÷ |entry − stop|)`; reject below `minNotional`.
- 
Liquidity: notional ≤ 10% of book depth within ±1% of mid.
- 
Heat: `Σ riskAmount_i × max(β_i, 1)` over open same-direction positions plus the new one ≤ 3% of equity. β is the symbol's 60-day daily beta to BTC; opposite positions never offset.
- 
Leverage (perps): pick the lowest leverage L whose estimated liquidation distance `(1/L − mmr)` is ≥ 2× the stop distance; reject if L would exceed 5 on alts or 10 on BTC/ETH. `mmr` comes from the leverage brackets endpoint.
- 
Loss limits: realised + open loss today ≥ 3R, or this ISO week ≥ 6R, blocks new entries until the period ends.
- 
Turnover: at most 6 new live entries per UTC day.
- 
Account mode: isolated margin, one-way position mode, multi-assets mode off (USDT-only collateral).
Multipliers on risk
| Multiplier | Value | Applies when | | Base risk | 0.5% (hard cap 1%) | Always | | Venue | 0.5 | Alpha tokens and symbols outside `perp_core` | | Family | 0.5 | Family in `live_half` | | Drawdown | 0.5 | Equity ≤ −5% from its peak | | Volatility | min(1, 25% ÷ realised 90-day annualised vol) | trend family; others opt in | | Crowding brake | 0 for new longs | Funding and OI change both in their top 1% (30-day) | Trading states
| From | To | Trigger | | `ACTIVE` | `REDUCING` | Drawdown ≤ −10% from peak; daily or weekly loss limit; `/halt` | | `REDUCING` | `ACTIVE` | Owner `/resume` (drawdown case) or the loss period ends (limit case) | | any | `HALTED` | `/panic`; HTTP 418 ban; a reconciliation mismatch unresolved for 5 min; non-USDT collateral detected | | `HALTED` | `ACTIVE` | Owner `/resume`, only after a clean reconciliation | In `REDUCING` and `HALTED`, exits, stop moves toward safety and reduce-only orders are always allowed. All limits live in the `risk_config` table, are versioned, and every change is logged with who made it.
## Execution and reconciliation
Paper and live brokers implement one interface. Every method is idempotent on the client ID, and every intent is written to SQLite before it is sent.
```
interface Broker {                     // one class, TradeBroker, over any VenueExecution (paper or live)
  mode: 'paper' | 'live'; venue: VenueId;
  openTrade(card: PlanCard): Promise<TradeId>;          // entry + protective orders
  moveStop(tradeId: TradeId, newStopLevelId: string): Promise<void>; // modify if the venue allows, else place-new-then-cancel-old
  closeTrade(tradeId: TradeId, reason: ExitReason): Promise<void>;  // reduce-only; market, or IOC at a protective price
  flattenAll(reason: 'panic' | 'halt'): Promise<void>;
  reconcile(): Promise<ReconcileReport>;
}
// Our client IDs: `${tradeId}-${role}-${seq}` (seq in base 36), role ∈ {en, sl, tp1, tp2, x}, ≤ 36 chars.
// The adapter maps them to the venue format and stores both (orders.client_id, orders.venue_client_id):
// Binance uses ours as is; Hyperliquid cloid = '0x' + first 16 bytes of sha256(ours) in hex.
```

### Perp bracket sequence (`binance-usdm adapt``er`, R3)
- 
Set symbol leverage and isolated margin if they differ from the card (`/fapi/v1/leverage`, `/fapi/v1/marginType`).
- 
Entry: `POST /fapi/v1/order` LIMIT `timeInForce=GTX` (post-only) at the card's entry, or MARKET when the card says so. Unfilled GTX entries are cancelled at the card's TTL.
- 
On the first fill (`ORDER_TRADE_UPDATE`), place the stop: `POST /fapi/v1/algoOrder` with `algoType=CONDITIONAL`, `type=STOP_MARKET`, `triggerPrice`, `closePosition=true`, `workingType=MARK_PRICE`, `priceProtect=true`, `clientAlgoId=<trade>-sl-<n>`.
- 
Place targets as reduce-only LIMIT GTX orders sized to the filled quantity. Resize them on further partial fills.
- 
Mark the trade `OPEN` only after `ALGO_UPDATE` confirms the stop is working. If not confirmed within 3 s, close the position reduce-only at market and alert.
- 
Moving a stop: place the new algo order, wait for its confirmation, then cancel the old one. Untriggered algo orders cannot be modified.
- 
If `ALGO_UPDATE` reports the stop rejected or expired at trigger, send a reduce-only MARKET close immediately and raise an urgent alert.
### Spot sequence (`binance-spot adapt``er`, R4)
- 
Entry and protection in one order list: `POST /api/v3/orderList/otoco`. The working order is the entry; the pending pair is a `STOP_LOSS_LIMIT` (limit offset 1% beyond the stop, configurable) and a `LIMIT_MAKER` target.
- 
Exit quantity is always taken from the actual free balance, so fees charged in the base asset never leave an unsellable remainder.
### Hyperliquid perp sequence (hyperliquid adapter, R5)
The same `TradeBroker` steps, with what the capabilities change:
- 
`updateLeverage { asset, isCross: false, leverage }` sets leverage and isolated margin in one call.
- 
Entry: a limit order with `tif: 'Alo'` (post-only). Hyperliquid has no market order. When a card asks for an immediate entry, the adapter sends an `Ioc` limit at the card's protective price (`risk_config.max_entry_slippage_pct`, default 0.5%).
- 
On the first fill, place the stop: a `trigger` order with `tpsl: 'sl'`, `isMarket: true`, reduce-only, sent with `grouping: 'positionTpsl'` and size 0, so it closes the whole position. It triggers on the mark price. A market trigger can fill up to 10% from the trigger, which is fixed by the venue. The risk engine adds this gap to its worst-case loss for Hyperliquid stops.
- 
Mark the trade OPEN only after `orderUpdates` shows the stop working, within 3 s as on Binance.
- 
Targets: reduce-only `Alo` limits.
- 
Moving a stop: `modify` by cloid, then confirm on `orderUpdates`.
- 
Closes and `/panic`: reduce-only `Ioc` limits at a protective price (default 2% beyond mark), repeated until the position is flat.
Do not use `scheduleCancel`: it cancels every order, stops included. Do not send `noop`: it uses up a nonce and invalidates orders in flight.
### Failure handling
| Situation | Action | | HTTP 503 or timeout on an order call | Mark the order `UNKNOWN`; query by client ID every 1 s for 10 s; never resend blindly | | Error -4120 on a conditional order | Bug: legacy endpoint used. Close position reduce-only and halt | | HTTP 429 | Pause non-order requests for `Retry-After`; orders use the reserved budget | | HTTP 418 | `HALTED`; alert; wait out the ban | | Stream disconnect | Reconnect with backoff; reconcile before trusting local state | | Liquidation or ADL fill | Net-exposure check; urgent alert; trade closed with reason `adl` or `liquidation` | | Process restart | Load open trades; reconcile; re-create any missing stop before anything else | ### Reconciliation
Every 30 s, on startup and after any reconnect, the reconciler reads open orders, open algo orders, positions and recent fills from Binance and compares them with local state.
- 
Position on the exchange with no local trade → create an `external` trade, place a stop at the risk engine's default distance, alert.
- 
Local `OPEN` trade with no position → fetch fills, close the trade with the real exit price, alert.
- 
Position without a working stop → place one immediately.
- 
Any mismatch left unresolved for 5 min → `HALTED`.
The drawing below shows the life of one trade.
A filled entry whose stop is not confirmed within 3 s also goes straight to Emergency exit. Exits come from the exchange-side stop or target, a guardian rule, or the owner; all of them pass through Exiting.
## LLM layer
The LLM layer is one module, `packages/llm`, with a single entry point: `llm.run(feature, input) → Result`. Every call goes through the same pipeline: budget check → memo lookup → prompt build → provider call → schema parse → number check → log. It has no import path to `broker`; a lint rule enforces that.
Model map (config, not code; changed only after the replay eval passes)
| Feature | Primary | Fallback | Alternative to evaluate | Thinking level | Output | | Guardian annotation | `gemini:gemini-3.1-flash-lite` | `gemini:gemini-3.5-flash-lite` | `fireworks:` GLM 5.3 Flash; `qwen:qwen-flash`; `deepseek:deepseek-flash` (thinking off) | minimal | JSON schema verdict per setup | | Briefs | `gemini:gemini-3.1-flash-lite` | `gemini:gemini-3.5-flash-lite` | `fireworks:` GLM 5.3 Flash; `qwen:qwen-flash` | low | prose + number check | | Chat, plan-card drafting | `gemini:gemini-3.5-flash-lite` | `gemini:gemini-3.1-flash-lite` | `fireworks:` DeepSeek V4.1 Flash | low | tool calls; card numbers from the engine | | Audit: bull, bear | `gemini:gemini-3.5-flash-lite`, two separate calls | `gemini:gemini-3.1-flash-lite` | `fireworks:` DeepSeek V4.1 Flash | low | argument schema with level IDs | | Audit: judge | `gemini:gemini-3.8-flash` | `gemini:gemini-4-hydrogen` | `fireworks:` Kimi K3.1 Pro | medium | JSON schema | | News reader (quarantined) | `gemini:gemini-3.1-flash-lite` | `gemini:gemini-3.5-flash-lite` | `fireworks:` gpt-oss-120B; `qwen:qwen-flash`; `deepseek:deepseek-flash` (thinking off) | minimal | fixed enum schema | | Chart vision (uploads, R4) | `gemini:gemini-3.5-flash-lite`, high media resolution | `gemini:gemini-3.8-flash` | — | minimal | geometry notes + level IDs | | Telegram commands | none: templates | none | — | — | template | Z.ai, DeepSeek and Qwen models sit only on public-market-data rows, because none of the three states whether it trains on API data (see the profiles in Integrations). Z.ai's direct GLM-5.3-Flash is left out because its thinking cannot be turned off, which would bill hidden reasoning tokens on every guardian tick. `qwen-flash` is the cheapest candidate at $0.05 / $0.40, a fifth of Gemini 3.1 Flash-Lite's input price, so it is the first one to replay. Every entry is `provider:model`, so moving a feature to another provider is one line in `LLM_MODEL_MAP`. The judge runs on a different model from bull and bear on purpose. Gemini 4 and `gemini-3.8-flash` do not accept `minimal` thinking, so those rows start at `low` or `medium`.
Gemini's output price is higher than the Fireworks models the cost report used: $1.50 vs $0.50 per 1M output tokens for the guardian model, for example. So the monthly LLM bill may come in above the report's $13–18 estimate.
The daily caps ($2.00 global) stay the hard limit, and the R2 exit gate checks real spend over 14 days. If spend is the problem, the fix is a model-map change for the expensive feature, not a code change.
Model names and prices come from the provider pages read on 2026-12-03. They change often; the `llm_prices` table and the model map are the only places they live.
Prompt layout (static first, so prefix caches hit)
```
1. tools        fixed per feature, sorted, versioned               (cached)
2. system       role, desk rules, glossary, output schema, 2–3 examples (cached)
3. reference    watchlist + open-plan summary, refreshed hourly     (cached between refreshes)
4. history      chat only: per-symbol notes + last 6 turns          (partly cached)
5. volatile     SNAPSHOT / DELTA blocks, the event or question, any image (never cached)
```

- 
No timestamp or request ID above block 5. JSON keys serialised in a fixed order. Thinking level and tool set fixed per feature.
- 
Cache hints are per adapter. Gemini caches implicitly once a prompt reaches 4,096 tokens, so the stable prefix must come first. Fireworks gets `prompt_cache_key = <``feature``>:<``conversation``>`.
- 
Audit: bull, bear and judge share `[system + snapshot]`; only the last role line differs.
- 
Chat history is compacted into a per-symbol notes record (thesis, invalidation, decisions) after 6 turns; old tool results are dropped.
Chat tools (6, read-only, fixed list)
| Tool | Returns | | `get_snapshot(symbol, view)` | Rendered snapshot view | | `get_series(symbol, tf, fields[], bars ≤ 50)` | CSV oldest→newest, values in % of anchor | | `get_positions_and_plans()` | Open trades and pending cards | | `get_journal(symbol?, n ≤ 10)` | Recent closed trades with net R and exit reasons | | `get_news_digest(symbol, hours)` | Quarantined, structured news fields only | | `draft_plan_card(symbol, side, entry_ref, stop_ref, target_refs[], thesis, invalidation)` | The risk engine's card or its rejection codes | The guardian, briefs and audits get no tools; their inputs are assembled in code.
Event-gated guardian. Rules run every 5 minutes. Only setups with a new event go to the LLM, all in one call. The memo key is `sha256(feature, model, promptVersion, renderVersion, renderedInput)`, with prices bucketed to ticks and % moves to 0.25% bins; a hit reuses the last verdict at zero cost. Semantic caching is not used.
Output validation
- 
Every response is parsed with a Zod schema; `finish_reason=length` is a failure.
- 
Plan cards and audits reference levels by ID; code renders the prices.
- 
Free text passes a number extractor: each number must match a snapshot value within tolerance (0.05 pp for %, 1 tick for prices). On a mismatch: retry once with the error, then replace with the feature's template.
- 
No LLM is used to check another LLM's numbers.
- 
Each call has an idempotency key `(feature, symbol, eventId)`.
Prompt-injection isolation. News, X, Telegram channels and token descriptions are read only by the quarantined reader, which has no tools. Its schema allows: `event_type` (enum: listing, delisting, unlock, hack, partnership, regulatory, macro, other), `sentiment` (neg / neutral / pos), `entities[]` (symbols from the universe only), `source_id`, `published_at`. The copilot sees only these fields.
Budgets. Before each call: feature daily cap and global daily cap ($2.00) in USD, plus a per-feature call cap. At a cap the feature returns its template and Telegram is told once a day.
| Feature | Daily $ cap | Daily call cap | Template on cap | | Audits | 1.00 | 15 audits | "Audit queued for tomorrow" | | Chat | 0.50 | 300 calls | "Limit reached"; UI tools still work | | Guardian | 0.25 | 150 calls | Rules-only alerts | | Charts | 0.15 | 40 images | Decline the image | | Briefs | 0.05 | 3 | Template brief | ## Telegram bot
The bot is a thin client over the same internal services as the web API. It uses long polling (`getUpdates`), so no public webhook is exposed.
Permissions
- 
`OWNER_TELEGRAM_USER_ID` is the only user who can approve, halt, resume, panic or change memory.
- 
`TELEGRAM_ALLOWED_CHAT_IDS` lists groups that receive alerts and briefs. In groups the bot answers only `/status`, `/brief` and `/scorecard`, and only when mentioned or replied to.
- 
Updates from any other chat are dropped and logged.
| Command | Who | Release | Does | | `/status` | owner, groups | R0 | Trading state, equity, heat, open trades, feed health | | `/pos` | owner | R1 | Open trades with R, stop and target distances | | `/pnl [7d|30d]` | owner | R1 | Net PnL in R and USD, split into fees, funding, slippage | | `/scorecard` | owner, groups | R1 | Family table: status, n, net R, CI | | `/plan <SYM>` | owner | R1 | Build a card for the best active signal on the symbol | | `/halt`, `/resume` | owner | R1 | Move to `REDUCING`; back to `ACTIVE` (after a clean reconcile) | | `/panic` | owner | R3 | Confirm button, then cancel all and flatten reduce-only; `HALTED` | | `/audit <SYM>` | owner | R2 | Bull, bear, judge on the current snapshot | | `/brief` | owner, groups | R1 template, R2 LLM | Latest brief | | `/remember <rule>`, `/memory` | owner | R2 | Add or list standing rules injected into the system prompt | Approval card flow
- 
The risk engine produces a card for a live family. The bot sends it with Approve and Reject buttons. `callback_data` carries the card ID and a nonce.
- 
On Approve, the server re-runs the risk check against a fresh snapshot. If the price has moved more than 0.25R from the planned entry or the TTL (10 min) has passed, the card is refused with the reason.
- 
Otherwise the broker opens the trade and the bot edits the message to show the order IDs and the stop's status.
- 
Every tap is written to `approvals` with its latency, which feeds the delay-cost metric.
Messages use `parse_mode=HTML`, stay under Telegram's 4,096-character limit, and send charts as PNG via `sendPhoto`.
## Web app and internal API
The server binds to `127.0.0.1:8790` and is reached through an SSH tunnel or Tailscale, never the open internet. Every request needs `Authorization: Bearer <ADMIN_TOKEN>`. JSON bodies are validated with Zod; errors return `{ code, message, details? }`.
| Method | Path | Release | Purpose | | GET | `/api/health` | R0 | Feed ages, stream status, last job runs, trading state | | GET | `/api/universe` | R0 | Current universe with membership dates | | GET | `/api/snapshot/:symbol?view=plan|triage|brief` | R0 | Typed snapshot (JSON) and the rendered text | | GET | `/api/candles/:symbol?tf=&from=&to=` | R0 | Candles for the chart | | GET | `/api/signals?family=&status=&from=` | R1 | Signals with their cards or rejections | | POST | `/api/cards` | R1 | Build a card from `{ symbol, side, entryRef, stopRef, targetRefs }` | | POST | `/api/cards/:id/approve` | R1 | Same checks as the Telegram approval | | GET | `/api/trades?mode=paper|live&status=` | R1 | Trades with orders, fills and cost breakdown | | POST | `/api/trades/:id/stop` | R1 | Move the stop to a level ID | | POST | `/api/trades/:id/close` | R1 | Close reduce-only | | GET | `/api/ledger/families` | R1 | Family stats, gate result, status | | POST | `/api/ledger/families/:id/status` | R1 | Owner status changes (logged) | | GET/PUT | `/api/risk/config` | R1 | Read and version risk limits | | POST | `/api/risk/state` | R1 | `halt`, `resume`, `panic` | | POST | `/api/chat/:threadId` | R2 | Chat turn; streams the answer over SSE | | POST | `/api/audit` | R2 | Run an audit on `{ symbol, cardId? }` | | GET | `/api/llm/usage?from=&to=` | R2 | Cost ledger rows and totals | | GET | `/stream` | R0 | SSE: prices (batched 1 s), trade and order updates, guardian events, risk state | Web screens
- 
Desk: watchlist, chart with levels and the plan layer, open trades.
- 
Cards: pending and recent cards with their risk verdicts.
- 
Ledger: one row per family with status, n, net R, CI, placebo percentile, DSR and the gate result; drill-down to trades and cost terms.
- 
Risk: state, heat, loss limits, config history.
- 
Copilot (R2): chat dock and audit view.
- 
Costs (R2): LLM spend by feature and model, cache hit rate, caps.
## Configuration, secrets and security
Configuration is a Zod-validated object built from environment variables at startup. The process refuses to start on any invalid or missing required value. Tunable trading limits live in the `risk_config` table, not in env.
| Variable | Required | Default | Notes | | `MODE` | yes | `paper` | `paper` or `live`; `live` also requires `LIVE_CONFIRM=I_UNDERSTAND` | | `DATA_DIR` | no | `./data` | Holds `market.db`, `paper.db`, `live.db`, backups | | `BINANCE_TESTNET` | no | `true` | Uses futures and spot testnet base URLs | | `BINANCE_TRADE_KEY`, `BINANCE_TRADE_SECRET` | live only | — | Trade-only key on the desk sub-account; withdrawals disabled; IP-restricted | | `BINANCE_READ_KEY`, `BINANCE_READ_SECRET` | yes | — | Read-only key for the journal and reconciler reads | | VENUES | no | binance-usdm,binance-spot | VenueData adapters to load; add hyperliquid in R5 | | EXECUTION_VENUES | no | binance-usdm | Venues allowed to place real orders when MODE=live; every other loaded venue trades on paper only | | HYPERLIQUID_ACCOUNT_ADDRESS | R5 | — | Master or sub-account address; every info query uses it | | HYPERLIQUID_AGENT_KEY | R5 live only | — | Private key of an agent (API) wallet approved by the master account; one per process; never the master key | | HYPERLIQUID_TESTNET | no | true | Uses api.hyperliquid-testnet.xyz | | ANALYSIS_VERSION | no | analysis@1.0.0 | The live analysis feature set; it names its adapter, library versions and parameters in `analysis_versions`. A new version runs in shadow (frames written, not read) until every family on it is re-run. The worker command is `ANALYSIS_WORKER_CMD`, default `uv run --frozen --project apps/analysis-worker worker` | | LLM_MODEL_MAP | no | config/llm.models.json | Feature → [primary, fallback] as provider:model; changed only after the replay eval passes | | GEMINI_API_KEY | R2 | — | Default provider. Paid tier only (free-tier data may be used for training) | | FIREWORKS_API_KEY | if used | — | Required only when the model map names fireworks | | OPENAI_COMPAT_PROVIDERS | no | empty | JSON list of provider profiles (Integrations tab) for Z.ai, DeepSeek, Qwen or any other OpenAI-compatible provider; each profile names its own key variable | | CONTEXT_SOURCES | no | announcements,unlocks,fear-greed | Context adapters to load; each reads its own key variable (COINALYZE_API_KEY, GMGN_API_KEY) | | CHART_RENDERER, NOTIFIERS | no | canvas, telegram | Server chart adapter; notifier adapters (comma-separated) | | `TELEGRAM_BOT_TOKEN` | yes | — | | | `OWNER_TELEGRAM_USER_ID` | yes | — | Numeric user ID | | `TELEGRAM_ALLOWED_CHAT_IDS` | no | empty | Comma-separated group IDs | | `ADMIN_TOKEN` | yes | — | ≥ 32 random bytes; web and API auth | | `HTTP_BIND` | no | `127.0.0.1:8790` | Never bind to a public interface | | `TZ_DISPLAY` | no | `Asia/Ho_Chi_Minh` | Display only; storage is UTC | | `LLM_GLOBAL_DAILY_CAP_USD` | no | `2.00` | | Security rules
- 
Secrets come from the environment or a local `.env` with mode 600; `.env` is git-ignored. Secrets are never logged; the logger redacts any field matching `/key|secret|token/i`.
- 
Two Binance keys: trade-only (no withdrawal, no transfer, IP whitelist) and read-only. The desk trades on a dedicated sub-account holding only its own capital.
- 
The LLM process path has no import of `broker` and no order-capable tool. Untrusted text reaches models only through the quarantined reader.
- 
Telegram commands that change state check the sender's user ID, not the chat ID.
- 
`/panic` and `/resume` are logged with the Telegram message ID.
- 
Dependencies are pinned with a lockfile; exchange SDK upgrades go through the testnet contract suite.
- 
Hyperliquid (R5): the server holds only an agent (API) wallet key, approved by the master account and used by this one process. The master key never touches the server. Startup refuses live mode if the configured key's address equals the account address.
## Observability and operations
Logs. Structured JSON lines (pino) to `DATA_DIR/logs`, rotated daily and kept 30 days. Every line carries `trade_id`, `order_id`, `event_id` or `llm_call_id` when relevant, so one trade can be traced end to end.
Alerts to the owner's Telegram (urgent alerts bypass every cooldown)
| Alert | Severity | Condition | | Unprotected position | urgent | A position without a working stop for > 3 s | | Stop rejected at trigger | urgent | `ALGO_UPDATE` reject or expire on a stop | | Liquidation or ADL | urgent | Any such fill | | Trading state change | high | Any transition | | Reconciliation mismatch | high | Any mismatch; urgent after 5 min | | Feed stale | high | Mark price > 5 s or user stream > 60 s on a symbol with exposure | | Rate-limit ban (418) | high | Any | | LLM cap reached | info | Once per feature per day | | Job missed | info | A scheduled job late by > 2 intervals | Deployment. One always-on machine (a small VPS in a Binance-supported region, or a home server with a UPS) running the server under `systemd` with `Restart=always`. The web app is served as static files by the same process. Time is synced with chrony; the server refuses to send orders if clock skew against Binance `serverTime` exceeds 500 ms.
Backups. Hourly `VACUUM INTO` snapshots of the three databases, keeping 48 hourly and 30 daily copies, plus a nightly encrypted copy off the machine.
Runbooks (kept in `docs/runbooks/`)
- 
Server down with open positions: stops are on the exchange; restart, let the reconciler run, check `/status`.
- 
Binance API change suspected (new error codes): `/halt`, check the changelog, run the testnet contract suite.
- 
Unknown position on the exchange: the reconciler adopts it with a stop; review and close or keep.
- 
LLM provider outage: features fall back to the next provider in their chain, then to templates; no trading impact.
## Testing strategy
Seven layers of tests, each with a clear job. CI runs the first five on every PR; the testnet suite runs nightly and before any SDK upgrade; the replay eval runs before any model or prompt change.
| Layer | Scope | Pass criteria | | Unit | Sizing, heat, leverage choice, cost model, DSR, bootstrap, renderer, number checker | Golden cases + hand-computed examples in `fixtures/` | | Property (`fast-check`) | Risk engine invariants | Size never makes loss-at-stop exceed risk; heat never exceeds cap; `HALTED` never yields an entry; rounding never increases risk | | Determinism and lookahead | Snapshot and families | Same inputs → identical snapshot hash; signals unchanged when future bars are removed | | Analysis | Indicator, structure and candle adapters; levels | Committed fixtures from the worker (TA-Lib 0.8.3) on recorded bars; indicators cross-checked with `pandas-ta-classic` after warm-up; no-future test (a leaky adapter given bars after t must fail; bar-by-bar replay = live events and `finalAt`); worker contract (valid JSON lines, restart after kill, `STALE` blocks new entries) | | Port contract | Every adapter of a port: venue data, execution, LLM, analysis, context, chart, notifier | The port's shared suite in tools/contract-tests passes on recorded fixtures; the same suite runs against the live testnet for execution adapters | | Testnet contract | Every order type the brokers use | GTX entry, algo STOP_MARKET with `closePosition`, reduce-only target, stop move (new then cancel), `/panic` flatten, 503 recovery by query, reconcile after kill -9 | | LLM replay eval | Guardian, briefs, chat, audits, vision | The gates below | Replay eval gates (≥ 3 seeds; ≥ 300 labelled events per guardian class)
| Metric | Applies to | Gate | | Recall of reference alert verdicts | Guardian | No drop beyond 2 pp | | Numbers not found in the snapshot | All prose | < 1% of emitted numbers | | Schema pass after one retry | All structured outputs | ≥ 99.5% | | Rule following (cites the invalidation level ID; never suggests size or stop) | Guardian, cards | No regression | | Seed agreement | Guardian, judge | No regression | | Judge flips when bull and bear order is swapped | Judge | Below a fixed rate (set from the baseline) | | Tool calls per answered question | Chat | Not higher than the token saving justifies | | Wilson lower bound > 50%; long/short gap < 10 pp | Chart vision | Both | Ledger checks. Before R1 exits, the ledger's statistics are recomputed by the Python sidecar on the same data and must match within rounding, and 20 trades are checked by hand end to end (fills, fees, funding, net R).
