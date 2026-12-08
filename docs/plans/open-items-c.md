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
