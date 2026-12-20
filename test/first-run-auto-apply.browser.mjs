import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyApplyFixture, legacyDraft } from './support/legacy-apply.mjs';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT = 'dist-web';
const { serve } = await import('./static-server.mjs');
const jobId = '934d7e51-6adc-4fc1-ad8c-090a2deaa92e';
const posting = { title: 'Climate policy fellow', company: 'Fixture', url: 'https://jobs.lever.co/fixture/' + jobId };
const emptyProfile = () => ({name:'',goal:'',preferences:'',savedGoals:[]});
const token = id => 'fixture.' + Buffer.from(JSON.stringify({sub:id})).toString('base64url') + '.fixture';

async function fixture(initial = {}) {
  const server = await serve(), browser = await chromium.launch();
  const context = await browser.newContext({ viewport:{width:360,height:760} });
  const open = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    return page;
  };
  const page = await open();
  const showLegacy = await legacyApplyFixture(context, server.base);
  const data = { profile:emptyProfile(), account:{}, firstRunEligible:true, applicationEmail:'', resume:null, ...initial };
  const writes = [];
  await context.addInitScript(() => {
    window.google = { accounts:{ id:{
      initialize(options) { this.signIn = options.callback; },
      renderButton(node) {
        const button = document.createElement('button');
        button.textContent = 'Use test account';button.onclick = () => this.signIn({credential:'fixture'});node.append(button);
      }
    } } };
  });
  await context.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const body = request.postDataJSON(), method = request.method();
    const reply = (json, status = 200) => route.fulfill({status,json});
    if (path === '/api/workspace/config') return reply({enabled:true,capabilities:{job_search:{status:'Integrated'},auto_fill:{status:'Integrated'}}});
    if (path === '/api/auth/config') return reply({accountsEnabled:true,googleClientId:'fixture'});
    if (path === '/api/auth/google') return reply({token:token('student')});
    if (method !== 'GET') writes.push({path,body});
    if (path === '/api/me') return reply({account:data.account});
    if (path === '/api/workspace/profile') {
      if (method === 'PUT') {
        if (!data.firstRunEligibleByProduct && 'onboardingProduct' in body) {
          return reply({error:'Unknown profile field.'},400);
        }
        if (JSON.stringify(body.expectedProfile) !== JSON.stringify(data.profile)) return reply({error:'Your profile changed in another session.'},409);
        if ('expectedApplicationEmail' in body && body.expectedApplicationEmail !== data.applicationEmail) {
          return reply({error:'Your profile changed in another session. Reload to review the latest details.'},409);
        }
        if ('applicationEmail' in body) data.applicationEmail = body.applicationEmail;
        Object.assign(data.profile, {name:body.name,goal:body.goal,preferences:body.preferences});
        data.firstRunEligible = false;
        if (data.firstRunEligibleByProduct && body.onboardingProduct) {
          data.firstRunEligibleByProduct[body.onboardingProduct] = false;
        }
      }
      return reply({profile:data.profile,firstRunEligible:data.firstRunEligible,
        firstRunEligibleByProduct:data.firstRunEligibleByProduct,applicationEmail:data.applicationEmail});
    }
    if (path === '/api/profile/resume') {
      if (method === 'PUT') {
        assert.equal(body.attachToOutreach,'preserve');
        data.resume = { filename:body.filename, attachToOutreach:data.resume?.attachToOutreach ?? false };
      }
      return reply({resume:data.resume});
    }
    if (path === '/api/workspace/tasks') return reply({tasks:[]});
    if (path === '/api/extension-beta/state') return reply({browserReady:false});
    if (path === '/api/workspace/tasks/'+jobId) {
      if (data.task === null) return reply({error:'Task not found'},404);
      return reply({task:data.task || {
        id:jobId,searchId:jobId,kind:'web_application',stage:'needs_input',status:'paused_attention',goal:'Apply to the fixture role',job:posting
      }});
    }
    return reply({error:'Unexpected route'},404);
  });
  const signIn = async (hash, tab = page) => {
    await tab.goto(server.base+'/app/'+hash);
    await tab.getByRole('button',{name:'Use test account'}).click();
  };
  const legacyIntake = async (tab = page) => {
    await signIn('#history',tab);
    await tab.getByRole('heading',{name:'Task history',exact:true}).waitFor();
    await showLegacy(tab);
  };
  const button = name => page.getByRole('button',{name,exact:true});
  const close = async () => { await browser.close(); await server.close(); };
  return { page, open, data, writes, signIn, legacyIntake, showLegacy, button, close, base:server.base };
}

