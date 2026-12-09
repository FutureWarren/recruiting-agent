import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { verifyArchivedContactInNetwork } from './support/archive-workspace.mjs';
import { readFile } from 'node:fs/promises';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const token='fixture.'+Buffer.from(JSON.stringify({sub:'test-owner'})).toString('base64url')+'.signature';
const taskId='0c542d33-3a43-43f3-a32c-08a053d1ff33';
const result={name:'Synthetic Alum',title:'Recruiter',company:'Test Co',profileUrl:'https://www.linkedin.com/in/test-only'};
const criteria=[{field:'current_role',value:'recruiter'},{field:'current_employer',value:'Test Co'}];
result.evidence=criteria.map(({field,value})=>({field,quote:value,sourceUrl:result.profileUrl,observedAt:'2026-12-01T00:00:00Z'}));
result.qualification={status:'matched',criteria:criteria.map((criterion,evidenceIndex)=>({...criterion,status:'met',evidenceIndex}))};
const draftId='143f30ed-1275-4cbb-b1a4-d064b4eb3829';
const now=()=>new Date().toISOString();

test('staging homepage, free tools and pricing lead to the workspace, production APIs excluded',async()=>{
  const built=async name=>readFile(new URL('../dist-web/'+name,import.meta.url),'utf8');
  const homepage=await built('index.html');
  assert.match(homepage,/Your Personal AI/);
  assert.match(homepage,/href="\/app\/"[^>]*>Try Orbit/);
  assert.match(await built('pricing/index.html'),/href="\/app\/#billing">Choose/);
  assert.match(await built('start/networking-intent.js'),/return '\/app\/\?'/);
  assert.doesNotMatch(await built('face-match/index.html'),/<script[^>]+email-nudge\.js/);
  const manifest=JSON.parse(await built('site-release.json'));
  for(const file of manifest.files.filter(file=>/\.(js|html)$/.test(file.path)))
    assert.doesNotMatch(await built(file.path),/https:\/\/backend-production-2b40\.up\.railway\.app/,file.path);
});

