'use strict';
// Style check entry: npm run lint | npm run lint:fix
// Frontend is plain classic scripts (model.js + app.js), so ESLint runs directly.
const { ESLint } = require('eslint');

const FIX = process.argv.includes('--fix');

async function main() {
  const eslint = new ESLint({ fix: FIX });
  const results = await eslint.lintFiles(['app.js', 'model.js', 'server.js', 'build-exe.js', 'lint.js', 'eslint.config.js', 'test/**/*.js']);
  if (FIX) await ESLint.outputFixes(results);
  const formatter = await eslint.loadFormatter('stylish');
  const text = formatter.format(results);
  if (text.trim()) console.log(text);
  const errors = results.reduce((n, r) => n + r.errorCount, 0);
  const warnings = results.reduce((n, r) => n + r.warningCount, 0);
  console.log(`lint: ${errors} error(s), ${warnings} warning(s)`);
  process.exit(errors ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
