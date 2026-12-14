import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import pkg from '../package.json' with { type: 'json' };

mkdirSync('public', { recursive: true });
const release = 'https://github.com/vignesh-chaturvedi/funnellint/releases/download/v' + pkg.version + '/funnellint-' + pkg.version;
const record = 'https://registry.modelcontextprotocol.io/v0.1/servers/' + encodeURIComponent(pkg.mcpName) + '/versions/' + pkg.version;
const page = readFileSync('site/index.html', 'utf8')
  .replaceAll('RELEASE_FILE', release)
  .replaceAll('MCP_RECORD', record)
  .replaceAll('VERSION', pkg.version);
writeFileSync('public/index.html', page);
copyFileSync('site/style.css', 'public/style.css');
copyFileSync('docs/assets/mark.svg', 'public/mark.svg');
await build({ entryPoints: ['site/app.js'], outfile: 'public/app.js', bundle: true, minify: true, target: 'es2022' });
