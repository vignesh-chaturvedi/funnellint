import { writeFile } from 'node:fs/promises';
import { json } from 'node:stream/consumers';
import { importError, loadPostHogFunnel } from './posthog-client.js';
import { importPostHogFunnel, PostHogError } from './posthog.js';

async function readStdin() {
  try {
    return await json(process.stdin);
  } catch {
    throw new PostHogError('Expected a saved PostHog insight as JSON on stdin.');
  }
}

export async function importCommand(args: string[]) {
  const [source, flag, file] = args;
  try {
    if (!source || source === '--out' || (args.length !== 1 && !(args.length === 3 && flag === '--out' && file))) {
      throw new PostHogError('Usage: funnellint import-posthog <id|url|-> [--out file.json]');
    }
    const funnel = source === '-'
      ? importPostHogFunnel(await readStdin())
      : await loadPostHogFunnel(source);
    const output = JSON.stringify(funnel, null, 2) + '\n';
    if (!file) {
      process.stdout.write(output);
      return;
    }
    try {
      await writeFile(file, output, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
        throw new PostHogError('Output file already exists. Choose a new path.');
      }
      throw new PostHogError('Could not write the output file. Check the path and permissions.');
    }
  } catch (error) {
    console.error(importError(error));
    process.exitCode = 1;
  }
}
