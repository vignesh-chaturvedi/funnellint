import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import insight from '../examples/team-signups.posthog.json' with { type: 'json' };
import sample from '../src/team-signups.json' with { type: 'json' };

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const { baseline, candidate } = sample;
const token = 'synthetic-private-token';
function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'signup test '));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function run(args, status, env = {}, input = '') {
    const child = spawnSync(process.execPath, [cli, ...args], { cwd, input, env, encoding: 'utf8', timeout: 10000 });
    assert.ifError(child.error);
    const output = child.stdout + child.stderr;
    assert.doesNotMatch(output, /synthetic-private-token/);
    assert.equal(child.status, status, output);
    return output;
  }
  return { cwd, run, file: join(cwd, 'funnellint.json') };
}

test('a fresh project can demonstrate, diagnose and check without network access', t => {
  const { run, file } = project(t);
  assert.match(run(['demo'], 0), /REGRESSION[\s\S]*tier[\s\S]*PASS/);
  assert.match(run(['doctor'], 3), /init/);
  assert.match(run(['init'], 3), /--demo/);
  run(['init', '--demo'], 0);
  assert.match(run(['init', '--insight', 'https://us.posthog.com/project/7/insights/SignUp42'], 3), /already exists/);
  assert.deepEqual(JSON.parse(readFileSync(file)), { version: 1, source: 'demo' });
  assert.match(run(['doctor'], 0), /Offline/);
  run(['doctor', '--live'], 3);
  const args = ['check', '--configured', '-', '--json'];
  for (const [data, status] of [[{baseline, candidate}, 1], [{baseline, candidate: baseline}, 0],
    [{baseline, candidate, candidateComplete: false}, 2]]) {
    const report = JSON.parse(run(args, status, {}, JSON.stringify(data)));
    assert.equal(report.status, ['pass', 'regression', 'inconclusive'][status]);
  }
  for (const data of [sample, {baseline}, {baseline, candidate, key: token}]) {
    run(args, 3, {}, JSON.stringify(data));
  }
  writeFileSync(file, JSON.stringify({ version: 1, source: 'demo', key: token }));
  run(['doctor'], 3);
  run(['check', '--configured', '--configured', '-'], 3);
});

test('credentials, fragments and ambiguous links stay out of the config', t => {
  const { run } = project(t);
  const link = 'https://us.posthog.com/project/7/insights/SignUp42';
  for (const input of [token, link + '?token=' + token, link + '#secret', link.replace('https:', 'http:'),
    link.replace('us.', token + '@us.'), link.replace('/7/', '/0/'), link + '/edit']) {
    run(['init', '--insight', input], 3);
  }
  run(['init', '--insight', link], 0);
  assert.match(run(['doctor'], 3), /POSTHOG_PERSONAL_API_KEY/);
  const env = { POSTHOG_PERSONAL_API_KEY: token, POSTHOG_PROJECT_ID: '7', POSTHOG_HOST: 'https://eu.posthog.com' };
  assert.match(run(['doctor', '--live'], 3, env), /configured PostHog/);
  assert.match(run(['doctor'], 0, { ...env, POSTHOG_HOST: 'https://us.posthog.com' }), /No request sent/);
});

test('a simulated PostHog project exposes a read-only filtered funnel to a fresh CLI', async t => {
  const { cwd, file, run } = project(t);
  const requests = [];
  const server = createServer((req, res) => {
    requests.push([req.method, req.url, req.headers.authorization === 'Bearer ' + token]);
    res.end(JSON.stringify(insight));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const host = 'http://127.0.0.1:' + server.address().port;
  const env = { POSTHOG_HOST: host, POSTHOG_PROJECT_ID: '7', POSTHOG_PERSONAL_API_KEY: token };
  run(['init', '--insight', host + '/project/7/insights/SignUp42'], 0, env);
  assert.ok(!readFileSync(file, 'utf8').includes(token));
  run(['doctor'], 0, env);
  run(['check', '--configured', '-'], 3, env, 'invalid');
  assert.equal(requests.length, 0);
  const call = args => promisify(execFile)(process.execPath, [cli, ...args], { env, cwd, timeout: 10000 });
  const probe = await call(['doctor', '--live']);
  assert.match(probe.stdout, /Loaded 2 ordered steps/);
  assert.doesNotMatch(probe.stdout, /synthetic-private-token|Team signups/);
  writeFileSync(join(cwd, 'input.json'), JSON.stringify({baseline, candidate}));
  const args = ['check', '--configured', 'input.json', '--json'];
  await assert.rejects(call(args), error => error.code === 1 && JSON.parse(error.stdout).issue.possibleRename === 'tier');
  writeFileSync(join(cwd, 'input.json'), JSON.stringify({baseline, candidate: baseline}));
  assert.equal(JSON.parse((await call(args)).stdout).status, 'pass');
  assert.deepEqual(requests, Array(3).fill(['GET', '/api/projects/7/insights/SignUp42/?basic=true&refresh=force_cache', true]));
});
