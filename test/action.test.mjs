import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sample from '../src/team-signups.json' with { type: 'json' };

function run(t, input, mode, file = 'signup check.json') {
  const directory = mkdtempSync(join(tmpdir(), 'funnellint-action-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const workspace = join(directory, 'workspace');
  mkdirSync(workspace);
  // Run the committed file in isolation, without a checkout or installed packages.
  copyFileSync(new URL('../action/index.cjs', import.meta.url), join(directory, 'index.cjs'));
  writeFileSync(join(workspace, 'signup check.json'), typeof input === 'string' ? input : JSON.stringify(input));
  writeFileSync(join(directory, 'outside.json'), JSON.stringify(sample));
  if (file === 'link.json') symlinkSync(join(directory, 'outside.json'), join(workspace, file));
  const output = join(directory, 'output');
  const summary = join(directory, 'summary');
  const child = spawnSync(process.execPath, ['index.cjs'], {
    cwd: directory, encoding: 'utf8', timeout: 10_000,
    env: {
      GITHUB_WORKSPACE: workspace, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary,
      INPUT_FILE: file, 'INPUT_FAIL-ON': mode,
    },
  });
  assert.ifError(child.error);
  assert.equal(child.stderr, '');
  const read = path => existsSync(path) ? readFileSync(path, 'utf8') : '';
  return { exit: child.status, log: child.stdout, output: read(output), summary: read(summary) };
}

test('the standalone action defaults to warnings and enforces each failure policy', t => {
  for (const [input, status, issue, exits] of [
    [{ ...sample, candidate: sample.baseline }, 'pass', ['', '', ''], [0, 0, 0]],
    [sample, 'regression', ['candidate', '2', 'missing_property'], [0, 1, 1]],
    [{ ...sample, candidateComplete: false }, 'inconclusive', ['candidate', '', 'incomplete_trace'], [0, 0, 1]],
    [{ ...sample, baseline: [] }, 'inconclusive', ['baseline', '', 'missing_trace'], [0, 0, 1]],
  ]) {
    for (const [index, mode] of [undefined, 'regression', 'non-pass'].entries()) {
      const result = run(t, input, mode);
      assert.equal(result.exit, exits[index]);
      assert.equal(result.output, `status=${status}\ntrace=${issue[0]}\nstep=${issue[1]}\nreason=${issue[2]}\n`);
      assert.ok(result.summary.includes('FunnelLint · ' + status));
      if (status === 'pass') assert.doesNotMatch(result.log, /::/);
      else assert.match(result.log, result.exit ? /^::error / : /^::warning /);
      if (status === 'regression') {
        assert.match(result.summary, /signup_completed[\s\S]*plan[\s\S]*tier/);
        assert.doesNotMatch(result.summary, /team/i);
      }
    }
  }
});

test('job output excludes values and arbitrary labels', t => {
  const event = 'private\n# heading';
  const key = 'private *key*';
  const result = run(t, {
    funnel: { name: 'private', steps: [{ event, filters: { [key]: 'expected-secret' } }] },
    baseline: [{ event, properties: { [key]: 'expected-secret' } }],
    candidate: [{ event, properties: { [key]: 'actual-secret' } }],
  }, 'never');
  assert.equal(result.exit, 0);
  assert.match(result.output, /reason=property_mismatch/);
  assert.doesNotMatch(JSON.stringify(result), /private|secret|heading/);
});

test('bad configurations and invalid files fail in warning mode and produce no verdict', t => {
  for (const [input, mode, file] of [
    ['{private', 'never'],
    [{ funnel: { name: 'private', steps: [] } }, 'never'],
    [sample, 'unknown'],
    [sample, 'never', ''],
    [sample, 'never', 'missing.json'],
    [sample, 'never', '../outside.json'],
    [sample, 'never', 'link.json'],
    [sample, 'never', '.'],
  ]) {
    const result = run(t, input, mode, file);
    assert.equal(result.exit, 1);
    assert.match(result.log, /^::error title=FunnelLint::/);
    assert.doesNotMatch(result.log, /private|outside.json/);
    assert.equal(result.output, '');
    assert.equal(result.summary, '');
  }
});
