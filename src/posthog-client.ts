import { importPostHogFunnel, PostHogError } from './posthog.js';

const positiveId = /^[1-9]\d*$/;
const shortId = /^[A-Za-z0-9_-]{8}$/;

function configuredHost(host: string) {
  const url = URL.parse(host);
  const loopback = url?.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  if (!url || (url.protocol !== 'https:' && !loopback) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new PostHogError('Set POSTHOG_HOST to the HTTPS origin of your PostHog instance.');
  }
  return url;
}

function insightId(reference: string | number, host: URL, project: string) {
  const id = String(reference);
  if (positiveId.test(id)) return { id, field: 'id' } as const;
  if (shortId.test(id)) return { id, field: 'short_id' } as const;

  // A pasted link can identify an insight, but never choose where the key is sent.
  const link = URL.parse(id);
  const match = link?.pathname.match(/^\/project\/(\d+)\/insights\/([A-Za-z0-9_-]{8})\/?$/);
  if (!link || link.origin !== host.origin || link.username || link.password ||
      link.search || link.hash || !match || match[1] !== project) {
    throw new PostHogError('Use an insight ID, short ID or plain insight URL for the configured PostHog host and project.');
  }
  // Eight-digit short IDs can collide with a different insight's numeric ID.
  return { id: match[2]!, field: 'short_id' } as const;
}

export function validateReference(reference: string, checkEnvironment = false) {
  const link = URL.parse(reference);
  const path = link?.pathname.match(/^\/project\/([1-9]\d*)\/insights\/[A-Za-z0-9_-]{8}\/?$/);
  if (!link || !path || reference !== link.origin + link.pathname) {
    throw new PostHogError('Use a plain HTTPS link like https://us.posthog.com/project/7/insights/SignUp42 without query parameters.');
  }
  configuredHost(link.origin);
  if (checkEnvironment) requestSettings(reference);
}

function requestSettings(reference: string | number) {
  const { POSTHOG_HOST: host, POSTHOG_PROJECT_ID: project, POSTHOG_PERSONAL_API_KEY: key } = process.env;
  if (!host || !project || !positiveId.test(project) || !key?.trim()) {
    throw new PostHogError(
      'Set POSTHOG_HOST, POSTHOG_PROJECT_ID and POSTHOG_PERSONAL_API_KEY in the server environment, ' +
      'or supply a saved insight JSON object.',
    );
  }
  const origin = configuredHost(host);
  const { id, field } = insightId(reference, origin, project);
  const endpoint = new URL(`/api/projects/${project}/insights/${id}/`, origin);
  endpoint.searchParams.set('basic', 'true');
  endpoint.searchParams.set('refresh', 'force_cache');
  return { id, field, endpoint, key };
}

// A saved definition needs no chart results. Bound the decoded body even for chunked responses.
async function readInsight(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new PostHogError('PostHog returned an empty response.');
  const parts: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 2 * 1024 * 1024) {
      await reader.cancel().catch(() => {});
      throw new PostHogError('The saved insight exceeds the 2 MiB import limit.');
    }
    parts.push(value);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts))) as unknown;
}

async function fetchInsight(reference: string | number) {
  const { id, field, endpoint, key } = requestSettings(reference);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new PostHogError('Could not reach PostHog. Check POSTHOG_HOST and the connection.');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) {
      throw new PostHogError('PostHog denied access. Check project access and the insight:read scope.');
    }
    if (response.status === 404) throw new PostHogError('PostHog insight not found in the configured project.');
    if (response.status === 429) throw new PostHogError('PostHog rate limit reached. Retry later.');
    throw new PostHogError(`PostHog request failed (HTTP ${response.status}).`);
  }

  let insight: unknown;
  try {
    insight = await readInsight(response);
  } catch (error) {
    if (error instanceof PostHogError) throw error;
    throw new PostHogError('Could not read the PostHog response as JSON.');
  }
  const actual = insight && typeof insight === 'object' && (insight as Record<string, unknown>)[field];
  if ((typeof actual !== 'number' && typeof actual !== 'string') || String(actual) !== id) {
    throw new PostHogError('The PostHog response did not match the requested insight.');
  }
  return insight;
}

export async function loadPostHogFunnel(input: string | number | Record<string, unknown>) {
  return importPostHogFunnel(typeof input === 'object' ? input : await fetchInsight(input));
}

export function importError(error: unknown) {
  return error instanceof PostHogError ? error.message : 'Could not import the PostHog funnel.';
}
