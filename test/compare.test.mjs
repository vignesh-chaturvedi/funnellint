import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFunnel } from '../dist/compare.js';
import { checkInput, checkOutput } from '../dist/schema.js';
import sample from '../src/team-signups.json' with { type: 'json' };

const [start, finish] = sample.baseline;
const noise = { event: 'viewed_help' };

function run(overrides = {}) {
  const input = checkInput.parse({ ...sample, ...overrides });
  const result = checkFunnel(input);
  assert.deepEqual(checkOutput.parse(result), result);
  return result;
}

test('reports the first broken step and a possible field rename in the bundled example', () => {
  const report = run();
  assert.equal(report.status, 'regression');
  assert.deepEqual(report.steps, [
    { step: 1, event: start.event, baselinePosition: 1, candidatePosition: 1 },
    { step: 2, event: finish.event, baselinePosition: 2, candidatePosition: null },
  ]);
  assert.deepEqual(report.issue, {
    trace: 'candidate', reason: 'missing_property', step: 2, position: 2,
    event: finish.event, property: 'plan', expected: 'team', possibleRename: 'tier',
  });
  assert.match(report.summary, /may be a rename/);
  assert.match(report.suggestion, /Restore the "plan"/);
});

test('a repaired candidate passes even with extra fields, intervening events and retries', () => {
  const report = run({
    candidate: [noise, ...sample.candidate, noise, { ...finish, properties: { plan: 'team', new: true } }],
  });
  assert.equal(report.status, 'pass');
  assert.equal(report.issue, undefined);
  assert.deepEqual(report.steps.map(step => step.candidatePosition), [2, 5]);
});

test('each repeated step consumes its own event', () => {
  const funnel = { name: 'Visits', steps: [start, start] };
  const baseline = [start, start];
  const oneVisit = run({ funnel, baseline, candidate: [start] });
  assert.equal(oneVisit.status, 'regression');
  assert.equal(oneVisit.issue.step, 2);
  assert.equal(oneVisit.issue.reason, 'missing_event');
  assert.equal(run({ funnel, baseline, candidate: [start, noise, start] }).status, 'pass');
});

test('reports an earlier unused match as out of order', () => {
  const report = run({ candidate: [noise, finish, start] });
  assert.equal(report.status, 'regression');
  assert.equal(report.issue.reason, 'out_of_order');
  assert.equal(report.issue.position, 2);
  assert.equal(report.issue.step, 2);
});

test('reports a dropped event and stops at the first missing step', () => {
  const report = run({ candidate: [noise] });
  assert.equal(report.status, 'regression');
  assert.equal(report.issue.reason, 'missing_event');
  assert.equal(report.issue.step, 1);
  assert.equal(report.issue.event, start.event);
  assert.deepEqual(report.steps.map(step => step.candidatePosition), [null, null]);
});

test('all filters must match on the same event with exact scalar types', () => {
  const filters = { count: 0, enabled: false, note: '', source: null };
  const funnel = { name: 'Typed', steps: [{ event: 'test', filters }] };
  const trace = properties => [{ event: 'test', properties }];
  const baseline = trace(filters);
  assert.equal(run({ funnel, baseline, candidate: baseline }).status, 'pass');
  for (const [property, actual] of Object.entries({ count: '0', enabled: 0, note: null, source: '' })) {
    const candidate = trace({ ...filters, [property]: actual });
    const { status, issue } = run({ funnel, baseline, candidate });
    assert.equal(status, 'regression');
    assert.equal(issue.reason, 'property_mismatch');
    assert.equal(issue.property, property);
    assert.equal(issue.expected, filters[property]);
    assert.equal(issue.actual, actual);
  }
  const split = [...trace({ count: 0 }), ...trace({ enabled: false, note: '', source: null })];
  assert.equal(run({ funnel, baseline, candidate: split }).status, 'regression');
  const missingNull = trace({ count: 0, enabled: false, note: '' });
  assert.equal(run({ funnel, baseline, candidate: missingNull }).issue.reason, 'missing_property');
});

test('omits ambiguous or pre-existing rename candidates and unrelated values', () => {
  const candidate = properties => [start, { ...finish, properties }];
  const report = run({ candidate: candidate({ tier: 'team', type: 'team', other: 'hidden' }) });
  assert.equal(report.issue.possibleRename, undefined);
  assert.doesNotMatch(JSON.stringify(report), /hidden/);
  const baseline = candidate({ plan: 'team', tier: 'team' });
  assert.equal(run({ baseline }).issue.possibleRename, undefined);
});

test('a failing baseline is inconclusive whether the candidate passes or fails', () => {
  for (const candidate of [sample.baseline, sample.candidate]) {
    const report = run({ baseline: sample.candidate, candidate });
    assert.equal(report.status, 'inconclusive');
    assert.equal(report.issue.trace, 'baseline');
    assert.equal(report.issue.step, 2);
    assert.equal(report.issue.possibleRename, undefined);
  }
});

for (const trace of ['baseline', 'candidate']) {
  test(`missing, empty and incomplete ${trace} captures are inconclusive`, () => {
    for (const absent of [undefined, []]) {
      const report = run({ [trace]: absent });
      assert.equal(report.status, 'inconclusive');
      assert.deepEqual(report.issue, { trace, reason: 'missing_trace' });
    }
    const partial = run({ [trace + 'Complete']: false });
    assert.equal(partial.status, 'inconclusive');
    assert.deepEqual(partial.issue, { trace, reason: 'incomplete_trace' });
  });
}

test('invalid filters and unsupported definitions cannot silently pass', () => {
  const invalid = [
    { name: ' ', steps: [start] },
    { name: 'Empty', steps: [] },
    { name: 'Blank', steps: [{ event: '' }] },
    { name: 'Typo', steps: [{ ...start, filter: { x: 1 } }] },
    { name: 'Nested', steps: [{ ...start, filters: { plan: { eq: 'team' } } }] },
    { name: 'Invalid', steps: [{ ...start, filters: JSON.parse('{"__proto__":"team"}') }] },
  ];
  for (const funnel of invalid) assert.equal(checkInput.safeParse({ ...sample, funnel }).success, false);
  assert.equal(checkInput.safeParse({ ...sample, candidate: [{ event: 'x', timestamp: 1 }] }).success, false);
});
