import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import insight from '../examples/team-signups.posthog.json' with { type: 'json' };
import sample from '../src/team-signups.json' with { type: 'json' };

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const input = JSON.stringify(insight);

function run(args, stdin = input, env = {}) {
  const result = spawnSync(process.execPath, [cli, 'import-posthog', ...args], {
    input: stdin, encoding: 'utf8', env, timeout: 10_000,
  });
  assert.ifError(result.error);
  return result;
}

test('the import command prints only JSON and never overwrites an existing file', t => {
  const directory = mkdtempSync(join(tmpdir(), 'funnellint-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const output = join(directory, 'team.json');
  const args = ['-', '--out', output];
  for (const invalid of ['{bad-json', '"SignUp42"', '{"query":{"kind":"TrendsQuery"}}']) {
    const failed = run(args, invalid);
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, '');
    assert.doesNotMatch(failed.stderr, /bad-json|POSTHOG_HOST/);
    assert.equal(existsSync(output), false);
  }

  const printed = run(['-']);
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stderr, '');
  assert.deepEqual(JSON.parse(printed.stdout), { schemaVersion: 1, ...sample.funnel });
  const written = run(args);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(written.stdout, '');
  const repeat = run(args, JSON.stringify({ ...insight, name: 'Different' }));
  assert.equal(repeat.status, 1);
  assert.match(repeat.stderr, /already exists/);
  assert.equal(readFileSync(output, 'utf8'), printed.stdout);
});

test('the import command rejects malformed arguments and insecure host configuration', () => {
  const usage = run(['-', '--out']);
  assert.equal(usage.status, 1);
  assert.match(usage.stderr, /Usage/);
  const invalid = run(['42'], '', {
    POSTHOG_HOST: 'http://example.test',
    POSTHOG_PROJECT_ID: '7',
    POSTHOG_PERSONAL_API_KEY: 'synthetic-key',
  });
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, '');
  assert.match(invalid.stderr, /HTTPS/);
  assert.doesNotMatch(invalid.stderr, /synthetic-key/);
});
