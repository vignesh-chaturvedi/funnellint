#!/usr/bin/env node
import metadata from '../package.json' with { type: 'json' };
import { CheckFileError, readCheck } from './check-file.js';
import { formatReport } from './report.js';

const usage = `FunnelLint — check analytics funnels for regressions

  funnellint                              Start the MCP server over stdio
  funnellint check <file|-> [--json]      Read a check_funnel input file or stdin
  funnellint import-posthog <id|url|-> [--out file.json]

Check exit codes
  0 pass    1 regression    2 inconclusive    3 invalid input or usage`;

function check(args: string[]) {
  const files = args.filter(arg => arg !== '--json');
  const [file] = files;
  if (files.length !== 1 || args.length > 2 || !file || (file !== '-' && file.startsWith('-'))) {
    console.error(usage);
    return 3;
  }

  try {
    const report = readCheck(file === '-' ? 0 : file);
    console.log(args.includes('--json') ? JSON.stringify(report) : formatReport(report));
    return { pass: 0, regression: 1, inconclusive: 2 }[report.status];
  } catch (error) {
    console.error(error instanceof CheckFileError ? error.message : 'Unable to check the funnel.');
    return 3;
  }
}

const [command, ...args] = process.argv.slice(2);
const help = (command === 'check' || command === 'import-posthog') &&
  args.length === 1 && (args[0] === '--help' || args[0] === '-h');
switch (help ? '--help' : command) {
  case undefined: {
    const { startServer } = await import('./server.js');
    await startServer();
    break;
  }
  case 'check':
    process.exitCode = check(args);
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
