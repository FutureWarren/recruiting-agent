import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT ??= 'dist-web';
const { serve } = await import('./static-server.mjs');

// Browser-viewport coordinates measured on the approved dfc833a #jobs page,
// after removing the window chrome and six-pixel scrollbar. Both products use this composition.
const reference = {
  headerHeight: 58, orbTop: 72, orbSize: 132, titleTop: 199, titleSize: '30px', editorWidth: 704, historyWidth: 540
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

const right = box => box.x + box.width;
const bottom = box => box.y + box.height;

async function tabTo(page, control) {
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    if (await control.evaluate(node => node === document.activeElement && node.matches(':focus-visible'))) return;
  }
  assert.fail('Keyboard navigation did not reach ' + control);
}

// Ignore outline and border colors when the browser paints no stroke.
async function focusPaint(control) {
  return control.evaluate(node => {
    const paint = element => {
      const css = getComputedStyle(element);
      return [
        css.outlineStyle === 'none' ? '' : css.outline,
        css.borderTopStyle === 'none' ? '' : css.borderTop,
        css.boxShadow
      ];
    };
    return { field: paint(node), card: paint(node.form) };
  });
}

async function checkComposition(page, { width, mobile, theme }, active) {
  const main = page.getByRole('main');
  const nav = page.getByRole('navigation', { name: 'Workspace tools' });
  const apply = active === 'Auto Apply';
  const question = apply ? 'Which role would you like to apply to?' : 'What should Orbit do?';
  const title = main.getByRole('heading', { level: 1, name: question, exact: true });
  await main.locator(apply ? '.applications-page' : '.outreach-page').waitFor();
  await main.focus();
  await page.evaluate(() => window.scrollTo(0, 0));
  const hero = main.locator('header').first();
  const form = main.locator('form');
  assert.equal(await form.count(), 1, 'One composer for the active tool');
  const recent = main.locator('section').filter({ has: page.getByRole('link', { name: /View history/ }) });
  const editor = form.locator('textarea:visible').first();
  await editor.waitFor();
  await hero.locator('orbit-native-orb svg circle').first().waitFor({ state: 'attached' });
  const [bar, orb, heading, card, history] = await Promise.all([
    rect(page.getByRole('banner')), rect(hero.locator('orbit-native-orb')), rect(title), rect(form), rect(recent)
  ]);
  for (const [name, box] of Object.entries({ orb, heading, card, history })) {
    near(box.x + box.width / 2, width / 2, name + ' center');
  }
  near(card.width, mobile ? width - 34 : reference.editorWidth, 'editor width');
  near(history.width, Math.min(card.width, reference.historyWidth), 'history width');
  assert.ok(card.y >= bottom(heading), 'Composer follows the question');
  assert.ok(history.y > bottom(card), 'Product history follows the entire composer');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow');
  if (mobile) {
    near(orb.y - bar.height, 22, 'mobile orb spacing below navigation');
    near(orb.width, 110.875, 'mobile native orb');
  } else {
    near(bar.height, reference.headerHeight, 'header height');
    near(orb.y, reference.orbTop, 'orb top');
    near(orb.width, reference.orbSize, 'native orb size');
    near(heading.y, reference.titleTop, 'question top');
  }
  const footer = form.locator('.native-task-actions');
  const save = await rect(footer.getByRole('button', { name: 'Save goal' }));
  const submit = await rect(footer.locator('button[type="submit"]'));
  const label = await rect(form.locator('.native-task-part label'));
  assert.ok(label.x - card.x >= (mobile ? 14 : 20), 'Task label has an inset from the card edge');
  const stacked = bottom(submit) <= save.y;
  if (mobile && (!apply || width <= 370 || stacked)) {
    assert.ok(stacked, 'Primary action precedes Save goal on a narrow composer');
    near(submit.width, save.width, 'Stacked actions span the same width', 2);
  } else {
    near(save.y + save.height / 2, submit.y + submit.height / 2, 'footer action alignment');
    assert.ok(submit.x - right(save) >= 12, 'Side-by-side actions keep a readable gap');
  }

  if (apply) {
    const task = await rect(editor);
    near(label.x, task.x, 'Task field and label share the left gutter', 2);
    near(right(task), right(submit), 'Task field and primary action share the right gutter', 2);
    near(right(card) - right(submit), label.x - card.x, 'Submit shares the task gutter', 2);
    const role = await rect(form.getByRole('textbox', { name: 'Job title', exact: true }));
    const location = await rect(form.getByRole('textbox', { name: /location/i }));
    const count = await rect(form.getByRole('spinbutton'));
    near(role.x, label.x, 'Role field and task text start on the same rail', 2);
    near(Math.max(right(role), right(location), right(count)), right(submit), 'Fields and primary action end on the same rail', 2);
    for (const mode of ['Search roles', 'Paste a job link']) {
      const button = await rect(form.getByRole('button', { name: mode }));
      assert.ok(button.y >= card.y && bottom(button) <= label.y, 'Application modes belong inside the top of the composer');
    }
  } else {
    const examples = await rect(main.getByRole('group', { name: 'Outreach examples' }));
    near(examples.x + examples.width / 2, width / 2, 'Outreach examples center');
    assert.ok(examples.y >= bottom(heading) && card.y >= bottom(examples), 'Outreach examples lead into the composer');
  }

  const resting = await focusPaint(editor);
  await tabTo(page, editor);
  const focused = await focusPaint(editor);
  assert.notDeepEqual(focused.field, resting.field, 'Tabbing to the editor paints a local focus indicator');
  assert.deepEqual(focused.card, resting.card, 'Focusing the editor leaves the outer card neutral');
  const titleSize = await title.evaluate(node => getComputedStyle(node).fontSize);
  assert.equal(titleSize, reference.titleSize);
  const paint = await form.evaluate(node => ({
    panel: getComputedStyle(node).backgroundColor, text: getComputedStyle(node.querySelector('textarea')).color,
    radius: parseFloat(getComputedStyle(node).borderRadius), shadow: getComputedStyle(node).boxShadow
  }));
  assert.ok(paint.radius >= 12 && paint.radius <= 24, 'Composer has rounded corners');
  assert.notEqual(paint.shadow, 'none');
  const background = luminance(paint.panel), foreground = luminance(paint.text);
  assert.ok(theme === 'light' ? background > foreground : foreground > background, 'Theme applies to editable text');
  assert.ok((Math.max(background, foreground) + .05) / (Math.min(background, foreground) + .05) >= 4.5,
    'Task text meets normal-text contrast on its panel');

  assert.equal(await nav.getByRole('link', { name: active, exact: true }).getAttribute('aria-current'), 'page');
  for (const tab of await nav.getByRole('link').all()) {
    const box = await rect(tab);
    assert.ok(box.x >= 0 && right(box) <= width, 'Both navigation links fit');
  }
  const [shown, hidden] = apply ? [application, outreach] : [outreach, application];
  await recent.getByRole('link', { name: new RegExp(shown.goal) }).waitFor();
  assert.equal(await recent.getByRole('link', { name: new RegExp(hidden.goal) }).count(), 0);
}

