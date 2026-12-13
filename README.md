# FunnelLint

Will this change stop a saved funnel from counting a successful signup?

Imagine a signup page still works after a refactor. Its completion event now sends
`tier: "team"` where a saved report expects `plan: "team"`. A browser test can pass
while the report misses the conversion. FunnelLint checks for that mismatch before deployment.

**Phase 3** · Run the same Playwright journey on two builds and check their
PostHog events against a saved funnel. Inspect the result locally or through
the read-only Model Context Protocol (MCP) server.

## Try it locally

Use Node.js 24 or newer and npm.

```sh
git clone https://github.com/vignesh-chaturvedi/funnellint.git
cd funnellint
npm ci
npm test
```

The suite builds the TypeScript project, tests the matcher and importer, and runs
an MCP client against the server. The API tests use a local mock PostHog instance.

### See a tracking regression in Chromium

```sh
npx playwright install --only-shell chromium
npm run test:browser
```

The [browser test](test/signup.spec.mjs) imports a synthetic PostHog insight
through MCP. Both builds show **Team created**. The candidate sends `tier`
instead of `plan`, so FunnelLint reports a step 2 regression. The test passes
when it catches the defect, confirms the same report through MCP and verifies
the repaired build. The fixture uses the real PostHog JavaScript SDK and
fulfills requests locally. No account or running app is required.

### Import a definition offline

Import the [synthetic signup insight](examples/team-signups.posthog.json) offline.

```sh
node dist/cli.js import-posthog - < examples/team-signups.posthog.json
```

The command prints the versioned definition below. Add `--out team-signups.json`
after `-` to save it. The command refuses to overwrite an existing file.

```json
{
  "schemaVersion": 1,
  "name": "Team signups",
  "steps": [
    { "event": "signup_started" },
    { "event": "signup_completed", "filters": { "plan": "team" } }
  ]
}
```

## Check your own Playwright journey

