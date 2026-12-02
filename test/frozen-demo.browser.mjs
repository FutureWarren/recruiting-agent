import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { serve } from './static-server.mjs';

const staging = 'https://web-first-preview-staging.up.railway.app';

test('the public demo runs both sample journeys without account or API access', async () => {
  const local = process.env.DEMO_ORIGIN ? null : await serve();
  const origin = local?.base ?? new URL(process.env.DEMO_ORIGIN).origin;
  const browser = await chromium.launch();
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      const failures = [];
      page.on('pageerror', error => failures.push(error.message));
      page.on('response', response => {
        if (response.status() >= 400) failures.push(response.status() + ' ' + response.url());
      });
      await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin || url.pathname.startsWith('/api/') || request.method() !== 'GET') {
          failures.push(request.method() + ' ' + url.href);
          return route.abort();
        }
        return route.continue();
      });
      const link = name => page.getByRole('link', { name });
      await page.goto(origin);
      await link(/Try Orbit/).click();
      await page.getByRole('heading', { name: 'Your Orbit workspace' }).waitFor();
      assert.equal(new URL(await link(/log in to the test workspace/i).getAttribute('href')).origin, staging);
      await link('Explore sample tasks').click();
      await link(/^Auto Apply/).click();
      await link(/Review the sample application/).click();
      await link(/Approve sample application/).click();
      await page.getByRole('heading', { name: 'Employer confirmation' }).waitFor();
      await link(/Read the referral email/).click();
      await page.getByRole('heading', { name: 'Review your referral email' }).waitFor();
      await link('Explore both workflows').click();
      await link(/^Outreach/).click();
      await link(/View profile evidence/).click();
      await link(/View Gmail review/).click();
      await page.reload();
      await page.getByRole('heading', { name: 'Gmail review' }).waitFor();
      await link(/^Back to sign in/).click();
      await page.getByRole('heading', { name: 'Your Orbit workspace' }).waitFor();
      assert.deepEqual(failures, []);
      await page.close();
    }
  } finally {
    await browser.close();
    await local?.close();
  }
});
