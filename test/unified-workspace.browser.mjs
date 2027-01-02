// These browser tests exercise real Web modules with isolated API/Chrome fixtures.
// They do not assert live Gmail delivery, employer submission or LinkedIn access.
import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const { serve }=await import('./static-server.mjs');
const test=(name,run)=>nodeTest(name,{timeout:30000},run);
const releaseId='0.10.0-rc.1',extensionId='iklepcigjgjccemdfajanmnkpogbnmma';
const taskId='d1252400-ab44-4011-a8bf-c4bbad7ca612',draftRequestId='d2252400-ab44-4011-a8bf-c4bbad7ca612';
const contactId='d3252400-ab44-4011-a8bf-c4bbad7ca612',applicationId='d4252400-ab44-4011-a8bf-c4bbad7ca612';
const profileFields=['firstName','lastName','email','phone','city','school','major','graduationYear','linkedin','github','portfolio','degree','country','state'];

async function fixture(t,dispatch){
  const server=await serve();let browser;
  t.after(async()=>{await browser?.close();await server.close();});
  browser=await chromium.launch();
  const context=await browser.newContext(),page=await context.newPage();
  page.setDefaultTimeout(6000);
  const requests=[];
  await context.route('**/component-fixture*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><p id="notice" role="alert"></p><main id="root"></main></body></html>'}));
  await context.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const call={path,method:req.method(),body:req.postDataJSON()};requests.push(call);
    const response=await dispatch?.(call);
    if(response?.abort)return route.abort();
    return route.fulfill({status:response?.status || 200,json:response?.json ?? {}});
  });
  await page.goto(server.base+'/component-fixture');
  await page.evaluate(({releaseId,extensionId})=>{
    sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'owner'}))+'.test');
    window.testContext={owner:'owner',account:{email:'alex@example.test'},profile:{name:'Alex',goal:'Research'},
      signal:new AbortController().signal,config:{enabled:true,releaseId,extensionId}};
  },{releaseId,extensionId});
  return {page,context,requests,server};
}

test('shared application details preserve conflicts and send only an account/version request to Chrome',async t=>{
  let snapshot={accountId:'owner',version:2,profile:{firstName:'Alex',email:'alex@example.test',citizenship:'local-only'}};
  let conflict=true;
  const f=await fixture(t,call=>{
    assert.equal(call.path,'/api/workspace/application-profile');
    if(call.method==='PUT'){
      assert.equal(call.body.expectedVersion,snapshot.version);
      assert.equal(call.body.consent,true);
      assert.deepEqual(Object.keys(call.body.profile),profileFields);
      assert.ok(!Object.hasOwn(call.body.profile,'citizenship'));
      if(conflict)return {status:409,json:{error:'version_conflict'}};
      snapshot={accountId:'owner',version:3,profile:call.body.profile};
    }
    return {json:snapshot};
  });
  const messages=[];
  await f.page.exposeFunction('profileBridge',message=>{messages.push(message);return {saved:true,ready:true,missing:[]};});
  await f.page.evaluate(async()=>{
    window.chrome??={};Object.defineProperty(chrome,'runtime',{configurable:true,value:{sendMessage(id,message,done){window.profileBridge(message).then(done);}}});
    const {applicationProfileEditor}=await import('/app/application-profile.js');
    const {writeFirstRun}=await import('/app/first-run.js');
    writeFirstRun(window.testContext,'apply-tutorial',{completed:true});
    document.getElementById('root').append(applicationProfileEditor(window.testContext));
  });
  const first=f.page.getByLabel('First name',{exact:true});
  const save=f.page.getByRole('button',{name:'Save',exact:true});
  await first.waitFor();await f.page.waitForFunction(()=>document.querySelector('input[name=firstName]').value==='Alex');
  await first.fill('Alex Reviewed');
  await save.click();
  await f.page.getByText(/Changed somewhere else/).waitFor();
  assert.equal(await first.inputValue(),'Alex Reviewed');assert.deepEqual(messages,[]);
  conflict=false;await save.click();
  await f.page.getByText(/^Saved\.$/).waitFor();
  // Saved once: Chrome takes it over, and no page of the extension opens.
  for(let i=0;i<20 && !messages.length;i++)await f.page.waitForTimeout(50);
  assert.deepEqual(messages,[{type:'orbit-application-setup',expectedAccountId:'owner',expectedVersion:3,answers:{},cleared:[]}]);
  assert.equal(await f.page.getByRole('button',{name:'Review in Chrome'}).count(),0);
  // Reload appears after a conflict; it still verifies the account.
  conflict=true;await first.fill('Alex Again');await save.click();
  await f.page.getByText(/Changed somewhere else/).waitFor();
  snapshot={accountId:'different-account',version:4,profile:{firstName:'Do not show'}};
  f.page.once('dialog',dialog=>dialog.accept());
  await f.page.getByRole('button',{name:'Reload'}).click();
  await f.page.getByText(/could not verify these application details/).waitFor();
  assert.equal(await first.inputValue(),'Alex Again');
});

