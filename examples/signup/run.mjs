import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { chromium } from '@playwright/test';
import { checkPostHog } from 'funnellint/playwright';
import funnel from './funnel.json' with { type: 'json' };

const teams = [];
let received = 0;
const server = createServer(async (req, res) => {
  if (req.method === 'GET' && ['/before', '/candidate', '/fixed'].includes(req.url)) {
    res.setHeader('Content-Type', 'text/html');
    return res.end(readFileSync(new URL('./app.html', import.meta.url)));
  }
  if (req.method === 'POST' && req.url === '/teams') {
    teams.push(await text(req));
    res.writeHead(201).end();
  } else if (req.method === 'POST' && req.url === '/e/') {
    await text(req);
    received++;
    res.writeHead(204).end();
  } else res.writeHead(404).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch();
  for (const build of ['candidate', 'fixed']) {
    const { report, warnings, input } = await checkPostHog({
      browser, funnel, baseline: origin + '/before', candidate: origin + '/' + build,
      endpoint: '/e/', allowProperties: { signup_completed: ['plan', 'tier'] },
      async journey(page, url) {
        await page.route('**/*', route =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        await page.goto(url);
        await page.getByLabel('Team name').fill('Synthetic team');
        await page.getByRole('button', { name: 'Create team' }).click();
        await page.getByText('Team created', { exact: true }).waitFor({ timeout: 5000 });
        return { complete: true };
      },
    });
    assert.deepEqual(warnings, { baseline: [], candidate: [] });
    assert.equal(report.status, build === 'candidate' ? 'regression' : 'pass');
    if (build === 'candidate') assert.equal(report.issue.possibleRename, 'tier');
    assert.doesNotMatch(JSON.stringify(input), /must-stay-local|privateField|Synthetic team/);
    writeFileSync(build + '.json', JSON.stringify(input, null, 2), { flag: 'wx', mode: 0o600 });
    console.log(build, report.status, report.summary);
  }
  assert.deepEqual(teams, Array(4).fill('Synthetic team'));
  assert.equal(received, 8);
  console.log('4 signups completed and 8 events reached the local endpoint.');
} finally {
  server.close();
  await browser?.close();
}
