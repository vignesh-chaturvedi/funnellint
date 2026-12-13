import { readFileSync } from 'node:fs';
import { checkFunnel } from './compare.js';
import { checkInput } from './schema.js';

export class CheckFileError extends Error {}

// Filter and property keys are supplied by the caller. Only expose schema fields in errors.
function location(path: PropertyKey[]) {
  let result = '';
  for (const field of path) {
    if (typeof field === 'symbol') break;
    if (typeof field === 'number') result += `[${field}]`;
    else result += result ? `.${field}` : field;
    if (field === 'filters' || field === 'properties') break;
  }
  return result || 'the root';
}

export function readCheck(source: string | 0) {
  let text: string;
  try {
    text = readFileSync(source, 'utf8');
  } catch {
    throw new CheckFileError('Cannot read the check input. Check the file path and permissions.');
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new CheckFileError('Expected one JSON object containing the funnel and traces.');
  }

  const parsed = checkInput.safeParse(data);
  if (!parsed.success) {
    const path = location(parsed.error.issues[0]?.path ?? []);
    throw new CheckFileError(`Invalid check input at ${path}. Use the check_funnel input format.`);
  }
  return checkFunnel(parsed.data);
}
