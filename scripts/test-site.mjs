import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import pkg from '../package.json' with { type: 'json' };

const browser = await chromium.launch();
try {
  for (const width of [375, 768, 1280, 1024, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, colorScheme: width === 768 ? 'dark' : 'light', reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const url = process.env.SITE_URL ?? pathToFileURL(resolve('public/index.html')).href;
    await page.goto(url);
    await page.waitForSelector('[data-status=regression]', { timeout: 5000 });
    const record = await page.getByRole('link', { name: 'MCP Registry' }).getAttribute('href');
    assert.equal(record, `https://registry.modelcontextprotocol.io/v0.1/servers/${encodeURIComponent(pkg.mcpName)}/versions/${pkg.version}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow at ' + width);
    if (process.env.PREVIEW_DIR) {
      await page.screenshot({ path: resolve(process.env.PREVIEW_DIR, 'site-' + width + '.png'), fullPage: width === 375 });
    }
    for (const [name, expected] of [['Missing', 'Regression at step 2'], ['Partial','Inconclusive'],
      ['Fixed','Pass · both steps match'], ['Renamed','Regression at step 2']]) {
      const button = page.getByRole('button', { name, exact: true });
      await button.focus();
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('#verdict').textContent(), expected);
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
      assert.ok((await button.boundingBox()).height >= 40);
    }
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      value: { writeText(text) { window.copied = text; } },
    }));
    await page.locator('#copy').click();
    assert.equal(await page.evaluate(() => window.copied), await page.locator('#cmd').textContent());
    assert.match(await page.locator('#cmd').textContent(), /^npx --yes .* demo$/);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Verified site at', width);
  }
} finally {
  await browser.close();
}
