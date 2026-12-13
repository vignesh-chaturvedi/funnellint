# FunnelLint

Will this change stop a saved funnel from counting a successful signup?

Imagine a signup page still works after a refactor. Its completion event now sends
`tier: "team"` where a saved report expects `plan: "team"`. A browser test can pass
while the report misses the conversion. FunnelLint aims to catch that mismatch before deployment.

**Current status** · The local Model Context Protocol (MCP) server exposes one read-only
tool, `get_example`. It returns a synthetic funnel and two event traces. You can try it
without an account, credentials, or access to a production app. Automatic comparison,
PostHog import, and Playwright capture are planned.

## Try it locally

Use Node.js 24 or newer and npm.

```sh
git clone https://github.com/vignesh-chaturvedi/funnellint.git
cd funnellint
npm ci
npm test
```

The test builds the TypeScript project, starts the server as a child process, discovers
the tool through the official MCP client, and verifies the example it returns.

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

Ask your client to **call FunnelLint’s get_example tool and explain which property changed**.
Compare the output with the [sample data](src/team-signups.json). The server waits for
MCP messages on standard input when started directly.

## Roadmap

| Phase | Deliverable |
| --- | --- |
| 0 · Setup | Local MCP server, synthetic example, and an end-to-end smoke test |
| 1 · Comparison | Match ordered events and exact property filters. Report the first mismatch or missing evidence. |
| 2 · PostHog | Import a saved funnel into a small, versioned local definition. |
| 3 · Playwright | Capture allowlisted fields during a test and compare the baseline with a candidate build. |
| 4 · Automation | Run the same checker from MCP, the command line, and a reusable GitHub Action. |

## Contributing

[Open an issue](https://github.com/vignesh-chaturvedi/funnellint/issues) with a small, synthetic
example of a tracking failure. Include what the report expects and what the browser emitted.
Leave out customer data, credentials, and raw production traces.

## License

[MIT](LICENSE)
