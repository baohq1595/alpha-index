import { defineConfig } from 'vitest/config';

// WP-32: `pnpm testnet-suite` runs only the testnet files (real network, a testnet key); `pnpm test` never does.
export default defineConfig({
  test: {
    include: ['adapters/*/testnet/**/*.testnet.ts'],
    testTimeout: 60_000,
    fileParallelism: false,
  },
});
