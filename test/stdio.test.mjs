import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

async function connect(t) {
  const client = new Client({ name: 'funnellint-test', version: '1.0.0' });
  t.after(() => client.close());

  const transport = new StdioClientTransport({
    command: process.execPath,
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
