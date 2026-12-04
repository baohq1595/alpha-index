# Alpha Index

Personal crypto trading desk: Binance USDT-M perps, spot and Alpha watch, a paper desk with a cost-aware edge
ledger, and an AI copilot that reads results but never sets size, stops or triggers.

- **Status and handover: [`docs/PROGRESS.md`](docs/PROGRESS.md)**: what is built, decisions, open items, next work.
- Design: `docs/design/design.md` (exported from the Technical Design doc) and `docs/design/build-plan.md`.
- Stack: Node 24 + TypeScript (tsx), SQLite (`node:sqlite`), pnpm workspace; a Python 3.12 analysis worker
  (TA-Lib, smartmoneyconcepts, marketprofile) under `apps/analysis-worker`.

```bash
pnpm install
uv sync --project apps/analysis-worker
pnpm check          # typecheck + lint (import boundaries) + tests
```

Layout follows the design: `packages/` (deterministic modules, ports only), `adapters/` (every SDK and venue
name lives here), `apps/` (server, web, analysis worker), `tools/` (backfill, contract suites).
