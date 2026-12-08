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
