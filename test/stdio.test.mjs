import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import insight from '../examples/team-signups.posthog.json' with { type: 'json' };

async function connect(t, env = {}) {
  const client = new Client({ name: 'funnellint-test', version: '1.0.0' });
  t.after(() => client.close());

  const transport = new StdioClientTransport({
    command: process.execPath,
    env,
    args: [fileURLToPath(new URL('../dist/cli.js', import.meta.url))],
  });
  await client.connect(transport);
  return client;
}

async function getExample(client) {
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === 'get_example');
  assert.equal(tool?.annotations?.readOnlyHint, true);

  const result = await client.callTool({ name: tool.name, arguments: {} });
  assert.ok(!result.isError);
  const data = result.structuredContent;
  assert.deepEqual(JSON.parse(result.content[0].text), data);
  assert.equal(data.synthetic, true);
  assert.equal(data.funnel.steps[1].filters.plan, 'team');
  assert.deepEqual(data.baseline[1].properties, { plan: 'team' });
  assert.deepEqual(data.candidate[1].properties, { tier: 'team' });
  return data;
}

test('a client can send get_example output directly to check_funnel', { timeout: 15000 }, async t => {
  const client = await connect(t);
  const example = await getExample(client);
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === 'check_funnel');
  assert.equal(tool?.annotations?.readOnlyHint, true);
  assert.ok(tool.outputSchema.properties.status);

  const check = overrides => client.callTool({
    name: tool.name,
    arguments: { ...example, ...overrides },
  });
  const broken = await check({});
  assert.ok(!broken.isError);
  assert.equal(broken.structuredContent.status, 'regression');
  assert.equal(broken.structuredContent.issue.possibleRename, 'tier');
  assert.match(broken.content[0].text, /Step 2.*signup_completed.*plan.*team.*tier/);

  const repaired = await check({ candidate: example.baseline });
  assert.equal(repaired.structuredContent.status, 'pass');
  const partial = await check({ candidateComplete: false });
  assert.equal(partial.structuredContent.status, 'inconclusive');
  assert.equal(partial.structuredContent.issue.reason, 'incomplete_trace');
});

test('malformed input returns a tool error and the server stays usable', { timeout: 15000 }, async t => {
  const client = await connect(t);
  const bad = await client.callTool({
    name: 'check_funnel',
    arguments: { funnel: { name: 'No steps', steps: [] } },
  });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /steps/);
  assert.equal(bad.structuredContent, undefined);
  await getExample(client);
});

test('imports offline through MCP and checks the returned funnel unchanged', { timeout: 15000 }, async t => {
  const client = await connect(t);
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === 'import_posthog_funnel');
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.ok(tool.outputSchema.properties.schemaVersion);
  const run = args => client.callTool({ name: tool.name, arguments: args });
  const missing = await run({ insight: 42 });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /POSTHOG_HOST/);
  assert.equal((await run({ insight, apiKey: 'no' })).isError, true);
  const unsupported = await run({ insight: { query: { kind: 'TrendsQuery' } } });
  assert.equal(unsupported.isError, true);
  assert.match(unsupported.content[0].text, /FunnelsQuery/);
  assert.equal(unsupported.structuredContent, undefined);

  const example = await getExample(client);
  const result = await run({ insight });
  assert.ok(!result.isError);
  const funnel = result.structuredContent;
  assert.deepEqual(funnel, { schemaVersion: 1, ...example.funnel });
  assert.deepEqual(JSON.parse(result.content[0].text), funnel);
  const check = await client.callTool({ name: 'check_funnel', arguments: { ...example, funnel } });
  assert.equal(check.structuredContent.status, 'regression');
  assert.equal(check.structuredContent.issue.possibleRename, 'tier');
});

test('reads only the configured PostHog project and keeps upstream errors private', { timeout: 15000 }, async t => {
  const requests = [];
  const secret = 'synthetic-key';
  const server = createServer((req, res) => {
    requests.push([req.method, req.url, req.headers.authorization]);
    const id = req.url.split('/')[5];
    if (id === '42' || id === 'SignUp42') {
      res.end(JSON.stringify({ ...insight, description: 'omit-metadata' }));
    } else if (id === '43') {
      res.writeHead(302, { Location: '/redirected' });
      res.end();
    } else if (id === '44') {
      res.end(JSON.stringify(insight));
    } else if (id === '45') {
      res.end('invalid-response');
    } else if (id === '12345678') {
      res.end(JSON.stringify({ ...insight, id: 12345678 }));
    } else {
      res.writeHead(Number(id) || 500);
      res.end('private-error-body');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const host = `http://127.0.0.1:${server.address().port}`;
  const client = await connect(t, {
    POSTHOG_HOST: host, POSTHOG_PROJECT_ID: '7', POSTHOG_PERSONAL_API_KEY: secret,
  });
  const run = async reference => {
    const result = await client.callTool({ name: 'import_posthog_funnel', arguments: { insight: reference } });
    assert.doesNotMatch(JSON.stringify(result), /synthetic-key|private-error-body|omit-metadata|invalid-response/);
    return result;
  };
  for (const ref of [`${host}/project/9/insights/SignUp42`, 'https://other.test/project/7/insights/SignUp42', '../42']) {
    assert.equal((await run(ref)).isError, true);
  }
  assert.equal(requests.length, 0);

  const example = await getExample(client);
  for (const ref of [42, 'SignUp42', `${host}/project/7/insights/SignUp42`]) {
    const result = await run(ref);
    assert.deepEqual(result.structuredContent, { schemaVersion: 1, ...example.funnel });
  }
  assert.deepEqual(requests, ['42', 'SignUp42', 'SignUp42'].map(id => [
    'GET', `/api/projects/7/insights/${id}/?basic=true&refresh=force_cache`, `Bearer ${secret}`,
  ]));

  for (const [id, reason] of [
    [43, /reach PostHog/], [44, /did not match/], [45, /JSON/],
    [`${host}/project/7/insights/12345678`, /did not match/],
    [401, /insight:read/], [403, /insight:read/], [404, /not found/], [429, /rate limit/], [500, /HTTP 500/],
  ]) {
    const result = await run(id);
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent, undefined);
    assert.match(result.content[0].text, reason);
  }
  assert.equal(requests.some(([, url]) => url === '/redirected'), false);
});
