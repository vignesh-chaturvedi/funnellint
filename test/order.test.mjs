import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFunnel } from '../dist/compare.js';

function* sequences(options, limit, prefix = []) {
  if (prefix.length) yield prefix;
  if (prefix.length === limit) return;
  for (const item of options) yield* sequences(options, limit, [...prefix, item]);
}

// Explore each possible alignment independently of the production matcher's greedy scan.
function accepts(steps, rows) {
  if (steps.length === 0) return true;
  if (rows.length < steps.length) return false;
  const [step, ...rest] = steps;
  return rows.some((row, index) =>
    row.event === step.event &&
    (!step.filters || row.properties?.x === step.filters.x) &&
    accepts(rest, rows.slice(index + 1)),
  );
}

test('ordered matching agrees with exhaustive search on short traces', () => {
  const steps = [{ event: 'a' }, { event: 'b' }, { event: 'a', filters: { x: 1 } }];
  const rows = [
    { event: 'a' }, { event: 'b' },
    { event: 'a', properties: { x: 1 } }, { event: 'a', properties: { x: '1' } },
  ];
  for (const sequence of sequences(steps, 3)) {
    const funnel = { name: 'Order', steps: sequence };
    const baseline = sequence.map(({ event, filters }) => ({ event, properties: filters }));
    for (const candidate of sequences(rows, 5)) {
      const report = checkFunnel({ funnel, baseline, candidate });
      const passes = accepts(sequence, candidate);
      assert.equal(report.status, passes ? 'pass' : 'regression');
      if (!passes) {
        const missed = report.issue.step;
        assert.ok(accepts(sequence.slice(0, missed - 1), candidate));
        assert.ok(!accepts(sequence.slice(0, missed), candidate));
      }
    }
  }
});
