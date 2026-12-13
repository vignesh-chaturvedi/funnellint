#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import metadata from '../package.json' with { type: 'json' };
import example from './team-signups.json' with { type: 'json' };

const server = new McpServer({ name: metadata.name, version: metadata.version });

server.registerTool(
  'get_example',
  {
    title: 'Get the FunnelLint signup example',
    description:
      'Return a synthetic signup funnel and two example event traces. No access to live analytics.',
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => ({
    content: [{ type: 'text', text: JSON.stringify(example) }],
    structuredContent: example,
  }),
);

await server.connect(new StdioServerTransport());