test('account deletion requires confirmation, pauses sharing and does not send a local Chrome clearing command',async t=>{
  let profile={accountId:'owner',version:5,profile:{firstName:'Alex'},profileSyncEnabled:true};
  let jobs=[{id:applicationId,source:'extension_saved_application',company:'Example Capital',title:'Analyst'}];
  const f=await fixture(t,call=>{
    if(call.path==='/api/workspace/application-profile'){
      if(call.method==='DELETE'){
        assert.deepEqual(call.body,{expectedVersion:5,consent:true});
        profile={accountId:'owner',version:6,profile:{},profileSyncEnabled:false};
      }
      if(call.method==='PUT'){
        assert.equal(call.body.consent,true);assert.equal(call.body.expectedVersion,6);
        profile={accountId:'owner',version:7,profile:call.body.profile,profileSyncEnabled:true};
      }
      return {json:profile};
    }
    if(call.path==='/api/workspace/applications'){
      if(call.method==='DELETE'){assert.deepEqual(call.body,{consent:true});jobs=[];return {json:{deleted:true,applicationSyncEnabled:false}};}
      return {json:{applications:jobs,applicationSyncEnabled:true}};
    }
  });
  await f.page.evaluate(async()=>{
    window.chrome??={};Object.defineProperty(chrome,'runtime',{configurable:true,value:{sendMessage(){throw Error('Account deletion must not clear the local extension.');}}});
    const {applicationProfileEditor}=await import('/app/application-profile.js');
    const {savedApplications}=await import('/app/saved-applications.js');
    document.getElementById('root').append(applicationProfileEditor(window.testContext),savedApplications(window.testContext));
  });
  const clear=f.page.getByRole('button',{name:'Delete from account'});
  await clear.waitFor();await f.page.waitForFunction(()=>!document.querySelector('.list-danger button').disabled);
  f.page.once('dialog',dialog=>dialog.dismiss());await clear.click();
  assert.equal(f.requests.filter(call=>call.method==='DELETE').length,0);
  f.page.once('dialog',dialog=>dialog.accept());await clear.click();
  await f.page.getByText(/Deleted from your account/).waitFor();
  assert.equal(await f.page.getByLabel('First name',{exact:true}).inputValue(),'');
  await f.page.getByLabel('First name',{exact:true}).fill('Reviewed again');
  await f.page.getByRole('button',{name:'Save',exact:true}).click();
  await f.page.getByText(/^Saved\.$/).waitFor();
  await f.page.getByText('Synced applications',{exact:true}).click();
  await f.page.getByRole('heading',{name:'Analyst',exact:true}).waitFor();
  await f.page.getByText('Manage history',{exact:true}).click();
  f.page.once('dialog',dialog=>dialog.accept());
  await f.page.getByRole('button',{name:'Clear shared application history'}).click();
  await f.page.getByText(/Shared application history cleared/).waitFor();
  assert.equal(await f.page.getByRole('link',{name:'Find people for this job'}).count(),0);
  assert.equal(f.requests.filter(call=>call.method==='DELETE').length,2);
});

test('the embedded workspace opens a top-level application profile before the native review bridge',async t=>{
  const f=await fixture(t,()=>({json:{accountId:'owner',version:1,profile:{firstName:'Alex'},profileSyncEnabled:true}}));
  await f.page.evaluate(async()=>{
    const iframe=document.createElement('iframe');iframe.title='Isolated embedded workspace';
    const loaded=new Promise(resolve=>iframe.onload=resolve);
    iframe.src=location.origin+'/component-fixture?embedded=1';
    document.getElementById('root').append(iframe);
    await loaded;
  });
  const embedded=f.page.frames().find(frame=>frame.parentFrame());
  await embedded.evaluate(async()=>{
    const {applicationProfileEditor}=await import('/app/application-profile.js');
    document.getElementById('root').append(applicationProfileEditor(parent.testContext));
  });
  const frame=f.page.frameLocator('iframe');
  const open=frame.getByRole('link',{name:'Open in a new tab'});
  await open.waitFor();assert.equal(await open.getAttribute('target'),'_blank');assert.equal(await open.getAttribute('href'),'/app/#profile');
  assert.equal(await frame.getByRole('button',{name:'Review in Chrome'}).count(),0);
});

test('a mismatched installed release never becomes Ready even when another account device reports connected',async t=>{
  let installedRelease='0.9.9';
  const f=await fixture(t,call=>({json:call.path==='/api/extension-beta/state'
    ?{status:'Connected',releaseId,browserReady:true,agentReady:true,authorizedTabs:{linkedin:1}}:{}}));
  await f.page.exposeFunction('installedRelease',()=>installedRelease);
  await f.page.evaluate(async()=>{
    window.chrome??={};Object.defineProperty(chrome,'runtime',{configurable:true,value:{sendMessage(id,message,done){
      window.installedRelease().then(releaseId=>done({installed:true,extensionId:id,orbitApplyPanel:true,releaseId,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}}));
    }}});
    const {browserConnection}=await import('/app/browser-connection.js');
    document.getElementById('root').append(browserConnection(window.testContext,{taskId:'d1252400-ab44-4011-a8bf-c4bbad7ca612',product:'outreach',taskStatus:'paused_browser'}));
  });
  await f.page.getByText('Update Orbit to continue',{exact:true}).waitFor();
  assert.equal(await f.page.getByRole('button',{name:'Continue this search'}).isVisible(),false);
  assert.equal(await f.page.locator('.connection-state').getAttribute('data-phase'),'waiting');
  assert.equal(await f.page.getByRole('button',{name:'Connect this Chrome profile'}).isVisible(),false);
  installedRelease=releaseId;
  await f.page.getByRole('button',{name:'Refresh connection'}).click();
  await f.page.getByText('Ready · LinkedIn tab authorized',{exact:true}).waitFor();
  assert.equal(await f.page.getByRole('button',{name:'Continue this search'}).isVisible(),true);
  assert.equal(f.requests.filter(call=>call.method!=='GET').length,0);
});

test('sending requires exact review and reconciles a lost response without issuing a second send',async t=>{
  let outcome={state:'ready'};
  const f=await fixture(t,call=>{
    assert.equal(call.path,'/api/workspace/tasks/'+taskId+'/outreach/'+draftRequestId+'/send');
    if(call.method==='POST'){outcome={state:'uncertain'};return {abort:true};}
    return {json:outcome};
  });
  const draft={taskId,draftRequestId,draftId:'isolated-draft',mailbox:'alex@example.test',recipient:'jordan@example.test',subject:'Reviewed subject',body:'Reviewed message'};
  await f.page.evaluate(async draft=>{
    const {reviewedSend}=await import('/app/mail-actions.js');document.getElementById('root').append(reviewedSend(window.testContext,draft));
  },draft);
  const send=f.page.getByRole('button',{name:'Send this reviewed email'});
  await f.page.getByText('Your saved Gmail draft is ready for this separate sending approval.').waitFor();
  assert.equal(await send.isDisabled(),true);assert.equal(f.requests.filter(call=>call.method==='POST').length,0);
  await f.page.getByLabel('Send this exact recipient, subject and message.').check();
  await send.click();
  await f.page.getByText(/Sending is awaiting Gmail confirmation/).waitFor();
  assert.equal(await send.isDisabled(),true);
  await f.page.getByRole('button',{name:'Check delivery status'}).click();
  outcome={state:'sent',messageId:'isolated-message',contactId};
  await f.page.getByRole('button',{name:'Check delivery status'}).click();
  await f.page.getByText(/Gmail confirmed this email was sent/).waitFor();
  assert.equal(await f.page.getByRole('link',{name:'Open contact and follow-ups'}).getAttribute('href'),'#contact/'+contactId);
  const writes=f.requests.filter(call=>call.method==='POST');assert.equal(writes.length,1);
  assert.deepEqual({...writes[0].body,requestId:undefined},{requestId:undefined,expectedDraftId:draft.draftId,recipient:draft.recipient,subject:draft.subject,body:draft.body,consent:true});
  assert.match(writes[0].body.requestId,/^[\da-f-]{36}$/);
});

