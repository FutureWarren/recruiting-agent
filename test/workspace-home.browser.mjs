import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, devices } from 'playwright';

process.env.SITE_TEST_ROOT ??= 'dist-web';
const { serve } = await import('./static-server.mjs');
const workspaceHostedHere = process.env.SITE_TEST_ROOT === 'dist-web';
const publicWorkspace = 'https://web-first-preview-staging.up.railway.app/app/';
const installer = 'https://example.test/Orbit-1.2.3-arm64.dmg';
const release = [{ tag_name: 'v1.2.3', assets: [{
  name: 'Orbit-1.2.3-arm64.dmg', browser_download_url: installer, size: 125829120
}] }];

test('the existing marketing homepage opens the workspace only from its navigation button', async t => {
  const server = await serve();
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const [name, device] of [['Mac', devices['Desktop Safari']], ['iPhone', devices['iPhone 13']]]) {
    await t.test(name, async t => {
      const page = await browser.newPage(device);
      t.after(() => page.context().close());
      if (!device.isMobile) {
        await page.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', {
          value: { platform: 'macOS', getHighEntropyValues: async () => ({ architecture: 'arm' }) }
        }));
      }
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname === 'api.github.com') return route.fulfill({ json: release });
        if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
        if (url.origin === server.base) return route.continue();
        if (url.href === publicWorkspace) return route.fulfill({ contentType: 'text/html', body: '<title>Workspace</title>' });
        return route.abort();
      });

      await page.goto(server.base);
      const hero = page.locator('.signature-hero');
      assert.match(await hero.getByRole('heading', { level: 1 }).innerText(), /Your Personal AI\s+for Cold Emailing\./);
      await hero.locator('[data-continuum-scene][data-motion="running"]').waitFor({ state: 'attached' });
      await page.getByRole('button', { name: 'Pause motion' }).click();
      assert.equal(await hero.locator('[data-continuum-scene]').getAttribute('data-motion'), 'paused');
      assert.equal(await page.locator('#hero-demo source').getAttribute('src'), '/media/orbit-demo-light-20261108.mp4');

      const download = hero.locator('#dl-btn');
      if (device.isMobile) {
        await hero.locator('#hero-demo').waitFor({ state: 'visible' });
        await download.click();
        await page.locator('#mobile-handoff-modal.is-open').waitFor({ state: 'visible' });
        await page.locator('.mobile-handoff-close').click();
      } else {
        await hero.locator('#dl-btn[data-download-state="ready"]').waitFor();
        assert.equal(await download.getAttribute('href'), installer);
        assert.match(await hero.locator('#dl-meta').innerText(), /Version 1\.2\.3/);
      }

      const action = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Try Orbit', exact: true });
      const url = workspaceHostedHere ? server.base + '/app/' : publicWorkspace;
      assert.equal(await action.getAttribute('href'), workspaceHostedHere ? '/app/' : publicWorkspace);
      await Promise.all([page.waitForURL(url), action.click()]);
      if (workspaceHostedHere) await page.locator('#workspace').waitFor({ state: 'attached' });
    });
  }
});
