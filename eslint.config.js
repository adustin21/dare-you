import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores(['dist']),
  js.configs.recommended,
  { languageOptions: { globals: { __VERSION__: 'readonly' } } },
  { files: ['src/main.js', 'src/ui/**'], languageOptions: { globals: globals.browser } },
  {
    files: ['src/sw.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.serviceworker, __SHELL__: 'readonly' } },
  },
  {
    // The logic never touches the page: only these two browser globals, and nothing from the UI.
    files: ['src/logic/**'],
    languageOptions: { globals: { localStorage: 'readonly', console: 'readonly' } },
    rules: { 'no-restricted-imports': ['error', { patterns: ['**/ui/**'] }] },
  },
  { files: ['*.config.js'], languageOptions: { globals: globals.node } },
  prettier,
]);
