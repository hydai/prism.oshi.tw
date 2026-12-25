import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import reactPackage from 'react/package.json' with { type: 'json' };
import { nativeParserOptions, tseslint } from '../../tools/lint/typescript.mjs';

// The repo-root config ignores `admin/**`; this config owns `admin/ui`, so the two never overlap.
export default defineConfig([
  globalIgnores(['dist/**', 'node_modules/**']),
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      react.configs.flat.recommended,
      // `recommended-latest` is the React Compiler rule set (rules-of-hooks + exhaustive-deps
      // plus set-state-in-effect, refs, purity, etc.). It's on; a new finding gets fixed at
      // its root cause, not suppressed.
      reactHooks.configs.flat['recommended-latest'],
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
      parserOptions: {
        ...nativeParserOptions(import.meta.dirname),
        ecmaFeatures: { jsx: true },
      },
    },
    // The plugin's 'detect' path calls context.getFilename(), removed in ESLint 10.
    settings: { react: { version: reactPackage.version } },
    rules: {
      // A stale-closure dependency is a bug, not a note: `npm run check` must fail on it.
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // Both projects use the automatic JSX runtime. The test scripts explicitly
    // select tsconfig.tests.json and the project service finds it via tests/tsconfig.json.
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    extends: [react.configs.flat['jsx-runtime']],
  },
]);
