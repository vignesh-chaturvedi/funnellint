import type { Browser, Page, Request } from '@playwright/test';
import { checkFunnel } from './compare.js';
import { capturePolicy, createCapture, type AllowProperties } from './posthog-capture.js';
import { checkInput, type CheckInput, type CheckResult, type FunnelSource } from './schema.js';

export interface PostHogCheck {
  browser: Browser;
  funnel: FunnelSource;
  /** Start URLs passed to the same journey in two isolated browser contexts. */
  baseline: string;
  candidate: string;
  /** Absolute PostHog ingestion URL or a root-relative proxy path for each build. */
  endpoint: string;
  /** Additional fields are discarded, even if they occur in a filter. */
  allowProperties?: AllowProperties;
  /** Confirm completeness only after all relevant browser events have been sent. */
  journey: (page: Page, url: string) => Promise<{ complete: boolean } | void>;
}

export interface PlaywrightResult {
  /** Ready to pass unchanged to the check_funnel MCP tool. */
  input: CheckInput;
  report: CheckResult;
  warnings: { baseline: string[]; candidate: string[] };
}

function endpointFor(endpoint: string, start: string) {
  const base = URL.parse(start);
  if (!base || !['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('Each build needs an HTTP or HTTPS start URL without credentials.');
  }
  const relative = endpoint.startsWith('/');
  const url = relative ? URL.parse(endpoint, base) : URL.parse(endpoint);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || url.pathname === '/' || endpoint.startsWith('//') ||
      (relative && url.origin !== base.origin)) {
    throw new Error('Use an exact PostHog ingestion URL or root-relative path without credentials or query parameters.');
  }
  return url;
}

/** Compare the PostHog events emitted by the same Playwright journey on two builds. */
export async function checkPostHog(options: PostHogCheck): Promise<PlaywrightResult> {
  const { browser, baseline, candidate, endpoint, journey } = options;
  const funnel = checkInput.shape.funnel.parse(options.funnel);
  const policy = capturePolicy(funnel, options.allowProperties ?? {});
  const before = endpointFor(endpoint, baseline);
  const after = endpointFor(endpoint, candidate);

  async function run(start: string, target: URL) {
    const capture = createCapture(policy);
    const observe = (request: Request) => {
      if (request.method() !== 'POST') return;
      const url = URL.parse(request.url());
      if (url?.origin !== target.origin || url.pathname !== target.pathname) return;
      capture.request(request.postDataBuffer(), url.searchParams.get('compression'));
    };
    const context = await browser.newContext({ serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      page.on('request', observe);
      const confirmation = await journey(page, start);
      page.off('request', observe);
      return capture.finish(confirmation?.complete === true && !page.isClosed());
    } finally {
      await context.close();
    }
  }

  const base = await run(baseline, before);
  const next = await run(candidate, after);
  const input: CheckInput = {
    funnel,
    baseline: base.events,
    candidate: next.events,
    baselineComplete: base.complete,
    candidateComplete: next.complete,
  };
  return {
    input,
    report: checkFunnel(input),
    warnings: { baseline: base.warnings, candidate: next.warnings },
  };
}
