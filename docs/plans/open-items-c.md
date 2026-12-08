# Open items, batch C (branch `oi-c`, 8 Dec 2026)

Handover notes for open items 25, 24, 13 and 5 of `docs/PROGRESS.md`. One commit per item. `docs/PROGRESS.md` is not
edited here; the coordinator folds these notes in at merge.

## Item 25: chat cards vs broker targets

**What changed.** A card can no longer be drafted with more targets than the broker places (tp1, tp2).

- Chat tool: `draft_plan_card.target_refs` is `max(2)` (`CHAT_MAX_TARGETS`), the tool description says "1 or 2
  target level refs", the system prompt says "with 1 or 2 targets". Prompt version bumped `chat@1` → `chat@2`
  (the tool list is part of the prompt).
- Risk engine: new reject code `TOO_MANY_TARGETS` (`MAX_TARGETS = 2` in `packages/risk/src/types.ts`). Every
  drafting path runs `checkDraft`, so a family template, a chat card or any future path with a third target is
  stored as a rejected card with that code, never sent for Approve. The fresh check at Approve runs it too, so a
  3-target card stored before this change is refused at Approve (`fresh risk check: TOO_MANY_TARGETS`) before the
  broker is called.
- Plan desk: `draftFromLevels` refuses 0 targets (`TARGETS: …`) and more than 2 (`TOO_MANY_TARGETS: 3 targets; the
  broker places at most 2 (tp1, tp2)`) before it reads levels, stores nothing and sends nothing. The web ticket and
  `suggestFromSignal` use the same constant.
- Web: `REJECT_WORDS.TOO_MANY_TARGETS` in `apps/web/src/components/ticket.ts`.

**Decisions.** Cap at 2 rather than let the broker merge tp3: merging would put a size on tp2 the risk engine never
saw. The broker keeps its own `TOO_MANY_TARGETS` throw as the last guard.

**Files.** `packages/llm/src/features/chat.ts`, `packages/risk/src/{types,check}.ts`, `packages/plan/src/desk.ts`,
`apps/web/src/components/ticket.ts`; tests `packages/llm/test/chat.test.ts`, `packages/risk/test/{check,properties}.test.ts`,
`packages/plan/test/desk.test.ts`.

**Tests.** Schema takes 2 refs and refuses 3, `maxItems` 2 in the JSON schema; risk case table has a
`TOO_MANY_TARGETS` case (the "a case for every code" test enforces it); desk: three refs → `TOO_MANY_TARGETS`, no
card, nothing sent; a pending card edited to three targets is refused at Approve with no trade opened.

**Left.** Nothing. PROGRESS: close item 25, note `chat@2` in the chat section.

## Item 24: funding backfill after a stream gap

**What changed.** Live funding still comes from `ACCOUNT_UPDATE` (`FUNDING_FEE`). On top of it, the broker now reads
the payments back from the venue when the stream may have missed some, and stores the ones it does not have.

- Port (shared file `packages/core/src/ports/venue.ts`): new `FundingPayment { instrument, amount, ts, ref }` and an
  optional `VenueExecution.fundingPayments?(instrument, from, to)`. Paper, spot and Hyperliquid do not implement it;
  the broker does nothing for them.
- Binance (`BinanceUsdmExecution.fundingPayments`): `GET /fapi/v1/income` with `symbol`, `incomeType=FUNDING_FEE`,
  weight 30, through the existing signed client and limiter at **data** priority (never the order reserve). 7-day
  windows (the docs page sets no cap; the windows keep calls small, as `userTrades` does), paged by time at 1,000
  rows, 89 days back at most (income keeps 3 months), USDT rows only, zero rows dropped, deduped on `tranId`.
- Broker (`TradeBroker.backfillFunding(from?)`, runs on the serial queue): for every active trade with an `openedAt`,
  reads `[max(openedAt, from), now]`, skips payments before the open, and skips a payment when a stored row is
  within `FUNDING_MATCH_MS` (60 s) of it, so a settlement already stored from the stream is not doubled. Writes an
  audit row `funding.backfill` with the payments and their `tranId`s.
- When it runs: the broker already subscribes to the user stream, so it watches the `status` events itself. First
  `connected` (startup) → backfill each trade from its open. `connected` after a `disconnected` → backfill from the
  gap start minus 5 minutes (`FUNDING_GAP_MARGIN_MS`). A failure raises the broker alert `FUNDING_BACKFILL_FAILED`.
  No server wiring was needed.

**Decisions.**
- Idempotency: the `funding_payments` key stays `(trade_id, funding_time)` (no migration). The stream event has no
  `tranId`, so the match against stream rows is by time (60 s window; funding settles at most hourly per symbol);
  a rerun inserts nothing because the same income row matches its own stored time. `tranId` is kept in the audit row.
- Stored with `rate` empty, like stream rows (the income row has no rate).

**Files.** `packages/core/src/ports/venue.ts` (shared), `adapters/venue-binance/src/execution.ts`,
`packages/broker/src/trade-broker.ts`; fake `adapters/venue-binance/test/fake-usdm.ts` (an income ledger that books
every `funding()` whether a socket is open or not, and `GET /fapi/v1/income`); tests
`adapters/venue-binance/test/{flows,execution}.test.ts`, `packages/broker/test/trade-broker.test.ts`.