test('Legacy intake module · new applicant without provider email reviews their own address, job target and resume before saving the draft', async () => {
  const f = await fixture({firstRunEligibleByProduct:{'auto-apply':true,outreach:true}});
  const { page, button } = f;
  const email = 'applicant@example.test';
  try {
    await f.legacyIntake();
    const name = page.getByLabel('Your name'), contact = page.getByLabel('Application email');
    await page.getByLabel('Job title').fill('Climate policy fellow');
    await page.getByLabel('Location (optional)').fill('Montréal');
    await button('Continue').click();
    await name.fill('Alex Applicant');
    await button('Continue').click();
    assert.equal(await contact.evaluate(node => node.validity.valueMissing),true);
    await contact.fill(email);
    await button('Back').click();
    assert.equal(await page.getByLabel('Job title').inputValue(),'Climate policy fellow');
    await button('Continue').click();
    await page.reload();
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes(email));
    assert.equal(await name.inputValue(),'Alex Applicant');
    assert.equal(await contact.inputValue(),email);
    await button('Continue').click();
    await page.getByLabel('PDF or Word document').setInputFiles({name:'resume.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-fixture')});
    await button('Upload and continue').click();
    await page.getByText('resume.pdf',{exact:true}).waitFor();
    assert.equal(await page.getByText(email,{exact:true}).count(),1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await page.getByRole('link',{name:'Connect Chrome',exact:true}).count(),0);
    await page.reload();
    await page.getByRole('heading',{name:'Review your application details'}).waitFor();
    await page.getByText('resume.pdf',{exact:true}).waitFor();
    assert.deepEqual(f.writes.map(item => item.path),['/api/profile/resume']);
    await button('Save and open Auto Apply').click();
    await page.waitForURL('**/legacy-apply-test.html#jobs');
    const draft = await legacyDraft(page);
    assert.equal(draft.role,'Climate policy fellow');
    assert.equal(draft.location,'Montréal');
    assert.equal(draft.batch,true);
    assert.equal(draft.limit,1);
    assert.equal(f.data.applicationEmail,email);
    assert.deepEqual(f.writes.map(item => item.path),['/api/profile/resume','/api/workspace/profile']);
    assert.equal(f.writes[1].body.onboardingProduct,'auto-apply');
    await page.evaluate(() => sessionStorage.removeItem('orbit.web.auto-apply-editor.student'));
    await page.reload();
    assert.deepEqual(await legacyDraft(page),draft);
    await page.goto(f.base+'/app/#details/outreach');
    await page.getByRole('heading',{name:'Where do you go to school?'}).waitFor();
    await button('Back').click();
    assert.equal(await page.getByLabel('Your name',{exact:true}).inputValue(),'Alex Applicant');
    await button('Continue').click();
    assert.equal(await page.getByLabel('Your university').inputValue(),'');
    assert.deepEqual(f.writes.map(item => item.path),['/api/profile/resume','/api/workspace/profile']);
  } finally { await f.close(); }
});

