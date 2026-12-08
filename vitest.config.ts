import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{apps,packages,adapters,tools}/*/test/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'apps/web/**'],
    // Timeouts for a loaded machine: the analysis-worker tests start Python (uv, TA-Lib, pandas) per file or per test,
    // which takes 10-20 s when every core is busy. Long CPU-bound loops wait a macrotask now and then (backtest runner,
    // analysis backfill, lookahead check, the signal tests' runs): a worker whose event loop is held for 60 s loses
    // its RPC to the main process (`Timeout calling "onTaskUpdate"`) even though every test passed.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
