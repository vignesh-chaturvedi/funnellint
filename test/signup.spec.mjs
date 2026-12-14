import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { checkPostHog } from 'funnellint/playwright';
import { connectClient } from './mcp-client.mjs';

const fixture = fileURLToPath(new URL('./fixtures/signup.html', import.meta.url));
const sdk = fileURLToPath(import.meta.resolve('posthog-js/dist/array.js'));
const insight = JSON.parse(readFileSync(new URL('../examples/team-signups.posthog.json', import.meta.url), 'utf8'));
const origin = 'https://signup.test';
let client;
let funnel;
let eventsOnly;

async function importFunnel(insight) {
  const imported = await client.callTool({ name: 'import_posthog_funnel', arguments: { insight } });
  expect(imported.isError).toBeFalsy();
  return imported.structuredContent;
}

test.beforeAll(async () => {
  client = await connectClient();
  funnel = await importFunnel(insight);
  const unfiltered = structuredClone(insight);
  unfiltered.query.source.series[1].properties = [];
  eventsOnly = await importFunnel(unfiltered);
  expect(eventsOnly.steps).toEqual([{ event: 'signup_started' }, { event: 'signup_completed' }]);
});

test.afterAll(async () => { await client?.close(); });

async function signup(page, url) {
  // Fulfill every request locally, including those from the real PostHog SDK.
  await page.route('**/*', route => {
    const target = new URL(route.request().url());
    if (target.origin !== origin) return route.abort();
    if (target.href === url) return route.fulfill({ path: fixture });
    if (target.pathname === '/sdk.js') return route.fulfill({ path: sdk });
    if (target.pathname === '/e/') return route.fulfill({ json: { status: 1 } });
    return route.abort();
  });
  await page.goto(url);
  await page.getByLabel('Team name').fill('Private team');
  await Promise.all([
    page.waitForResponse(response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/e/',
    ),
    page.getByRole('button', { name: 'Create team' }).click(),
  ]);
  await expect(page.getByRole('status')).toHaveText('Team created');
  return { complete: true };
}

const options = {
  baseline: origin + '/baseline',
  candidate: origin + '/renamed',
  endpoint: '/e/',
  allowProperties: { signup_completed: ['plan', 'tier'] },
  journey: signup,
};

// Export only the synthetic inputs so the CLI and Action can replay these exact checks.
async function saveInput(testInfo, name, input) {
  const directory = testInfo.project.outputDir;
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, name), JSON.stringify(input, null, 2) + '\n', { mode: 0o600 });
}

test('both signups succeed but the candidate breaks the saved PostHog funnel', async ({ browser }, testInfo) => {
  const { input, report, warnings } = await checkPostHog({ browser, funnel, ...options });
  expect(warnings).toEqual({ baseline: [], candidate: [] });
  expect(input).toEqual({
    funnel,
    baseline: [{ event: 'signup_started' }, { event: 'signup_completed', properties: { plan: 'team' } }],
    candidate: [{ event: 'signup_started' }, { event: 'signup_completed', properties: { tier: 'team' } }],
    baselineComplete: true,
    candidateComplete: true,
  });
  expect(report.status).toBe('regression');
  expect(report.issue).toMatchObject({ step: 2, property: 'plan', possibleRename: 'tier' });
  const checked = await client.callTool({ name: 'check_funnel', arguments: input });
  expect(checked.structuredContent).toEqual(report);
  await saveInput(testInfo, 'signup-regression.json', input);
});

test('restoring the property makes the same check pass', async ({ browser }, testInfo) => {
  const result = await checkPostHog({ browser, funnel, ...options, candidate: origin + '/repaired' });
  expect(result.report.status).toBe('pass');
  await saveInput(testInfo, 'signup-pass.json', result.input);
});

test('renaming an unfiltered property keeps both signups in the funnel', async ({ browser }) => {
  const { input, report } = await checkPostHog({ browser, funnel: eventsOnly, ...options });
  expect(input.baseline[1].properties).toEqual({ plan: 'team' });
  expect(input.candidate[1].properties).toEqual({ tier: 'team' });
  expect(report.status).toBe('pass');
});

for (const [build, reason, events] of [
  ['missing', 'missing_event', ['signup_started']],
  ['reversed', 'out_of_order', ['signup_completed', 'signup_started']],
]) {
  test(`the unfiltered funnel reports ${reason} after a successful signup`, async ({ browser }, testInfo) => {
    const { input, report, warnings } = await checkPostHog({
      browser, funnel: eventsOnly, ...options, candidate: origin + '/' + build,
    });
    expect(warnings).toEqual({ baseline: [], candidate: [] });
    expect(input.candidate.map(item => item.event)).toEqual(events);
    expect(input.candidateComplete).toBe(true);
    expect(report.status).toBe('regression');
    expect(report.issue).toMatchObject({ trace: 'candidate', step: 2, event: 'signup_completed', reason });
    const check = args => client.callTool({ name: 'check_funnel', arguments: args });
    expect((await check(input)).structuredContent).toEqual(report);
    const partial = await check({ ...input, candidateComplete: false });
    expect(partial.structuredContent).toMatchObject({
      status: 'inconclusive', issue: { trace: 'candidate', reason: 'incomplete_trace' },
    });
    await saveInput(testInfo, `signup-${build}.json`, input);
  });
}

test('unconfirmed captures stay inconclusive and unrelated requests are ignored', async ({ browser }, testInfo) => {
  const result = await checkPostHog({
    browser, funnel, ...options,
    async journey(page, url) {
      await signup(page, url);
      await page.evaluate(async () => {
        const body = JSON.stringify({ event: 'signup_completed', properties: { plan: 'team' } });
        await fetch('/e/other', { method: 'POST', body }).catch(() => {});
        await fetch('https://other.test/e/', { method: 'POST', body }).catch(() => {});
        await fetch('/e/');
      });
      if (url === options.baseline) return { complete: true };
    },
  });
  expect(result.input.candidate).toHaveLength(2);
  expect(result.input.candidateComplete).toBe(false);
  expect(result.warnings.baseline).toEqual([]);
  expect(result.warnings.candidate).toHaveLength(1);
  expect(result.report.status).toBe('inconclusive');
  expect(result.report.issue).toEqual({ trace: 'candidate', reason: 'incomplete_trace' });
  await saveInput(testInfo, 'signup-inconclusive.json', result.input);
});

test('a failing UI assertion propagates and the isolated page is closed', async ({ browser }) => {
  let observed;
  const run = checkPostHog({
    browser, funnel, ...options,
    async journey(page) {
      observed = page;
      throw new Error('Signup failed');
    },
  });
  await expect(run).rejects.toThrow('Signup failed');
  expect(observed.isClosed()).toBe(true);
});