test('Legacy intake module · skip records a search-only draft, resumes only the current account, and preserves existing preferences and file', async () => {
  const f = await fixture({account:{email:'provider@example.test'},resume:{filename:'existing.pdf',attachToOutreach:true}});
  const { page, button } = f;
  try {
    await f.legacyIntake();
    await page.getByLabel('Job title').fill('Business designer');
    await button('Continue').click();
    await page.getByLabel('Your name').fill('Sam');
    await button('Search roles without setup').click();
    await page.waitForURL('**/legacy-apply-test.html#jobs');
    assert.equal((await legacyDraft(page)).batch,false);
    assert.deepEqual(f.writes,[]);
    await f.showLegacy(page);
    assert.equal(await page.getByLabel('Your name').inputValue(),'Sam');
    await page.evaluate(other => sessionStorage.setItem('orbit.web.session.v1',other),token('other'));
    await page.reload();
    assert.equal(await page.getByLabel('Job title').inputValue(),'');
    await page.evaluate(previous => sessionStorage.setItem('orbit.web.session.v1',previous),token('student'));
    f.data.profile = {name:'Sam',goal:'Talk with product leaders',preferences:'Prefer a short note',savedGoals:['Previous search']};
    f.data.firstRunEligible = false;
    await page.reload();
    assert.equal(await page.getByLabel('Application email').inputValue(),'provider@example.test');
    await button('Continue').click();
    await page.getByText('On file · existing.pdf',{exact:true}).waitFor();
    await button('Skip resume').click();
    await button('Save and open Auto Apply').click();
    await page.waitForURL('**/legacy-apply-test.html#jobs');
    assert.deepEqual(f.data.profile,{name:'Sam',goal:'Talk with product leaders',preferences:'Prefer a short note',savedGoals:['Previous search']});
    assert.equal(f.data.applicationEmail,'');
    assert.deepEqual(f.writes.map(item => item.path),['/api/workspace/profile']);
  } finally { await f.close(); }
});

test('one intake keeps shared answers when switching products, reloading or reopening', async t => {
  const f=await fixture();
  t.after(f.close);
  await f.signIn('#choose');
  const interests=f.page.getByLabel('Field or job title');
  await interests.fill('Service designer');
  await f.page.getByLabel('Your school (optional)').fill('Example University');
  await f.page.getByRole('navigation',{name:'Workspace tools'}).getByRole('link',{name:'Outreach'}).click();
  assert.equal(await interests.inputValue(),'Service designer');
  assert.equal(await f.page.getByLabel('Your school',{exact:true}).inputValue(),'Example University');
  await f.page.reload();
  assert.equal(await interests.inputValue(),'Service designer');
  await f.page.close();
  const tab=await f.open();
  await f.signIn('',tab);
  await tab.getByRole('button',{name:'Find alumni at Example University'}).waitFor();
  assert.equal(await tab.getByLabel('Your name').count(),0);
  assert.deepEqual(f.writes,[]);
});

test('an applicant can add a missing email from an existing task and return without a recruiting goal', async () => {
  const f = await fixture({profile:{...emptyProfile(),name:'Sam'},firstRunEligible:false});
  try {
    await f.signIn('#task/'+jobId);
    await f.page.getByRole('link',{name:'Add your profile'}).click();
    await f.page.getByLabel('Email',{exact:true}).fill('jobs@example.test');
    await f.button('Save').click();
    await f.page.waitForURL('**/#task/'+jobId);
    await f.page.getByRole('heading',{name:'Prepare your application'}).waitFor();
    assert.equal(await f.page.getByRole('link',{name:'Add your profile'}).count(),0);
    assert.equal(f.data.applicationEmail,'jobs@example.test');
    assert.equal(f.data.profile.goal,'');
    assert.deepEqual(f.writes.map(item => item.path),['/api/workspace/profile']);
  } finally { await f.close(); }
});


