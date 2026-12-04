// Import boundaries and naming rules (design: Ports and adapters; WP-01, WP-38).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/** SDKs live only inside adapters/<name>. */
const SDKS = ['ccxt', '@binance/*', 'grammy', '@grammyjs/*', '@google/genai', 'openai', 'ws', '@nktkas/*', '@napi-rs/canvas', 'fflate', 'node:child_process', 'child_process'];
const sdkPatterns = SDKS.map((group) => ({ group: [group], message: 'SDKs stay inside adapters/<name>; use a port from @alpha/core.' }));
/** Venue and provider names never appear as literals outside adapters/ and config. */
const NAMES = 'binance|hyperliquid|bybit|okx|gemini|fireworks|deepseek|qwen|z\\.ai|zhipu|telegram|coinalyze|gmgn|dexscreener|alternative\\.me|coinmarketcap';
const nameRules = [
  { selector: `Literal[value=/(${NAMES})/i]`, message: 'Venue/provider names belong in adapters/ or config; core code reads capabilities.' },
  { selector: `TemplateElement[value.raw=/(${NAMES})/i]`, message: 'Venue/provider names belong in adapters/ or config; core code reads capabilities.' },
];
const drawnAtRule = { selector: 'Literal[value=/drawn_at/]', message: 'Decisions read structure_events by final_at, never drawn_at (D15). Only chart code may use drawn_at.' };

export default tseslint.config(
  { ignores: ['**/node_modules/**', 'apps/web/**', 'data/**', '**/.venv/**', '**/dist/**', '**/fixtures/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  // Deterministic modules and the LLM layer: ports only, no SDKs, no adapters, no venue names.
  {
    files: ['packages/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [...sdkPatterns, { group: ['@alpha/adapter-*'], message: 'packages/ import ports, never adapters.' }] }],
      'no-restricted-syntax': ['error', ...nameRules, drawnAtRule],
    },
  },
  {
    files: ['packages/db/src/market-repo.ts', 'packages/db/migrations/**'],
    rules: { 'no-restricted-syntax': ['error', ...nameRules] },
  },
  {
    // config defaults and fee_schedule seed rows are config data, not core logic
    files: ['packages/db/src/trading-repo.ts', 'packages/core/src/config.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  // The LLM layer has no path to the broker.
  {
    files: ['packages/llm/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [...sdkPatterns, { group: ['@alpha/adapter-*'], message: 'packages/ import ports, never adapters.' }, { group: ['@alpha/broker', '@alpha/broker/*'], message: 'The LLM layer has no import path to the broker (D6).' }] }],
    },
  },
  // The composition root and tools wire adapters by name but never import an SDK.
  {
    files: ['apps/server/**/*.ts', 'tools/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: sdkPatterns }] },
  },
  {
    files: ['**/test/**/*.ts'],
    rules: { 'no-restricted-syntax': 'off', '@typescript-eslint/no-explicit-any': 'off' },
  },
);
