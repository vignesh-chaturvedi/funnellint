import assert from 'node:assert/strict';
import test from 'node:test';
import { importPostHogFunnel, PostHogError } from '../dist/posthog.js';
import { checkInput } from '../dist/schema.js';
import source from '../examples/team-signups.posthog.json' with { type: 'json' };
import sample from '../src/team-signups.json' with { type: 'json' };

const query = source.query.source;
const [start, finish] = query.series;
const [plan] = finish.properties;
const expected = { schemaVersion: 1, ...sample.funnel };

test('imports a saved insight without copying results, metadata or display names', () => {
  const insight = structuredClone(source);
  insight.created_by = { email: 'synthetic@example.test' };
  insight.result = ['private'];
  Object.assign(insight.query.source.series[0], {
    name: 'Display label', custom_name: 'Renamed label', math: 'total',
  });
  const before = structuredClone(insight);
  const funnel = importPostHogFunnel(insight);
  assert.deepEqual(funnel, expected);
  assert.deepEqual(insight, before);
  assert.deepEqual(checkInput.parse({ funnel }), { funnel });
  for (const schemaVersion of [0, 2, '1']) {
    assert.equal(checkInput.safeParse({ funnel: { ...funnel, schemaVersion } }).success, false);
  }
});

test('supports direct queries, name fallbacks and repeated event steps', () => {
  const direct = { name: ' ', derived_name: sample.funnel.name, query };
  assert.deepEqual(importPostHogFunnel(direct), expected);
  assert.deepEqual(importPostHogFunnel({ kind: 'FunnelsQuery', series: [start, start] }), {
    schemaVersion: 1,
    name: 'signup_started → signup_started',
    steps: [{ event: start.event }, { event: start.event }],
  });
});

test('intersects global, fixed and step filters without changing scalar types', () => {
  const disabled = { type: 'event', key: 'test', value: false };
  const zero = { type: 'event', key: 'count', value: [0] };
  const funnel = importPostHogFunnel({
    ...query,
    properties: { type: 'AND', values: [{ type: 'OR', values: [disabled] }, zero] },
    series: [
      { ...start, properties: [disabled] },
      { ...finish, fixedProperties: [{ type: 'event', key: 'via', value: 'web' }] },
    ],
  });
  assert.deepEqual(funnel.steps, [
    { event: start.event, filters: { test: false, count: 0 } },
    { event: finish.event, filters: { test: false, count: 0, via: 'web', plan: 'team' } },
  ]);
});

test('rejects settings the ordered event matcher cannot reproduce', () => {
  const first = overrides => ({ series: [{ ...start, ...overrides }, finish] });
  for (const [change, reason] of [
    [{ kind: 'TrendsQuery' }, /FunnelsQuery/],
    [{ series: [start] }, /two funnel steps/],
    [first({ kind: 'ActionsNode' }), /EventsNode at step 1/],
    [first({ event: ' ' }), /EventsNode at step 1/],
    [first({ optionalInFunnel: true }), /step 1.optionalInFunnel/],
    [first({ math: 'first_time_for_user' }), /step 1.math/],
    [first({ orderBy: ['time'] }), /step 1.orderBy/],
    [{ filterTestAccounts: true }, /filterTestAccounts/],
    [{ aggregation_group_type_index: 0 }, /aggregation_group_type_index/],
    [{ breakdownFilter: { breakdown: 'country' } }, /breakdown/],
    [{ breakdownFilter: { breakdowns: [{ property: 'country' }] } }, /breakdown/],
    [{ compareFilter: { compare: true } }, /compare/],
    [{ samplingFactor: 0.5 }, /samplingFactor/],
    [{ modifiers: { personsOnEventsMode: 'disabled' } }, /modifiers/],
    [{ funnelsFilter: { funnelOrderType: 'unordered' } }, /ordered funnels/],
    [{ funnelsFilter: { funnelOrderType: 'strict' } }, /ordered funnels/],
    [{ funnelsFilter: { exclusions: [finish] } }, /exclusions/],
    [{ funnelsFilter: { funnelWindowInterval: 7 } }, /funnelWindowInterval/],
    [{ funnelsFilter: { funnelWindowIntervalUnit: 'hour' } }, /funnelWindowIntervalUnit/],
    [{ funnelsFilter: { funnelAggregateByHogQL: 'person_id' } }, /funnelAggregateByHogQL/],
    [{ funnelsFilter: { unknownSetting: true } }, /unknownSetting/],
    [{ unknownCondition: true }, /unknownCondition/],
  ]) {
    assert.throws(() => importPostHogFunnel({ ...query, ...change }), { name: PostHogError.name, message: reason });
  }
});

test('does not drop unsupported conditions or silently overwrite conflicting values', () => {
  for (const [properties, reason] of [
    [[{ ...plan, type: 'person' }], /exact event/],
    [[{ ...plan, operator: 'is_not' }], /exact event/],
    [[{ ...plan, key: '__proto__' }], /key/],
    [[{ ...plan, value: null }], /single/],
    [[{ ...plan, value: [] }], /single/],
    [[{ ...plan, value: ['pro', 'team'] }], /single/],
    [[{ ...plan, value: 'pro' }], /Conflicting.*step 2/],
    [{ type: 'OR', values: [plan, plan] }, /OR alternatives/],
    [{ type: 'AND' }, /conjunction/],
  ]) {
    assert.throws(() => importPostHogFunnel({ ...query, properties }), reason);
  }
});
