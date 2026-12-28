import { readdirSync } from 'node:fs';
import { builtinModules } from 'node:module';
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import kingdom from './tools/eslint/boundaries.js';

const root = import.meta.dirname;
const games = readdirSync(`${root}/games`, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
// One-word names, such as "vote", are usually ordinary words in platform code.
const ordinaryWords = games.filter((id) => !id.includes('-') && id !== 'werewolf');

// The engine is given time and randomness; it never reaches for them.
const impureGlobals = [
  'Date',
  'WebSocket',
  'crypto',
  'fetch',
  'global',
  'globalThis',
  'performance',
  'process',
  'self',
  'setInterval',
  'setTimeout',
  'window',
];

export default defineConfig(
  globalIgnores(['**/dist/', '**/test-results/', 'data/', 'installed-games/']),
  js.configs.recommended,
  tseslint.configs.recommended,
  { files: ['**/*.{js,mjs,cjs,jsx}'], languageOptions: { globals: globals.node } },
  { files: ['**/*.{js,jsx,ts,tsx}'], ...reactHooks.configs.flat.recommended },
  {
    files: ['packages/**', 'games/**'],
    plugins: { kingdom },
    rules: { 'kingdom/import-boundaries': ['error', { root }] },
  },
  // Games cannot switch the rules off with a comment.
  { files: ['games/**'], linterOptions: { noInlineConfig: true } },
  {
    files: ['packages/**'],
    ignores: ['**/*.test.{ts,tsx}', 'packages/harness/e2e/**'],
    rules: { 'kingdom/no-game-names': ['error', { games, ordinaryWords }] },
  },
  {
    files: ['packages/engine/src/**'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: builtinModules, patterns: ['node:*'] }],
      'no-restricted-globals': ['error', ...impureGlobals],
      'no-restricted-properties': ['error', { object: 'Math', property: 'random' }],
    },
  },
);
