#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import metadata from '../package.json' with { type: 'json' };
import { checkFunnel } from './compare.js';
import { checkInput, checkOutput } from './schema.js';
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

server.registerTool(
  'check_funnel',
  {
    title: 'Check a funnel for regressions',
    description:
      'Compare two ordered event traces from the same journey against exact funnel filters. ' +
      'Use sanitized data or the full get_example result. Nonempty traces are assumed complete. ' +
      'Set baselineComplete or candidateComplete to false if events or properties may be unobserved.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: checkInput,
    outputSchema: checkOutput,
  },
  async input => {
    const report = checkFunnel(input);
    const lines = [
      `${report.status.toUpperCase()} — ${JSON.stringify(report.funnel)}`,
      ...report.steps.map(
        step => `${step.step}. ${JSON.stringify(step.event)} — ` +
          `baseline ${step.baselinePosition ?? '–'} / candidate ${step.candidatePosition ?? '–'}`,
      ),
      report.summary,
    ];
    if (report.suggestion) lines.push(report.suggestion);
    return { content: [{ type: 'text', text: lines.join('\n') }], structuredContent: report };
  },
);

await server.connect(new StdioServerTransport());
