import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { z } from 'zod/v4';
import { checkFunnel } from './compare.js';
import { importError, loadPostHogFunnel, validateReference } from './posthog-client.js';
import { PostHogError } from './posthog.js';
import { formatReport } from './report.js';
import { checkInput, versionedFunnel } from './schema.js';
import example from './team-signups.json' with { type: 'json' };

const file = 'funnellint.json';
const config = z.discriminatedUnion('source', [
  z.strictObject({ version: z.literal(1), source: z.literal('demo') }),
  z.strictObject({ version: z.literal(1), source: z.literal('posthog'), insight: z.string() }),
]);
const traces = checkInput.omit({ funnel: true }).required({ baseline: true, candidate: true });

class SetupError extends Error {}

async function prompt(question: string) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await terminal.question(question)).trim();
  } finally {
    terminal.close();
  }
}

function parse(data: unknown) {
  const result = config.safeParse(data);
  if (!result.success) throw new SetupError('Invalid funnellint.json. Use version 1 and source "demo" or "posthog".');
  const settings = result.data;
  if (settings.source === 'posthog') validateReference(settings.insight);
  return settings;
}

function settings() {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new SetupError('Cannot read funnellint.json. Run funnellint init in this directory or check the JSON.');
  }
  return parse(data);
}

async function init(args: string[]) {
  let insight = '';
  if (!args.length && process.stdin.isTTY && process.stdout.isTTY) {
    insight = await prompt('Paste a plain PostHog insight URL or press Enter for the offline demo. Never enter a key.\n> ');
  } else if (args[0] === '--insight' && args.length === 2 && args[1]) {
    insight = args[1];
  } else if (args.length !== 1 || args[0] !== '--demo') {
    throw new SetupError('Use funnellint init --demo or funnellint init --insight <url>.');
  }
  const value = parse(insight ? { version: 1, source: 'posthog', insight } : { version: 1, source: 'demo' });
  try {
    writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new SetupError('funnellint.json already exists. Review it or choose another directory.');
    }
    throw new SetupError('Cannot create funnellint.json. Check directory permissions.');
  }
  console.log('Created funnellint.json. No credentials stored.');
  if (value.source === 'demo') {
    console.log('Run funnellint doctor, then funnellint demo.');
  } else {
    console.log('Set POSTHOG_HOST and POSTHOG_PROJECT_ID to match your link. Supply POSTHOG_PERSONAL_API_KEY via a secret manager.');
    console.log('Run funnellint doctor --live to verify insight:read access.');
  }
}

async function demo(args: string[]) {
  if (args.length > 1 || (args.length && args[0] !== '--yes')) throw new SetupError('Use funnellint demo [--yes].');
  console.log('FunnelLint  /  Offline signup demo\n\n1. The UI succeeds. The event sends tier instead of plan.');
  const broken = checkFunnel(example);
  console.log(formatReport(broken));
  if (!args.length && process.stdin.isTTY && process.stdout.isTTY) {
    const answer = await prompt('\nPress Enter to restore plan and rerun, or q to stop. ');
    if (answer.toLowerCase() === 'q') return;
  }
  const repaired = checkFunnel({ ...example, candidate: example.baseline });
  console.log('\n2. Restore plan on signup_completed.\n' + formatReport(repaired));
  if (broken.status !== 'regression' || repaired.status !== 'pass') throw new SetupError('Unexpected demo result.');
  console.log('\nTry funnellint init to set up your own project.');
}

async function doctor(args: string[]) {
  if (args.length > 1 || (args.length && args[0] !== '--live')) throw new SetupError('Use funnellint doctor [--live].');
  const value = settings();
  console.log('OK  Node ' + process.versions.node + ' · version 1 config · ' + value.source);
  if (value.source === 'demo') {
    if (args.length) throw new SetupError('Live checks need a PostHog config. Use funnellint doctor for the demo.');
    if (checkFunnel(example).issue?.reason !== 'missing_property') throw new SetupError('Offline check failed.');
    console.log('OK  Offline check detected a missing plan. Run funnellint demo.');
    return;
  }
  validateReference(value.insight, true);
  console.log('OK  Host, project and key present. The insight link matches.');
  if (!args.length) {
    console.log('No request sent. Run funnellint doctor --live to test read access.');
    return;
  }
  const result = await loadPostHogFunnel(value.insight);
  console.log('OK  Loaded ' + result.steps.length + ' ordered steps. Run funnellint check --configured traces.json.');
}

export async function setup(command: 'init' | 'demo' | 'doctor', args: string[]) {
  try {
    await { init, demo, doctor }[command](args);
  } catch (error) {
    console.error(error instanceof SetupError ? error.message : importError(error));
    process.exitCode = 3;
  }
}

export async function configuredCheck(source: string | 0) {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(source, 'utf8'));
  } catch {
    throw new SetupError('Cannot read traces. Supply a JSON file or use - for stdin.');
  }
  const parsed = traces.safeParse(data);
  if (!parsed.success) throw new SetupError('Supply baseline and candidate arrays, optional completeness flags and no embedded funnel.');
  const value = settings();
  const funnel = value.source === 'posthog'
    ? await loadPostHogFunnel(value.insight)
    : versionedFunnel.parse({ ...example.funnel, schemaVersion: 1 });
  return checkFunnel({ ...parsed.data, funnel });
}

export function checkError(error: unknown) {
  if (error instanceof SetupError || error instanceof PostHogError) return error.message;
  return 'Unable to check the funnel.';
}