Build this checkout with `npm run build`. In a project using `@playwright/test`,
run `npm install --save-dev /absolute/path/to/funnellint` with the path to this
checkout. Save your [imported definition](#import-a-saved-posthog-funnel) beside
your test as `team-signups.json`.

The example assumes each test build sends a single signup batch to its own
`/e/` proxy. Replace the URLs, endpoint, locators and completion signal to match
your test app. Use synthetic accounts and a test ingestion endpoint.

```ts
import { test, expect } from '@playwright/test';
import { checkPostHog } from 'funnellint/playwright';
import funnel from './team-signups.json' with { type: 'json' };

test('team signup still counts', async ({ browser }) => {
  const { report, warnings } = await checkPostHog({
    browser,
    funnel,
    baseline: 'https://before.example.test/signup',
    candidate: 'https://after.example.test/signup',
    endpoint: '/e/',
    allowProperties: { signup_completed: ['plan', 'tier'] },
    async journey(page, url) {
      await page.goto(url);
      await page.getByLabel('Team name').fill('Synthetic team');
      const endpoint = new URL('/e/', url);
      await Promise.all([
        page.waitForResponse(response => {
          const target = new URL(response.url());
          return response.request().method() === 'POST' &&
            target.origin === endpoint.origin && target.pathname === endpoint.pathname;
        }),
        page.getByRole('button', { name: 'Create team' }).click(),
      ]);
      await expect(page.getByRole('status')).toHaveText('Team created');
      return { complete: true };
    },
  });
  expect(report.status, JSON.stringify({ report, warnings })).toBe('pass');
});
```

The helper returns `report`, per-build `warnings` and an `input` object you can
give directly to `check_funnel`. Review the selected values before sharing.
Playwright runs in your test process. The MCP server never runs browser code.

### Capture boundaries

- Each build gets an isolated page with service workers blocked. The helper
  observes [Playwright requests](https://playwright.dev/docs/network) from
  that page and closes the context after the journey. UI failures still
  fail the Playwright test.
- Use the exact ingestion origin and path, including any trailing slash,
  or a root-relative proxy path. Only matching POST bodies are decoded.
  The helper observes traffic and leaves delivery to the app. Mock the
  endpoint in your test if events must stay local.
- The trace keeps only funnel event names and the scalar properties you
  explicitly allow per event. Include every filter key. Add possible
  replacement keys such as `tier` to enable rename suggestions. The allowlist
  applies to FunnelLint output. Playwright trace files have their own settings.
- Only return `{ complete: true }` when all relevant events have been emitted
  by the observed page. For batched traffic, wait for a known final flush.
  If server events, popups or a pending batch make coverage uncertain, omit
  the return value. Unconfirmed or empty captures return **inconclusive**.
- Events follow request and batch order. The decoder supports JSON events,
  arrays and `batch` envelopes, gzip and base64. Missing filter permissions,
  invalid payloads, non-scalar selected values, bodies over 1 MiB before or
  after decoding, and traces over 1,000 selected events make the result
  **inconclusive**. The [fixture](test/fixtures/signup.html) shows how to
  enable SDK events for a headless browser in a test environment.

## Connect an MCP client

Run `npm run build` after changing the source. Configure a local stdio server with
`node` as the command and the absolute path to `dist/cli.js` as its only argument.

For clients that use an `mcpServers` configuration, replace the example path below.

```json
{
  "mcpServers": {
    "funnellint": {
      "command": "node",
      "args": ["/absolute/path/to/funnellint/dist/cli.js"]
    }
  }
}
```

The server waits for MCP messages on standard input. Try this prompt in your client.

> Call `get_example` and pass its complete structured result to `check_funnel`.
> Explain the first mismatch. In a copy of the candidate, restore the missing field
> and run the check again.

## Import a saved PostHog funnel

`import_posthog_funnel` accepts a single `insight` argument. For offline use, pass
the saved insight JSON object, including its `query`. You can also pass a
`FunnelsQuery` directly. The tool returns the same definition as the command above.
Use the entire structured result as the `funnel` argument to `check_funnel`.
The MCP tool never writes files.

### Read from a project

For a live import, configure the following environment variables on the process
running FunnelLint. Keep the key in your local secret manager. Leave it out of
prompts, tool arguments, shell history and committed files.

| Variable | Value |
| --- | --- |
| `POSTHOG_HOST` | The [private API origin](https://posthog.com/docs/api) for your project, such as `https://us.posthog.com`, `https://eu.posthog.com` or a self-hosted HTTPS origin. |
| `POSTHOG_PROJECT_ID` | Your numeric PostHog project ID. |
| `POSTHOG_PERSONAL_API_KEY` | A personal key scoped to the project with [`insight:read`](https://posthog.com/docs/api/insights). |

Use a numeric insight ID, eight-character short ID or plain insight link such as
`https://us.posthog.com/project/7/insights/SignUp42`. The link must match the
configured host and project. Omit query parameters and fragments.
For example, replace the synthetic ID below with your own.

```sh
node dist/cli.js import-posthog SignUp42 --out team-signups.json
```

Or try this in your MCP client with your own insight ID and sanitized traces.

> Call `import_posthog_funnel` with `{"insight":"SignUp42"}`. Use the result as
> `funnel` in `check_funnel` with the baseline and candidate I supply.

FunnelLint requests the saved definition using one read-only GET. It does not
follow redirects or query event history. Only the name, ordered steps, exact
filters and format version appear in the output. Review names and filter values
before sharing them or committing a definition. Import again after editing the
saved insight to pick up its changes.

### What the import covers

- Use an [ordered funnel](https://posthog.com/docs/product-analytics/funnels)
  with at least two named event steps. Exact event filters can use a string,
  number or boolean, including a one-item value list. Global filters apply to
  every step. Step and fixed filters must all hold on that same event.
- The importer rejects unsupported conditions, including multi-value alternatives,
  conflicting filters, person or cohort rules, actions, optional steps, strict or
  unordered steps, exclusions, test-account filtering, breakdowns and custom windows.
  A failed import returns an error without a partial definition.
- Check one journey per trace, already within the [default 14-day conversion
  window](https://github.com/PostHog/posthog/blob/master/products/product_analytics/mcp/prompts/query-funnel.md).
  FunnelLint checks instrumentation. It does not evaluate dates, elapsed time,
  user identity, dashboard overrides or aggregate conversion counts.
- `schemaVersion: 1` identifies the local format. Earlier unversioned definitions
  still work with `check_funnel`. Unknown versions are rejected.

## Check a funnel

`get_example` returns the [synthetic signup example](src/team-signups.json).
`check_funnel` accepts its output directly. You can also provide the following arguments.

```json
{
  "funnel": {
    "schemaVersion": 1,
    "name": "Team signups",
    "steps": [
      { "event": "signup_started" },
      { "event": "signup_completed", "filters": { "plan": "team" } }
    ]
  },
  "baseline": [
    { "event": "signup_started" },
    { "event": "signup_completed", "properties": { "plan": "team" } }
  ],
  "candidate": [
    { "event": "signup_started" },
    { "event": "signup_completed", "properties": { "tier": "team" } }
  ]
}
```

This returns **regression** at step 2. The candidate emits `signup_completed`, but
it lacks `plan`. The report suggests `tier` as a possible rename because exactly one
new key holds the expected value. A matching value alone cannot establish intent.
Restoring `plan: "team"` gives **pass**.

| Status | Meaning |
| --- | --- |
| `pass` | The baseline and candidate both satisfy every step. |
| `regression` | The baseline passes and a complete candidate misses a step or filter. |
| `inconclusive` | A trace is absent, empty, or marked incomplete, or the baseline already fails. |

**Capture scope matters.** Use one ordered, sanitized run of the same journey per
trace. A nonempty array is assumed complete. Set `baselineComplete` or
`candidateComplete` to `false` if the recording stopped early, omitted a required
property, or missed events sent by the server. This changes the example verdict to
`inconclusive`. The check evaluates the supplied events only. It cannot verify
delivery to an analytics provider or predict a production conversion rate.

### Matching and diagnostics

- Each step consumes the earliest matching event after the previous step. Unrelated
  events and failed attempts can appear between matches. Repeated steps need distinct events.
- All filters on a step must match the same event. Keys and values are exact and
  case-sensitive. Use flat strings, numbers, booleans, or `null`. Missing keys differ
  from `null`, and `"1"` differs from `1`. Extra event properties are allowed.
- The response includes a readable explanation and a structured report. Each entry in
  `steps` has one-based `baselinePosition` and `candidatePosition` values. A `null`
  position means the step was unmatched or could not be evaluated.
- For a non-passing result, inspect `issue.trace`, `issue.reason`, and `suggestion`.
  The baseline takes priority. For the first unmatched step, the report identifies
  a missing event, an earlier unused match, or the first filter difference on the
  first same-name attempt after the preceding step.
- Use only fields safe to share with the client. Reports can include expected and
  observed filter values. Unsupported definitions, such as an empty funnel or nested
  filters, return a tool input error.

## Roadmap

| Phase | Deliverable |
| --- | --- |
| 0 · Setup · Complete | Local MCP server, synthetic example, and an end-to-end smoke test |
| 1 · Comparison · Complete | Match ordered events and exact property filters. Report the first mismatch or missing evidence. |
| 2 · PostHog · Complete | Import a saved funnel into a small, versioned local definition. |
| 3 · Playwright · Complete | Capture allowlisted fields during a test and compare the baseline with a candidate build. |
| 4 · Automation | Run the same checker from MCP, the command line, and a reusable GitHub Action. |

## Contributing

[Open an issue](https://github.com/vignesh-chaturvedi/funnellint/issues) with a small, synthetic
example of a tracking failure. Include what the report expects and what the browser emitted.
Leave out customer data, credentials, and raw production traces.

## License

[MIT](LICENSE)
