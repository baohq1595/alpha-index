# Open items, lane A (8 Dec 2026)

Branch `oi-a`, cut from `main` at 59de2b0. Four items from `docs/PROGRESS.md` "Open items and known issues":
26 (spot desk in the server), 30 (Hyperliquid-only live without Binance keys), 27 (faster spot gap guard) and the
"instruments listed after startup" part of 12. PROGRESS.md is not edited here; the coordinator folds these notes in.

## Commits

| Commit | Item |
| --- | --- |
| `a200b56` | 30: Binance keys and the Binance live guard only with a Binance execution venue |
| `c702cf3` | 26: a desk per execution venue, spot included; paper spot long only; spot listing dates |
| `5e5eaf5` | 27: the spot gap guard runs on the price stream |
| `494e923` | 12 (part): instruments listed after startup reach running desks |

No migration was needed.

## Item 30: a Hyperliquid-only live setup needs no Binance keys

What changed:

- Config asks for `BINANCE_TRADE_KEY`, `BINANCE_TRADE_SECRET`, `BINANCE_READ_KEY` and `BINANCE_READ_SECRET` only
  when `MODE=live` and `EXECUTION_VENUES` holds a Binance venue (`isBinanceVenue`: an id starting `binance-`,
  exported from `@alpha/core` config, the one file allowed to name venues).
- `liveGuard` takes `restBases` (one REST base per Binance market that executes: `usdm`, `spot`) instead of one
  `restBase`. Empty: the trade-key, host and key-restriction checks are skipped; the common checks (confirm,
  `live.db`, owner-set `risk_config`, starting equity) still run.
- With Binance markets, each one's host is checked against its network (spot: `api.binance.com` live,
  `demo-api.binance.com` testnet), and the trade key must allow futures for USDT-M and spot trading
  (`enableSpotAndMarginTrading`) for spot. Failure texts now name the market ("the usdm execution host is ...").
- `binanceExecutionMarkets(cfg)` in `apps/server/src/live-desk.ts` maps `EXECUTION_VENUES` to Binance markets.

Files: `packages/core/src/config.ts`, `packages/core/test/core.test.ts`, `apps/server/src/live-guard.ts`,
`apps/server/src/live-desk.ts`, `apps/server/test/live-guard.test.ts`.

Tests: config both directions (Hyperliquid only loads without keys; `binance-usdm`, `binance-spot` and a mix each need
all four keys); guard both directions (no Binance market: no key/host/restriction check and no restriction call; with
one: keys required again); spot host and spot permission; `runLiveGuard` on a Hyperliquid-only live config passes and
never calls Binance (a fetch that throws is never reached).

## Item 26: the spot desk in the server

What changed:

- `apps/server/src/desks.ts` (new): `deskVenues(cfg)` picks the desks, perps first (the first desk takes `/plan SYMBOL`
  without a venue and the account-wide reads); `paperCapabilities(kind)`; `VENUE_KINDS`, `isPerpKind` moved here from
  `runtime.ts`.
