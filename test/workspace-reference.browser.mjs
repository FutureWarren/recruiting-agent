import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT ??= 'dist-web';
const { serve } = await import('./static-server.mjs');

// Browser-viewport coordinates measured on the approved dfc833a #jobs page,
// after removing the window chrome and six-pixel scrollbar. Both products use this composition.
const reference = {
  headerHeight: 58, orbTop: 72, orbSize: 132, titleTop: 199, titleSize: '30px', examplesTop: 280.5,
  editorTop: 329.5, editorWidth: 704, historyWidth: 540, applyFooterTop: 644, applyCardBottom: 719, applyHistoryTop: 781
};
const application = { id: '12000000-0000-4000-8000-000000000001', kind: 'web_application',
  goal: 'Apply for a software engineer role', stage: 'ready', status: 'completed' };
const outreach = { id: '12000000-0000-4000-8000-000000000002',
  goal: 'Meet a climate researcher', status: 'completed' };
const fixture = {
  '/api/workspace/config': { enabled: true, plannerEnabled: true, outreachPreparationEnabled: true,
    capabilities: { job_search: { status: 'Integrated' }, auto_fill: { status: 'Integrated' } } },
  '/api/auth/config': { accountsEnabled: true },
  '/api/me': { account: { email: 'member@example.test' } },
  '/api/workspace/profile': { profile: { name: 'Sample Member', goal: '', preferences: '', savedGoals: [] } },
  '/api/workspace/tasks': { tasks: [application, outreach] },
  '/api/workspace/outreach-preparation/pending': { id: null }
};

function near(actual, expected, name, tolerance = 1) {
  assert.ok(Math.abs(actual - expected) <= tolerance, name + ' expected ' + expected + ', got ' + actual);
}

async function rect(locator) {
  const box = await locator.boundingBox();
  assert.ok(box, 'Expected ' + locator + ' to be visible');
  return box;
}

function luminance(rgb) {
  const [red, green, blue] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map(channel => {
    const s = channel / 255;
    return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
  });
  return .2126 * red + .7152 * green + .0722 * blue;
}