async function checkApplicationModes(page) {
  const form = page.getByRole('main').locator('form');
  const search = form.getByRole('button', { name: 'Search roles' });
  const link = form.getByRole('button', { name: 'Paste a job link' });
  const prepare = form.getByRole('checkbox', { name: 'Autofill applications' });
  assert.equal(await prepare.evaluate(node => node instanceof HTMLInputElement && node.type === 'checkbox'), true);
  assert.equal(await prepare.isChecked(), true);
  const resting = await focusPaint(prepare);
  await tabTo(page, prepare);
  assert.notDeepEqual((await focusPaint(prepare)).field, resting.field, 'Preparation switch shows keyboard focus');
  await page.keyboard.press('Space');
  assert.equal(await prepare.isChecked(), false);
  await form.getByRole('button', { name: 'Find matching roles' }).waitFor();
  await page.keyboard.press('Space');
  await form.getByRole('button', { name: 'Prepare applications' }).waitFor();
  await tabTo(page, link);
  await page.keyboard.press('Enter');
  assert.equal(await link.getAttribute('aria-pressed'), 'true');
  await form.getByRole('textbox', { name: 'Lever job URL' }).waitFor();
  assert.equal(await form.getByRole('spinbutton').count(), 0);
  await form.getByRole('checkbox', { name: 'Autofill this application' }).waitFor();
  await search.click();
  assert.equal(await search.getAttribute('aria-pressed'), 'true');
  assert.ok(await form.getByRole('spinbutton').isVisible());
}

test('Auto Apply and Outreach retain the approved workspace layout', async t => {
  const server = await serve(), browser = await chromium.launch();
  t.after(() => server.close());
  t.after(() => browser.close());

  for (const view of [
    { width: 1304, height: 828, theme: 'light' },
    { width: 390, height: 844, mobile: true, theme: 'light' },
    { width: 320, height: 674, mobile: true, theme: 'dark' },
    { width: 1304, height: 828, theme: 'dark' }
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
      await checkApplicationModes(page);
      const nav = page.getByRole('navigation', { name: 'Workspace tools' });
      await nav.getByRole('link', { name: 'Outreach', exact: true }).focus();
      await page.keyboard.press('Enter');
      await page.waitForURL('**/#outreach');
      await checkComposition(page, view, 'Outreach');
      await page.getByRole('button', { name: 'Build my network' }).click();
      assert.match(await page.getByRole('main').locator('textarea').first().inputValue(), /alumni/i);
      assert.ok(await page.locator('main button[type="submit"]').isEnabled());
      await nav.getByRole('link', { name: 'Auto Apply', exact: true }).click();
      await page.waitForURL('**/#auto-apply');
      await page.getByRole('dialog').getByRole('heading',{name:'Set up your application profile'}).waitFor();
      await page.getByRole('dialog').getByRole('button',{name:'Skip',exact:true}).click();
      await page.getByRole('heading',{name:'Auto Apply',exact:true}).waitFor();
      assert.equal(await page.locator('main form').count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.evaluate(()=>{location.hash='jobs';});
      await checkComposition(page, view, 'Auto Apply');
    });
  }
});
