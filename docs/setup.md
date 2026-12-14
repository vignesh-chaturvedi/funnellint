# First run

Use Node.js 24 or newer. Choose the standalone bundle for an MCP client or the
CLI archive for terminal checks and Playwright.

## Install the standalone MCP server

Look up `io.github.vignesh-chaturvedi/funnellint` in the
[official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.vignesh-chaturvedi%2Ffunnellint/versions/0.1.0).
Download the [v0.1.0 bundle](https://github.com/vignesh-chaturvedi/funnellint/releases/download/v0.1.0/funnellint-0.1.0.mcpb).
Compare the file's SHA-256 with `fileSha256` in the registry record before opening
it. Open the verified file in a client that supports Node.js MCP bundles.

For a client that accepts a local command, run the following in the download
directory on macOS or Linux. Stop if verification fails.

```sh
echo "11b426ac36e1044812099f0854574e28fbe6454f9f425d3f37c53b744bc44d04  funnellint-0.1.0.mcpb" | shasum -a 256 -c - &&
  unzip funnellint-0.1.0.mcpb -d funnellint-0.1.0
```

Keep the extracted folder in a permanent location. Use the absolute path to
`funnellint-0.1.0/server/index.mjs` in place of the path to `dist/cli.js`
in the [client examples](#connect-a-local-mcp-client). The bundle includes
its dependencies. [Verify the connection](#verify-the-connection) with no API key.

## Install the CLI

Download the
[release tarball](https://github.com/vignesh-chaturvedi/funnellint/releases/download/v0.1.0/funnellint-0.1.0.tgz)
into your project and use the local executable.

```sh
npm install --save-dev ./funnellint-0.1.0.tgz
npx --no-install funnellint demo
```

For the client examples below you may point Node at the absolute path to
`node_modules/funnellint/dist/cli.js` in that project.

For a local checkout, run `npm ci` and `npm run build`
in the repository. Use `node /absolute/path/to/funnellint/dist/cli.js` wherever
this guide uses `funnellint`. With a local package installation use `npx --no-install funnellint`.

## Reproduce a tracking failure

Run `funnellint demo`. The signup succeeds but its completion event has lost
the required `plan` key. Press Enter to restore it or type `q` to quit.
The demo runs offline and writes nothing. It exits successfully after showing
the expected results. Use `demo --yes` for a replay without prompts.

1. In an empty directory run `funnellint init` and press Enter. In a script use
   `funnellint init --demo`. This creates `funnellint.json` and refuses to overwrite it.
2. Run `funnellint doctor`. It checks the config and the bundled example locally.
3. Save this as `traces.json`. Set either completeness flag to false if capture
   stopped early or missed a source.

```json
{
  "baseline": [
    { "event": "signup_started" },
    { "event": "signup_completed", "properties": { "plan": "team" } }
  ],
  "candidate": [
    { "event": "signup_started" },
    { "event": "signup_completed", "properties": { "tier": "team" } }
  ],
  "baselineComplete": true,
  "candidateComplete": true
}
```

4. Run `funnellint check --configured traces.json`. Expect a step 2 regression
   and exit code 1. Change `tier` to `plan` in the candidate and run again for exit 0.
   Use `--json` for the structured result. Missing evidence exits 2. Input and
   setup failures exit 3.

The configured check accepts traces only. For a self-contained file with its own
`funnel`, use `funnellint check file.json`. That command always runs offline.

## Connect one saved PostHog funnel

In a new directory, run `funnellint init` and paste a plain insight URL without
query parameters. Or use `funnellint init --insight https://us.posthog.com/project/7/insights/SignUp42`
with your own link. Keep the resulting local config out of version control.
The link identifies a funnel. The process environment controls API access.

- Set `POSTHOG_HOST` to the HTTPS origin, for example `https://us.posthog.com`.
  Set `POSTHOG_PROJECT_ID` to the numeric project ID. Both must match the link.
- Create a short-lived [personal key](https://posthog.com/docs/api/personal-api-keys)
  for just this test project with [insight:read](https://posthog.com/docs/api/insights).
  Inject `POSTHOG_PERSONAL_API_KEY` using your secret manager. Keep keys out of config,
  commands, prompts, screenshots and Git. Never expose them to untrusted code.
- Run `funnellint doctor` for offline diagnostics. Run `funnellint doctor --live`
  for a single read of the definition. An access error means you should check the
  host, project, expiration and scope. An unsupported option calls for a simpler
  [saved funnel](../README.md#what-the-import-covers).
- Run `funnellint check --configured traces.json` to fetch the current definition
  on each check. A property rename only matters if a filter requires that property.
  To run offline in CI, use a reviewed snapshot and a complete check file.
  Revoke the test key after validation.

## Connect a local MCP client

Use the bundle, an installed package or a built checkout. Replace the absolute
path in your client's example with the entry point you chose above.
If a desktop client cannot find Node, replace `node` with the full path from
`node -p "process.execPath"`. The server speaks stdio with no CLI arguments.
It needs no PostHog credentials for the example or for importing a saved JSON object.
For authenticated reads supply the three environment variables to the server
process through a trusted launcher. The server ignores project config and expects
an explicit insight reference.

### Codex

```sh
codex mcp add funnellint -- node /absolute/path/to/funnellint/dist/cli.js
```

Use `codex mcp list` to verify registration. [Codex MCP guide](https://developers.openai.com/codex/mcp/)

### Claude Code

```sh
claude mcp add --transport stdio funnellint -- node /absolute/path/to/funnellint/dist/cli.js
```

Check `/mcp` in a fresh session. [Claude Code MCP guide](https://code.claude.com/docs/en/mcp)

### Claude Desktop and Cursor

Merge this entry into the existing `mcpServers` object. Use
[Claude Desktop's developer settings](https://modelcontextprotocol.io/docs/develop/connect-local-servers)
to edit `claude_desktop_config.json`, then restart the app. For
[Cursor](https://cursor.com/docs/context/mcp) use the project's `.cursor/mcp.json`.

```json
{
  "mcpServers": {
    "funnellint": { "command": "node", "args": ["/absolute/path/to/funnellint/dist/cli.js"] }
  }
}
```

### VS Code

Merge this into [`.vscode/mcp.json`](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).
Review the command before starting the server.

```json
{
  "servers": {
    "funnellint": { "type": "stdio", "command": "node", "args": ["/absolute/path/to/funnellint/dist/cli.js"] }
  }
}
```

### Verify the connection

Ask the client to run this check.

> Call get_example. Pass the full structured result to check_funnel. Which step
> stopped counting? Restore the missing property in a copy and check again.

Expect a regression followed by a pass. A terminal running the server directly
will wait quietly for a client. Use `demo` for human-readable output.
