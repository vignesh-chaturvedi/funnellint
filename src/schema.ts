import * as z from 'zod/v4';

const name = z.string().regex(/\S/, 'Expected a non-blank name');
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const properties = z.preprocess((input, ctx) => {
  // Zod records discard this key. A discarded filter would silently broaden the funnel.
  if (typeof input === 'object' && input !== null && Object.hasOwn(input, '__proto__')) {
    ctx.addIssue({ code: 'custom', message: 'Unsupported property name "__proto__"' });
  }
  return input;
}, z.record(name, scalar));

const step = z.strictObject({ event: name, filters: properties.optional() });
const event = z.strictObject({ event: name, properties: properties.optional() });
const trace = z.array(event).describe('Events in order from one run, with flat, sanitized properties.');

export const versionedFunnel = z.strictObject({
  schemaVersion: z.literal(1),
  name,
  steps: z.array(step).min(1),
});

export const checkInput = z.strictObject({
  funnel: versionedFunnel.partial({ schemaVersion: true }),
  baseline: trace.optional(),
  candidate: trace.optional(),
  baselineComplete: z.boolean().optional().describe('Set false for a partial or uncertain baseline.'),
  candidateComplete: z.boolean().optional().describe('Set false for a partial or uncertain candidate.'),
  synthetic: z.boolean().optional().describe('Optional marker from get_example.'),
});

const position = z.int().positive();
const traceName = z.enum(['baseline', 'candidate']);
const atStep = { trace: traceName, step: position, event: name };
const atProperty = { ...atStep, position, property: name, expected: scalar };

const issue = z.discriminatedUnion('reason', [
  z.object({ trace: traceName, reason: z.literal('missing_trace') }),
  z.object({ trace: traceName, reason: z.literal('incomplete_trace') }),
  z.object({ ...atStep, reason: z.literal('missing_event') }),
  z.object({ ...atStep, reason: z.literal('out_of_order'), position }),
  z.object({ ...atProperty, reason: z.literal('missing_property'), possibleRename: name.optional() }),
  z.object({ ...atProperty, reason: z.literal('property_mismatch'), actual: scalar }),
]);

export const checkOutput = z.object({
  status: z.enum(['pass', 'regression', 'inconclusive']),
  funnel: name,
  steps: z.array(z.object({
    step: position,
    event: name,
    baselinePosition: position.nullable(),
    candidatePosition: position.nullable(),
  })),
  issue: issue.optional(),
  summary: z.string(),
  suggestion: z.string().optional(),
});

export type CheckInput = z.output<typeof checkInput>;
// TypeScript widens schemaVersion when importing JSON. Validate it at the input boundary.
export type FunnelSource = Omit<z.input<typeof versionedFunnel>, 'schemaVersion'> & {
  schemaVersion?: number | undefined;
};
export type CheckResult = z.output<typeof checkOutput>;
export type Issue = z.output<typeof issue>;
export type Step = z.output<typeof step>;
export type TraceEvent = z.output<typeof event>;