test('Legacy intake module · a custom employer email survives review reload and requires confirmation in a reopened browser tab', async () => {
  const f = await fixture({account:{email:'login@example.test'}});
  try {
    await f.legacyIntake();
    await f.page.getByLabel('Job title').fill('Product researcher');
    await f.button('Continue').click();
    await f.page.getByLabel('Your name').fill('Alex');
    await f.page.getByLabel('Application email').fill('applications@example.test');
    await f.button('Continue').click();
    await f.button('Skip resume').click();
    await f.page.reload();
    await f.page.getByText('applications@example.test',{exact:true}).waitFor();
    assert.equal(await f.page.locator('#content').getByText('login@example.test',{exact:true}).count(),0);
    assert.ok(!(await f.page.evaluate(() => JSON.stringify(localStorage))).includes('applications@example.test'));
    await f.page.close();
    const tab = await f.open();
    await f.legacyIntake(tab);
    assert.equal(await tab.getByLabel('Your name').inputValue(),'Alex');
    assert.equal(await tab.getByLabel('Application email').inputValue(),'');
    assert.equal(await tab.getByRole('button',{name:'Save and open Auto Apply'}).count(),0);
    await tab.getByLabel('Application email').fill('confirmed@example.test');
    await tab.getByRole('button',{name:'Continue'}).click();
    await tab.getByText('confirmed@example.test',{exact:true}).waitFor();
    await tab.getByRole('button',{name:'Save and open Auto Apply'}).click();
    await tab.waitForURL('**/legacy-apply-test.html#jobs');
    assert.equal(f.data.applicationEmail,'confirmed@example.test');
    assert.ok(!(await tab.evaluate(() => JSON.stringify([localStorage,sessionStorage]))).includes('confirmed@example.test'));
    assert.deepEqual(f.writes.map(item => item.path),['/api/workspace/profile']);
  } finally { await f.close(); }
});


test('returning without a deep link reopens the last actionable application or research after checking server state', async () => {
  const f = await fixture({profile:{...emptyProfile(),name:'Sam'},firstRunEligible:false});
  try {
    const application = {id:jobId,searchId:jobId,kind:'web_application',stage:'ready',status:'completed',
      goal:'Apply for this role',job:posting,review:'b'.repeat(64)};
    f.data.task = application;
    await f.signIn('#task/'+jobId);
    await f.page.getByRole('heading',{name:'Review your application'}).waitFor();
    assert.equal(await f.page.evaluate(() => localStorage.getItem('orbit.web.last-task.student')),jobId);
    await f.page.close();
    let tab = await f.open();
    await f.signIn('',tab);
    await tab.getByRole('heading',{name:'Review your application'}).waitFor();
    assert.equal(new URL(tab.url()).hash,'#task/'+jobId);
    await tab.getByRole('navigation',{name:'Workspace tools'}).getByRole('link',{name:'Outreach',exact:true}).click();
    await tab.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
    assert.equal(await tab.evaluate(() => localStorage.getItem('orbit.web.last-task.student')),null);
    f.data.task = {id:jobId,kind:'web_people_search',stage:'authorization',status:'paused_browser',goal:'Find an alum',people:[]};
    await tab.goto(f.base+'/app/#task/'+jobId);
    await tab.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
    await tab.getByRole('link',{name:'Review your browser connection'}).click();
    await tab.getByRole('heading',{name:'Chrome setup for your task'}).waitFor();
    await tab.close();
    tab = await f.open();
    await f.signIn('',tab);
    await tab.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
    await tab.close();
    // An explicit product always wins, even when a different tab has a pending task.
    tab = await f.open();
    await f.signIn('#auto-apply',tab);
    await tab.getByRole('heading',{name:'Auto Apply',exact:true}).waitFor();
    await tab.close();
    for (const finalTask of [{...f.data.task,status:'stopped'}, {...application,stage:'submitted'}, null]) {
      tab = await f.open();
      f.data.task = application;
      await f.signIn('#task/'+jobId,tab);
      await tab.getByRole('heading',{name:'Review your application'}).waitFor();
      await tab.close();
      f.data.task = finalTask;
      tab = await f.open();
      await f.signIn('',tab);
      await tab.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
      assert.equal(await tab.evaluate(() => localStorage.getItem('orbit.web.last-task.student')),null);
      await tab.close();
    }
    assert.deepEqual(f.writes,[]);
  } finally { await f.close(); }
});