**Tests.** On the fake: a settlement stored from the stream, a second one during a socket drop is backfilled on
reconnect (one income read, from 5 min before the drop), a rerun stores nothing, the closed trade's funding total
counts both; a restart stores two payments booked while the process was down, read from the trade's open; payments
before the open, on another symbol or zero are not stored. Adapter: windows, paging at 1,000, `tranId` dedup.
Paper: `backfillFunding()` is a no-op.

**Left.**
- A trade that **closed during the gap** keeps the funding total it closed with (the backfill covers active trades
  only). Recomputing a closed trade's result is a bigger change; the gap would have to span a settlement and a close.
- Not run against testnet (no keys here). The `ACCOUNT_UPDATE` time vs the income `time` of the same settlement is
  assumed within 60 s; check it on the next testnet night with a funding settlement and note it in S1-S2.

## Item 13: depth bands capped by the book size

**Finding (recorded 8 Dec 2026, public `fapi/v1/depth`).** On BTCUSDT a 500-level book reached 0.13% / 0.12% from
mid (bid / ask) and a 1,000-level book reaches only **0.29% / 0.28%**. 1,000 is the USDT-M maximum, so on BTC (and
likely ETH) neither band is ever reached: the bigger book raises the stored number but cannot make it exact. The
flag is what fixes the reading.

**What changed.**
- The watch-list depth sample (`depthSync`, every 60 s) and the radar-coin `freshenBook` read **1,000 levels**
  (`DEPTH_SAMPLE_LEVELS`, `apps/server/src/runtime.ts`). Weight (`depthLimit`, unchanged, matches the docs): USDT-M 20
  (was 10), spot 50 (was 25). 30 perp_core symbols ≈ 600 weight/min of the 2,400 USDT-M budget (data may use 80%).
- The radar's own depth sampler stays at **500 levels** (`RADAR_DEPTH_LEVELS`): it samples small caps across its whole
  band, which 500 levels reach; a miss is flagged like any other.
- `depthStats` (`apps/server/src/depth.ts`) returns `depth1PctCapped` / `depth2PctCapped`: the band's value comes
  from the thinner side; it is capped when that side's last level sits inside the band (the book was cut, so the true
  depth is at least the value). A cut deeper side does not cap the band (the thinner, complete side sets the minimum).
  A thin book that truly ends inside the band is flagged too ("at least" stays true; a book does not say why it ends).
  Hyperliquid's ~20-level `l2Book` is flagged by the same rule.
- New `storeDepthSample(market, instrument, book)` replaces the three copies of "depthStats + insert" in the server
  and the one in `tools/render-cost`.
- **Market migration `0010_depth_capped.sql`** (coordinator: renumber; there is no 0008 here): `depth_samples` gains
  `depth_1pct_capped`, `depth_2pct_capped` (INTEGER, default 0). `MarketRepo.insertDepthSample(…, capped?)` and
  `depthAt` → `depth1PctCapped`, `depth2PctCapped`.
- Snapshot: the liquidity block carries `depth1PctCapped: true` / `depth2PctCapped: true` only when set (an uncapped
  snapshot and its hash are unchanged). The plan and triage views print `depth_1pct=≥$10.8M`. **RENDER_VERSION 10 → 11**
  (rule: any change to the rendered text); goldens and the tests that pin `render_v=10` updated.
- Risk engine unchanged: `LIQ_BOOK_SHARE` and `ATTN_DEPTH_CAP` read the value, a lower bound, so they stay on the
  strict side, as before.
- `packages/db/test/db.test.ts`: the migration tests compare `user_version` with the last file's number instead of the
  file count, so a numbering gap (as here, until the merge) does not fail them.

**Files.** `packages/db/migrations/market/0010_depth_capped.sql` (new), `packages/db/src/market-repo.ts`,
`apps/server/src/{depth,runtime}.ts` (shared: server wiring), `packages/snapshot/src/{types,build,render}.ts`,
`tools/render-cost/src/cli.ts`; tests `apps/server/test/depth.test.ts` (+ fixture
`apps/server/test/fixtures/btcusdt-depth-1000.json`, the recorded book), `packages/snapshot/test/snapshot.test.ts`,
goldens, `packages/db/test/db.test.ts`, `packages/llm/test/{audit,brief}.test.ts`, `apps/server/test/http.test.ts`.

**Tests.** Synthetic books: exact bands, a cut deeper side that does not cap, a cut thinner side that caps, the
4 Dec BTC case (500 ticks: depth_1pct = depth_2pct, both capped). Recorded BTC 1,000-level book: more depth than its
first 500 levels, still both bands capped and equal. Snapshot: "≥" on the capped band only; an uncapped sample leaves
the snapshot as before.

**Left.**
- The radar's web row ("Spread · ±2% depth") reads `depth2_usd` from the radar features and shows no "≥": the
  flag would need a radar features version bump. Radar coins are small caps, so it should rarely be capped.
