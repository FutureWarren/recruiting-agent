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
      if(path==='/api/tracker/summary')return respond({contacts:contacts.length,viewCounts:{all:contacts.length,engaged:contacts.length}});
      if(path==='/api/tracker/analytics')return respond({timezone:'UTC',totals:{contacts:contacts.length,replyRate:null},activity:[],channels:[],coverage:{}});
      if(path==='/api/tracker/catch-up')return respond({items:[],nextCursor:null});
      if(path.endsWith('/gmail/status'))return respond({status:'connected',email:account.email});
      if(path.endsWith('/extension-beta/state'))return respond({browserReady:true,authorizedTabs:{linkedin:1}});
      return respond({error:'Unknown fixture route'},404);
    });
    await page.goto(server.base+'/app/');
    await page.getByRole('button',{name:'Test sign-in'}).click();
    assert.equal(googleReferrer,server.base+'/', 'Google receives the app origin without its path');
    await page.getByRole('navigation',{name:'Workspace tools'}).getByRole('link',{name:'Networking'}).click();
    await page.getByRole('link',{name:'Add your background'}).click();
    await page.getByLabel('Name',{exact:true}).fill('Test Student');
    await page.getByRole('button',{name:'Save',exact:true}).click();
    // Saving returns to the page that asked for the background.
    await page.waitForURL('**/#outreach');
    await page.evaluate(()=>{location.hash='profile/goals';});
    await page.getByLabel('Roles or teams you want').fill('Build a network');
    await page.getByRole('button',{name:'Save goals',exact:true}).click();
    await page.waitForURL('**/#outreach');
    await page.evaluate(()=>{location.hash='profile/resume';});
    const resumeInput=page.getByLabel('Choose a résumé');
    assert.equal(await resumeInput.getAttribute('accept'),'.pdf,.doc,.docx');
    await page.getByText(/PDF or Word, up to 5 MB/).waitFor();
    // Choosing a file uploads it; there is no separate Upload button.
    await resumeInput.setInputFiles({name:'resume.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 test')});
    await page.getByText('On file · resume.pdf').waitFor();
    await page.evaluate(()=>{location.hash='outreach';});
    await page.locator('#outreach-goal').fill('Meet a recruiter at Test Co');
    await page.getByRole('button',{name:'Save as quick pick'}).click();
    await page.getByText('Goal saved to Task history.').waitFor();
    await page.getByRole('button',{name:'Review task',exact:true}).click();
    await page.getByRole('heading',{name:'Review task',exact:true}).waitFor();
    await page.getByRole('radio',{name:'Draft',exact:true}).check();
    assert.ok(!requests.some(r=>r.path==='/api/workspace/tasks' && r.method==='POST'));
    await page.getByRole('button',{name:'Start with drafts',exact:true}).click();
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
    await page.getByRole('button',{name:'Save to Contacts'}).click();
    await page.getByText('Saved to Contacts.').waitFor();
    await page.getByRole('link',{name:'Tracker',exact:true}).click();
    await page.getByText(result.name,{exact:true}).waitFor();
    if (!await page.locator('.account-menu').evaluate(node=>node.open)) await page.locator('.account-menu summary').click();await page.getByRole('link',{name:'Task history',exact:true}).click();
    await page.getByRole('button',{name:'Use goal'}).click();
    assert.equal(await page.locator('#outreach-goal').inputValue(),'Meet a recruiter at Test Co');
    const activated=await verifyArchivedContactInNetwork(page,{snapshot:'a'.repeat(64),installId:draftId});
    assert.equal(activated.contactId,'test-archived-contact');
    await page.setViewportSize({width:360,height:760});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if (!await page.locator('.account-menu').evaluate(node=>node.open)) await page.locator('.account-menu summary').click();await page.getByRole('link',{name:'Settings',exact:true}).click();
    await page.getByRole('link',{name:/^Account & app/}).click();
    await page.locator('main').getByRole('button',{name:'Sign out'}).click();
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


