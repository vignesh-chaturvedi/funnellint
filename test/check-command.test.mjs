import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sample from '../src/team-signups.json' with { type: 'json' };
import { connectClient } from './mcp-client.mjs';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const file = fileURLToPath(new URL('../src/team-signups.json', import.meta.url));

function run(args, input = '') {
  const result = spawnSync(process.execPath, [cli, ...args], {
    input, encoding: 'utf8', env: {}, timeout: 10_000,
  });
  assert.ifError(result.error);
  return result;
}

test('check reproduces MCP text and JSON with a distinct exit code per verdict', async t => {
  const client = await connectClient();
  t.after(() => client.close());
  for (const [input, status, exit] of [
    [{ ...sample, candidate: sample.baseline }, 'pass', 0],
    [sample, 'regression', 1],
    [{ ...sample, candidateComplete: false }, 'inconclusive', 2],
    [{ ...sample, baseline: [] }, 'inconclusive', 2],
  ]) {
    const expected = await client.callTool({ name: 'check_funnel', arguments: input });
    assert.equal(expected.structuredContent.status, status);
    const text = run(['check', '-'], JSON.stringify(input));
    assert.equal(text.status, exit);
    assert.equal(text.stderr, '');
    assert.equal(text.stdout, expected.content[0].text + '\n');

    const json = run(['check', '--json', '-'], JSON.stringify(input));
    assert.equal(json.status, exit);
    assert.equal(json.stderr, '');
    assert.deepEqual(JSON.parse(json.stdout), expected.structuredContent);
  }
});

test('check accepts file paths and the CLI help describes the exit codes', () => {
  const result = run(['check', file, '--json']);
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).issue.possibleRename, 'tier');
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /check <file\|->/);
  assert.match(help.stdout, /2 inconclusive/);
  assert.equal(run(['check', '--help']).stdout, help.stdout);
});

test('invalid input and unknown commands fail with no partial output or payload details', () => {
  for (const [args, input, reason] of [
    [['check', '-'], '{"private', /JSON/],
    [['check', '-'], JSON.stringify({ ...sample, funnel: { name: 'private', steps: [] } }), /funnel.steps/],
    [['check', '-', '--json'], JSON.stringify({
      ...sample, candidate: [{ event: 'start', properties: { private: [{}] } }],
    }), /candidate\[0\].properties/],
    [['check', file + '.missing'], '', /Cannot read/],
    [['check'], '', /exit codes/],
    [['check', '--unknown', file], '', /exit codes/],
    [['check', file, file], '', /exit codes/],
    [['check', '-', '--json', '--json'], '', /exit codes/],
    [['chek'], '', /exit codes/],
  ]) {
    const result = run(args, input);
    assert.equal(result.status, 3);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, reason);
    assert.doesNotMatch(result.stderr, /private|at file:/);
  }
});