test('an email that Gmail refused can be sent again from the same page',async t=>{
  let refused=0;
  const f=await fixture(t,call=>{
    if(call.method!=='POST')return {json:{state:'ready'}};
    return refused++?{json:{state:'sent',messageId:'isolated-message'}}:
      {status:429,json:{error:'gmail_refused',message:'Gmail did not accept this email, so nothing was sent. Your draft is still there. Try again later.'}};
  });
  await f.page.evaluate(async draft=>{
    const {reviewedSend}=await import('/app/mail-actions.js');document.getElementById('root').append(reviewedSend(window.testContext,draft));
  },{taskId,draftRequestId,draftId:'isolated-draft',mailbox:'alex@example.test',recipient:'jordan@example.test',subject:'Reviewed subject',body:'Reviewed message'});
  const send=f.page.getByRole('button',{name:'Send this reviewed email'});
  await f.page.getByLabel('Send this exact recipient, subject and message.').check();
  await send.click();
  await f.page.getByText(/nothing was sent\. Your draft is still there/).waitFor();
  assert.equal(await send.isDisabled(),false);
  await send.click();
  await f.page.getByText(/Gmail confirmed this email was sent/).waitFor();
  assert.equal(f.requests.filter(call=>call.method==='POST').length,2);
});

test('Contacts prepares a draft, saves an edit, schedules only with separate consent, and cancels it',async t=>{
  const followupId='d5252400-ab44-4011-a8bf-c4bbad7ca612';let job;
  const f=await fixture(t,call=>{
    if(call.path==='/api/tracker/gmail/status')return {json:{status:'connected',email:'alex@example.test',send_authorized:true,read_authorized:true}};
    if(call.path==='/api/tracker/contacts/'+contactId+'/followups'){
      if(call.method==='POST')job={id:followupId,kind:'followup',state:'draft',version:1,subject:'Following up',body:'Initial follow-up',mailbox:'alex@example.test',recipient:'jordan@example.test',sendingEnabled:true,canSchedule:true};
      return {json:call.method==='POST'?job:{followups:job?[job]:[]}};
    }
    if(call.path.endsWith('/draft')){assert.equal(call.body.version,1);job={...job,body:call.body.body,version:2};}
    else if(call.path.endsWith('/approve')){assert.equal(call.body.version,2);job={...job,...call.body,state:'scheduled',version:3};}
    else if(call.method==='DELETE')job={...job,state:'cancelled',version:4};
    return {json:job};
  });
  await f.page.evaluate(async contactId=>{
    window.testContext.config.followupSchedulingEnabled=true;
    const {followupPlanner}=await import('/app/followups.js');document.getElementById('root').append(followupPlanner(window.testContext,{id:contactId}));
  },contactId);
  await f.page.getByText('Prepare a follow-up',{exact:true}).click();
  await f.page.getByRole('button',{name:'Prepare follow-up draft'}).click();
  await f.page.getByRole('alert').filter({hasText:/Confirm using this conversation/}).waitFor();
  assert.equal(f.requests.filter(call=>call.method!=='GET').length,0);
  await f.page.getByLabel('Use this Gmail conversation to prepare the draft').check();
  await f.page.getByRole('button',{name:'Prepare follow-up draft'}).click();
  const message=f.page.getByLabel('Follow-up message'),approve=f.page.getByRole('button',{name:'Approve and schedule follow-up'});
  await message.waitFor();assert.equal(await approve.isDisabled(),true);
  await message.fill('A separately reviewed follow-up.');
  await f.page.getByRole('button',{name:'Save follow-up draft'}).click();
  await f.page.getByText('Draft saved. Sending has not been scheduled.').waitFor();
  assert.equal(f.requests.filter(call=>call.path.endsWith('/approve')).length,0);
  await f.page.getByLabel(/Send at ·/).fill('2035-01-15T10:00');
  await f.page.getByLabel('Send this reviewed follow-up at the selected time if no reply has arrived.').check();
  await f.page.getByLabel(/Send at ·/).fill('2035-01-15T10:15');
  assert.equal(await approve.isDisabled(),true);
  await f.page.getByLabel('Send this reviewed follow-up at the selected time if no reply has arrived.').check();
  await approve.click();
  await f.page.getByText(/Follow-up scheduled for/).waitFor();
  const approval=f.requests.find(call=>call.path.endsWith('/approve'));
  assert.equal(approval.body.consent,true);assert.equal(approval.body.body,'A separately reviewed follow-up.');
  assert.match(approval.body.sendAt,/Z$/);assert.equal(f.requests.filter(call=>call.path.endsWith('/approve')).length,1);
  f.page.once('dialog',dialog=>dialog.accept());
  await f.page.getByRole('button',{name:'Cancel follow-up'}).click();
  await f.page.getByText('Follow-up cancelled.').waitFor();
  assert.equal(f.requests.filter(call=>call.method==='DELETE').length,1);
});

