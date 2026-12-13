import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { capturePolicy, createCapture } from '../dist/posthog-capture.js';
import { checkPostHog } from 'funnellint/playwright';
import sample from '../src/team-signups.json' with { type: 'json' };

const allowed = { signup_completed: ['plan', 'tier'] };
const policy = capturePolicy(sample.funnel, allowed);
const encode = value => Buffer.from(JSON.stringify(value));
const [start, finish] = sample.baseline;

test('decodes ordered single events, arrays, batches and SDK transport encodings', () => {
  const bytes = encode(sample.baseline);
  const base64 = bytes.toString('base64');
  for (const [body, compression] of [
    [bytes, null],
    [encode({ batch: sample.baseline, api_key: 'private' }), null],
    [gzipSync(bytes), null],
    [gzipSync(bytes), 'gzip-js'],
    [Buffer.from(base64), 'base64'],
    [Buffer.from(new URLSearchParams({ data: base64 }).toString()), 'base64'],
    [Buffer.from(new URLSearchParams({ data: bytes.toString() }).toString()), null],
  ]) {
    const capture = createCapture(policy);
    capture.request(body, compression);
    assert.deepEqual(capture.finish(true), { events: sample.baseline, warnings: [], complete: true });
  }
  const capture = createCapture(policy);
  for (const event of [start, start, finish]) capture.request(encode(event), null);
  assert.deepEqual(capture.finish(true).events, [start, start, finish]);
});

test('keeps only event-specific scalar fields and preserves types', () => {
  const values = { plan: 'team', count: 0, flag: false, blank: '', absent: null };
  const capture = createCapture(capturePolicy(sample.funnel, { signup_completed: Object.keys(values) }));
  capture.request(encode([
    { ...start, properties: { plan: 'private' } },
    { event: 'unrelated', properties: { plan: 'private' } },
    { ...finish, distinct_id: 'private', properties: { ...values, nested: { token: 'private' } } },
  ]), null);
  assert.deepEqual(capture.finish(true), {
    events: [start, { event: finish.event, properties: values }], complete: true, warnings: [],
  });
});

test('a missing permission or unconfirmed capture cannot establish a regression', () => {
  const restricted = createCapture(capturePolicy(sample.funnel, {}));
  restricted.request(encode(sample.baseline), null);
  const result = restricted.finish(true);
  assert.deepEqual(result.events, [start, { event: finish.event }]);
  assert.equal(result.complete, false);
  assert.match(result.warnings[0], /allowlisted/);
  const empty = createCapture(policy);
  assert.equal(empty.finish(true).complete, false);
  const partial = createCapture(policy);
  partial.request(encode(sample.baseline), null);
  assert.equal(partial.finish(false).complete, false);
});

test('malformed, unsupported or oversized traffic makes even a matching trace incomplete', () => {
  for (const [body, compression] of [
    [null, null],
    [Buffer.from('{"private":'), null],
    [Buffer.from([0x1f, 0x8b]), null],
    [Buffer.from('%%%private'), 'base64'],
    [encode(sample.baseline), 'unknown'],
    [Buffer.alloc(1024 * 1024 + 1), null],
    [gzipSync(Buffer.alloc(1024 * 1024 + 1)), null],
    [encode([{ distinct_id: 'private' }]), null],
    [encode({ ...finish, properties: 'private' }), null],
    [encode({ ...finish, properties: { plan: ['private'] } }), null],
  ]) {
    const capture = createCapture(policy);
    capture.request(encode(sample.baseline), null);
    capture.request(body, compression);
    const result = capture.finish(true);
    assert.equal(result.complete, false);
    assert.ok(result.warnings.length);
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
});

test('truncating a large batch is never treated as complete', () => {
  const capture = createCapture(policy);
  capture.request(encode(Array(1001).fill(start)), null);
  const result = capture.finish(true);
  assert.equal(result.complete, false);
  assert.equal(result.events.length, 1000);
  assert.match(result.warnings[0], /event limit/);
});

test('invalid capture configuration fails before opening a page', async () => {
  const options = {
    funnel: sample.funnel,
    baseline: 'https://before.test',
    candidate: 'https://after.test',
    endpoint: '/e/',
  };
  await assert.rejects(checkPostHog({ ...options, funnel: { ...sample.funnel, schemaVersion: 2 } }), /schemaVersion/);
  for (const endpoint of ['/', 'e/', '//other.test/e/', 'https://user:key@host.test/e/', '/e/?key=private']) {
    await assert.rejects(checkPostHog({ ...options, endpoint }), /ingestion URL/);
  }
  for (const allowProperties of [{ other: [] }, { signup_started: ['__proto__'] }, { signup_started: 'plan' }]) {
    await assert.rejects(checkPostHog({ ...options, allowProperties }), /allowProperties/);
  }
});
