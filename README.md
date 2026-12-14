# FunnelLint

![FunnelLint — Catch broken tracking before you ship](docs/assets/banner.svg)

[Interactive demo](https://vignesh-chaturvedi.github.io/funnellint/) · [Quick start](#try-it-locally) · [MCP clients](docs/setup.md#connect-a-local-mcp-client) ·
[MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.vignesh-chaturvedi%2Ffunnellint/versions/0.1.0) · [Playwright](#check-your-own-playwright-journey) · [GitHub Action](#use-the-github-action) ·
[Architecture](docs/architecture.md) · [Changelog](CHANGELOG.md)

Will this change stop a saved funnel from counting a successful signup?

Imagine a signup page still works after a refactor. Its completion event now sends
`tier: "team"` where a saved report expects `plan: "team"`. A browser test can pass
while the report misses the conversion. FunnelLint checks for that mismatch before deployment.

Run the same Playwright journey on two builds and compare their PostHog
events against a saved funnel. The [CLI](#check-from-the-command-line),
[GitHub Action](#use-the-github-action) and read-only [Model Context Protocol
(MCP) server](#connect-an-mcp-client) share the same checker.

![A signup succeeds but the funnel misses step 2 until plan is restored](docs/assets/demo.svg)

| Build | Completion properties | UI | Funnel requiring `plan = team` |
| --- | --- | --- | --- |
| Baseline | `{"plan":"team"}` | Team created | Pass |
| Candidate | `{"tier":"team"}` | Team created | Regression at step 2 |
| Repaired | `{"plan":"team"}` | Team created | Pass |

If capture is incomplete, FunnelLint reports **inconclusive**. The
[standalone example](examples/signup/README.md) reproduces the change locally.

## Try it locally

Use Node.js 24 or newer and npm.

Download [funnellint-0.1.0.tgz](https://github.com/vignesh-chaturvedi/funnellint/releases/download/v0.1.0/funnellint-0.1.0.tgz)
and run this from its directory. No PostHog account is needed for the demo.

```sh
npx --yes ./funnellint-0.1.0.tgz demo
```

Or build from source.

```sh
git clone https://github.com/vignesh-chaturvedi/funnellint.git
cd funnellint
npm ci
npm run build
node dist/cli.js demo
```

Press Enter to repair the synthetic signup. Use `demo --yes` for automatic replay.
See the [setup guide](docs/setup.md) to configure a project or connect a client.

Try the [synthetic signup](src/team-signups.json) without a browser or PostHog
account. This example intentionally exits with code `1`. Look for the missing
`plan` property at step 2 and the possible rename to `tier`.

```sh
node dist/cli.js check src/team-signups.json
```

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

The suite also checks a funnel with the same events and no property filters.
That funnel still counts a signup after the property rename. It misses the
signup if the completion event disappears or fires before the start event.

Replay the [browser captures](#check-from-the-command-line) without starting
Chromium again.

```sh
node dist/cli.js check test-results/signup-pass.json
node dist/cli.js check test-results/signup-regression.json
node dist/cli.js check test-results/signup-missing.json
node dist/cli.js check test-results/signup-reversed.json
node dist/cli.js check test-results/signup-inconclusive.json
```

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

## Check from the command line

`funnellint check <file|-> [--json]` takes the same [input object](#check-a-funnel)
as `check_funnel`, including the two completeness flags. Use `-` for stdin.
An installed `funnellint` binary and `node dist/cli.js` in this checkout accept
the same arguments. With no arguments, the binary serves MCP over stdio.

```sh
node dist/cli.js check - --json < src/team-signups.json
```

| Exit | Result | Meaning |
| --- | --- | --- |
| 0 | `pass` | Both traces match. |
| 1 | `regression` | A complete candidate fails after a passing baseline. |
| 2 | `inconclusive` | Evidence is missing or incomplete, or the baseline fails. |
| 3 | No verdict | Check the arguments, file or JSON schema. |

`--json` prints the structured MCP report on stdout, including for exits 1
and 2. Input errors go to stderr. Local reports can include filter values,
so use sanitized inputs and review them before sharing.

## Use the GitHub Action

Add this step after producing the check input in the same job. The
[packaged action](action.yml) reads a JSON file inside the workspace.
It runs offline without a PostHog key, npm install or write permissions.

```yaml
- name: Check signup tracking
  id: signup
  uses: vignesh-chaturvedi/funnellint@v0.1.0
  with:
    file: test-results/signup.json
    fail-on: regression
```

For reproducible runs, replace the version tag with a reviewed full commit SHA.
Choose how to handle findings with `fail-on`.

| Setting | Pass | Regression | Inconclusive |
| --- | --- | --- | --- |
| `never` (default) | Pass | Warn | Warn |
| `regression` | Pass | Fail | Warn |
| `non-pass` | Pass | Fail | Fail |

A missing file, invalid input or unknown policy always fails the step.
The Action writes a job summary and sets `status`, `trace`, `step` and `reason`
outputs before applying the policy. For example, use
`${{ steps.signup.outputs.status }}` in a later step. Unavailable fields
are empty. The summary can show short event and property identifiers.
It omits the raw traces, funnel name and filter values.

### Save the input from Playwright

In the [journey below](#check-your-own-playwright-journey), keep `input`
from the result of `checkPostHog`. When the Action controls whether a
finding blocks CI, replace the final report assertion with this file write.
Keep the UI assertions in the journey.

```ts
import { mkdir, writeFile } from 'node:fs/promises';

// Inside the test, after const { input } = await checkPostHog(...).
await mkdir('test-results', { recursive: true });
await writeFile('test-results/signup.json', JSON.stringify(input), { mode: 0o600 });
```

Use a separate filename for each journey. The [CI workflow](.github/workflows/ci.yml)
checks the same repaired signup capture through both the CLI and the Action.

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

### Verify a saved signup funnel

In a test project, save a sequential funnel with `signup_started` followed by
`signup_completed`. Use the default 14-day window and leave all filters off.
You can test the definition even if the project has no events.

Run the [Chromium suite](#see-a-tracking-regression-in-chromium) first. With
the [read-only API settings](#read-from-a-project) configured and `jq` installed,
replace `SignUp42` with your insight ID. This command swaps the saved definition
into a local browser capture. It sends no signup events to PostHog.

```sh
node dist/cli.js import-posthog SignUp42 \
  | jq -e --slurpfile run test-results/signup-missing.json '$run[0] + {funnel: .}' \
  | node dist/cli.js check -
```

Expect a **regression** at step 2 and exit code 1. Change the capture filename
to try the other cases. If you add an exact `plan = team` filter to step 2,
only the property rename changes the verdict.

| Capture in `test-results/` | No filters | Step 2 requires `plan = team` |
| --- | --- | --- |
| `signup-pass.json` | Pass | Pass |
| `signup-regression.json` | Pass | Missing `plan`, possible rename to `tier` |
| `signup-missing.json` | Missing completion | Missing completion |
| `signup-reversed.json` | Completion out of order | Completion out of order |
| `signup-inconclusive.json` | Inconclusive | Inconclusive |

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
| 4 · Automation · Complete | Run the same checker from MCP, the command line, and a reusable GitHub Action. |
| 5 · Integration validation | [Replay synthetic signups against a saved PostHog funnel](#verify-a-saved-signup-funnel). |
| 6 · Onboarding | Run an offline demo, initialize a project and diagnose PostHog access. |
| 7 · Package validation | Install a tarball in a [separate signup app](examples/signup/README.md) and check both builds. |
| 8 · Examples and guides | Inspect the signup comparison, client setup and data flow. |
| 9 · Distribution | [Try the interactive demo](https://vignesh-chaturvedi.github.io/funnellint/) or install a release. |
| 10 · Early access | [Try one journey](docs/pilot.md) and share a sanitized result. |

Which step took the most time to set up? Did the check catch a tracking issue
that the UI test missed? [Share pilot feedback](https://github.com/vignesh-chaturvedi/funnellint/issues/new?template=pilot.yml)
without credentials or customer data.

## Contributing

See the [development guide](CONTRIBUTING.md) and [security notes](SECURITY.md).

Run `npm test` for unit, CLI, Action and MCP tests. Run `npm run test:browser`
for the [Chromium suite](#see-a-tracking-regression-in-chromium). After changing
the checker or Action, run `npm run build:action` and commit `action/index.cjs`
with the source. Tests verify that the committed bundle matches the source.

[Open an issue](https://github.com/vignesh-chaturvedi/funnellint/issues) with a small, synthetic
example of a tracking failure. Include what the report expects and what the browser emitted.
Leave out customer data, credentials, and raw production traces.

## License

[MIT](LICENSE)