test('a saved Chrome application prefills a reviewable Outreach task without treating it as a receipt',async t=>{
  const f=await fixture(t,call=>({json:call.path.includes('/applications/')
    ?{application:{id:applicationId,source:'extension_saved_application',company:'Example Capital',title:'Analyst',status:'applied'}}
    :{tasks:[]}}));
  await f.page.evaluate(async({applicationId,extensionId})=>{
    history.replaceState(null,'','/component-fixture?extensionId='+extensionId+'&applicationId='+applicationId+'#outreach');
    const {consumeApplicationHandoff}=await import('/app/application-handoff.js');
    await consumeApplicationHandoff(window.testContext);
    const {outreachPage}=await import('/app/tasks.js');document.getElementById('root').append(await outreachPage(window.testContext));
  },{applicationId,extensionId});
  assert.match(await f.page.locator('#outreach-goal').inputValue(),/Example Capital/);
  await f.page.getByRole('button',{name:'Review task',exact:true}).click();
  await f.page.getByRole('heading',{name:'Review task',exact:true}).waitFor();
  assert.equal(await f.page.getByLabel('Search terms',{exact:true}).inputValue(),'Example Capital Analyst');
  assert.equal(await f.page.getByRole('button',{name:'Start research',exact:true}).isEnabled(),true);
  assert.equal(f.requests.filter(call=>call.method!=='GET').length,0);
  assert.equal(new URL(f.page.url()).search,'');
  assert.equal(await f.page.getByRole('heading',{name:'Application submitted'}).count(),0);
  await f.page.getByRole('button',{name:'Adjust task',exact:true}).click();
  await f.page.locator('#outreach-goal').fill('Keep my existing research draft');
  await f.page.evaluate(async()=>{
    const {outreachPage}=await import('/app/tasks.js');document.getElementById('root').replaceChildren(await outreachPage(window.testContext));
  });
  assert.equal(await f.page.locator('#outreach-goal').inputValue(),'Keep my existing research draft');
  await f.page.getByRole('button',{name:'Use this job in my search'}).click();
  assert.match(await f.page.locator('#outreach-goal').inputValue(),/Example Capital/);
  assert.equal(f.requests.filter(call=>call.method!=='GET').length,0);
});

test('progressive profile dialog saves only after explicit sharing and resumes after dismissal',async t=>{
  let profile={accountId:'owner',version:1,profile:{firstName:'Alex',lastName:'Lee',email:'alex@example.test'},profileSyncEnabled:true};
  const f=await fixture(t,call=>{
    if(call.path==='/api/workspace/application-profile'){
      if(call.method==='PUT'){
        assert.equal(call.body.expectedVersion,profile.version);
        assert.equal(call.body.consent,true);
        assert.deepEqual(Object.keys(call.body.profile),profileFields);
        profile={accountId:'owner',version:2,profile:call.body.profile,profileSyncEnabled:true};
      }
      return {json:profile};
    }
    if(call.path==='/api/profile/resume')return {json:{resume:null}};
    if(call.path==='/api/extension-beta/state')return {json:{status:'Disconnected'}};
    return {json:{}};
  });
  await f.page.evaluate(async()=>{
    const {profileSetupModal,shouldOfferSetup}=await import('/app/setup-modal.js');
    window.testContext.firstRunEligible=true;
    window.openSetup=()=>{const modal=profileSetupModal(window.testContext);document.getElementById('root').append(modal.dialog);modal.show();};
    window.offerSetup=()=>shouldOfferSetup(window.testContext);
    window.openSetup();
  });
  const d=f.page.locator('dialog[open]');
  await d.getByRole('heading',{name:'Tell us about yourself'}).waitFor();
  await f.page.waitForFunction(()=>document.querySelector('dialog input[name=firstName]')?.value==='Alex');
  assert.equal(await d.locator('input[name=school]').isVisible(),false);
  await d.getByLabel('First name',{exact:true}).fill('Alexandra');
  await d.getByRole('button',{name:'Continue',exact:true}).click();
  await d.getByRole('heading',{name:'Education & location'}).waitFor();
  assert.equal(await d.locator('input[name=firstName]').isVisible(),false);
  assert.equal(f.requests.filter(r=>r.method==='PUT').length,0);
  await d.locator('input[name=school]').fill('Example University');
  await d.getByRole('button',{name:'Save & share with Chrome'}).click();
  await d.getByRole('heading',{name:'Add your résumé'}).waitFor();
  assert.equal(profile.profile.firstName,'Alexandra');
  assert.equal(profile.profile.school,'Example University');
  await d.getByRole('button',{name:'Finish later'}).click();
  assert.equal(await f.page.evaluate(()=>window.offerSetup()),false);
  await f.page.evaluate(()=>window.openSetup());
  await d.getByRole('heading',{name:'Add your résumé'}).waitFor();
  await d.getByRole('button',{name:'Continue',exact:true}).click();
  await d.getByRole('heading',{name:'Connect Chrome',exact:true}).waitFor();
  assert.equal(await d.locator('.application-profile').count(),0);
  await d.getByRole('button',{name:'Done for now'}).click();
  assert.equal(await d.count(),0);
  assert.equal(f.requests.filter(r=>r.method==='PUT').length,1);
});