test('website journey on isolated HTTP fixtures covers sign-in, profile, research, review, tracker and sign-out',async()=>{
  const server=await serve();
  const browser=await chromium.launch({headless:true});
  const ctx=await browser.newContext({viewport:{width:980,height:820}});
  const requests=[], errors=[];
  const page=await ctx.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror',error=>errors.push(error.message));
  let profile={name:'',goal:'',preferences:'',savedGoals:[]}, task, draft=null;
  let contacts=[], gmailWrites=0, googleReferrer;
  const config={enabled:true,agentEnabled:true,plannerEnabled:true,outreachPreparationEnabled:true,extensionId:'a'.repeat(32)};
  const account={email:'student@example.test',plan:'free',credits:{included:100,used:1,remaining:99}};
  try {
    await ctx.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method(),body=req.postDataJSON();
      const respond=(data,status=200)=>route.fulfill({status,json:data});
      if(url.origin==='https://accounts.google.com' && path==='/gsi/client'){
        googleReferrer=await req.headerValue('referer');
        return route.fulfill({contentType:'application/javascript',body:`window.google={accounts:{id:{initialize(o){this.signIn=o.callback},renderButton(node){const btn=document.createElement('button');btn.textContent='Test sign-in';btn.onclick=()=>this.signIn({credential:'local-fixture'});node.append(btn)},disableAutoSelect(){}}}}`});
      }
      if(url.origin!==server.base)return route.abort();
      if(!path.startsWith('/api/'))return route.continue();
      requests.push({path,method,body,headers:req.headers()});
      if(path==='/api/workspace/config')return respond(config);
      if(path==='/api/auth/config')return respond({accountsEnabled:true,googleClientId:'fixture',billingEnabled:false});
      if(path==='/api/auth/google'){assert.equal(body.idToken,'local-fixture');return respond({token,account});}
      if(req.headers().authorization!=='Bearer '+token)return respond({error:'sign in'},401);
      if(path==='/api/me')return respond({account});
      if(path==='/api/workspace/profile'){
        if(method==='PUT'){const {expectedProfile,...values}=body;Object.assign(profile,values);}
        return respond({profile,firstRunEligible:!profile.name && !task,firstRunEligibleByProduct:{'auto-apply':true,outreach:!task}});
      }
      if(path==='/api/profile/resume'){
        if(method==='PUT')assert.equal(body.attachToOutreach,'preserve');
        return respond({resume:method==='PUT'?{filename:body.filename}:null});
      }
      if(path==='/api/workspace/plan')return respond({query:'Test Co recruiter',qualificationCriteria:criteria,planSignature:'a'.repeat(64)});
      if(path==='/api/workspace/outreach-preparation/pending')return respond({id:task?.status==='completed' && task.outreachPreparation?.status==='requested'?taskId:null});
      if(path==='/api/workspace/tasks'){
        if(method==='GET')return respond({tasks:task?[task]:[]});
        assert.equal(body.query,'Test Co recruiter');assert.deepEqual(body.qualificationCriteria,criteria);
        assert.equal(body.planSignature,'a'.repeat(64));assert.equal(body.prepareOutreach,true);
        task={id:taskId,goal:body.goal,status:'paused_browser',stage:'authorization',outreachPreparation:{status:'requested',limit:1},people:[],createdAt:now(),updatedAt:now()};
        return respond({task},201);
      }
      if(path==='/api/workspace/tasks/'+taskId)return respond({task});
      if(path.endsWith('/resume')){task={...task,status:'completed',stage:'results',people:[result],updatedAt:now()};return respond({task});}
      if(path.endsWith('/prepare-outreach')){
        assert.equal(body.retry,undefined);
        draft={recipient:'alum@example.test',subject:'Research at Test Co',body:'Your recruiting work at Test Co caught my attention.',profileUrl:result.profileUrl,requestId:draftId};
        task={...task,updatedAt:now(),outreachPreparation:{status:'awaiting_approval',limit:1,requestId:draftId,emailStatus:'verified',profileUrl:result.profileUrl}};
        return respond({preparation:task.outreachPreparation});
      }
      if(path.endsWith('/outreach')){
        if(method==='PUT'){draft={...body,requestId:draftId};return respond({draft});}
        return respond({drafts:draft?[draft]:[]});
      }
      if(path==='/api/apollo/find-email' || path==='/api/outreach/compose-draft'){
        assert.equal(req.headers()['x-orbit-workspace-task'],taskId);
        assert.equal(decodeURIComponent(req.headers()['x-orbit-workspace-profile']),result.profileUrl);
        if(path.includes('find-email'))return respond({email:'alum@example.test',status:'verified'});
        return respond({draft:{subject:'Advice',body:'Hello from the fixture.'}});
      }
      if(path.endsWith('/gmail-agent/capability'))return respond({available:true,email:account.email});
      if(path.includes('/gmail-agent/drafts/') && method==='GET')return gmailWrites
        ? respond({receipt:{draftId:'fixture-draft'},recipient:draft.recipient,subject:draft.subject,body:draft.body})
        : respond({error:'not found'},404);
      if(path.endsWith('/gmail-agent/drafts')){draft.approvedMailbox=account.email;assert.equal(body.requestId,draftId);gmailWrites++;return respond({draftId:'fixture-draft'});}
      if(path==='/api/workspace/migration')return respond({enabled:true,imports:[{snapshot:'a'.repeat(64),completed_at:'2026-11-01',counts:{prospects:1}}]});
      if(path.startsWith('/api/workspace/migration/'))return respond({pages:1,installation:draftId,section:'prospects',records:[{
        id:1,campaign_id:1,name:'Riley Archive',company:'Fixture',status:'FOUND',created_at:'2026-11-01T10:00:00Z'
      }]});
      if(path==='/api/tracker/config')return respond({enabled:true,partialHistorySyncAvailable:true});
      if(path==='/api/tracker/sync/orbit'){
        if(!contacts.some(c=>c.id==='test-archived-contact'))contacts.push({id:'test-archived-contact',name:body.rows[0].name});
        return respond({synced:1,skipped:[],invalidRows:[]});
      }
      if(path.endsWith('/contacts')){if(method==='POST'){contacts=[body];return respond({id:'contact'});}return respond({contacts});}
      if(path.endsWith('/gmail/status'))return respond({status:'connected',email:account.email});
      if(path.endsWith('/extension-beta/state'))return respond({browserReady:true,authorizedTabs:{linkedin:1}});
      return respond({error:'Unknown fixture route'},404);
    });
    await page.goto(server.base+'/app/');
    await page.getByRole('button',{name:'Test sign-in'}).click();
    assert.equal(googleReferrer,server.base+'/', 'Google receives the app origin without its path');
    await page.getByRole('navigation',{name:'Workspace tools'}).getByRole('link',{name:'Outreach'}).click();
    await page.getByRole('link',{name:'Add your background'}).click();
    await page.getByLabel('Name',{exact:true}).fill('Test Student');
    await page.getByLabel('Goal',{exact:true}).fill('Build a network');
    const resumeInput=page.getByLabel('Upload',{exact:true});
    assert.equal(await resumeInput.getAttribute('accept'),'.pdf,.doc,.docx');
    await page.getByText(/PDF or Word, up to 5 MB/).waitFor();
    // Choosing a file uploads it; there is no separate Upload button.
    await resumeInput.setInputFiles({name:'resume.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 test')});
    await page.getByText('On file · resume.pdf').waitFor();
    await page.getByRole('button',{name:'Save',exact:true}).click();
    await page.getByLabel('Who do you want to reach?').fill('Meet a recruiter at Test Co');
    await page.getByRole('button',{name:'Save goal'}).click();
    await page.getByText('Goal saved to Task history.').waitFor();
    await page.getByLabel('Find an email and prepare outreach for one verified match').check();
    await page.getByRole('button',{name:'Find a match and draft an email'}).click();
    await page.getByText('Waiting for Chrome',{exact:true}).waitFor();
    await page.reload(); await page.getByRole('button',{name:'Resume',exact:true}).click();
    await page.getByText('Outreach is ready for your review.').waitFor({timeout:18000});
    await page.getByText('Matches requested criteria',{exact:true}).waitFor();
    await page.getByText('Review saved outreach').click();
    assert.equal(await page.getByLabel('Recipient email',{exact:true}).inputValue(),'alum@example.test');
    assert.equal(await page.getByLabel('Message',{exact:true}).inputValue(),'Your recruiting work at Test Co caught my attention.');
    assert.equal(gmailWrites,0);
    await page.reload(); await page.getByText('Review saved outreach').click();
    await page.getByLabel('Message',{exact:true}).fill('My approved message');
    await page.getByRole('button',{name:'Approve Gmail draft'}).click();
    await page.getByText(/Gmail confirmed your draft/).waitFor();
    assert.equal(gmailWrites,1);
    assert.equal(await page.getByRole('button',{name:'Approve Gmail draft'}).isDisabled(),true);
    await page.reload(); await page.getByText('Review saved outreach').click();
    await page.getByText(/Gmail confirmed your draft/).waitFor();
    assert.equal(await page.getByRole('button',{name:'Approve Gmail draft'}).isDisabled(),true);
    assert.equal(await page.getByLabel('Message',{exact:true}).isDisabled(),true);
    assert.equal(draft.body,'My approved message');
    await page.getByRole('button',{name:'Save to My Network'}).click();
    await page.getByText('Saved to My Network.').waitFor();
    await page.getByRole('link',{name:'Contacts',exact:true}).click();
    await page.getByText(result.name,{exact:true}).waitFor();
    if (!await page.locator('.account-menu').evaluate(node=>node.open)) await page.locator('.account-menu summary').click();await page.getByRole('link',{name:'Task history',exact:true}).click();
    await page.getByRole('button',{name:'Use goal'}).click();
    assert.equal(await page.getByLabel('Who do you want to reach?').inputValue(),'Meet a recruiter at Test Co');
    const activated=await verifyArchivedContactInNetwork(page,{snapshot:'a'.repeat(64),installId:draftId});
    assert.equal(activated.contactId,'test-archived-contact');
    await page.setViewportSize({width:360,height:760});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if (!await page.locator('.account-menu').evaluate(node=>node.open)) await page.locator('.account-menu summary').click();await page.getByRole('link',{name:'Settings',exact:true}).click();
    await page.getByRole('button',{name:'Sign out'}).click();
    await page.getByRole('button',{name:'Test sign-in'}).waitFor();
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('orbit.web.session.v1')),null);
    assert.ok(!requests.some(r=>/send$/.test(r.path)));
    assert.deepEqual(errors,[]);
  } finally {await ctx.close(); await browser.close(); await server.close();}
});

