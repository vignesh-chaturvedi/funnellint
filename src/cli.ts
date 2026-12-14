#!/usr/bin/env node
import metadata from '../package.json' with { type: 'json' };
import { CheckFileError, readCheck } from './check-file.js';
import { formatReport } from './report.js';
import { checkError, configuredCheck, setup } from './setup.js';

const usage = `FunnelLint — check analytics funnels for regressions

  funnellint                              Start the MCP server over stdio
  funnellint demo [--yes]                 See a regression and its fix offline
  funnellint init [--demo|--insight url]  Create funnellint.json in this directory
  funnellint doctor [--live]              Validate config, optionally read PostHog
  funnellint check <file|-> [--json]      Read a check_funnel input file or stdin
  funnellint check --configured <file|-> [--json]   Use config with traces only
  funnellint import-posthog <id|url|-> [--out file.json]

Check exit codes
  0 pass    1 regression    2 inconclusive    3 invalid input or usage`;

async function check(args: string[]) {
  const files = args.filter(arg => arg !== '--json' && arg !== '--configured');
  const [file] = files;
  if (files.length !== 1 || new Set(args).size !== args.length || !file || (file !== '-' && file.startsWith('-'))) {
    console.error(usage);
    return 3;
  }

  try {
    const source = file === '-' ? 0 : file;
    const report = args.includes('--configured') ? await configuredCheck(source) : readCheck(source);
    console.log(args.includes('--json') ? JSON.stringify(report) : formatReport(report));
    return { pass: 0, regression: 1, inconclusive: 2 }[report.status];
  } catch (error) {
    console.error(error instanceof CheckFileError ? error.message : checkError(error));
    return 3;
  }
}

const [command, ...args] = process.argv.slice(2);
const help = command && ['check', 'import-posthog', 'init', 'demo', 'doctor'].includes(command) &&
  args.length === 1 && (args[0] === '--help' || args[0] === '-h');
const action = help ? '--help' : command;
switch (action) {
  case undefined: {
    const { startServer } = await import('./server.js');
    await startServer();
    break;
  }
  case 'demo':
  case 'doctor':
  case 'init':
    await setup(action, args);
    break;
  case 'check':
    process.exitCode = await check(args);
    break;
  case 'import-posthog': {
    const { importCommand } = await import('./import-command.js');
    await importCommand(args);
    break;
  }
  case '-h':
  case '--help':
    console.log(usage);
    break;
  case '-v':
  case '--version':
    console.log(metadata.version);
    break;
  default:
    console.error(usage);
    process.exitCode = 3;
}
