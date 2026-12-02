import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT = 'dist-web';
const { serve } = await import('./static-server.mjs');
const posting = { role: 'Finance Associate', company: 'Example Foundry', url: 'https://careers.example.test/jobs/85' };
const taskId = '79be94ca-d5af-40c3-b243-d8707bdf5065';
const draftId = 'adf7a34b-a3af-4328-b21a-515e81897be1';
const tasks = '/api/workspace/tasks';
const opportunities = '/api/workspace/opportunities';
const token = 'fixture.' + Buffer.from(JSON.stringify({ sub: 'test-opportunity-owner' })).toString('base64url') + '.signature';
const person = { name: 'Morgan Example', title: 'Analyst', company: posting.company, profileUrl: 'https://www.linkedin.com/in/morgan-fixture' };
const draft = {
  requestId: draftId, profileUrl: person.profileUrl, recipient: 'morgan@example.test',
  subject: 'Finance at Example Foundry', body: 'I would like to learn about your work at Example Foundry.'
};

test('a visitor can review the sample application and draft without contacting an employer or accessing account APIs', async () => {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const apiRequests = [], writes = [], externalActivity = [];
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (req.method() !== 'GET') writes.push([req.method(), url.href]);
      if (url.pathname.startsWith('/api/')) apiRequests.push(url.href);
      if (url.origin !== server.base && ['document', 'xhr', 'fetch'].includes(req.resourceType())) externalActivity.push(url.href);
      if (url.origin !== server.base || url.pathname.startsWith('/api/') || req.method() !== 'GET') return route.abort();
      return route.continue();
    });
    const response = await page.goto(server.base + '/app/workflow/');
    assert.equal(response.status(), 200);
    assert.equal(new URL(await page.getByRole('link', { name: 'Start with a job', exact: true }).first().getAttribute('href'), server.base).hash, '#opportunities');
    await page.getByRole('link', { name: 'Try the sample' }).click();
    await page.getByRole('heading', { name: 'Product Analyst' }).waitFor();
    await page.getByRole('tab', { name: 'Job', exact: true }).click();
    const panel = page.getByRole('tabpanel');
    await panel.getByRole('heading', { name: 'About this role' }).waitFor();
    await page.getByRole('tab', { name: 'Application', exact: true }).click();
    await panel.getByRole('button', { name: 'Mark as reviewed' }).click();
    await page.getByRole('tab', { name: 'Outreach', exact: true }).click();
    await panel.getByRole('button', { name: 'Save sample draft' }).click();
    await page.getByRole('tab', { name: 'Tracker', exact: true }).click();
    assert.match(await panel.innerText(), /reviewed/i);
    assert.match(await panel.innerText(), /draft.*saved|saved.*draft/i);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(apiRequests, []);
    assert.deepEqual(writes, []);
    assert.deepEqual(externalActivity, []);
  } finally { await browser.close(); await server.close(); }
});

