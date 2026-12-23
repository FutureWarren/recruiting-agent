import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT = 'dist-web';
const { serve } = await import('../../test/static-server.mjs');

test('staging bundles keep Desktop appearance and render the real Orb and approval demo', async t => {
  const server = await serve();
  t.after(server.close);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.route(server.base + '/fixture', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>
        <script src="/app/native-appearance.js"></script>
        <link rel="stylesheet" href="/app/native-ui.css">
        <section class="screen login-screen">
          <div class="login-demo"><orbit-native-demo></orbit-native-demo></div>
          <div class="login-account"><orbit-native-orb></orbit-native-orb></div>
        </section>
        <script src="/app/native-ui.js"></script>`
    }));
    await page.goto(server.base + '/fixture');
    const look = () => page.evaluate(() => [
      window.orbitAppearance.get(),
      document.documentElement.dataset.theme ?? 'system',
      getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
    ]);
    assert.deepEqual(await look(), ['light', 'light', '#f5f5f7']);
    assert.equal(await page.getByRole('img', { name: 'Agent idle' }).evaluate(el => el.offsetWidth), 132);
    await page.locator('orbit-native-orb').evaluate(el => {
      el.setAttribute('size', '72');
      el.setAttribute('state', 'working');
    });
    assert.equal(await page.getByRole('img', { name: 'Agent working' }).evaluate(el => el.offsetWidth), 72);
    await page.evaluate(() => window.orbitAppearance.set('system'));
    assert.deepEqual(await look(), ['system', 'system', '#18181b']);
    await page.emulateMedia({ colorScheme: 'light' });
    assert.deepEqual(await look(), ['system', 'system', '#f5f5f7']);
    await page.evaluate(() => window.orbitAppearance.set('dark'));
    await page.clock.install();
    await page.reload();
    assert.deepEqual(await look(), ['dark', 'dark', '#18181b']);

    await page.locator('.orbit-research').waitFor();
    await page.clock.runFor(8200);
    assert.equal(await page.locator('.orbit-verify strong').textContent(), 's.chen@example.com');
    assert.equal((await page.locator('.orbit-system-sent').textContent()).trim(), 'Draft ready');
  } finally {
    await browser.close();
  }
});
