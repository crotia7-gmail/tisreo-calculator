'use strict';
// Flat config: node-side files vs the browser classic scripts (model.js + app.js)
const js = require('@eslint/js');
const globals = require('globals');

const shared = {
  'indent': ['error', 2, { SwitchCase: 1 }],
  'quotes': ['error', 'single', { avoidEscape: true }],
  'semi': ['error', 'always'],
  'no-trailing-spaces': 'error',
  'eol-last': ['error', 'always'],
  'comma-dangle': ['error', 'only-multiline'],
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-irregular-whitespace': ['error', { skipStrings: true, skipTemplates: true }], // CJK UI text contains intentional full-width spaces
  'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
};

module.exports = [
  js.configs.recommended,
  {
    ignores: ['release/**', 'docs/**', 'node_modules/**'],
  },
  {
    files: ['server.js', 'build-exe.js', 'lint.js', 'eslint.config.js', 'test/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: Object.assign({}, globals.node),
    },
    rules: shared,
  },
  {
    files: ['app.js', 'model.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: Object.assign({}, globals.browser, {
        // page-level names the frontend relies on beyond the browser set
        structuredClone: 'readonly',
      }),
    },
    rules: shared,
  },
];
