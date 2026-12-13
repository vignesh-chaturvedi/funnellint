import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

export async function connectClient(env = {}) {
  const client = new Client({ name: 'funnellint-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    env,
    args: [fileURLToPath(new URL('../dist/cli.js', import.meta.url))],
  }));
  return client;
}
