import { gunzipSync } from 'node:zlib';
import type { CheckInput, TraceEvent } from './schema.js';

const maxBytes = 1024 * 1024;
const maxEvents = 1000;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function decode(body: Buffer | null, compression: string | null): unknown {
  if (!body?.length || body.length > maxBytes) throw new Error();
  // Modern SDKs can send gzip without a compression query parameter.
  if (body[0] === 0x1f && body[1] === 0x8b) {
    return JSON.parse(utf8.decode(gunzipSync(body, { maxOutputLength: maxBytes })));
  }

  let text = utf8.decode(body).trim();
  if (text.startsWith('data=')) {
    const form = new URLSearchParams(text);
    if (form.getAll('data').length !== 1) throw new Error();
    text = form.get('data')!;
    compression ??= form.get('compression');
  }
  if (compression === 'base64') {
    text = utf8.decode(Buffer.from(atob(text), 'latin1'));
  } else if (compression) {
    throw new Error();
  }
  return JSON.parse(text);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function entries(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (record(data) && Array.isArray(data.batch)) return data.batch;
  return [data];
}

type Scalar = NonNullable<TraceEvent['properties']>[string];

function scalar(value: unknown): value is Scalar {
  return value === null || typeof value === 'string' || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value));
}

export type AllowProperties = Readonly<Record<string, readonly string[]>>;

export function capturePolicy(funnel: CheckInput['funnel'], allowProperties: AllowProperties) {
  const events = new Map(funnel.steps.map(step => [step.event, new Set<string>()]));
  for (const [event, keys] of Object.entries(allowProperties)) {
    const allowed = events.get(event);
    if (!allowed || !Array.isArray(keys)) {
      throw new Error('allowProperties must map funnel event names to arrays of property names.');
    }
    for (const key of keys) {
      if (typeof key !== 'string' || !key.trim() || key === '__proto__') {
        throw new Error('Invalid name in allowProperties.');
      }
      allowed.add(key);
    }
  }
  const missing = funnel.steps.some(step =>
    Object.keys(step.filters ?? {}).some(key => !events.get(step.event)!.has(key)),
  );
  return { events, missing };
}

export function createCapture(policy: ReturnType<typeof capturePolicy>) {
  const events: TraceEvent[] = [];
  const warnings = new Set<string>();
  if (policy.missing) warnings.add('A required filter property was not allowlisted.');

  function collect(item: unknown) {
    if (!record(item) || typeof item.event !== 'string' || !item.event.trim()) {
      warnings.add('A capture contained an unrecognized event.');
      return;
    }
    const allowed = policy.events.get(item.event);
    if (!allowed) return;
    if (events.length >= maxEvents) {
      warnings.add('The trace exceeded the event limit.');
      return;
    }
    const values = item.properties === undefined ? {} : item.properties;
    if (!record(values)) {
      warnings.add('An event had invalid properties.');
      return;
    }
    const selected: [string, Scalar][] = [];
    for (const key of allowed) {
      if (!Object.hasOwn(values, key)) continue;
      const value = values[key];
      if (scalar(value)) selected.push([key, value]);
      else warnings.add('An allowlisted property was not a flat JSON value.');
    }
    events.push(selected.length
      ? { event: item.event, properties: Object.fromEntries(selected) }
      : { event: item.event });
  }

  return {
    // Keep only selected scalar fields. Never attach request bodies or parser errors to reports.
    request(body: Buffer | null, compression: string | null) {
      try {
        for (const item of entries(decode(body, compression))) collect(item);
      } catch {
        warnings.add('A PostHog request was unreadable, unsupported or too large.');
      }
    },
    finish(complete: boolean) {
      if (!complete) warnings.add('The journey did not confirm a complete capture.');
      if (!events.length) warnings.add('No funnel events were observed.');
      return { events, complete: warnings.size === 0, warnings: [...warnings] };
    },
  };
}
