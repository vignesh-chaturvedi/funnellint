import { appendFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { CheckFileError, readCheck } from './check-file.js';
import type { CheckResult, Issue } from './schema.js';

function workspaceFile(workspace: string, file: string) {
  if (!file || isAbsolute(file)) {
    throw new CheckFileError('Set file to a workspace-relative JSON file.');
  }
  try {
    const root = realpathSync(workspace);
    const path = realpathSync(resolve(root, file));
    const local = relative(root, path);
    if (!isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep) && statSync(path).isFile()) {
      return path;
    }
  } catch {
    // Paths can contain untrusted input. Keep filesystem errors out of CI logs.
  }
  throw new CheckFileError('Cannot read the requested file inside the workspace.');
}

const advice: Record<Issue['reason'], string> = {
  missing_trace: 'No events were captured. Supply both traces.',
  incomplete_trace: 'Capture was incomplete. Check event sources and wait for the final batch.',
  missing_event: 'A required event is missing. Check the event handler.',
  out_of_order: 'A required event fired too early. Check the order of the handlers.',
  missing_property: 'A required property is missing. Check for a renamed or dropped key.',
  property_mismatch: 'The property failed its filter. Check its value and type.',
};

function finding({ status, issue }: CheckResult) {
  if (!issue) return 'Both traces match the funnel.';
  const step = 'step' in issue ? `, step ${issue.step}` : '';
  return `${status.toUpperCase()} on ${issue.trace}${step}. ${advice[issue.reason]}`;
}

// Only show short identifiers in Markdown. Keep arbitrary text and filter values private.
function details(issue: Issue | undefined) {
  if (!issue || !('event' in issue)) return '';
  const fields = [
    ['Event', issue.event],
    ['Property', 'property' in issue ? issue.property : undefined],
    ['Possible rename', issue.reason === 'missing_property' ? issue.possibleRename : undefined],
  ];
  return fields.map(([label, name]) =>
    name && /^[a-zA-Z_$][\w.$-]{0,79}$/.test(name) ? `- ${label} \`${name}\`\n` : '',
  ).join('');
}

function run() {
  const mode = process.env['INPUT_FAIL-ON'] ?? 'never';
  if (!['never', 'regression', 'non-pass'].includes(mode)) {
    throw new CheckFileError('Set fail-on to never, regression or non-pass.');
  }
  const { GITHUB_WORKSPACE, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, INPUT_FILE } = process.env;
  if (!GITHUB_WORKSPACE || !GITHUB_OUTPUT || !GITHUB_STEP_SUMMARY) {
    throw new CheckFileError('The GitHub Actions environment is incomplete.');
  }
  const report = readCheck(workspaceFile(GITHUB_WORKSPACE, INPUT_FILE ?? ''));
  const { status, issue } = report;
  const step = issue && 'step' in issue ? issue.step : '';
  const outputs = [
    `status=${status}`, `trace=${issue?.trace ?? ''}`, `step=${step}`, `reason=${issue?.reason ?? ''}`,
  ];
  appendFileSync(GITHUB_OUTPUT, outputs.join('\n') + '\n');
  const message = finding(report);
  appendFileSync(GITHUB_STEP_SUMMARY, `## FunnelLint · ${status}\n\n${message}\n\n${details(issue)}`);

  if (status === 'pass') {
    console.log(message);
    return;
  }
  const fail = mode === 'non-pass' || (mode === 'regression' && status === 'regression');
  console.log(`::${fail ? 'error' : 'warning'} title=FunnelLint::${message}`);
  if (fail) process.exitCode = 1;
}

try {
  run();
} catch (error) {
  const message = error instanceof CheckFileError ? error.message : 'Unable to run the check or write its outputs.';
  console.log(`::error title=FunnelLint::${message}`);
  process.exitCode = 1;
}