test('an account can save a job, record its status and review a linked networking task as the worker progresses', async () => {
  const server = await serve();
  const browser = await chromium.launch();
  const writes = [], employerRequests = [], errors = [], unexpected = [];
  let opportunity, task;
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    await context.addInitScript(({ origin, value }) => {
      if (location.origin === origin) sessionStorage.setItem('orbit.web.session.v1', value);
    }, { origin: server.base, value: token });
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname, method = req.method();
      const respond = (json, status = 200) => route.fulfill({ status, json });
      if (url.origin === new URL(posting.url).origin) {
        employerRequests.push({ url: url.href, method, body: req.postData() });
        return route.fulfill({ contentType: 'text/html', body: '<h1>Fixture employer</h1>' });
      }
      if (url.origin !== server.base) return route.abort();
      if (!path.startsWith('/api/')) return route.continue();
      const body = req.postDataJSON();
      if (method !== 'GET') writes.push({ path, method, body });
      if (path === '/api/workspace/config') return respond({ enabled: true, plannerEnabled: true, agentEnabled: true, outreachPreparationEnabled: true });
      if (path === '/api/auth/config') return respond({ accountsEnabled: true });
      if (req.headers().authorization !== 'Bearer ' + token) return respond({ error: 'Sign in' }, 401);
      if (path === '/api/me') return respond({ account: { email: 'owner@example.test' } });
      if (path === '/api/workspace/profile') return respond({ profile: { name: 'Example Student', goal: 'Explore finance roles' } });
      if (path === '/api/workspace/outreach-preparation/pending') return respond({ id: null });
      if (path === opportunities && method === 'GET') return respond({ opportunities: opportunity ? [opportunity] : [] });
      if (path === opportunities && method === 'POST') {
        opportunity = { ...body, status: 'saved', version: 1, taskId: null, createdAt: '2026-12-01T15:00:00Z', updatedAt: '2026-12-01T15:00:00Z' };
        return respond({ opportunity }, 201);
      }
      if (opportunity && path === opportunities + '/' + opportunity.id) {
        if (method === 'GET') return respond({ opportunity, task: task ?? null });
        if (method === 'PATCH') {
          if (body.expectedVersion !== opportunity.version) return respond({ error: 'Version conflict' }, 409);
          opportunity = { ...opportunity, status: body.status, version: opportunity.version + 1 };
          return respond({ opportunity });
        }
      }
      if (path === '/api/workspace/plan' && method === 'POST') {
        return respond({ query: posting.company + ' analyst', qualificationCriteria: [{ field: 'current_employer', value: posting.company }], planSignature: 'a'.repeat(64) });
      }
      if (path === tasks && method === 'GET') return respond({ tasks: task ? [task] : [] });
      if (path === tasks && method === 'POST') {
        task = { id: taskId, ...body, people: [], status: 'queued', stage: 'authorization', approvedDraftCount: 0, confirmedDraftCount: 0, createdAt: '2026-12-01T15:01:00Z', updatedAt: '2026-12-01T15:01:00Z' };
        opportunity = { ...opportunity, taskId };
        return respond({ task }, 201);
      }
      if (path === tasks + '/' + taskId && method === 'GET') return respond({ task });
      if (path === tasks + '/' + taskId + '/outreach' && method === 'GET') return respond({ drafts: [draft] });
      if (path === '/api/tracker/gmail-agent/capability') return respond({ available: true, email: 'owner@example.test' });
      if (path === '/api/tracker/gmail-agent/drafts/' + draftId && method === 'GET') return respond({ error: 'No Gmail receipt' }, 404);
      unexpected.push([method, path]);
      return respond({ error: 'Unknown fixture request' }, 404);
    });

    await page.goto(server.base + '/app/#opportunities');
    await page.getByLabel('Job title', { exact: true }).fill(posting.role);
    await page.getByLabel('Company', { exact: true }).fill(posting.company);
    await page.getByLabel('Job posting URL', { exact: true }).fill(posting.url);
    await page.getByRole('button', { name: 'Save opportunity' }).click();
    await page.waitForURL(/#opportunity\/[\da-f-]{36}$/);
    const detailHash = '#opportunity/' + opportunity.id;
    assert.deepEqual(writes[0], { path: opportunities, method: 'POST', body: { id: opportunity.id, ...posting } });
    await page.reload();
    const openApplication = page.getByRole('link', { name: 'Open application' });
    assert.equal(await openApplication.getAttribute('href'), posting.url);
    const [employer] = await Promise.all([page.waitForEvent('popup'), openApplication.click()]);
    await employer.getByRole('heading', { name: 'Fixture employer' }).waitFor();
    await employer.close();
    assert.deepEqual(employerRequests, [{ url: posting.url, method: 'GET', body: null }]);
    assert.deepEqual(writes.map(request => request.method), ['POST']);
    const status = page.getByRole('combobox', { name: /^Application status\b/ });
    await page.getByText('Record application status', { exact: true }).click();
    await status.selectOption('applied');
    await Promise.all([
      page.waitForResponse(res => res.request().method() === 'PATCH' && res.url().endsWith(opportunity.id)),
      page.getByRole('button', { name: 'Save status' }).click()
    ]);
    assert.deepEqual(writes[1], { path: opportunities + '/' + opportunity.id, method: 'PATCH', body: { expectedVersion: 1, status: 'applied' } });
    await page.reload();
    await page.getByText('Record application status', { exact: true }).click();
    assert.equal(await status.inputValue(), 'applied');
    const handoff = page.getByRole('link', { name: 'Find someone at ' + posting.company });
    assert.equal(await handoff.getAttribute('href'), '#opportunity-network/' + opportunity.id);
    await handoff.click();
    const goal = await page.getByLabel(/What would you like Orbit to research/).inputValue();
    assert.ok(goal.includes(posting.company) && goal.includes(posting.role));
    await page.getByLabel('Find an email and prepare outreach for one verified match').check();
    await page.getByRole('button', { name: 'Start networking task' }).click();
    await page.getByRole('heading', { name: 'Queued', exact: true }).waitFor();
    assert.equal(task.opportunityId, opportunity.id);
    assert.equal(task.goal, goal);
    assert.equal(task.prepareOutreach, true);
    const back = page.locator('main a[href="' + detailHash + '"]');
    await back.waitFor();
    task = { ...task, people: [person], status: 'completed', stage: 'results', updatedAt: '2026-12-01T15:02:00Z',
      outreachPreparation: { status: 'awaiting_approval', emailStatus: 'guessed', requestId: draftId, profileUrl: person.profileUrl } };
    await page.getByText('Outreach is ready for your review.').waitFor();
    await page.getByText('Review saved outreach', { exact: true }).click();
    assert.equal(await page.getByLabel('Message', { exact: true }).inputValue(), draft.body);
    assert.equal(await page.getByLabel('Recipient email', { exact: true }).inputValue(), draft.recipient);
    await back.click();
    await page.waitForURL(url => url.hash === detailHash);
    const linkedTask = page.locator('main a[href="#task/' + taskId + '"]');
    await linkedTask.first().waitFor();
    await page.getByText('Ready for your review', { exact: true }).waitFor();
    assert.equal(await page.getByText('Gmail draft saved', { exact: true }).count(), 0);
    task = { ...task, approvedDraftCount: 1 };
    await page.getByText(/approved.*(check|await|pending|verif|confirm)/i).first().waitFor();
    assert.equal(await page.getByText('Ready for your review', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Review email' }).count(), 0);
    assert.equal(await page.getByText('Gmail draft saved', { exact: true }).count(), 0);
    task = { ...task, confirmedDraftCount: 1 };
    await page.getByText('Gmail draft saved', { exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'View draft receipt' }).getAttribute('href'), '#task/' + taskId);
    await page.getByText('Record application status', { exact: true }).click();
    assert.equal(await status.inputValue(), 'applied');
    await page.getByRole('link', { name: 'All opportunities' }).click();
    await page.getByRole('heading', { name: 'Your opportunities' }).waitFor();
    await page.getByRole('link', { name: new RegExp(posting.role) }).click();
    await page.waitForURL(url => url.hash === detailHash);
    await page.getByText('Gmail draft saved', { exact: true }).waitFor();
    await page.getByRole('heading', { name: posting.role, exact: true }).waitFor();
    assert.deepEqual(writes.map(({ path, method }) => [method, path]), [
      ['POST', opportunities], ['PATCH', opportunities + '/' + opportunity.id], ['POST', '/api/workspace/plan'], ['POST', tasks]
    ]);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
});
