# How a check works

```mermaid
flowchart LR
  saved[Saved insight JSON] --> import[PostHog importer]
  api[PostHog API] -->|One optional GET| import
  import --> steps[Ordered steps and filters]
  before[Baseline UI] --> browser[Playwright capture]
  after[Candidate UI] --> browser
  browser -->|Allowlisted event traces| compare[Ordered comparison]
  steps --> compare
  compare --> report[Pass, regression or inconclusive]
  report --> cli[CLI]
  report --> mcp[MCP]
  report --> action[GitHub Action]
```

The importer rejects unsupported rules before returning a definition. The
browser helper runs the journey twice in isolated contexts. A single checker
consumes the earliest matching event for each step. It evaluates the baseline
first so a broken control cannot implicate the candidate.

The CLI, MCP server and packaged Action expose the same comparison. MCP accepts
data and explicit insight references. The Action runs entirely from a local
check file. The [security guide](../SECURITY.md) explains where data travels.
