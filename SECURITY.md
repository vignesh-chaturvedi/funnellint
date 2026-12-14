# Security

The latest release on the 0.1 line receives fixes. For a security concern, use
[private vulnerability reporting](https://github.com/vignesh-chaturvedi/funnellint/security/advisories/new)
when available. If the form is unavailable, request a private contact channel in
an issue without publishing sensitive details. Use a synthetic reproduction.

## Data boundaries

- Run trusted code in a disposable test environment. Keep real PostHog credentials
  out of untrusted builds and workflows. Use a short-lived project-scoped
  `insight:read` key, and revoke it when you finish. Rotate any exposed key.
- Live import reads one saved definition from the configured origin. Redirects
  are rejected. The response limit is 2 MiB after decoding. Use HTTPS outside
  the loopback test server. Only supply host and project values you trust.
- The local MCP server accepts explicit tool arguments. Give it synthetic or
  sanitized events. A client or its model provider can retain tool outputs.
- Playwright observes requests. Mock ingestion or use a local endpoint before
  running against a real app. Allowlist only necessary event properties.
- Treat snapshots and JSON reports as private. They may contain names, filters
  and property values. Review CLI output before sharing. The packaged Action
  omits values but may display short event and property names.
- Pin reviewed Action commits. The offline Action needs no PostHog key or write
  permissions. Run it on regular files in a trusted workspace.

A passing check covers one observed journey. It cannot establish delivery,
production conversion rates, identity resolution or behavior across sessions.