- `runtime.ts` `startDesks` builds one desk per venue from `deskVenues`:
  - **paper:** every perp and spot venue in `VENUES` (default `binance-usdm,binance-spot`, so a default paper desk
    now also runs a spot paper desk);
  - **live:** every execution venue: Binance USDT-M, Binance spot (new) and Hyperliquid. The live spot desk is
    `spotLiveExecution` (new, `live-desk.ts`: limiter, signed client, WebSocket API user stream, instruments read from
    the market DB at each call), a `Reconciler` with `holdings: 'balance'` every 30 s and after a stream reconnect, and a
    clock-offset upkeep (`time-sync:<venue>`). `LiveVenue.execution.accountMode` is optional (spot has none; the risk
    check's `ACCOUNT_MODE` is perps only, and `sources.accountMode` returns null so the turnover cap still counts spot).
- Routing needed no new code: `/plan venue:SYMBOL`, card buttons, the web ticket and `/panic` already go through the
  `desks` map by venue (WP-45). Heat, equity and the daily and weekly loss limits count every desk because all desks
  share one `BrokerStore`.
- **Paper spot** (`PaperExecution`, `packages/broker`): `prepare` on a spot instrument only registers it (no leverage
  or margin mode, like the venue). A spot sell sells only coins held: refused with `BALANCE_INSUFFICIENT` when nothing
  is held (the reason name the spot adapter uses), clipped to the holding when it fills, and expired when the holding
  is gone (the venue ends an OCO's other leg the same way). Paper has no order lists, so the broker sends the stop
  (`stop_market`, working on the last price) and the target (`LIMIT_MAKER`-like GTX) as two orders.
- **Spot prices on paper:** spot has no mark; the spot stream's price is the miniTicker last price, so the server feeds
  a spot paper desk through `onTrade` (last-price stops trigger, resting limits it crosses fill) instead of
  `onMarkPrice`. Perp paper desks are unchanged.
- **Fees and funding:** the seeded `fee_schedule` rows for `binance-spot` (0.1% maker and taker) apply; paper books the
  fee in the quote asset (the venue takes a buy's fee in the coin; the broker handles both). No funding: the
  derivatives sync skips non-perp venues, as before.
- **Long only, in two places:** the risk engine has two new codes, `SPOT_LONG_ONLY` (a short on a spot instrument) and
  `SPOT_CASH` (spot pays the notional in full: refused above the free cash, which is equity less what open trades
  hold at their leverage). `TradeBroker.openTrade` also throws `SPOT_LONG_ONLY` (a live short would sell the owner's own
  coins).
- **Spot listing dates:** spot exchangeInfo has no onboard date, so the listing-age check refused every spot long
  (`EVENT_LISTING_AGE: listing date unknown`; found on the scratch run). `BinanceVenueData.listedAt` (new) reads the
  first daily candle; the server records it as the listing for watched spot coins (as WP-45 does for Hyperliquid) and,
  for a ticket on any other coin, in `freshenBook` before the preview or place.

Decisions where the design is silent:

- Paper spot desks run for every spot venue in `VENUES`, not only `EXECUTION_VENUES`, as perps do since WP-45. No family
  trades spot today (the families' universes are `perp_core` / `perp_all`, empty on spot), so a spot paper desk only
  takes manual tickets and `/plan binance-spot:SYM` (which finds no signal). If the owner does not want it, remove
  `binance-spot` from `VENUES`.
- Paper desks still run no reconciler (paper is in memory; after a restart it holds no positions, so a reconciler would
  flag every open trade). Only live desks reconcile, spot included.
- Spot paper fee in quote, not base: simpler, and the cost per trade is the same at the fill price.

Files: `apps/server/src/desks.ts` (new), `apps/server/src/runtime.ts`, `apps/server/src/live-desk.ts`,
`packages/broker/src/paper-execution.ts`, `packages/broker/src/trade-broker.ts`, `packages/risk/src/check.ts`,
`packages/risk/src/types.ts`, `adapters/venue-binance/src/venue-data.ts`; tests `apps/server/test/spot-desk.test.ts`
(new), `packages/risk/test/{check,properties,helpers}.ts`, `adapters/venue-binance/test/venue-data.test.ts`.

Tests (`apps/server/test/spot-desk.test.ts`):

- `deskVenues`: paper default → USDT-M then spot; any order in `VENUES` → perps first; live → only execution venues.
- Paper spot desk next to a perp desk on one trading DB, through `PlanDesk.placeTicket`: the spot taker fee from
  `fee_schedule`; no leverage on the card; the stop works on the last price (a mark below it does nothing, a trade
  below it closes the trade `stop`); the target leg expires with the holding (never short); a target fill closes it and
  ends the stop; a short ticket is refused `SPOT_LONG_ONLY` and a short card by the broker; paper refuses a sell with
  nothing held; heat and the open loss today count both desks.
- Live spot desk on the fake spot exchange through `spotLiveExecution`: OPOCO bracket via the broker, the balance
  reconciler adopts nothing (the owner's 2 ETH), `/panic` sells only the trade's coins.
- Mutation check: with the paper spot-sell clipping disabled, 3 of these tests fail.
- Risk: a case for each new code, and a spot long sized with no leverage and refused one dollar above the free cash.

Scratch-server runs (port 8792, empty temp `DATA_DIR`, generated `ADMIN_TOKEN`, `NOTIFIERS=`, no context sources, no
radar, no Alpha watch, no LLM; public Binance market data only):

- `VENUES=binance-usdm,binance-spot`: both paper desks ready (USDT-M 565 instruments, spot 1,387); first-candle listing
  dates for the 2 watched spot coins. Web ticket short on `binance-spot:ETHUSDT` → `SPOT_LONG_ONLY`; long placed →
  open, entry fill fee 0.1% in USDT, `sl` `stop_market` on `last`, `tp1` resting; `/api/desk` heat 0.25%;
  `/plan binance-spot:ETHUSDT` routed to the spot desk ("no recent signal"); `/api/panic` closed the spot trade
  (`panic`), stop and target expired.
- `VENUES=binance-spot,binance-usdm` on a new data dir: the USDT-M desk is still first (`/plan BTCUSDT` → USDT-M); a spot
  ticket preview on an unwatched coin (SOLUSDT) is `ok` (its listing date recorded on the preview).

Left open:

- No family trades spot, by design of this item. A spot family needs a spot universe (`perp_core` is perps).
- A live spot desk was not run against the spot demo from the server (no keys used here; `pnpm testnet-suite` covers
  the execution itself).
- `job('reconcile')` is one job name for every live desk (health shows the last one to run); unchanged from WP-46.

## Item 27: the spot gap guard on the price stream

What changed:

- `TradeBroker.onPrice(instrument, price)` (new): on order-list venues (spot), an open trade whose last stop is still
  working while the price is strictly beyond the stop-limit's **limit** price is closed at once: the stop is queried
  first (one that started filling is left to act and the trade is synced), otherwise `STOP_GAPPED` alert, audit
  `stop.gapped`, cancel the stop and sell at market (the existing `emergency` path), then a sync.
- Cheap per tick: an in-memory map (instrument → trade, side, limit) rebuilt after every broker step (`serial`), so the
  stream does no DB read. Only stops whose limit was read back from the venue are guarded (before that the 10 s path
  still applies). One close per trade however many ticks arrive while it is queued.
- The server calls `broker.onPrice` on every price event of the desk's venue (spot: the miniTicker last price, about
  1 s). On perp venues it is a no-op (not an order-list venue).
- The old sync-driven check (`stopFillMs`, 10 s past the trigger) stays: it covers a price between trigger and limit
  where the stop-limit should fill but does not.

Files: `packages/broker/src/trade-broker.ts`, `apps/server/src/runtime.ts`; test in
`adapters/venue-binance/test/spot.test.ts`.

Tests (fake spot exchange): a price through the trigger but above the limit changes nothing; a gap to 93 (limit 94.05)
closes the trade `emergency` with one `STOP_GAPPED`, no clock wait and no sync, flat, no open orders; a second tick
while queued and a tick after the close do nothing; a stop that the venue already filled is booked as a `stop` exit with
no `STOP_GAPPED`. Mutation check: with `onPrice` disabled both tests fail.

Decision: "beyond the stop-limit price" is read as beyond the limit (the price at which the resting stop-limit can no
longer fill), not the trigger.

## Item 12 (part): instruments listed after startup

What changed:

- `TradeBroker.addInstruments` and `PaperExecution.addInstruments` (new): upsert instruments of their own venue (others
  ignored). A changed status replaces the old row, so a coin halted since startup refuses new entries on paper.
- `syncDeskInstruments` (`desks.ts`) hands an exchange-info sync's list to a desk's broker and paper venue; the
  server's instrument job (`loadInstruments`, every `exchangeInfoSyncMs`) calls it when the sync added an instrument or
  changed a status. The live spot execution already reads instruments from the market DB at each call; the broker map
  was the gate for every venue.

Files: `packages/broker/src/trade-broker.ts`, `packages/broker/src/paper-execution.ts`, `apps/server/src/desks.ts`,
`apps/server/src/runtime.ts`; test in `apps/server/test/spot-desk.test.ts`.

Test: a coin stored after the desk started is `UNKNOWN_INSTRUMENT` to the broker; after the sync hands it over it opens
and closes a paper trade; another venue's instruments are ignored; a later halt makes paper refuse an entry
(`INSTRUMENT_NOT_TRADING`).

Left open from item 12: the rest of it (paper reconciliation, the backtest runner sizing through `checkDraft`, a run
on live signals).

## Shared files touched (for the merge)

- `packages/risk/src/types.ts` (`REJECT_CODES`: `SPOT_LONG_ONLY`, `SPOT_CASH` appended), `packages/risk/src/check.ts`,
  risk tests (`properties.test.ts` lists the two spot codes as not drawn by the generator).
- `packages/broker/src/trade-broker.ts` (`onPrice`, `addInstruments`, spot short refusal, `serial` refreshes the gap
  lookup), `packages/broker/src/paper-execution.ts` (spot `prepare`, spot sells, `addInstruments`).
- `packages/core/src/config.ts` (`isBinanceVenue`, conditional Binance keys).
- `adapters/venue-binance/src/venue-data.ts` (`listedAt`).
- `apps/server/src/runtime.ts` (desk start, paper spot price feed, `onPrice`, listing dates, instrument sync),
  `live-desk.ts`, `live-guard.ts` (`LiveGuardInput.restBase` → `restBases`).

## Checks

- `pnpm check`: typecheck and lint clean. Tests 978 of 981 on the last full run; the 3 failures were
  `packages/signals/test/trend_1_1.test.ts` timing out at 20 s while the laptop's load average was 55 to 140 (other
  lanes running); that file passes alone (4 of 4) after each run, and no change here touches it.
- New or changed tests: config 1, live guard 4, risk 3, venue data 1, spot broker 2, spot desk 9.
