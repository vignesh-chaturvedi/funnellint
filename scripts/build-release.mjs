import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import pkg from '../package.json' with { type: 'json' };
import server from '../server.json' with { type: 'json' };

assert.equal(server.name, pkg.mcpName);
assert.equal(server.version, pkg.version);
assert.equal(server.packages[0].identifier, pkg.name);
assert.equal(server.packages[0].version, pkg.version);
const out = resolve('release');
mkdirSync(out, { recursive: true });
const digest = name => createHash('sha256').update(readFileSync(join(out, name))).digest('hex');
const write = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
const scratch = mkdtempSync(join(tmpdir(), 'funnellint-bundle-'));
const archive = pkg.name + '-' + pkg.version + '.mcpb';
try {
  const entry = 'server/index.mjs';
  const result = await build({
    stdin: { contents: "import { startServer } from './src/server.ts'; await startServer();", resolveDir: process.cwd() },
    bundle: true, platform: 'node', target: 'node24', format: 'esm', metafile: true,
    banner: { js: "import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);" },
    outfile: join(scratch, entry),
  });
  const dependencies = new Set(Object.keys(result.metafile.inputs)
    .map(path => path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]).filter(Boolean));
  const notices = [];
  for (const name of [...dependencies].sort()) {
    for (const file of ['LICENSE', 'NOTICE']) {
      const path = join('node_modules', name, file);
      if (file === 'LICENSE' || existsSync(path)) notices.push(name + '\n' + readFileSync(path, 'utf8'));
    }
  }
  copyFileSync('LICENSE', join(scratch, 'LICENSE'));
  writeFileSync(join(scratch, 'THIRD_PARTY.txt'), notices.join('\n\n'));
  write(join(scratch, 'manifest.json'), {
    manifest_version: '0.3', name: pkg.name, display_name: server.title, version: pkg.version,
    description: server.description, author: { name: 'FunnelLint contributors' },
    license: pkg.license, homepage: pkg.homepage,
    server: { type: 'node', entry_point: entry, mcp_config: { command: 'node', args: ['${__dirname}/' + entry] } },
    tools_generated: true, compatibility: { runtimes: { node: '>=24' } },
  });
  const files = ['manifest.json', entry, 'LICENSE', 'THIRD_PARTY.txt'];
  for (const name of files) utimesSync(join(scratch, name), 946684800, 946684800);
  execFileSync('zip', ['-Xq', 'bundle.zip', ...files], { cwd: scratch, env: { ...process.env, TZ: 'UTC' } });
  copyFileSync(join(scratch, 'bundle.zip'), join(out, archive));
  const client = new Client({ name: 'bundle-check', version: pkg.version });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(scratch, entry)], env: {} }));
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map(t => t.name).sort(), ['check_funnel', 'get_example', 'import_posthog_funnel']);
    const sample = await client.callTool({ name: 'get_example', arguments: {} });
    const check = await client.callTool({ name: 'check_funnel', arguments: sample.structuredContent });
    assert.equal(check.structuredContent?.issue?.possibleRename, 'tier');
  } finally {
    await client.close();
  }
  const tgz = pkg.name + '-' + pkg.version + '.tgz';
  execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--ignore-scripts', '--pack-destination', out]);
  const bundle = {
    registryType: 'mcpb', identifier: server.repository.url + '/releases/download/v' + pkg.version + '/' + archive,
    fileSha256: digest(archive), transport: { type: 'stdio' },
  };
  write(join(out, 'server-bundle.json'), { ...server, packages: [bundle] });
  write(join(out, 'server-all.json'), { ...server, packages: [...server.packages, bundle] });
  const checks = [tgz, archive, 'server-bundle.json', 'server-all.json'].map(name => digest(name) + '  ' + name);
  writeFileSync(join(out, 'SHA256SUMS'), checks.join('\n') + '\n');
  console.log('Verified stdio bundle and wrote release artifacts for', pkg.version);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
