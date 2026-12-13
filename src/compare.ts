import type { CheckInput, CheckResult, Issue, Step, TraceEvent } from './schema.js';

type TraceMatch = { positions: number[]; issue?: Issue };

function firstDifference(step: Step, event: TraceEvent) {
  const properties = event.properties ?? {};
  return Object.entries(step.filters ?? {}).find(
    ([key, expected]) => !Object.hasOwn(properties, key) || properties[key] !== expected,
  );
}

function matchTrace(input: CheckInput, trace: Issue['trace']): TraceMatch {
  const events = input[trace];
  const complete = trace === 'baseline' ? input.baselineComplete : input.candidateComplete;
  if (complete === false) return { positions: [], issue: { trace, reason: 'incomplete_trace' } };
  if (!events?.length) return { positions: [], issue: { trace, reason: 'missing_trace' } };

  // With ordered steps and no time windows the earliest valid match always
  // leaves the largest possible suffix for the remaining steps.
  const positions: number[] = [];
  const { steps } = input.funnel;
  for (const [index, event] of events.entries()) {
    const next = steps[positions.length];
    if (!next) break;
    if (event.event === next.event && !firstDifference(next, event)) positions.push(index + 1);
  }

  const step = steps[positions.length];
  if (!step) return { positions };

  // Diagnose only after all retries have had a chance to satisfy this step.
  const at = { trace, step: positions.length + 1, event: step.event };
  const consumed = new Set(positions);
  const after = positions.at(-1) ?? 0;
  for (const [index, event] of events.entries()) {
    const position = index + 1;
    if (event.event !== step.event || consumed.has(position)) continue;
    const diff = firstDifference(step, event);
    if (position <= after) {
      if (!diff) return { positions, issue: { ...at, reason: 'out_of_order', position } };
      continue;
    }
    if (!diff) continue;
    const [property, expected] = diff;
    const observed = event.properties ?? {};
    const detail = { ...at, position, property, expected };
    const actual = observed[property];
    if (actual !== undefined && Object.hasOwn(observed, property)) {
      return { positions, issue: { ...detail, reason: 'property_mismatch', actual } };
    }
    return { positions, issue: { ...detail, reason: 'missing_property' } };
  }
  return { positions, issue: { ...at, reason: 'missing_event' } };
}

function possibleRename(
  input: CheckInput,
  baselinePosition: number,
  issue: Extract<Issue, { reason: 'missing_property' }>,
) {
  const before = input.baseline?.[baselinePosition - 1]?.properties ?? {};
  const after = input.candidate?.[issue.position - 1]?.properties ?? {};
  const keys = Object.keys(after).filter(key =>
    !Object.hasOwn(before, key) && after[key] === issue.expected,
  );
  return keys.length === 1 ? keys[0] : undefined;
}

function describe(issue: Issue): string {
  if (issue.reason === 'missing_trace') return `No events were supplied for the ${issue.trace}.`;
  if (issue.reason === 'incomplete_trace') return `The ${issue.trace} capture is incomplete.`;

  const where = `Step ${issue.step} (${JSON.stringify(issue.event)}) in the ${issue.trace}`;
  if (issue.reason === 'missing_event') return `${where} has no remaining event with this name.`;
  if (issue.reason === 'out_of_order') return `${where} matched too early at event #${issue.position}.`;

  const expected = `${JSON.stringify(issue.property)} = ${JSON.stringify(issue.expected)}`;
  const prefix = `${where} expected ${expected} at event #${issue.position}.`;
  if (issue.reason === 'property_mismatch') {
    return `${prefix} Received ${JSON.stringify(issue.actual)}.`;
  }
  const hint = issue.possibleRename
    ? ` The new key ${JSON.stringify(issue.possibleRename)} has the expected value and may be a rename.`
    : '';
  return `${prefix} The property is missing.${hint}`;
}

function suggest(issue: Issue): string {
  if (issue.reason === 'missing_trace' || issue.reason === 'incomplete_trace') {
    return `Provide a complete ${issue.trace} trace from the same journey, including any server events.`;
  }
  if (issue.trace === 'baseline') return 'Check the funnel definition and supply a passing baseline.';
  switch (issue.reason) {
    case 'missing_event':
      return 'Check the event handler and confirm the capture includes all event sources.';
    case 'out_of_order':
      return 'Check when the event fires relative to the preceding step.';
    case 'missing_property':
      return `Restore the ${JSON.stringify(issue.property)} property or review the saved filter.`;
    case 'property_mismatch':
      return 'Check the property value and type against the saved filter.';
  }
}

export function checkFunnel(input: CheckInput): CheckResult {
  const baseline = matchTrace(input, 'baseline');
  const candidate = matchTrace(input, 'candidate');
  const result = {
    funnel: input.funnel.name,
    steps: input.funnel.steps.map(({ event }, index) => ({
      step: index + 1,
      event,
      baselinePosition: baseline.positions[index] ?? null,
      candidatePosition: candidate.positions[index] ?? null,
    })),
  };

  const issue = baseline.issue ?? candidate.issue;
  if (!issue) return { ...result, status: 'pass', summary: 'Both traces match the funnel.' };

  const inconclusive =
    issue.trace === 'baseline' || issue.reason === 'missing_trace' || issue.reason === 'incomplete_trace';
  if (!inconclusive && issue.reason === 'missing_property' && issue.expected !== null) {
    const position = baseline.positions[issue.step - 1];
    const hint = position && possibleRename(input, position, issue);
    if (hint) issue.possibleRename = hint;
  }
  return {
    ...result,
    status: inconclusive ? 'inconclusive' : 'regression',
    issue,
    summary: describe(issue) + (inconclusive ? '' : ' The funnel would miss this run.'),
    suggestion: suggest(issue),
  };
}
