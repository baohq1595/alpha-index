# Alpha Index: notes for coding sessions

Start with `docs/PROGRESS.md`: what is built, decisions that differ from the design, open items and the next
work packages. The plan of record is `docs/design/build-plan.md`; the design is `docs/design/design.md`.

Rules:

- Keep `docs/PROGRESS.md` current: when a WP lands, a decision changes or an open item closes, update it in
  the same commit.
- `pnpm check` (typecheck + lint + tests) must pass before a commit. Web tests: `pnpm --filter @alpha/web exec
  vitest run`. Worker tests: `uv run pytest` in `apps/analysis-worker`.
- Boundaries are enforced by lint: SDKs, child processes and venue/provider names only in `adapters/`;
  `packages/` uses ports from `packages/core/src/ports`; `packages/llm` never imports `@alpha/broker`.
- Money, prices and sizes are `Decimal` from `@alpha/core`, never JS numbers. Times are UTC epoch ms from an
  injected `Clock`.
- Indicators and price action come from the libraries in the analysis worker (TA-Lib, smartmoneyconcepts,
  marketprofile); never compute them in TypeScript or with the LLM.
- Never log or print secrets; crashes go through the logger. `.env` stays mode 600 and git-ignored.
- Signal and family work starts from the price action wiki (`knowledge/price-action/`, read its `CLAUDE.md`):
  check `wiki/rulebook.md` for what was already tested, register every new rule as an experiment, and file the
  result back into the wiki. The workflow is the `edge-research` skill (`.claude/skills/edge-research/SKILL.md`).
- **Principles check at every stage (owner rule, 9 Dec 2026).** Any trading-signal work (brainstorming, a new family
  or filter, radar scores, exit/thesis checks, implementation, backtests and paper reviews) is cross-checked against
  the wiki's trading principles, and the answer says which pages it checked and where the idea agrees or conflicts:
  - **Brainstorm:** cite the principle pages behind the idea (`six-principles-of-future-direction`,
    `market-structure`, `strength-and-weakness`, `order-flow-and-urgency`, `effective-vs-ineffective-strategies`,
    `crypto-adaptation`, `crypto-backtest-evidence`) and check `rulebook.md` for a past test of it.
  - **Implementation:** stops, targets, sizing and entries follow `stop-placement`, `targets`, `entry-methods`,
    `money-management` and `expectancy`, or the deviation is marked **our choice** with a reason.
  - **Testing:** judge with costs, both halves and the trial ledger as the wiki requires; a result that contradicts
    a principle page is either a new lesson filed into that page or a bug to find, never ignored.
- Commits: one per WP, short one-line messages, no Co-Authored-By trailer.