async function checkComposition(page, { width, mobile, theme }, active) {
  const main = page.getByRole('main');
  const nav = page.getByRole('navigation', { name: 'Workspace tools' });
  const question = active === 'Auto Apply' ? 'Which role would you like to apply to?' : 'Who would you like to email?';
  const title = main.getByRole('heading', { level: 1, name: question, exact: true });
  await title.waitFor();
  const hero = main.locator('header').first();
  const form = main.locator('form');
  const recent = main.locator('section').filter({ has: page.getByRole('link', { name: /View history/ }) });
  const editor = form.locator('textarea:visible').first();
  await editor.waitFor();
  await hero.locator('orbit-native-orb svg circle').first().waitFor({ state: 'attached' });
  const [bar, orb, heading, examples, card, history] = await Promise.all([
    rect(page.getByRole('banner')), rect(hero.locator('orbit-native-orb')), rect(title),
    rect(main.locator('.native-examples').first()), rect(form), rect(recent)
  ]);
  for (const [name, box] of Object.entries({ orb, heading, examples, card, history })) {
    near(box.x + box.width / 2, width / 2, name + ' center');
  }
  const screenshotWidth = mobile ? width - 34 : reference.editorWidth;
  near(card.width, screenshotWidth, 'editor width');
  near(history.width, Math.min(screenshotWidth, reference.historyWidth), 'history width');
  assert.ok(history.y > card.y + card.height, 'Product history follows the entire editor');
  assert.ok(examples.y >= heading.y + heading.height && card.y >= examples.y + examples.height,
    'Examples sit between the question and editor');
  if (mobile) {
    near(orb.y - bar.height, 22, 'mobile orb spacing below navigation');
    near(orb.width, 110.875, 'mobile native orb');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow');
  } else {
    near(bar.height, reference.headerHeight, 'header height');
    near(orb.y, reference.orbTop, 'orb top');
    near(orb.width, reference.orbSize, 'native orb size');
    near(heading.y, reference.titleTop, 'question top');
    near(examples.y, reference.examplesTop, 'examples top');
    near(card.y, reference.editorTop, 'editor top', 3);
  }
  const footer = form.locator('.native-task-actions');
  const save = await rect(footer.getByRole('button', { name: 'Save goal' }));
  const submit = await rect(footer.locator('button[type="submit"]'));
  if (mobile) {
    assert.ok(submit.y + submit.height <= save.y, 'Primary action precedes Save goal when stacked');
  } else {
    const actions = await rect(footer);
    near(actions.height, 74, 'editor footer height');
    if (active === 'Auto Apply') {
      near(actions.y, reference.applyFooterTop, 'application footer top', 3);
      near(card.y + card.height, reference.applyCardBottom, 'application editor bottom', 3);
      near(history.y, reference.applyHistoryTop, 'application history top', 3);
    }
    near(save.y + save.height / 2, submit.y + submit.height / 2, 'footer action alignment');
    assert.ok(save.x + save.width < submit.x, 'Save goal and submit occupy separate sides');
  }
  await editor.focus();
  const ring = await editor.evaluate(node => ({
    panel: getComputedStyle(node.form).borderTopColor, focus: getComputedStyle(node).outlineColor
  }));
  assert.equal(ring.panel, ring.focus, 'Focused editor and task text share the focus color');
  const titleSize = await hero.locator('h1').evaluate(node => getComputedStyle(node).fontSize);
  assert.equal(titleSize, reference.titleSize);
  const paint = await form.evaluate(node => ({
    panel: getComputedStyle(node).backgroundColor, text: getComputedStyle(node.querySelector('textarea')).color,
    surface: getComputedStyle(node).borderRadius, shadow: getComputedStyle(node).boxShadow
  }));
  assert.equal(paint.surface, '16px');
  assert.notEqual(paint.shadow, 'none');
  const background = luminance(paint.panel), foreground = luminance(paint.text);
  assert.ok(theme === 'light' ? background > foreground : foreground > background, 'Theme applies to editable text');
  assert.ok((Math.max(background, foreground) + .05) / (Math.min(background, foreground) + .05) >= 4.5,
    'Task text meets normal-text contrast on its panel');

  const current = nav.getByRole('link', { name: active, exact: true });
  assert.equal(await current.getAttribute('aria-current'), 'page');
  for (const tab of await nav.getByRole('link').all()) {
    const box = await rect(tab);
    assert.ok(box.x >= 0 && box.x + box.width <= width, 'Both navigation links fit');
  }
  const [shown, hidden] = active === 'Auto Apply' ? [application, outreach] : [outreach, application];
  await recent.getByRole('link', { name: new RegExp(shown.goal) }).waitFor();
  assert.equal(await recent.getByRole('link', { name: new RegExp(hidden.goal) }).count(), 0);
}

test('Auto Apply and Outreach retain the approved workspace layout', async t => {
  const server = await serve(), browser = await chromium.launch();
  t.after(() => server.close());
  t.after(() => browser.close());

  for (const view of [
    { width: 1304, height: 828, theme: 'light' },
    { width: 390, height: 844, mobile: true, theme: 'light' },
    { width: 360, height: 760, mobile: true, theme: 'dark' }
  ]) {
    await t.test(view.width + 'px, ' + view.theme, async t => {
      const page = await browser.newPage({ viewport: { width: view.width, height: view.height },
        colorScheme: view.theme, reducedMotion: 'reduce' });
      t.after(() => page.context().close());
      page.setDefaultTimeout(5000);
      await page.addInitScript(theme => {
        localStorage.setItem('orbit-theme', theme);
        sessionStorage.setItem('orbit.web.session.v1', 'fixture.' + btoa(JSON.stringify({ sub: 'visual-fixture' })) + '.fixture');
      }, view.theme);
      await page.route('**/*', route => {
        const { pathname, origin } = new URL(route.request().url());
        if (origin !== server.base) return route.abort();
        if (!pathname.startsWith('/api/')) return route.continue();
        const json = fixture[pathname];
        return route.fulfill({ status: json ? 200 : 404, json: json || {} });
      });
      await page.goto(server.base + '/app/#jobs');
      await checkComposition(page, view, 'Auto Apply');
      const nav = page.getByRole('navigation', { name: 'Workspace tools' });
      await nav.getByRole('link', { name: 'Outreach', exact: true }).focus();
      await page.keyboard.press('Enter');
      await page.waitForURL('**/#outreach');
      await checkComposition(page, view, 'Outreach');
      await nav.getByRole('link', { name: 'Auto Apply', exact: true }).click();
      await page.waitForURL('**/#auto-apply');
      await checkComposition(page, view, 'Auto Apply');
    });
  }
});