test('guided Outreach cannot create first research before the compatible extension is connected',async t=>{
  let online=false,installed=false;
  const f=await fixture(t,call=>{
    if(call.path==='/api/extension-beta/state')return {json:{status:online?'Connected':'Stopped',releaseId,browserReady:false}};
    if(call.path==='/api/workspace/profile')return {json:{profile:{name:'Alex',goal:'Research',preferences:''}}};
    if(call.path==='/api/workspace/application-profile')return {json:{accountId:'owner',version:1,profile:{}}};
    if(call.path==='/api/workspace/plan')return {json:{goal:'Find alumni',query:'Example University Technology',qualificationCriteria:[],planSignature:'fixture'}};
    if(call.path==='/api/workspace/tasks')return {json:{task:{id:taskId}}};
    return {json:{}};
  });
  const messages=[];
  await f.page.exposeFunction('onboardingBridge',message=>{
    messages.push(message);
    if(message.type==='orbit-installed-ping')return installed?{installed:true,extensionId,releaseId,orbitApplyPanel:true,capabilities:{unifiedWorkspace:1}}:{};
    if(message.type==='orbit-research-window')return {opened:true};
    return {};
  });
  await f.page.evaluate(async()=>{
    window.chrome??={};
    Object.defineProperty(chrome,'runtime',{configurable:true,value:{sendMessage(id,message,done){window.onboardingBridge(message).then(done);}}});
    const {outreachFirstRun}=await import('/app/outreach-first-run.js');
    document.getElementById('root').append(await outreachFirstRun(window.testContext,{guided:true}));
  });
  assert.equal(await f.page.getByLabel('Your name',{exact:true}).count(),0,'known name is included in review');
  await f.page.getByLabel('Your university').fill('Example University');
  await f.page.getByRole('button',{name:'Continue',exact:true}).click();
  await f.page.getByRole('button',{name:'Technology',exact:true}).click();
  const start=f.page.getByRole('button',{name:'Start research',exact:true});
  await start.waitFor();
  assert.equal(await start.isDisabled(),true);
  await f.page.getByRole('button',{name:'Edit Your name'}).click();
  assert.equal(await f.page.getByLabel('Your name',{exact:true}).inputValue(),'Alex');
  await f.page.getByRole('button',{name:'Continue',exact:true}).click();
  installed=true;online=true;
  await f.page.getByRole('button',{name:'Check again'}).click();
  assert.equal(f.requests.filter(r=>r.path==='/api/workspace/tasks').length,0);
  // The connection was the last thing missing, so the search starts by itself, once.
  await f.page.waitForURL(url=>url.hash==='#task/'+taskId);
  assert.deepEqual(messages.filter(x=>x.type==='orbit-research-window'),[{type:'orbit-research-window',accountId:'owner'}]);
  assert.equal(f.requests.filter(r=>r.path==='/api/workspace/tasks'&&r.method==='POST').length,1);
  assert.equal(f.requests.find(r=>r.path==='/api/workspace/tasks').body.prepareOutreach,undefined);
});

async function openApplySetup(f,{capable=()=>true,version=1,status={answered:[],hasResume:false},result={saved:true,ready:true,missing:[]}}={}){
  const messages=[];
  await f.page.exposeFunction('applySetupBridge',message=>{messages.push(message);
    if(message.type==='orbit-installed-ping')return {installed:true,extensionId,orbitApplyPanel:true,releaseId,capabilities:{unifiedWorkspace:1,...(capable()?{applicationSetup:version}:{})}};
    if(message.type==='orbit-apply-readiness')return {checked:true,ready:false};
    if(message.type==='orbit-application-setup-status')return {checked:true,...status};
    if(message.type==='orbit-application-setup')return result;
    return {};});
  await f.page.evaluate(async()=>{
    window.chrome??={};Object.defineProperty(chrome,'runtime',{configurable:true,value:{sendMessage(id,message,done){window.applySetupBridge(message).then(done);}}});
    const {applyTutorialModal}=await import('/app/setup-modal.js');
    const modal=applyTutorialModal(window.testContext);
    document.getElementById('root').append(modal.dialog);modal.show();
  });
  return {messages,d:f.page.getByRole('dialog')};
}
const applyFixture=(t,profile)=>fixture(t,call=>{
  if(call.path==='/api/workspace/application-profile')return call.method==='PUT'?
    {json:{accountId:'owner',version:2,profileSyncEnabled:true,profile:call.body.profile}}:{json:{accountId:'owner',version:1,profile}};
  if(call.path==='/api/profile/resume')return {json:{resume:{filename:'alex-resume.pdf'}}};
  if(call.path==='/api/profile/resume/content')return {json:{file:'résumé'}};
  if(call.path==='/api/extension-beta/state')return {json:{status:'Connected',releaseId}};
  return {json:{}};
});
async function answer(d,title,values){
  await d.getByRole('heading',{name:title}).waitFor();
  for(const [name,value] of Object.entries(values)){
    const control=d.getByLabel(name,{exact:true});
    if(await control.evaluate(x=>x.tagName)==='SELECT')await control.selectOption({label:value});else await control.fill(value);
  }
  await d.getByRole('button',{name:/^Continue/}).click();
}
async function choose(d,title,option){
  await d.getByRole('heading',{name:title}).waitFor();
  await d.getByRole('group',{name:title}).getByRole('button',{name:option,exact:true}).click();
}
const fullProfile={firstName:'Alex',lastName:'Kim',email:'alex@example.test',phone:'2125550100',school:'NYU',degree:'BS',major:'Economics',
  graduationYear:'2027',city:'New York',country:'United States',linkedin:'https://www.linkedin.com/in/alex'};

