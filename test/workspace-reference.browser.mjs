import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT ??= 'dist-web';
const { serve } = await import('./static-server.mjs');

// The desktop workspace has a persistent rail. The small-screen layout
// places navigation above the product and keeps all four destinations in view.
const reference = { rail: 222, mobileInset: 16, minimumActionHeight: 36 };
const application = { id: '12000000-0000-4000-8000-000000000001', kind: 'web_application',
  goal: 'Apply for a software engineer role', stage: 'ready', status: 'completed' };
const postingSearch = { id: '12000000-0000-4000-8000-000000000003', kind: 'web_job_search',
  goal: 'Browse software engineering roles in Boston', status: 'completed' };
const outreach = { id: '12000000-0000-4000-8000-000000000002',
  goal: 'Meet a climate researcher', status: 'completed' };
const fixture = {
  '/api/workspace/config': { enabled: true, plannerEnabled: true, outreachPreparationEnabled: true,
    goalEmailEnabled: true, outreachDraftsEnabled: true,
    capabilities: { job_search: { status: 'Integrated' }, auto_fill: { status: 'Integrated' } } },
  '/api/auth/config': { accountsEnabled: true },
  '/api/me': { account: { email: 'member@example.test' } },
  '/api/workspace/profile': { profile: { name: 'Sample Member', goal: '', preferences: '', savedGoals: [] } },
  '/api/workspace/tasks': { tasks: [application, postingSearch, outreach] },
  '/api/workspace/plan': { query: 'NYU alumni', qualificationCriteria: [{ field: 'education', value: 'NYU' }], planSignature: 'a'.repeat(64) },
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

async function checkComposition(page, { width, height, mobile, theme }, active) {
  const main = page.getByRole('main');
  const nav = page.getByRole('navigation', { name: 'Workspace tools' });
  const apply = active === 'Apply', search = active === 'Search employer job boards';
  const question = apply || search ? active : 'What should Orbit do?';
  const title = main.getByRole('heading', { level: 1, name: question, exact: true });
  await title.waitFor();
  await main.focus();
  await page.evaluate(() => window.scrollTo(0, 0));
  const editor = main.locator('.native-task-editor');
  assert.equal(await editor.count(), 1);
  assert.equal(await main.locator('form').count(), apply ? 0 : 1,
    'The Apply home guides setup, only an explicit editor can submit work');
  const recent = main.getByRole('region', { name: apply ? 'Application task history' : search ? 'Recent job searches' : 'Recent outreach' });
  const visibleTask = apply ? application : search ? postingSearch : outreach;
  await recent.getByRole('link', { name: new RegExp(visibleTask.goal) }).waitFor();
  for (const task of [application, postingSearch, outreach].filter(item => item !== visibleTask)) {
    assert.equal(await recent.getByRole('link', { name: new RegExp(task.goal) }).count(), 0);
  }
  const [bar, heading, card, history] = await Promise.all([
    rect(page.getByRole('banner')), rect(title), rect(editor), rect(recent)
  ]);
  if (mobile) {
    near(bar.width, width, 'Navigation spans the viewport');
    assert.ok(heading.y > bottom(bar), 'Mobile navigation clears the title');
    near(heading.x, reference.mobileInset, 'Mobile gutter');
  } else {
    near(bar.width, reference.rail, 'Navigation width');
    near(bar.height, height, 'Navigation height');
    assert.ok(heading.x - right(bar) >= 24, 'Editor clears the navigation rail');
  }
  if (!apply && !search) {
    near(history.width, Math.min(540, card.width), 'Desktop recent work width');
    near(history.x + history.width / 2, card.x + card.width / 2, 'Recent work is centered');
    assert.equal(await editor.getByRole('checkbox').count(), 0);
    assert.ok(await editor.getByRole('button', { name: 'Review task', exact: true }).isDisabled());
    assert.equal(await main.getByRole('group', { name: 'Task outcome' }).count(), 0);
    for (const name of ['Start research', 'Start with drafts', 'Start Orbit', 'Start task']) {
      assert.equal(await main.getByRole('button', { name, exact: true }).count(), 0);
    }
    assert.equal(await main.getByRole('spinbutton', { name: 'Maximum recipients' }).count(), 0);
    assert.equal(await main.getByRole('textbox', { name: 'Search terms' }).count(), 0);
    assert.equal(await editor.locator('textarea').count(), 1);
    assert.equal(await main.locator('a[href="#outreach/action"]').count(), 0);
    assert.equal(await main.locator('.active-task-strip').count(), 0);
    if (!mobile) assert.ok(bottom(card) <= height, 'The entire composer fits above the fold');
  }
  for (const [name, box] of Object.entries(apply || search ? { heading, card, history } : { heading, card })) {
    near(box.x, heading.x, name + ' aligns with the heading');
    // Apply has Tracker's heading: on the left, only as wide as its words.
    if (!apply || box !== heading) near(right(box), width - (heading.x - (mobile ? 0 : reference.rail)), name + ' right gutter');
  }
  assert.ok(card.y >= bottom(heading), 'Editor follows the question');
  assert.ok(history.y > bottom(card), 'Product history follows all controls');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow');
  if (!apply) assert.equal(await title.evaluate(node => getComputedStyle(node).fontSize), mobile ? '27px' : active === 'Networking' ? '30px' : '29px');
  assert.equal(await nav.getByRole('link', { name: search ? 'Apply' : active, exact: true }).getAttribute('aria-current'), 'page');
  assert.deepEqual(await nav.getByRole('link').allTextContents(), ['Networking','Apply','HireVue','Tracker']);
  assert.equal(await page.getByRole('banner').getByText(/^(Go to|Recruiting tools|Activity|Interview & more)$/).count(), 0);
  for (const tab of await nav.getByRole('link').all()) {
    const box = await rect(tab);
    assert.ok(box.x >= 0 && right(box) <= width && box.y >= 0 && bottom(box) <= height, 'All four navigation links fit');
  }
  if (apply) {
    const rows = editor.getByRole('listitem');
    assert.equal(await rows.count(), 3);
    assert.equal(await editor.getByRole('link', { name: 'Your profile' }).getAttribute('href'), '#profile/application');
    const practice = editor.getByRole('link', { name: 'Try practice application' });
    assert.equal(await practice.getAttribute('href'), '#demo-application');
    assert.equal(await practice.getAttribute('target'), '_blank');
    for (const row of await rows.all()) {
      const action = await rect(row.locator('button, a'));
      assert.ok(action.height >= reference.minimumActionHeight && action.x >= card.x && right(action) <= right(card) + 1);
    }
    return;
  }

  const field = search ? editor.getByRole('textbox', { name: 'Job title' }) : editor.locator('textarea');
  const input = await rect(field);
  const submit = await rect(editor.locator('button[type="submit"]'));
  assert.ok(input.x - card.x >= (mobile ? 14 : 20), 'Editor has a readable text inset');
  near(right(card) - right(submit), input.x - card.x, 'Submit shares the editor gutter', 2);
  assert.ok(submit.height >= reference.minimumActionHeight, 'Primary action has a usable target');
  if (search) {
    const place = await rect(editor.getByRole('textbox', { name: 'Location' }));
    const count = await rect(editor.getByRole('spinbutton'));
    near(right(count), right(submit), 'Filters and primary action share an edge', 2);
    if (mobile) {
      near(input.width, place.width, 'Role and location use the same width');
      near(input.width, count.width, 'Count and role use the same width');
      assert.ok(bottom(input) <= place.y && bottom(place) <= count.y);
    } else assert.ok(right(input) < place.x && right(place) < count.x);
    for (const mode of ['Search roles', 'Paste a job link']) {
      const button = await rect(editor.getByRole('button', { name: mode }));
      assert.ok(button.y >= card.y && bottom(button) <= input.y, 'Search modes precede filters');
    }
  } else {
    const examples = await rect(main.getByRole('group', { name: 'Networking examples' }));
    near(examples.x, heading.x, 'Examples align with heading');
    assert.ok(examples.y >= bottom(heading) && card.y >= bottom(examples));
    const save = await rect(editor.getByRole('button', { name: 'Save as quick pick' }));
    near(input.x, save.x, 'Editor and secondary action share the left edge', 2);
    near(right(input), right(submit), 'Editor and primary action share the right edge', 2);
    if (mobile) {
      assert.ok(bottom(submit) <= save.y, 'The primary action precedes Save as quick pick');
      near(submit.width, save.width, 'Stacked actions span the same width', 2);
    } else {
      near(save.y + save.height / 2, submit.y + submit.height / 2, 'Action alignment');
      assert.ok(submit.x - right(save) >= 12, 'Side-by-side actions keep a readable gap');
    }
  }
  const resting = await focusPaint(field);
  await tabTo(page, field);
  assert.notDeepEqual(await focusPaint(field), resting, 'Keyboard focus is visible on this field or its composer');
  const paint = await field.evaluate(node => ({
    panel: getComputedStyle(node.form).backgroundColor, text: getComputedStyle(node).color,
    radius: parseFloat(getComputedStyle(node.form).borderRadius)
  }));
  assert.ok(paint.radius >= 12 && paint.radius <= 24);
  const background = luminance(paint.panel), foreground = luminance(paint.text);
  assert.ok(theme === 'light' ? background > foreground : foreground > background);
  assert.ok((Math.max(background, foreground) + .05) / (Math.min(background, foreground) + .05) >= 4.5,
    'Text meets normal-text contrast on its panel');
}

async function checkApplicationModes(page) {
  const form = page.getByRole('main').locator('form');
  const search = form.getByRole('button', { name: 'Search roles' });
  const link = form.getByRole('button', { name: 'Paste a job link' });
  assert.equal(await form.getByRole('checkbox').count(), 0, 'Search cannot silently authorize fill');
  await form.getByRole('button', { name: 'Find matching roles' }).waitFor();
  await page.getByRole('main').focus();
  const resting = await focusPaint(link);
  await tabTo(page, link);
  assert.notDeepEqual((await focusPaint(link)).field, resting.field, 'Search mode shows keyboard focus');
  await page.keyboard.press('Enter');
  assert.equal(await link.getAttribute('aria-pressed'), 'true');
  assert.equal(await search.getAttribute('aria-pressed'), 'false');
  const posting = form.getByRole('textbox', { name: 'Lever job URL' });
  await posting.waitFor();
  assert.ok(await posting.evaluate(node => node === document.activeElement));
  assert.equal(await form.getByRole('spinbutton').count(), 0);
  await form.getByRole('button', { name: 'View posting' }).waitFor();
  await search.click();
  assert.equal(await search.getAttribute('aria-pressed'), 'true');
  assert.ok(await form.getByRole('spinbutton').isVisible());
  assert.equal(await posting.count(), 0);
}

async function checkApplyLanding(page, view) {
  await page.waitForURL('**/#auto-apply');
  const later = page.getByRole('dialog').getByRole('button', { name: 'Set up later' });
  await page.locator('.chrome-applications-primary h1').waitFor();
  if (await later.isVisible()) await later.click();
  await checkComposition(page, view, 'Apply');
}

test('Apply, job search and Outreach keep responsive layout, contrast and keyboard access', async t => {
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
      await checkApplyLanding(page, view);
      await page.getByRole('link', { name: 'Search employer job boards' }).click();
      await checkComposition(page, view, 'Search employer job boards');
      await checkApplicationModes(page);
      const nav = page.getByRole('navigation', { name: 'Workspace tools' });
      await nav.getByRole('link', { name: 'Networking', exact: true }).focus();
      await page.keyboard.press('Enter');
      await page.waitForURL('**/#outreach');
      await checkComposition(page, view, 'Networking');
      await page.getByRole('button', { name: 'Build my network' }).click();
      const goal = page.locator('#outreach-goal');
      const copy = await goal.inputValue();
      assert.match(copy, /alumni/i);
      const reviewTask = page.getByRole('button', { name: 'Review task', exact: true });
      assert.ok(await reviewTask.isEnabled());
      await reviewTask.press('Enter');
      await page.getByRole('heading', { name: 'Review task', exact: true }).waitFor();
      assert.ok(await goal.isHidden());
      await page.getByText(copy, { exact: true }).waitFor();
      const outcomes = page.getByRole('group', { name: 'Task outcome', exact: true });
      const draft = outcomes.getByRole('radio', { name: 'Draft', exact: true });
      await draft.check();
      assert.equal(await draft.inputValue(), 'gmail');
      assert.equal(await outcomes.getByRole('radio', { name: 'Research', exact: true }).inputValue(), 'people');
      assert.equal(await outcomes.getByRole('radio').count(), 2);
      await page.getByText('Email preferences for this task', { exact: true }).click();
      const destination = page.getByLabel('Draft destination', { exact: true });
      assert.equal(await destination.inputValue(), 'gmail');
      await destination.selectOption('draft');
      assert.equal(await destination.inputValue(), 'draft');
      assert.ok(await draft.isChecked());
      const start = page.getByRole('button', { name: 'Start with drafts', exact: true });
      assert.equal(await start.getAttribute('type'), 'button');
      assert.ok(await start.isEnabled());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Review fits the viewport');
      await page.getByRole('button', { name: 'Adjust task', exact: true }).click();
      await goal.waitFor();
      assert.equal(await goal.inputValue(), copy);
      await nav.getByRole('link', { name: 'Apply', exact: true }).click();
      await checkApplyLanding(page, view);
      await page.getByRole('button', { name: /Set up Apply|Review setup/ }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Set up later' }).click();
      await page.evaluate(() => { location.hash = 'jobs'; });
      await checkApplyLanding(page, view);
    });
  }
});
