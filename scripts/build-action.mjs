import { readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

// A remote action runs directly from the checkout, before any npm install.
const target = 'action/index.cjs';
const license = readFileSync('node_modules/zod/LICENSE', 'utf8').trim();
const result = await build({
  entryPoints: ['src/github-action.ts'],
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  bundle: true,
  minify: true,
  banner: { js: `/*! Includes Zod\n${license}\n*/` },
  write: false,
});
const bundle = result.outputFiles[0].text;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== bundle) {
    console.error('The GitHub Action is out of date. Run npm run build:action and commit action/index.cjs.');
    process.exitCode = 1;
  }
} else {
  writeFileSync(target, bundle);
}