test('task continuation honors the account and the outstanding Gmail review count', async () => {
  const f = await fixture({profile:{...emptyProfile(),name:'Sam'},firstRunEligible:false,task:{
    id:jobId,kind:'web_people_search',status:'completed',goal:'Find an alum',people:[],
    outreachPreparation:{status:'awaiting_approval'},approvedDraftCount:0,confirmedDraftCount:0
  }});
  try {
    await f.signIn('#task/'+jobId);
    await f.page.getByText('Outreach is ready for your review.').waitFor();
    await f.page.close();
    let tab = await f.open();
    // A previous user's origin-local pointer must never redirect a different account.
    await tab.goto(f.base+'/app/');
    await tab.evaluate(value => sessionStorage.setItem('orbit.web.session.v1',value),token('other'));
    await tab.reload();
    await tab.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
    await tab.close();
    tab = await f.open();
    await f.signIn('',tab);
    await tab.getByText('Outreach is ready for your review.').waitFor();
    assert.equal(new URL(tab.url()).hash,'#task/'+jobId);
    f.data.task.confirmedDraftCount = 1;
    await tab.close();
    tab = await f.open();
    await f.signIn('',tab);
    await tab.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
    assert.deepEqual(f.writes,[]);
  } finally { await f.close(); }
});

test('Legacy intake module · applicant is asked to review a concurrent contact change before saving their profile', async () => {
  const f = await fixture({account:{email:'login@example.test'},applicationEmail:'current@example.test'});
  try {
    await f.legacyIntake();
    await f.page.getByLabel('Job title').fill('Designer');
    await f.button('Continue').click();
    await f.page.getByLabel('Your name').fill('Sam');
    await f.button('Continue').click();
    await f.button('Skip resume').click();
    f.data.applicationEmail = 'changed@example.test';
    await f.button('Save and open Auto Apply').click();
    await f.page.getByText(/Your profile changed in another session/).waitFor();
    assert.equal(new URL(f.page.url()).hash,'#details/auto-apply');
    assert.equal(f.data.profile.name,'');
    await f.page.reload();
    await f.page.getByText('changed@example.test',{exact:true}).waitFor();
    await f.button('Save and open Auto Apply').click();
    await f.page.waitForURL('**/legacy-apply-test.html#jobs');
    assert.equal((await legacyDraft(f.page)).role,'Designer');
    assert.equal(f.data.applicationEmail,'changed@example.test');
  } finally { await f.close(); }
});


test('a fresh Resume Score or Face Match goal takes precedence over first-run setup and task return', async () => {
  for (const [source,details,goal,hash] of [
    ['resume_evaluation',{company:'Contoso'},'Find relevant alumni at Contoso','#outreach'],
    ['face_match',{industry:'Energy'},'Find alumni in Energy and prepare a networking introduction','']
  ]) {
    const f = await fixture();
    try {
      await f.page.goto(f.base+'/app/'+hash);
      await f.page.getByRole('button',{name:'Use test account'}).waitFor();
      await f.page.evaluate(({source,details,id}) => {
        localStorage.setItem('orbit.web.last-task.student',id);
        window.OrbitNetworkingBridge.prepare({source,...details});
      },{source,details,id:jobId});
      await f.button('Use test account').click();
      assert.equal(await f.page.getByLabel('Who do you want to reach?').inputValue(),goal);
      await f.page.reload();
      assert.equal(await f.page.getByLabel('Who do you want to reach?').inputValue(),goal);
      assert.equal(new URL(f.page.url()).hash,'#outreach');
      assert.deepEqual(f.writes,[]);
    } finally { await f.close(); }
  }
});

test('job search without a profile submits only the reviewed role and location', async t => {
  const f = await fixture();
  t.after(f.close);
  const { page, button } = f;
  let submitted;
  await page.route('**/api/workspace/operations/jobs.search', route => {
    submitted = route.request().postDataJSON();
    f.data.task = { id:jobId, kind:'web_job_search', status:'completed', goal:submitted.goal, jobs:[] };
    return route.fulfill({json:{task:f.data.task}});
  });
  await f.signIn('#job-search');
  await page.getByLabel('Job title').fill('Product analyst');
  await page.getByLabel('Location').fill('New York');
  await page.getByLabel('Number of roles').fill('1');
  assert.equal(submitted,undefined);
  const find = button('Find matching roles');
  assert.equal(await find.isEnabled(),true);
  await find.click();
  await page.waitForURL('**/#task/'+jobId);
  assert.match(submitted.goal,/Product analyst.*New York/);
  assert.deepEqual(submitted.filters,{role:'Product analyst',location:'New York',limit:1});
  assert.equal(submitted.prepareApplications,false);
  assert.deepEqual(f.writes,[]);
});

