// Import boundaries and naming rules (design: Ports and adapters; WP-01, WP-38).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/** SDKs live only inside adapters/<name>. */
const SDKS = ['ccxt', '@binance/*', 'grammy', '@grammyjs/*', '@google/genai', 'openai', 'ws', '@nktkas/*', '@napi-rs/canvas', 'fflate', 'node:child_process', 'child_process'];
const sdkPatterns = SDKS.map((group) => ({ group: [group], message: 'SDKs stay inside adapters/<name>; use a port from @alpha/core.' }));
/** Venue and provider names never appear as literals outside adapters/ and config. */
const NAMES = 'binance|hyperliquid|bybit|okx|gemini|fireworks|deepseek|qwen|z\\.ai|zhipu|telegram|coinalyze|gmgn|dexscreener|goplus|alternative\\.me|coinmarketcap';
const nameRules = [
  { selector: `Literal[value=/(${NAMES})/i]`, message: 'Venue/provider names belong in adapters/ or config; core code reads capabilities.' },
  { selector: `TemplateElement[value.raw=/(${NAMES})/i]`, message: 'Venue/provider names belong in adapters/ or config; core code reads capabilities.' },
];
/** Test helpers are exported as `@alpha/<pkg>/testing` for other packages' tests; source code never imports them. */
const testingPattern = { group: ['@alpha/*/testing'], message: 'Test helpers (@alpha/<pkg>/testing) are for tests only.' };
const drawnAtRule = { selector: 'Literal[value=/drawn_at/]', message: 'Decisions read structure_events by final_at, never drawn_at (D15). Only chart code may use drawn_at.' };

export default tseslint.config(
  { ignores: ['**/node_modules/**', 'apps/web/**', 'data/**', '**/.venv/**', '**/dist/**', '**/fixtures/**', 'knowledge/*/site/**'] },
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
  // The one exception to "no child_process outside adapters": the testnet run button starts the repo's own
  // tools/testnet-nightly/run.sh (fixed path, no input from the request). GitHub runners get HTTP 451 from the venue.
  {
    files: ['apps/server/src/testnet-runs.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: sdkPatterns.filter((p) => !p.group[0].includes('child_process')) }] },
  },
  // A separate rule from no-restricted-imports, so the per-area import rules above stay as they are.
  {
    files: ['{apps,packages,adapters,tools}/*/src/**/*.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [testingPattern] }] },
  },
  // The chat tools (WP-25) are read-only: no value import of the broker or the desk, and no call that could approve,
  // execute, place or cancel. draft_plan_card goes through PlanDesk.draftFromLevels, which only drafts.
  {
    files: ['apps/server/src/chat.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [testingPattern], paths: [
        { name: '@alpha/broker', allowTypeImports: true, message: 'Chat tools are read-only: types only from the broker.' },
        { name: '@alpha/plan', importNames: ['PlanDesk', 'deskCommands', 'stateCommands', 'manageExits'], allowTypeImports: true, message: 'Chat tools are read-only: no desk commands.' },
      ] }],
      'no-restricted-syntax': ['error', {
        selector: 'CallExpression[callee.property.name=/^(approve|decline|execute|onSignal|planSymbol|sendForApproval|placeOrder|place|cancel|cancelAll|close|closeTrade|flatten|halt|resume|setStatus)$/]',
        message: 'Chat tools are read-only: they may draft a card (draftFromLevels) but never act on orders, trades or state.',
      }],
    },
  },
  {
    files: ['**/test/**/*.ts', '**/testnet/**/*.ts', 'vitest.*.ts'],
    rules: { 'no-restricted-syntax': 'off', '@typescript-eslint/no-explicit-any': 'off' },
  },
);
