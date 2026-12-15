import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT = 'dist-web';
const { serve } = await import('./static-server.mjs');
const tasks = '/api/workspace/tasks';
const applicationId = 'f49e8230-7d35-4621-ad94-4793bd6c526b';
const referralId = '3520ed06-c624-461c-8af4-254e85c9d13f';
const draftId = '77b3b6b1-96a1-40a0-a892-6c8a85c30db1';
const token = 'fixture.' + Buffer.from(JSON.stringify({ sub: 'applicant' })).toString('base64url') + '.signature';
const job = { company: 'Example Foundry', title: 'Finance Associate', location: 'New York', url: 'https://jobs.lever.co/example/' + applicationId };
const contact = { name: 'Jordan Example', company: job.company, title: 'Finance Analyst', profileUrl: 'https://www.linkedin.com/in/example-fixture' };
const approvedAddress = 'owner@example.test';

test('an employer receipt unlocks the linked referral, and Gmail approval and provider confirmation remain distinct across both task views', async () => {
  const server = await serve(), browser = await chromium.launch();
  const writes = [], unexpected = [], errors = [];
  let application = {
    id: applicationId, kind: 'web_application', searchId: '374e378d-8cd0-4328-982f-17da347ca2e9',
    goal: 'Apply to ' + job.title + ' at ' + job.company, job,
    status: 'paused_attention', stage: 'attempted', receipt: null, updatedAt: '2026-12-01T09:00:00Z'
  };
  let referralStarted = false, approved = false, confirmed = false;
  const referral = {
    id: referralId, kind: 'web_people_search', sourceApplicationId: applicationId,
    goal: 'Find a current employee at ' + job.company + ' to ask about the ' + job.title + ' role.',
    status: 'completed', stage: 'results', people: [contact], updatedAt: '2026-12-01T09:02:00Z',
    outreachPreparation: { status: 'awaiting_approval', emailStatus: 'guessed', profileUrl: contact.profileUrl, requestId: draftId }
  };
  const draft = { requestId: draftId, profileUrl: contact.profileUrl, recipient: 'jordan@example.test',
    subject: 'A question about Finance at Example Foundry', body: 'What do you enjoy about working on the finance team?' };
  const counts = () => ({ approvedDraftCount: Number(approved), confirmedDraftCount: Number(confirmed) });
  try {
    const context = await browser.newContext();
    await context.addInitScript(({ base, token }) => {
      if (location.origin === base) sessionStorage.setItem('orbit.web.session.v1', token);
    }, { base: server.base, token });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
      if (url.origin !== server.base) {
        if (['fetch', 'xhr', 'document'].includes(request.resourceType())) unexpected.push([method, url.href]);
        return route.abort();
      }
      if (!path.startsWith('/api/')) return route.continue();
      const reply = (json, status = 200) => route.fulfill({ json, status });
      if (method !== 'GET') writes.push({ path, method, body: request.postDataJSON() });
      if (path === '/api/auth/config') return reply({ accountsEnabled: true });
      if (path === '/api/workspace/config') return reply({ enabled: true, outreachPreparationEnabled: true });
      if (request.headers().authorization !== 'Bearer ' + token) return reply({ error: 'Sign in' }, 401);
      if (path === '/api/me') return reply({ account: { email: approvedAddress } });
      if (path === '/api/workspace/profile') return reply({ profile: { name: 'Example Student', goal: 'Explore finance' } });
      if (path === '/api/workspace/outreach-preparation/pending') return reply({ id: null });
      if (path === tasks && method === 'GET') return reply({ tasks: [application, ...(referralStarted ? [referral] : [])] });
      if (path === tasks + '/' + applicationId && method === 'GET') return reply({ task: {
        ...application, referralId: referralStarted ? referralId : null, referralStatus: referralStarted ? referral.status : null,
        referralPreparationStatus: referralStarted ? referral.outreachPreparation.status : null, ...counts()
      } });
      if (path === tasks && method === 'POST' && application.receipt && request.postDataJSON().sourceApplicationId === applicationId) {
        referralStarted = true;
        return reply({ task: { ...referral, ...counts() } }, 201);
      }
      if (referralStarted && path === tasks + '/' + referralId && method === 'GET') return reply({ task: { ...referral, ...counts() } });
      if (referralStarted && path === tasks + '/' + referralId + '/outreach' && method === 'GET') return reply({
        drafts: [{ ...draft, approvedMailbox: approved ? approvedAddress : null }]
      });
      if (path === '/api/tracker/gmail-agent/capability' && method === 'GET') return reply({ available: true, email: approvedAddress });
      if (path === '/api/tracker/gmail-agent/drafts/' + draftId && method === 'GET') {
        return confirmed ? reply({ receipt: { draftId: 'fixture-gmail-draft' }, ...draft }) : reply({ error: 'No Gmail receipt' }, 404);
      }
      unexpected.push([method, path]);
      return reply({ error: 'Unexpected request' }, 404);
    });

    await page.goto(server.base + '/app/#task/' + applicationId);
    await page.getByRole('heading', { name: 'Awaiting employer confirmation' }).waitFor();
    const more=page.getByRole('button',{name:'More options',exact:true});
    await more.click();
    assert.equal(await page.getByRole('menuitem',{name:'End task',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Stop',exact:true}).count(),0);
    await page.keyboard.press('Escape');
    const findContact = page.getByRole('button', { name: 'Find a referral contact' });
    assert.equal(await findContact.count(), 0);
    assert.deepEqual(writes, []);
    application = { ...application, status: 'completed', stage: 'submitted', updatedAt: '2026-12-01T09:01:00Z',
      receipt: { source: 'Lever confirmation page', url: job.url, confirmedAt: '2026-12-01T09:01:00Z' } };
    await page.getByRole('heading', { name: 'Application submitted' }).waitFor();
    await findContact.click();
    await page.waitForURL(url => url.hash === '#task/' + referralId);
    const back = page.getByRole('link', { name: 'Back to application' });
    assert.equal(await back.getAttribute('href'), '#task/' + applicationId);
    await page.getByText('Review saved outreach', { exact: true }).click();
    assert.equal(await page.getByLabel('Message', { exact: true }).inputValue(), draft.body);
    assert.equal(await page.getByLabel('Recipient email', { exact: true }).inputValue(), draft.recipient);
    await back.click();
    await page.getByText('Ready for your email review', { exact: true }).waitFor();
    assert.equal(await page.getByText('Gmail draft saved', { exact: true }).count(), 0);
    // A second tab records approval first. The employer task's own version never changes.
    approved = true;
    await page.getByText('Email approved · Gmail confirmation pending', { exact: true }).waitFor();
    assert.equal(await page.getByText('Gmail draft saved', { exact: true }).count(), 0);
    confirmed = true;
    await page.getByText('Gmail draft saved', { exact: true }).waitFor();
    await page.reload();
    await page.getByText('Gmail draft saved', { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Open referral task' }).click();
    await page.reload();
    assert.equal(await back.getAttribute('href'), '#task/' + applicationId);
    await page.getByText('Review saved outreach', { exact: true }).click();
    await page.getByText(/Gmail confirmed your draft in owner@example\.test/).waitFor();
    assert.deepEqual(writes, [{ method: 'POST', path: tasks, body: { sourceApplicationId: applicationId } }]);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
  } finally { await browser.close(); await server.close(); }
});

test('an employer-verified form can be checked for a receipt without submitting it from Orbit', async () => {
  const server=await serve(),browser=await chromium.launch();
  const searchId='671bbfaa-89f2-492b-95d0-1b90c292b4e1',requests=[];
  const record={id:applicationId,kind:'web_application',job,searchId,goal:'Apply to '+job.title,status:'completed',stage:'manual_submit',
    summary:'Alex · alex@example.test',receipt:null};
  try{
    const page=await browser.newPage();
    await page.addInitScript(value=>sessionStorage.setItem('orbit.web.session.v1',value),token);
    await page.route('**/api/**',route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      const reply=json=>route.fulfill({json});
      if(req.method()==='POST'){
        requests.push([path,req.postDataJSON()]);
        return reply({task:{id:applicationId}});
      }
      if(path.endsWith('/workspace/config'))return reply({enabled:true});
      if(path.endsWith('/auth/config'))return reply({accountsEnabled:true});
      if(path==='/api/me')return reply({account:{email:'alex@example.test'}});
      if(path.endsWith('/workspace/profile'))return reply({profile:{name:'Alex'}});
      if(path===tasks+'/'+applicationId)return reply({task:record});
      return route.fulfill({status:404,json:{}});
    });
    await page.goto(server.base+'/app/#task/'+applicationId);
    await page.getByRole('heading',{name:'Finish your application on the employer’s site'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Approve and submit this application'}).count(),0);
    const check=page.getByRole('button',{name:'I submitted on the employer site · check receipt'});
    const before=await check.elementHandle();
    await check.click();
    await page.waitForFunction(node=>!node.isConnected,before);
    await check.waitFor();
    assert.deepEqual(requests,[['/api/workspace/operations/application.receipt',{taskId:applicationId}]]);
    assert.equal(await page.getByRole('button',{name:'Find a referral contact'}).count(),0);
    record.stage='submitted';
    record.receipt={url:job.url,confirmedAt:'2026-12-02T15:00:00Z',source:'Lever confirmation page'};
    await check.click();
    await page.getByRole('button',{name:'Find a referral contact'}).waitFor();
    assert.equal(requests.length,2);
    assert.deepEqual(requests[0],requests[1]);
  }finally{await browser.close();await server.close();}
});