async function fillBoston(page) {
  await page.getByLabel('Job title').fill('Designer');
  await page.getByLabel('Location').fill('Boston');
  await page.getByLabel('Number of roles').fill('1');
}

test('a committed search with a lost receipt reopens the same task after its tab closes', async t => {
  const f = await fixture({firstRunEligible:false});
  t.after(f.close);
  const receipts = new Map(), requests = [];
  await f.page.context().route('**/api/workspace/operations/jobs.search', route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (!receipts.has(body.requestId)) receipts.set(body.requestId,crypto.randomUUID());
    // Model an idempotent API that commits before its first response is lost.
    const task = {id:receipts.get(body.requestId),kind:'web_job_search',status:'completed',goal:body.goal,jobs:[]};
    return requests.length===1 ? route.abort('connectionreset') : route.fulfill({json:{task}});
  });
  await f.page.context().route(/\/api\/workspace\/tasks\/[\da-f-]{36}$/, route => {
    const id = new URL(route.request().url()).pathname.split('/').pop();
    return route.fulfill({json:{task:{id,kind:'web_job_search',status:'completed',goal:'Find a role',jobs:[]}}});
  });
  await f.signIn('#job-search');
  await fillBoston(f.page);
  await f.button('Find matching roles').click();
  await f.page.locator('.task-inline-error a[href="#history"]').waitFor();
  const firstId = receipts.get(requests[0].requestId);
  await f.page.close();
  const reopened = await f.open();
  await f.signIn('#job-search',reopened);
  assert.equal(await reopened.getByLabel('Job title',{exact:true}).inputValue(),'Designer');
  assert.equal(await reopened.getByLabel('Location').inputValue(),'Boston');
  assert.equal(await reopened.getByLabel('Number of roles').inputValue(),'1');
  await reopened.getByRole('button',{name:'Find matching roles',exact:true}).click();
  await reopened.getByRole('heading',{name:'Job search results'}).waitFor();
  assert.deepEqual(requests[1],requests[0]);
  assert.equal(receipts.size,1);
  assert.equal(new URL(reopened.url()).hash,'#task/'+firstId);

  // Once the receipt has been delivered, an intentional new search is independent.
  await reopened.getByRole('link',{name:'Change your search →'}).click();
  await fillBoston(reopened);
  await reopened.getByRole('button',{name:'Find matching roles',exact:true}).click();
  await reopened.getByRole('heading',{name:'Job search results'}).waitFor();
  assert.equal(receipts.size,2);
  assert.notEqual(requests[2].requestId,requests[0].requestId);
  assert.equal(new URL(reopened.url()).hash,'#task/'+receipts.get(requests[2].requestId));
});

test('Legacy receipt modules · a tab-only request and an old skipped draft survive upgrading and closing the tab', async t => {
  const f = await fixture({firstRunEligible:false});
  t.after(f.close);
  const filters = {role:'Research analyst',location:'Chicago',limit:1};
  const oldBody = {goal:'Legacy search for one research analyst',filters,prepareApplications:false};
  const requestId = crypto.randomUUID();
  await f.signIn('#job-search');
  await f.page.getByLabel('Job title',{exact:true}).waitFor();
  await f.page.evaluate(({filters,oldBody,requestId}) => {
    localStorage.setItem('orbit.web.auto-apply-editor.student',JSON.stringify({mode:'search',goal:'',...filters,batch:false}));
    sessionStorage.setItem('orbit.web.job-request.student',JSON.stringify({signature:JSON.stringify(oldBody),requestId}));
  },{filters,oldBody,requestId});
  const readLegacy = tab => tab.evaluate(async () => {
    const {legacyJobRequest} = await import('/app/jobs.js');
    return legacyJobRequest({owner:'student',signal:new AbortController().signal},'orbit.web.auto-apply-request.student');
  });
  const legacy = await readLegacy(f.page);
  assert.deepEqual(legacy.body,oldBody);
  assert.equal(await f.page.evaluate(()=>sessionStorage.getItem('orbit.web.job-request.student')),null);
  await f.page.close();
  const next = await f.open();
  let sent;
  await next.route('**/api/workspace/operations/jobs.search',route => {
    sent = route.request().postDataJSON();
    f.data.task = {id:jobId,kind:'web_job_search',status:'completed',goal:sent.goal,jobs:[]};
    return route.fulfill({json:{task:f.data.task}});
  });
  await f.signIn('#job-search',next);
  await next.getByLabel('Job title').waitFor();
  const draft = await legacyDraft(next);
  assert.deepEqual({role:draft.role,location:draft.location,limit:draft.limit},filters);
  assert.equal(draft.batch,false);
  assert.deepEqual(await readLegacy(next),legacy);
  const recovered = await next.evaluate(async ({body,key}) => {
    const {requestJobSearch} = await import('/app/jobs.js');
    return requestJobSearch({owner:'student',signal:new AbortController().signal},body,key);
  },legacy);
  assert.equal(recovered,jobId);
  assert.equal(await readLegacy(next),null);
  assert.deepEqual(sent,{...oldBody,requestId});
});