test('Apply setup asks everything in one dialog, reviews it once and never opens another page',async t=>{
  const f=await applyFixture(t,{firstName:'Alex',lastName:'Kim',email:'alex@example.test'});
  const {messages,d}=await openApplySetup(f);
  await d.getByRole('heading',{name:'We’ll use your résumé'}).waitFor();
  await d.getByText('alex-resume.pdf').first().waitFor();
  await d.getByRole('button',{name:/^Continue/}).click();
  // Name and email are already known, so the first question is the phone number.
  await answer(d,'What’s your phone number?',{'Phone':'2125550100'});
  await answer(d,'Where do you go to school?',{'School':'New York University'});
  await answer(d,'What are you studying?',{'Degree':'BS','Major':'Economics'});
  await answer(d,'When do you graduate?',{'Graduation month':'May','Graduation year':'2027'});
  await answer(d,'Where are you based?',{'City':'New York','Country':'United States'});
  await choose(d,'Are you authorized to work in the United States?','Yes');
  await choose(d,'Will you now or in the future need visa sponsorship?','No');
  await d.getByRole('heading',{name:'Where would you like to work?'}).waitFor();
  assert.equal(await d.getByLabel('Preferred cities').inputValue(),'New York','Starts from the city just given');
  await answer(d,'Where would you like to work?',{'Preferred cities':'New York\nBoston'});
  await choose(d,'Are you willing to relocate?','Yes');
  await choose(d,'What is your gender?','I prefer not to answer');
  await d.getByRole('heading',{name:'Are you Hispanic or Latino?'}).waitFor();
  await d.getByRole('button',{name:'Skip these questions'}).click();
  await d.getByRole('heading',{name:'Does this look right?'}).waitFor();
  // Neither the LinkedIn address, a start date nor a yes to AI is asked for; Review says what Orbit does by itself.
  await d.getByText('Start dates follow the role',{exact:false}).waitFor();await d.getByText('Qwen, Alibaba Cloud',{exact:false}).waitFor();
  const early=f.requests.filter(r=>r.method==='PUT');
  assert.ok(early.length && early.every(r=>r.body.consent===undefined),'Answers are kept in the account, but nothing is shared before Review');
  assert.ok(early.every(r=>!Object.keys(r.body.profile).some(key=>/authorized|sponsor|gender|relocate/i.test(key))),'Private answers are never sent to the account');
  assert.equal(messages.some(x=>x.type==='orbit-application-setup'),false);
  // Edit one answer and come straight back.
  await d.getByRole('button',{name:'Edit Willing to relocate'}).click();
  await choose(d,'Are you willing to relocate?','No');
  await d.getByRole('heading',{name:'Does this look right?'}).waitFor();
  await d.getByRole('button',{name:/Save and finish/}).click();
  await d.getByRole('heading',{name:'You’re ready to apply'}).waitFor();
  const put=f.requests.filter(r=>r.method==='PUT').at(-1);
  assert.deepEqual(put.body,{expectedVersion:2,consent:true,profile:{firstName:'Alex',lastName:'Kim',email:'alex@example.test',phone:'2125550100',
    city:'New York',school:'New York University',major:'Economics',graduationYear:'2027',degree:'BS',country:'United States'}});
  const setup=messages.filter(x=>x.type==='orbit-application-setup');
  assert.equal(setup.length,1);
  assert.equal(setup[0].expectedAccountId,'owner');assert.equal(setup[0].expectedVersion,2);
  assert.ok(setup[0].resume.data);
  const {availableFrom,...answered}=setup[0].answers;
  assert.match(availableFrom,/^20\d\d-\d\d-\d\d$/);assert.ok(availableFrom>=new Date().toISOString().slice(0,10));
  assert.deepEqual(answered,{workAuthorizedUS:'yes',needsSponsorship:'no',workLocations:'New York\nBoston',willingToRelocate:'no',
    gender:'decline',aiControls:true,aiEssay:true,graduationMonth:'5'});
  assert.equal(messages.some(x=>/profile-sync|open-autofill/.test(x.type)),false,'No extension page opens');
  await d.getByRole('button',{name:/^Choose roles/}).click();
  assert.equal(await f.page.locator('dialog[open]').count(),0);
  assert.equal(f.requests.filter(r=>r.method==='POST').length,0,'Setup never starts an application');
});

test('Setup skips everything the account and Chrome already know',async t=>{
  const f=await applyFixture(t,fullProfile);
  const {messages,d}=await openApplySetup(f,{status:{hasResume:true,answered:['workAuthorizedUS','needsSponsorship','workLocations','willingToRelocate','availableFrom','graduationMonth','aiControls','aiEssay','selfIdentification']}});
  await d.getByRole('heading',{name:'We’ll use your résumé'}).waitFor();
  await d.getByRole('button',{name:/^Continue/}).click();
  await d.getByRole('heading',{name:'Does this look right?'}).waitFor();
  await d.getByText('Saved in Chrome').first().waitFor();
  await d.getByRole('button',{name:/Save and finish/}).click();
  await d.getByRole('heading',{name:'You’re ready to apply'}).waitFor();
  assert.deepEqual(messages.find(x=>x.type==='orbit-application-setup').answers,{aiControls:true,aiEssay:true},'Answers kept in Chrome are not resent');
});

test('The questions most forms ask are answered on one screen and stay in Chrome',async t=>{
  const f=await applyFixture(t,fullProfile);
  const {messages,d}=await openApplySetup(f,{version:2,status:{hasResume:true,hasTranscript:false,answered:['workAuthorizedUS','needsSponsorship','workLocations','willingToRelocate','availableFrom','graduationMonth','aiControls','aiEssay','selfIdentification']}});
  await d.getByRole('heading',{name:'We’ll use your résumé'}).waitFor();
  await d.getByRole('button',{name:/^Continue/}).click();
  await d.getByRole('heading',{name:'Answer these once'}).waitFor();
  assert.equal(await d.locator('[aria-pressed="true"]').count(),0,'Nothing is answered for the person');
  if(process.env.SHOT){await f.page.setViewportSize({width:900,height:1100});await f.page.screenshot({path:process.env.SHOT,fullPage:true});}
  await d.getByRole('group',{name:'US citizen or green card holder?'}).getByRole('button',{name:'Yes'}).click();
  await d.getByRole('group',{name:'Are you bound by a non-compete?'}).getByRole('button',{name:'No'}).click();
  await d.getByLabel('Where do you usually find jobs?').selectOption('linkedin');
  assert.equal(await d.getByLabel('GPA').count(),0,'GPA and the start of college come from the résumé');
  assert.equal(await d.getByRole('checkbox').count(),0,'No switches to tick here');
  await d.getByLabel('Choose a transcript').setInputFiles({name:'transcript.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 transcript')});
  await d.getByRole('button',{name:/^Continue/}).click();
  await d.getByRole('heading',{name:'Does this look right?'}).waitFor();
  await d.getByText('transcript.pdf').waitFor();
  await d.getByText(/Terms and privacy notices are yours to read and tick/).waitFor();
  await d.getByRole('button',{name:/Save and finish/}).click();
  await d.getByRole('heading',{name:'You’re ready to apply'}).waitFor();
  const setup=messages.find(x=>x.type==='orbit-application-setup');
  assert.deepEqual(setup.answers,{usCitizenOrPR:'yes',nonCompete:'no',howHeard:'linkedin',bestGuess:true,agreeToTerms:false,declineVoluntary:true,aiControls:true,aiEssay:true});
  assert.equal(setup.transcript.name,'transcript.pdf');
  assert.ok(f.requests.filter(r=>r.method==='PUT').every(r=>!/transcript|howHeard|voluntary|nonCompete|usCitizen/.test(JSON.stringify(r.body))),'None of it goes to the account');
});