test('a sample task opens without an account and shows evidence and draft on small screens',async()=>{
  const server=await serve(), browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:360,height:780},colorScheme:'dark'});
    const writes=[];
    page.on('request',req=>{if(req.method()!=='GET')writes.push(req.url());});
    await page.goto(server.base+'/app/#preview/goal');
    await page.getByRole('heading',{name:'Search goal',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'light');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()),'#1d1d1f');
    await page.evaluate(()=>window.orbitAppearance.set('dark'));
    await page.reload();
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark');
    await page.evaluate(()=>window.orbitAppearance.set('system'));
    assert.equal(await page.evaluate(()=>document.documentElement.hasAttribute('data-theme')),false);
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()),'#18181b');
    await page.emulateMedia({colorScheme:'light'});
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()),'#f5f5f7');
    await page.getByRole('link',{name:'View profile evidence'}).click();
    await page.getByText('Experience · Northline Energy, 2023–present').waitFor();
    await page.getByRole('link',{name:'View gmail review'}).click();
    await page.getByText('jordan@example.com',{exact:true}).waitFor();
    await page.reload();
    await page.getByRole('heading',{name:'Gmail review',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.route('**/api/workspace/config',route=>route.fulfill({json:{enabled:true}}));
    await page.route('**/api/auth/config',route=>route.fulfill({json:{accountsEnabled:true,linkedinEnabled:true}}));
    await page.getByRole('link',{name:'← Back to sign in'}).click();
    await page.getByRole('heading',{name:'Log in'}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(writes,[]);
  } finally {await browser.close();await server.close();}
});
