#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod/v4';
import metadata from '../package.json' with { type: 'json' };
import { checkFunnel } from './compare.js';
import { importCommand } from './import-command.js';
import { importError, loadPostHogFunnel } from './posthog-client.js';
import { checkInput, checkOutput, versionedFunnel } from './schema.js';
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
  'import_posthog_funnel',
  {
    title: 'Import a saved PostHog funnel',
    description:
      'Read an ordered event funnel from saved insight JSON or the configured PostHog project. ' +
      'Pass the result as funnel to check_funnel with single-journey traces inside the conversion window. ' +
      'Only ordered events and exact event property filters are checked. Never include credentials.',
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: z.strictObject({
      insight: z.union([z.looseObject({}), z.int().positive(), z.string().trim().min(1)])
        .describe('Saved insight object, numeric ID, short ID or plain PostHog insight URL.'),
    }),
    outputSchema: versionedFunnel,
  },
  async ({ insight }) => {
    try {
      const funnel = await loadPostHogFunnel(insight);
      return {
        content: [{ type: 'text', text: JSON.stringify(funnel) }],
        structuredContent: funnel,
      };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: importError(error) }] };
    }
  },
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

if (process.argv[2] === 'import-posthog') {
  await importCommand(process.argv.slice(3));
} else {
  await server.connect(new StdioServerTransport());
}