test('Settings turns off what Orbit fills in by itself, and terms are never ticked for the person',async t=>{
  const f=await applyFixture(t,fullProfile),messages=[];
  await f.page.exposeFunction('switchBridge',message=>{messages.push(message);
    if(message.type==='orbit-installed-ping')return {installed:true,extensionId,releaseId,capabilities:{unifiedWorkspace:1,applicationSetup:2}};
    if(message.type==='orbit-application-setup-status')return {checked:true,answered:['agreeToTerms'],hasResume:true,off:['bestGuess']};
    return {saved:true};});
  await f.page.evaluate(async()=>{
    window.chrome??={};Object.defineProperty(chrome,'runtime',{configurable:true,value:{sendMessage(id,message,done){window.switchBridge(message).then(done);}}});
    const {settings}=await import('/app/settings.js');
    document.getElementById('root').replaceChildren(await settings(window.testContext,{page:'apply'}));
  });
  const decline=f.page.getByRole('switch',{name:'Decline voluntary questions'});
  assert.equal(await decline.isChecked(),true);
  assert.equal(await f.page.getByRole('switch',{name:'Fill a best guess'}).isChecked(),false);
  assert.equal(await f.page.getByRole('switch',{name:/terms/i}).count(),0);
  await f.page.getByText('Terms and privacy notices',{exact:true}).waitFor();
  await decline.click();
  await f.page.waitForFunction(()=>!document.querySelector('[aria-label="Decline voluntary questions"]').disabled);
  // An older Orbit that still ticks terms is told to stop, without a click.
  assert.deepEqual(messages.filter(x=>x.type==='orbit-application-setup').map(x=>x.answers),[{agreeToTerms:false},{declineVoluntary:false}]);
  if(process.env.SHOT2){await f.page.setViewportSize({width:760,height:560});
    const html=await (await fetch(f.server.base+'/app/')).text();
    for(const href of [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]))await f.page.addStyleTag({url:new URL(href,f.server.base+'/app/').href});
    await f.page.waitForTimeout(400);await f.page.screenshot({path:process.env.SHOT2,fullPage:true});}
});

test('An older extension is updated inside the dialog, which then continues by itself',async t=>{
  let current=false;
  const f=await applyFixture(t,fullProfile);
  const {messages,d}=await openApplySetup(f,{capable:()=>current});
  await d.getByRole('heading',{name:'We’ll use your résumé'}).waitFor();
  await d.getByRole('button',{name:/^Continue/}).click();
  await d.getByRole('heading',{name:'Update Orbit for Chrome'}).waitFor();
  await d.getByRole('link',{name:/Download Orbit for Chrome/}).waitFor();
  current=true;
  await d.getByRole('heading',{name:'When do you graduate?'}).waitFor({timeout:8000});
  assert.equal(messages.some(x=>x.type==='orbit-application-profile-sync'),false);
});

test('A detail Chrome still needs is named in the dialog',async t=>{
  const f=await applyFixture(t,fullProfile);
  const {d}=await openApplySetup(f,{status:{hasResume:false,answered:['workAuthorizedUS','needsSponsorship','workLocations','willingToRelocate','availableFrom','graduationMonth','aiControls','selfIdentification']},
    result:{saved:true,ready:false,missing:['Preferred work cities']}});
  await d.getByRole('button',{name:/^Continue/}).click();
  await d.getByRole('button',{name:/Save and finish/}).click();
  await d.getByText('Still needed: Preferred work cities.').waitFor();
});

for(const [label,hash] of [['Fill a job application','#auto-apply'],['Find people to email','#details/outreach']]){
  test('goal selection before installation routes to '+label+' without granting access',async t=>{
    const f=await fixture(t);
    await f.page.evaluate(async()=>{
      const {unifiedOnboarding}=await import('/app/unified-onboarding.js');
      const modal=unifiedOnboarding(window.testContext);
      document.getElementById('root').append(modal.dialog);modal.show();
    });
    await f.page.getByRole('heading',{name:'What would you like to do first?'}).waitFor();
    await f.page.getByRole('button',{name:/Fill a job application/}).waitFor();
    await f.page.getByRole('button',{name:/Find people to email/}).waitFor();
    await f.page.getByRole('button',{name:new RegExp(label)}).click();
    await f.page.waitForURL(url=>url.hash===hash);
    assert.deepEqual(f.requests,[]);
    assert.equal(await f.page.locator('dialog[open]').count(),0);
  });
}

test('sharing a new profile fills in the name the account already has, last word last',async t=>{
  for(const name of ['Alex Rivera','Alex J Rivera']){
    let snapshot={accountId:'owner',version:0,profile:{},profileSyncEnabled:false};
    const f=await fixture(t,call=>{
      if(call.method==='PUT'){
        assert.equal(call.body.consent,true);
        assert.equal(call.body.expectedVersion,snapshot.version);
        snapshot={...snapshot,version:snapshot.version+1,profile:call.body.profile,profileSyncEnabled:true};
      }
      return {json:snapshot};
    });
    await f.page.evaluate(async name=>{
      const {applicationProfileEditor}=await import('/app/application-profile.js');
      const ctx=window.testContext;
      ctx.profile.name=name;
      ctx.applicationEmail='alex@example.test';
      document.querySelector('main').append(applicationProfileEditor(ctx));
    },name);
    await f.page.getByRole('button',{name:'Enable sharing with Chrome'}).click();
    await f.page.getByText(/Sharing enabled/).waitFor();
    await f.page.locator('[name=school]').fill('Example University');
    await f.page.getByRole('button',{name:'Save',exact:true}).click();
    await f.page.getByText('Saved.',{exact:true}).waitFor();
    assert.equal(snapshot.version,2);
    for(const {body:{profile}} of f.requests.filter(r=>r.method==='PUT')){
      assert.equal(profile.email,'alex@example.test');
      assert.equal(profile.firstName,name==='Alex Rivera'?'Alex':'Alex J');
      assert.equal(profile.lastName,'Rivera');
      for(const field of Object.keys(profile))assert.ok(profileFields.includes(field));
    }
  }
});

