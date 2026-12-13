import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

test('a local MCP client can discover and read the signup example', { timeout: 15000 }, async (t) => {
  const client = new Client({ name: 'funnellint-test', version: '1.0.0' });
  t.after(() => client.close());

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../dist/cli.js', import.meta.url))],
  });
  await client.connect(transport);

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
});
