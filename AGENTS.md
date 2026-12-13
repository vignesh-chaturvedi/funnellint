# Working on FunnelLint

- Use TypeScript, Node.js 24 or newer, and npm. Commit the lockfile with dependency changes.
- Keep matching logic independent of the MCP transport, browser tests, and provider APIs.
- Reserve stdout for MCP messages when serving over stdio. Send diagnostics to stderr.
- Use synthetic traces in tests and documentation. Distinguish a confirmed mismatch from missing evidence.
- Run `npm test` and review the staged diff before each commit.
- Commit each completed phase directly to `main` and push to `origin/main`. Do not create a branch or open a pull request for this workflow.
- Keep commit messages concise and technical. Omit attribution lines and commit trailers.