test('built HireVue can register the actual audio processor without a microphone',async t=>{
  const f=await fixture(t);
  const path=await f.page.evaluate(async()=>{
    const bundle=await (await fetch('/app/bundle/workspace.js')).text();
    const url=bundle.match(/addModule\(["'](\/app\/voice-worklet\.js)["']\)/)?.[1];
    if(!url)return null;
    const audio=new AudioContext({sampleRate:16000});
    try{
      await audio.audioWorklet.addModule(url);
      const node=new AudioWorkletNode(audio,'orbit-voice-capture');
      node.disconnect();
      return url;
    }finally{await audio.close();}
  });
  assert.equal(path,'/app/voice-worklet.js');
});

test('contact pagination keeps its original search and offers a recoverable read failure',async t=>{
  let page=0;
  const f=await fixture(t,call=>{
    if(!call.path.endsWith('/contacts'))return {json:call.path.endsWith('/summary')?{contacts:3}:{}};
    page++;
    if(page===3)return {status:503,json:{message:'Try later.'}};
    return {json:{contacts:[{id:'c'+page,name:'Contact '+page}],nextCursor:page===2?'more':null}};
  });
  const queries=[];
  f.page.on('request',req=>{const url=new URL(req.url());if(url.pathname==='/api/tracker/contacts')queries.push(Object.fromEntries(url.searchParams));});
  await f.page.evaluate(async()=>{
    const {network}=await import('/app/network.js');
    document.querySelector('main').append(await network(window.testContext));
  });
  const search=f.page.getByRole('searchbox');
  await search.fill('Original');
  await search.press('Enter');
  // The rest is read on its own; when that fails, what is there stays.
  await f.page.getByRole('button',{name:'Retry search'}).click();
  await f.page.getByText('Contact 4').waitFor();
  assert.equal(await f.page.getByText('Contact 2').count(),1);
  assert.deepEqual(queries.slice(2),Array(2).fill({limit:'100',q:'Original',view:'engaged',cursor:'more'}));
});

test('a saved note survives a read failure without another write',async t=>{
  let reads=0,writes=0;
  const f=await fixture(t,call=>{
    if(call.method==='POST'){writes++;return {json:{saved:true}};}
    if(++reads===2)return {status:503};
    return {json:{contact:{id:contactId,name:'QA'},events:[],notes:writes?[{body:'My note'}]:[],tasks:[]}};
  });
  await f.page.evaluate(async id=>{
    const {contactView}=await import('/app/contact-page.js');
    document.querySelector('main').append(await contactView(window.testContext,id));
  },contactId);
  await f.page.getByText('Notes and corrections').click();
  const note=f.page.getByLabel('Private note',{exact:true});
  await note.fill('My note');
  await f.page.getByRole('button',{name:'Save note'}).click();
  const refresh=f.page.getByRole('button',{name:'Refresh contact'});
  await refresh.waitFor();
  assert.equal(await note.inputValue(),'');
  await refresh.click();
  await f.page.getByText('My note',{exact:true}).waitFor();
  assert.equal(writes,1);
});

test('desktop first research requires the tab grant and starts once without creating another window',async t=>{
  let online=false,installed=false,ready=false;
  const f=await fixture(t,call=>{
    if(call.path==='/api/extension-beta/state')return {json:{status:online?'Connected':'Stopped',releaseId,browserReady:true,goalBrowserReady:ready,authorizedTabs:{browser:ready?1:0,linkedin:1}}};
    if(call.path==='/api/workspace/profile')return {json:{profile:{name:'Alex',goal:'Research',preferences:''}}};
    if(call.path==='/api/workspace/application-profile')return {json:{accountId:'owner',version:1,profile:{}}};
    if(call.path==='/api/workspace/plan')return {json:{goal:'Find alumni',query:'NYU Investment Banking',qualificationCriteria:[],planSignature:'fixture'}};
    if(call.path==='/api/workspace/tasks')return {json:{task:{id:taskId}}};
    return {json:{}};
  });
  const messages=[];
  await f.page.exposeFunction('onboardingBridge',message=>{
    messages.push(message);
    if(message.type==='orbit-installed-ping')return installed?{installed:true,extensionId,releaseId,outreachTabVersion:1,orbitApplyPanel:true,capabilities:{unifiedWorkspace:1}}:{};
    if(message.type==='orbit-research-window')return {opened:true};
    return {};
  });
  await f.page.evaluate(async()=>{
    window.testContext.config.desktopFirstResearch=true;window.chrome??={};
    Object.defineProperty(chrome,'runtime',{configurable:true,value:{sendMessage(id,message,done){window.onboardingBridge(message).then(done);}}});
    const {outreachFirstRun}=await import('/app/outreach-first-run.js');
    document.getElementById('root').append(await outreachFirstRun(window.testContext,{guided:true}));
  });
  assert.equal(await f.page.getByLabel('Your name',{exact:true}).count(),0,'known name is included in review');
  await f.page.getByLabel('Your university').fill('NYU');
  await f.page.getByRole('button',{name:'Continue',exact:true}).click();
  await f.page.getByRole('button',{name:'Investment Banking',exact:true}).click();
  const start=f.page.getByRole('button',{name:'Start research',exact:true});
  await start.waitFor();
  assert.equal(await start.isDisabled(),true);
  await f.page.getByRole('button',{name:'Edit Your name'}).click();
  assert.equal(await f.page.getByLabel('Your name',{exact:true}).inputValue(),'Alex');
  await f.page.getByRole('button',{name:'Continue',exact:true}).click();
  installed=true;online=true;
  await f.page.getByRole('button',{name:'Check again'}).click();
  assert.equal(f.requests.filter(r=>r.path==='/api/workspace/tasks').length,0);
  await f.page.getByText('Authorize your LinkedIn tab',{exact:true}).waitFor();
  assert.equal(await start.isDisabled(),true);
  ready=true;
  await f.page.getByRole('button',{name:'Check again'}).click();
  await f.page.waitForURL(url=>url.hash==='#task/'+taskId);
  assert.deepEqual(messages.filter(x=>x.type==='orbit-research-window'),[]);
  assert.equal(f.requests.filter(r=>r.path==='/api/workspace/tasks'&&r.method==='POST').length,1);
  assert.equal(f.requests.find(r=>r.path==='/api/workspace/tasks').body.prepareOutreach,undefined);
});
