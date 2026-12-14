import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pkg from '../package.json' with { type: 'json' };
import insight from '../examples/team-signups.posthog.json' with { type: 'json' };

const root = mkdtempSync(join(tmpdir(), 'FunnelLint consumer '));
const cwd = join(root, 'app');
const npm = process.env.npm_execpath;
assert.ok(npm, 'Use npm run test:package');
const node = process.execPath;
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(POSTHOG_|NODE_AUTH_TOKEN$|NPM_TOKEN$)/i.test(key)) delete env[key];
}
const runNpm = (...args) => execFileSync(node, [npm, ...args], { cwd, env, stdio: 'inherit', timeout: 180000 });
const bin = (...args) => runNpm('exec', '--offline', '--', 'funnellint', ...args);

try {
  mkdirSync(cwd);
  const data = execFileSync(node, [npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', root],
    { env, encoding: 'utf8' });
  const [archive] = Object.values(JSON.parse(data));
  assert.equal(archive.version, pkg.version);
  for (const { path } of archive.files) {
    assert.match(path, /^(dist\/[^/]+\.(js|d\.ts)|dist\/team-signups\.json|README.md|LICENSE|package.json)$/);
  }
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'local-signup', private: true, type: 'module' }));
  for (const name of ['run.mjs', 'app.html']) copyFileSync('examples/signup/' + name, join(cwd, name));
  runNpm('install', '--ignore-scripts', '--no-audit', '--no-fund', join(root, archive.filename),
    '@playwright/test@' + pkg.devDependencies['@playwright/test']);
  bin('demo', '--yes');
  bin('init', '--demo');
  bin('doctor');
  const cli = join(cwd, 'node_modules', 'funnellint', 'dist', 'cli.js');
  assert.equal(execFileSync(node, [cli, '--version'], { cwd, env, encoding: 'utf8' }).trim(), pkg.version);
  execFileSync(node, [cli, 'import-posthog', '-', '--out', 'funnel.json'], {
    cwd, env, input: JSON.stringify(insight),
  });
  execFileSync(node, ['run.mjs'], { cwd, env, stdio: 'inherit', timeout: 60000 });
  for (const [build, status] of [['candidate', 1], ['fixed', 0]]) {
    const check = spawnSync(node, [cli, 'check', build + '.json', '--json'], { cwd, env, encoding: 'utf8', timeout: 10000 });
    assert.equal(check.status, status, check.stderr);
    assert.equal(JSON.parse(check.stdout).status, status ? 'regression' : 'pass');
  }
  console.log('Verified installed package', archive.id);
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
