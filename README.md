# FunnelLint

Will this change stop a saved funnel from counting a successful signup?

Imagine a signup page still works after a refactor. Its completion event now sends
`tier: "team"` where a saved report expects `plan: "team"`. A browser test can pass
while the report misses the conversion. FunnelLint checks for that mismatch before deployment.

**Phase 1** · Compare two local event traces against one ordered funnel through a
read-only Model Context Protocol (MCP) server. No account or credentials are required.
Bring your own sanitized data or try the built-in example. PostHog import and Playwright
capture are planned.

## Try it locally

Use Node.js 24 or newer and npm.

```sh
git clone https://github.com/vignesh-chaturvedi/funnellint.git
cd funnellint
npm ci
npm test
```

The suite builds the TypeScript project, tests the matcher, and uses an MCP client to
launch the server, discover both tools, and exercise all three results.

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

## Check a funnel

`get_example` returns the [synthetic signup example](src/team-signups.json).
`check_funnel` accepts its output directly. You can also provide the following arguments.

```json
{
  "funnel": {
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
| 2 · PostHog | Import a saved funnel into a small, versioned local definition. |
| 3 · Playwright | Capture allowlisted fields during a test and compare the baseline with a candidate build. |
| 4 · Automation | Run the same checker from MCP, the command line, and a reusable GitHub Action. |

## Contributing

[Open an issue](https://github.com/vignesh-chaturvedi/funnellint/issues) with a small, synthetic
example of a tracking failure. Include what the report expects and what the browser emitted.
Leave out customer data, credentials, and raw production traces.

## License

[MIT](LICENSE)
