# Contributing to FunnelLint

Use Node.js 24 or newer. Start with `npm ci --ignore-scripts` and `npm test`.
For browser changes run `npx playwright install --only-shell chromium` and
`npm run test:browser`. Use `npm run test:package` to install the distributable
in a temporary consumer project and run the [signup app](examples/signup/README.md).
That test downloads public npm dependencies and uses only loopback HTTP for signup.

- Start with a failing test and a minimal synthetic trace. Include a passing control.
- Keep matching independent of MCP, CLI, browser capture and provider APIs.
- Reject conditions that cannot be modeled. Missing evidence stays inconclusive.
- Keep server stdout for MCP messages. Keep credentials and customer data out of
  logs, issues, screenshots, fixtures and commits.
- Run `npm run build:action` after changing bundled code. Review the source diff
  alongside the generated bundle. Tests verify they agree.

Open an issue with the smallest example that demonstrates a problem. Describe the
expected outcome and which command or tool you ran. See [Security](SECURITY.md)
for private reports.