test('two open tabs reserve one request ID for the same pending search', async t => {
  const f = await fixture({firstRunEligible:false});
  t.after(f.close);
  const tabs = [f.page,await f.open()];
  const requests = [];
  await f.page.context().route('**/api/workspace/operations/jobs.search',async route => {
    requests.push(route.request().postDataJSON());
    await route.abort('connectionreset');
  });
  await Promise.all(tabs.map(async tab => {
    await f.signIn('#job-search',tab);
    await fillBoston(tab);
  }));
  await Promise.all(tabs.map(tab=>tab.getByRole('button',{name:'Find matching roles',exact:true}).click()));
  await Promise.all(tabs.map(tab=>tab.locator('.task-inline-error a[href="#history"]').waitFor()));
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0],requests[1]);
});

test('first job result hands the exact company and school to a research-only search',async t=>{
  const f=await fixture();t.after(f.close);
  const applied=[];
  const resultId='e4fb5af0-efcc-43c3-8d0a-b4b652345379';
  await f.page.route('**/api/workspace/operations/jobs.search',route=>{
    const b=route.request().postDataJSON();assert.equal(b.prepareApplications,false);
    f.data.task={id:jobId,kind:'web_job_search',status:'completed',goal:b.goal,jobs:[posting]};
    return route.fulfill({json:{task:f.data.task}});
  });
  await f.page.route('**/api/workspace/tasks',route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{tasks:[]}});
    applied.push(route.request().postDataJSON());
    return route.fulfill({json:{task:{id:resultId}}});
  });
  await f.page.route('**/api/workspace/tasks/'+resultId,route=>route.fulfill({json:{task:{id:resultId,kind:'web_people_search',status:'paused_browser',goal:applied[0].goal,people:[]}}}));
  await f.signIn('#choose');
  await f.page.getByLabel('Field or job title').fill('Climate policy');
  await f.page.getByLabel('Your school (optional)').fill('Example University');
  await f.button('Find my first opportunity').click();
  await f.page.getByRole('heading',{name:posting.title}).waitFor();
  assert.equal(await f.page.getByRole('link',{name:'Open employer form'}).getAttribute('href'),posting.url+'/apply');
  await f.button('Find Example University alumni here').click();
  await f.page.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
  assert.equal(applied.length,1);
  assert.deepEqual(applied[0],{goal:'Find Example University alumni at Fixture',query:'Example University Fixture',requestId:applied[0].requestId});
  assert.equal(new URL(f.page.url()).hash,'#task/'+resultId);
  await f.page.goto(f.base+'/app/?panel=1#panel/outreach');
  await f.page.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
  assert.equal(new URL(f.page.url()).hash,'#task/'+resultId);
});


