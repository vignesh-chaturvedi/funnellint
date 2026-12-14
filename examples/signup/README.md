# Team signup example

From the repository root, use Node.js 24 or newer.

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
npm run test:package
```

The [test harness](../../scripts/test-package.mjs) builds a tarball, installs it
alongside Playwright in an empty temporary project, and runs the installed
commands. It imports the [synthetic filtered funnel](../team-signups.posthog.json)
from stdin. The [app](app.html) creates teams in memory over HTTP. Only the
loopback server receives its PostHog-shaped JSON requests.

Four form submissions succeed. The candidate replaces `plan` with `tier`, so
step 2 fails. Restoring `plan` turns the result green. Both reports are checked
again with the installed CLI. The harness removes the temporary directory on exit.

To adapt this example, copy [run.mjs](run.mjs) and the HTML into your own
ES module project with `@playwright/test` and FunnelLint installed. Supply a
filtered `funnel.json`, install Chromium and run `node run.mjs` from that directory.
Use an empty directory for the outputs. The example refuses to replace existing
captures. The separate [SDK test](../../test/signup.spec.mjs) exercises PostHog JS batching.
