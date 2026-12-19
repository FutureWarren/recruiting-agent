import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { serve } from './static-server.mjs';

test('Auto Apply exports reviewed contact details without changing the account or pairing Chrome', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'orbit-profile-transfer-'));
  let server, context;
  t.after(async () => {
    await context?.close();
    await server?.close();
    await rm(temp, { recursive: true, force: true });
  });
  const args = ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'];
  if (process.env.ORBIT_APPLY_STORE_ROOT) {
    const root = resolve(process.env.ORBIT_APPLY_STORE_ROOT);
    const extension = join(temp, 'apply-store');
    execFileSync(process.execPath, [join(root, 'scripts/package-store-extension.mjs')], {
      cwd: root, env: { ...process.env, ORBIT_PACKAGE_OUT: extension }
    });
    assert.equal(JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8')).version,
      process.env.ORBIT_APPLY_STORE_EXPECTED_VERSION || '0.9.6');
    args.push('--disable-extensions-except=' + extension, '--load-extension=' + extension);
  }
  server = await serve();
  context = await chromium.launchPersistentContext(join(temp, 'chrome'), { channel: 'chromium', headless: true, args });
  context.setDefaultTimeout(7000);
  const page = await context.newPage();
  const writes = [];
  await page.addInitScript(() => {
    sessionStorage.setItem('orbit.web.session.v1', 'fixture.' + btoa(JSON.stringify({ sub: 'owner-a' })) + '.fixture');
  });
  const profile = { name: 'Qin Alex Lane', goal: '', preferences: '', savedGoals: [] };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== 'GET') writes.push(path);
    const responses = {
      '/api/workspace/config': { enabled: true, extensionId: 'a'.repeat(32) },
      '/api/auth/config': { accountsEnabled: true },
      '/api/me': { account: { email: 'identity@example.test' } },
      '/api/workspace/profile': { profile, firstRunEligible: false, applicationEmail: 'job@example.test' },
      '/api/workspace/tasks': { tasks: [] },
      '/api/extension-beta/state': { status: 'Stopped' }
    };
    return route.fulfill({ json: responses[path] || {} });
  });
  await page.goto(server.base + '/app/#settings/auto-apply/chrome/setup');
  const summary = page.getByText('Use these details in Orbit Apply', { exact: true });
  await summary.waitFor();
  assert.equal(await page.getByLabel('Given name').isVisible(), false);
  await summary.click();
  await page.getByText('Your application name · Qin Alex Lane').waitFor();
  const given = page.getByLabel('Given name'), family = page.getByLabel('Family name');
  assert.equal(await given.inputValue(), '');
  assert.equal(await family.inputValue(), '');
  assert.equal(await page.getByLabel('Email for this file').inputValue(), 'job@example.test');
  const button = page.getByRole('button', { name: 'Download profile JSON' });
  await button.click();
  await page.getByText('Enter your given name, family name, or both as they should appear on applications.').waitFor();
  await given.fill('Alex Lane');
  await family.fill('Qin');
  await page.getByLabel('Email for this file').fill('reviewed@example.test');
  const download = page.waitForEvent('download');
  await button.click();
  const file = await download, filename = file.suggestedFilename(), path = join(temp, filename);
  assert.equal(filename, 'orbit-application-profile.json');
  await file.saveAs(path);
  const expected = { firstName: 'Alex Lane', lastName: 'Qin', email: 'reviewed@example.test' };
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { format: 'orbit-application-profile', version: 1, profile: expected });
  await page.getByText('Orbit not detected',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Disconnect Chrome',exact:false}).isVisible(),false);
  await page.goto(server.base + '/app/#settings/outreach/chrome');
  // Outreach now opens the canonical Chrome connection modal, not a separate page.
  const dialog = page.getByRole('dialog', { name: 'Connect Chrome' });
  await dialog.waitFor();
  await dialog.getByRole('link', { name: 'Back to Outreach' }).waitFor();
  assert.equal(await dialog.getByText('Use these details in Orbit Apply', { exact: true }).count(), 0);
  assert.equal(await summary.count(), 0);
  await dialog.getByRole('button', { name: 'Close setup' }).click();
  await page.evaluate(async () => {
    const { writeFirstRun, rememberApplicationContact } = await import('/app/first-run.js');
    const owner = { owner: 'owner-a' };
    writeFirstRun(owner, 'auto-apply', { name: 'New application name', customEmail: true });
    rememberApplicationContact(owner, 'draft@example.test');
    rememberApplicationContact({ owner: 'owner-b' }, 'other@example.test');
    location.hash = '#settings/auto-apply/chrome/setup';
  });
  await summary.click();
  await page.getByText('Your application name · New application name').waitFor();
  assert.equal(await page.getByLabel('Email for this file').inputValue(), 'draft@example.test');
  assert.deepEqual(writes, []);

  if (process.env.ORBIT_APPLY_STORE_ROOT) {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const popup = await context.newPage();
    await popup.goto(new URL('popup.html#apply', worker.url()).href);
    await popup.locator('#profile-import').setInputFiles(path);
    await popup.getByText(/Imported 3 details/).waitFor();
    for (const [field, value] of Object.entries(expected)) {
      assert.equal(await popup.locator('#profile-' + field).inputValue(), value);
    }
    const localProfile = () => worker.evaluate(async () =>
      (await chrome.storage.local.get('orbitAutofillProfileV1')).orbitAutofillProfileV1);
    assert.equal(await localProfile(), undefined);
    await popup.getByRole('button', { name: 'Save profile', exact: true }).click();
    // Saving closes the extension's profile editor, which contains its status message.
    await popup.getByText('Saved locally on this Chrome profile.', { exact: true }).waitFor({ state: 'attached' });
    const saved = await localProfile();
    for (const [key, value] of Object.entries(expected)) assert.equal(saved[key], value);
  }
});