test('retired job search and profile setup links resolve to canonical workspace pages without creating a task', async t=>{
  const f=await fixture({firstRunEligible:false,profile:{name:'Sample Member',goal:'Finance',preferences:'',savedGoals:[]}});
  t.after(()=>f.close());
  await f.signIn('#jobs');
  await f.page.waitForURL('**/#auto-apply');
  await f.page.getByRole('heading',{name:'Auto Apply',exact:true}).waitFor();
  assert.equal(await f.page.getByRole('button',{name:'Search roles',exact:true}).count(),0);
  await f.page.evaluate(()=>{location.hash='setup-profile';});
  await f.page.waitForURL('**/#profile/application');
  await f.page.locator('.profile-page').waitFor();
  assert.equal(await f.page.getByRole('link',{name:'Profile setup',exact:true}).count(),0);
  assert.equal(f.writes.filter(call=>call.path==='/api/workspace/tasks').length,0);
});

test('a workspace without integrated job search offers no entry or submit action, even on a deep link', async t => {
  const f = await fixture({firstRunEligible:false});
  t.after(f.close);
  const { page } = f;
  await page.route('**/api/workspace/config', route => route.fulfill({
    json:{enabled:true,capabilities:{job_search:{status:'Unavailable'},auto_fill:{status:'Integrated'}}}
  }));
  await f.signIn('#auto-apply');
  await page.locator('.chrome-applications-primary h1').waitFor();
  assert.equal(await page.locator('a[href="#job-search"]').count(),0);
  await page.evaluate(()=>{location.hash='job-search';});
  await page.getByText(/Job search isn’t available/).waitFor();
  assert.equal(await page.locator('.job-search-page form').count(),0);
  await page.getByRole('link',{name:'← Auto Apply'}).click();
  await page.waitForURL('**/#auto-apply');
  assert.deepEqual(f.writes,[]);
});

test('a malformed receipt leaves the current job search recoverable with the same request ID', async t => {
  const f = await fixture({firstRunEligible:false});
  t.after(f.close);
  const requests = [];
  await f.page.route('**/api/workspace/operations/jobs.search', route => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.fulfill({json:{task:{id:'bad/receipt'}}});
    f.data.task = {id:jobId,kind:'web_job_search',status:'completed',goal:requests[0].goal,jobs:[]};
    return route.fulfill({json:{task:f.data.task}});
  });
  await f.signIn('#job-search');
  await fillBoston(f.page);
  await f.button('Find matching roles').click();
  const warning = f.page.locator('.task-inline-error');
  await warning.locator('a[href="#history"]').waitFor();
  assert.match(await warning.innerText(),/could not confirm/);
  assert.equal(new URL(f.page.url()).hash,'#job-search');
  assert.ok(requests[0].requestId);
  assert.equal(requests[0].prepareApplications,false);
  await f.page.reload();
  await f.button('Find matching roles').click();
  await f.page.waitForURL('**/#task/'+jobId);
  assert.deepEqual(requests,[requests[0],requests[0]]);
  assert.deepEqual(f.writes,[]);
});

test('first alumni search renews a rejected plan only on an explicit retry',async t=>{
  const f=await fixture({firstRunEligible:false});
  t.after(f.close);
  let plans=0;
  const bodies=[];
  await f.page.route('**/api/workspace/plan',route=>route.fulfill({json:{
    goal:'Find alumni',query:'Example University Technology',qualificationCriteria:[],planSignature:'signature-'+(++plans)
  }}));
  await f.page.route('**/api/workspace/tasks',route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{tasks:[]}});
    bodies.push(route.request().postDataJSON());
    return route.fulfill({status:409,json:{error:'The plan changed. Please review again.'}});
  });
  await f.signIn('#start/outreach');
  await f.page.getByLabel('Field or job title').fill('Technology');
  await f.page.getByLabel('Your school',{exact:true}).fill('Example University');
  await f.button('Find alumni at Example University').click();
  await f.page.getByText(/The search plan expired/).waitFor();
  await f.page.reload();
  await f.button('Find alumni at Example University').waitFor();
  assert.equal(plans,1);
  assert.equal(bodies.length,1);
  await f.button('Find alumni at Example University').click();
  await f.page.getByText(/The search plan expired/).waitFor();
  assert.deepEqual(bodies.map(row=>row.planSignature),['signature-1','signature-2']);
  assert.equal(bodies[0].requestId,bodies[1].requestId);
});