- If exact BTC/ETH bands are wanted, they need another source (a local book kept from the diff stream, or a sum of
  the book to the 1,000th level plus an estimate); not done.

## Item 5: card edit after a tap

**What changed.** A card that gets its answer now shows the outcome on the message that carried it and loses its
buttons, on Telegram and in the web inbox. The tap's reply message stays (it carries the detail), as before.

- Port (shared file `packages/core/src/ports/notifier.ts`): `MessageEdit { html }` and an optional
  `Notifier.editMessage?(key, edit)`: replace the text of the message(s) sent under `key` and remove their buttons;
  an unknown or forgotten key is a no-op.
- `AlertQueue.edit(key, edit)` (`packages/notify`): fans the edit out to every notifier that has `editMessage`, no
  cooldown or routing (it sends nothing new), failures logged, never thrown; returns the notifiers that took it.
- Telegram (`adapters/notify-telegram`): `TelegramApi` gains `editMessageText` / `editMessageCaption` (grammy: HTML
  parse mode, `reply_markup: { inline_keyboard: [] }` to drop the buttons; Telegram's 400 "message is not modified"
  is treated as done). The notifier remembers, per key and chat, the message that carries the buttons (the captioned
  photo, or the last text part when the card went as photo + text), last 500 keys, in memory. An edit over the limit
  (1,024 visible characters for a caption, 4,096 for text) keeps its first part, which is why the desk puts the
  outcome first. Edits go through the same per-chat pacer as sends.
- Web inbox (`apps/server/src/inbox.ts`, `packages/db/src/inbox-repo.ts`): `WebInbox.editMessage` → `InboxRepo.resolve`:
  every row with buttons under that key takes the new HTML and gets `answered_at` (so it leaves "Needs you" and its
  buttons stop working: `press` refuses an answered row); the changed row is pushed again as an `inbox` SSE event,
  which the web already merges by id. `InboxRepo.answer` now fills `answer_html` while it is empty, so a web press whose
  card the desk resolved during the press still records its reply. No migration.
- Web (`apps/web/src/components/InboxView.tsx`): an answered card with no reply text (tapped in Telegram, expired)
  shows no "Answered." box; its own text carries the outcome.
- Plan desk (`packages/plan/src/desk.ts`): new option `edit`. After a tap that settles the card: `APPROVED on
  <channel> · Executed on paper: trade …`, `REFUSED on <channel> · <reason>`, `REJECTED on <channel> · nothing
  traded.`; the expiry loop: `EXPIRED · not approved within 10 min; nothing traded.` (in the background; `edits()`
  resolves when they are done). The edited text is the outcome line, then the card without its validity line
  (`cardHtml(…, { resolved: true })`). A second tap, an unknown nonce or a web ticket's card (never sent) edits
  nothing visible. An edit failure is logged and never fails the decision.
- Server wiring (`apps/server/src/runtime.ts`, shared): `edit: (k, e) => alerts.edit(k, e)` on the PlanDesk.

**Decisions.** Edit by the alert key (`card:<id>`) rather than by the tapped message: the desk does not know message
ids, the key works for every notifier and for the expiry loop, which has no tap. Cost: after a restart Telegram has
forgotten the message ids (in memory), so a card sent before the restart keeps its buttons (a tap is refused as
before); cards live 10 minutes, so this is rare. The web inbox resolves by key from the DB, so it is not affected.

**Files.** `packages/core/src/ports/notifier.ts` (shared), `packages/notify/src/alert-queue.ts`,
`adapters/notify-telegram/src/{types,notifier,grammy}.ts`, `apps/server/src/inbox.ts`, `packages/db/src/inbox-repo.ts`,
`packages/plan/src/{desk,render}.ts`, `apps/server/src/runtime.ts` (shared), `apps/web/src/components/InboxView.tsx`;
contract suite `tools/contract-tests/src/notifier.ts` (new optional case, an `edited()` hook in the suite options);
tests `adapters/notify-telegram/test/{helpers,contract,reply,grammy}.test.ts`, `packages/notify/test/alert-queue.test.ts`,
`apps/server/test/inbox.test.ts`, `packages/plan/test/desk.test.ts`.

**Tests.** Contract: a keyed message takes the new text with no buttons, an unknown key edits nothing (Telegram runs
it through a paced wrapper on virtual time). Telegram: captioned card → `editMessageCaption` with an empty keyboard on
the wire, text card → `editMessageText`, "message is not modified" resolves, photo + text card edits the text
message, an over-long edit keeps its first part, every chat is edited, a failure everywhere throws. AlertQueue:
fan-out, no cooldown, failures swallowed. Web inbox: resolve by key, rows without buttons untouched, push again,
press reply after resolve. Desk: approved, refused (drift), rejected (web, wrong nonce first), expired, a second tap
edits nothing, a failing edit does not fail the reject.

**Left.** Not seen on a real Telegram chat (blocked here); the grammy payloads are checked against a fake fetch only.
Persisting the Telegram message ids (to edit cards sent before a restart) would need a table; not done.