test('running task survives product navigation; More options is keyboard accessible, exports privately and confirms stop',async()=>{
  const server=await serve(),browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:360,height:800},acceptDownloads:true});
    page.setDefaultTimeout(8000);
    let task={id:taskId,kind:'web_people_search',status:'running',stage:'searching',
      goal:'Find a synthetic recruiter',people:[{name:'Private Example',email:'person@example.test'}],
      permissions:{linkedin:true},limits:{peopleLimit:5},createdAt:now(),updatedAt:now(),
      latestResult:{status:'matched',email:'latest@example.test',name:'Private Example'},
      events:[{type:'search',timestamp:now(),message:'Found private@example.test'}],
      draft:{recipient:'draft@example.test',body:'Confidential text'}};
    let stopCalls=0,detailReads=0,additionalTasks=[],olderReads=0;
    await page.addInitScript(token=>{
      sessionStorage.setItem('orbit.web.session.v1',token);
      localStorage.setItem('orbit.web.first-run.test-owner.apply-tutorial',JSON.stringify({completed:true}));
      for(const name of ['task','history','outreach','apply'])localStorage.setItem('orbit.web.feature-guide.v2.test-owner.'+name,'1');
    },token);
    await page.route('**/api/**',route=>{
      const request=route.request(),path=new URL(request.url()).pathname;
      const reply=(json,status=200)=>route.fulfill({status,json});
      if(path==='/api/workspace/config')return reply({enabled:true,plannerEnabled:true});
      if(path==='/api/auth/config')return reply({accountsEnabled:true});
      if(path==='/api/me')return reply({account:{email:'owner@example.test',credits:{remaining:100}}});
      if(path==='/api/workspace/profile')return reply({profile:{name:'Fixture',goal:'',savedGoals:[]},firstRunEligible:false});
      if(path==='/api/workspace/tasks'&&request.method()==='GET'){
        if(new URL(request.url()).searchParams.has('before')){olderReads++;return reply({tasks:[]});}
        return reply({tasks:[task,...additionalTasks],nextCursor:'fixture-older'});
      }
      if(path==='/api/workspace/tasks/'+taskId+'/outreach')return reply({drafts:[]});
      if(path==='/api/workspace/tasks/'+taskId&&request.method()==='GET'){
        detailReads++;return reply({task,events:task.events,mailbox:'owner@example.test'});
      }
      if(path==='/api/workspace/tasks/'+taskId+'/stop'&&request.method()==='POST'){
        stopCalls++;assert.deepEqual(request.postDataJSON(),{});
        task={...task,status:'stopped',stage:'stopped',updatedAt:now()};
        return reply({task});
      }
      return reply({},404);
    });
    await page.goto(server.base+'/app/#task/'+taskId);
    const more=page.getByRole('button',{name:'More options',exact:true});
    await more.waitFor();
    const nav=page.getByRole('navigation',{name:'Workspace tools'});
    const running=page.getByRole('link',{name:'1 running',exact:true});
    await running.waitFor();
    assert.equal(olderReads,0,'Active watcher requests only page one');
    assert.equal(await running.getAttribute('href'),'#task/'+taskId);
    await nav.getByRole('link',{name:'Networking',exact:true}).click();
    const recent=page.getByRole('region',{name:'Recent outreach',exact:true});
    const row=recent.getByRole('link',{name:/Find a synthetic recruiter/});
    await row.waitFor();
    assert.match(await row.innerText(),/Searching/);
    assert.match(await row.innerText(),/1 person found/);
    const recentBox=await recent.boundingBox(),composer=await page.locator('.native-task-editor').boundingBox();
    assert.ok(recentBox.y>=composer.y+composer.height,'Recent tasks stay below the composer');
    assert.equal(await page.locator('main a[href="#task/'+taskId+'"]').count(),1);
    assert.ok(recentBox.x>=0&&recentBox.x+recentBox.width<=360,'Recent work fits mobile width');
    await row.click();
    await page.waitForURL(url=>url.hash==='#task/'+taskId);
    await more.waitFor();
    additionalTasks=['queued','paused_user','paused_browser','paused_attention'].map((status,index)=>({
      id:'12000000-0000-4000-8000-00000000000'+(index+1),kind:'web_application',
      goal:'Other task '+(index+1),status,peopleCount:0
    }));
    await nav.getByRole('link',{name:'Apply',exact:true}).click();
    const applications=page.getByRole('region',{name:'Application task history'});
    await applications.getByRole('link',{name:/Other task 1/}).waitFor();
    assert.equal(await applications.getByRole('link',{name:/Find a synthetic recruiter/}).count(),0);
    const multiple=page.getByRole('link',{name:'1 running · 1 queued · 3 paused',exact:true});
    await multiple.waitFor();
    assert.equal(await applications.locator('.task-row').count(),3);
    assert.match(await applications.innerText(),/Queued/);
    assert.match(await applications.innerText(),/Paused/);
    await applications.getByRole('link',{name:/View history/}).waitFor();
    additionalTasks=[];
    await multiple.click();
    await page.waitForURL(url=>url.hash==='#task/'+taskId);
    await more.waitFor();
    const menu=page.getByRole('menu');
    await more.focus();await more.press('Enter');
    await menu.waitFor();
    assert.equal(await more.getAttribute('aria-expanded'),'true');
    assert.deepEqual(await menu.getByRole('menuitem').allTextContents(),['Results & details','Agent console','Export report','End task','New task','Settings']);
    const menuBox=await menu.boundingBox();
    assert.ok(menuBox.x>=0&&menuBox.x+menuBox.width<=360,'Menu fits mobile width');
    await page.keyboard.press('ArrowDown');
    assert.equal(await menu.getByRole('menuitem',{name:'Agent console'}).evaluate(node=>node===document.activeElement),true);
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'hidden'});
    assert.equal(await more.getAttribute('aria-expanded'),'false');
    assert.equal(await more.evaluate(node=>node===document.activeElement),true);
    await more.click();
    const heading=page.getByRole('heading',{name:'Searching',exact:true});
    const headingBox=await heading.boundingBox(),openMenuBox=await menu.boundingBox(),buttonBox=await more.boundingBox();
    assert.ok(openMenuBox.y>=buttonBox.y+buttonBox.height,'Menu is below its trigger');
    assert.ok(openMenuBox.y+openMenuBox.height<=headingBox.y,'Menu never overlays the title');
    await heading.click();
    await menu.waitFor({state:'hidden'});
    assert.equal(new URL(page.url()).hash,'#task/'+taskId,'Outside click does not navigate');
    assert.equal(stopCalls,0);
    await more.click();await menu.getByRole('menuitem',{name:'Agent console'}).click();
    const consolePanel=page.getByRole('region',{name:'Agent console',exact:true});
    await consolePanel.getByRole('heading',{name:'Event timeline'}).waitFor();
    assert.match(await consolePanel.innerText(),/peopleLimit/);
    await more.click();await menu.getByRole('menuitem',{name:'Agent console'}).click();
    await consolePanel.waitFor({state:'hidden'});
    await more.click();
    const beforeExport=detailReads;
    const downloaded=page.waitForEvent('download');
    await menu.getByRole('menuitem',{name:'Export report'}).click();
    const download=await downloaded;
    assert.equal(download.suggestedFilename(),'orbit-report-task-'+taskId+'.json');
    const raw=await readFile(await download.path(),'utf8'),report=JSON.parse(raw);
    assert.equal(report.task.id,taskId);
    assert.equal(report.task.status,'running');
    assert.equal(report.task.peopleCount,1);
    assert.ok(detailReads>beforeExport,'Export requests fresh task data');
    assert.doesNotMatch(raw,/@|Private Example|Confidential text|example\.test/);
    const visibleStop=page.getByRole('button',{name:'Stop',exact:true});
    await visibleStop.waitFor();await visibleStop.click();
    const dialog=page.getByRole('dialog',{name:'End this task?'});
    await dialog.waitFor();assert.match(await dialog.innerText(),/drafts already created will be kept/);
    assert.equal(stopCalls,0);
    await dialog.getByRole('button',{name:'Keep working'}).click();
    await dialog.waitFor({state:'hidden'});assert.equal(stopCalls,0);
    assert.equal(await visibleStop.evaluate(node=>node===document.activeElement),true);
    await more.click();await menu.getByRole('menuitem',{name:'End task'}).click();
    await dialog.getByRole('button',{name:'End task',exact:true}).click();
    await page.getByRole('heading',{name:'Stopped',exact:true}).waitFor();
    assert.equal(stopCalls,1);
    await visibleStop.waitFor({state:'hidden'});
    await running.waitFor({state:'hidden'});
    const footer=page.locator('.task-end-footer');
    await footer.getByRole('button',{name:'New task'}).waitFor();
    await footer.getByRole('button',{name:'See people'}).click();
    assert.equal(await page.getByRole('region',{name:'Search results'}).evaluate(node=>node===document.activeElement),true);
    await more.click();assert.equal(await menu.getByRole('menuitem',{name:'End task'}).count(),0);
    await page.keyboard.press('Escape');
    await footer.getByRole('button',{name:'New task'}).click();
    await page.waitForURL(url=>url.hash==='#outreach');
    await page.locator('.outreach-page').waitFor();
    await row.getByText(/Stopped/).waitFor();
    assert.equal(await running.count(),0);
  }finally{await browser.close();await server.close();}
});
