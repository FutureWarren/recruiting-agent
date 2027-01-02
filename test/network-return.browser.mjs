import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const token='fixture.'+Buffer.from(JSON.stringify({sub:'network-fixture'})).toString('base64url')+'.test';
const taskId='69e7006e-616d-4754-aa39-646f8977afa9',contactId='99caa55e-38e8-4a41-a580-7ab97a2a184c';

test('Chrome setup returns to the originating task and reads its latest progress',async()=>{
  const server=await serve(),browser=await chromium.launch();
  try {
    for(const viewport of [{width:1160,height:800},{width:390,height:844}]) {
      const context=await browser.newContext({viewport}),page=await context.newPage();
      const device=viewport.width<500?'mobile':'desktop';
      const goal='Find product designers working in climate technology';
      const task={id:taskId,goal,status:'paused_browser',stage:'authorization',people:[]};
      const otherId='52afbc5c-f305-4527-a020-732db20bfd6c';
      const writes=[],errors=[];
      let browserReady=false,taskReads=0;
      page.on('pageerror',error=>errors.push(error.message));
      await context.addInitScript(value=>{
        sessionStorage.setItem('orbit.web.session.v1',value);
        window.chrome??={};
        Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{sendMessage(id,msg,callback){
          if(msg.type!=='orbit-installed-ping')throw Error('Navigation must not claim a grant');
          callback({installed:true,extensionId:id,orbitApplyPanel:true});
        }}});
      },token);
      await context.route('**/*',route=>{
        const req=route.request(),url=new URL(req.url()),path=url.pathname;
        if(url.origin!==server.base)return route.abort();
        if(!path.startsWith('/api/'))return route.continue();
        if(req.method()!=='GET')writes.push(path);
        const json=value=>route.fulfill({json:value});
        if(path==='/api/workspace/config')return json({enabled:true,extensionId:'a'.repeat(32)});
        if(path==='/api/auth/config')return json({accountsEnabled:true});
        if(path==='/api/me')return json({account:{email:'member@example.test'}});
        if(path==='/api/workspace/profile')return json({profile:{name:'Fixture member',savedGoals:[]}});
        if(path==='/api/workspace/tasks')return json({tasks:[{...task,id:otherId,goal:'Research analyst roles'},task]});
        if(path==='/api/workspace/tasks/'+taskId){taskReads++;return json({task});}
        if(path==='/api/workspace/tasks/'+taskId+'/resume' && req.method()==='POST'){
          task.status='running';task.stage='searching';return json({task});
        }
        if(path==='/api/extension-beta/state')return json({status:'Connected',browserReady,agentReady:true,authorizedTabs:{linkedin:browserReady?1:0}});
        return route.fulfill({status:404,json:{error:'Not found'}});
      });
      await page.goto(server.base+'/app/#history');
      await page.getByRole('link',{name:new RegExp(goal)}).click();
      await page.getByRole('heading',{name:'Waiting for Chrome',exact:true}).waitFor();
      const open=page.getByRole('link',{name:'Review your browser connection'});
      if(device==='desktop'){await open.focus();await page.keyboard.press('Enter');}else await open.click();
      const title=page.getByRole('heading',{name:'Chrome setup for your task'});
      await title.waitFor();
      assert.equal(new URL(page.url()).hash,'#settings/'+taskId+'/chrome');
      await page.getByText(goal,{exact:true}).waitFor();
      await page.getByText('A Chrome extension is connected to this Orbit account.',{exact:true}).waitFor();
      const back=page.getByRole('link',{name:'Return to this task'});
      assert.equal(await back.getAttribute('href'),'#task/'+taskId);
      assert.equal(await page.getByRole('heading',{name:'Gmail',exact:true}).count(),0);
      await page.reload();await title.waitFor();
      browserReady=true;
      if(device==='desktop'){task.status='running';task.stage='searching';}
      await page.getByRole('button',{name:'Refresh connection'}).click();
      await page.getByText('Ready · LinkedIn tab authorized',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      const capture=async name=>{
        if(!process.env.ORBIT_SCREENSHOT_DIR)return;
        await mkdir(process.env.ORBIT_SCREENSHOT_DIR,{recursive:true});
        await page.screenshot({path:join(process.env.ORBIT_SCREENSHOT_DIR,name+'-'+device+'.png')});
      };
      await capture('chrome-setup-ready');
      const before=taskReads;
      if(device==='desktop'){await back.focus();await page.keyboard.press('Enter');}else await back.click();
      await page.getByRole('heading',{name:device==='desktop'?'Searching':'Waiting for Chrome',exact:true}).waitFor();
      assert.equal(new URL(page.url()).hash,'#task/'+taskId);
      assert.ok(taskReads>before);
      assert.deepEqual(writes,[]);
      if(device==='mobile') {
        await page.getByRole('button',{name:'Resume',exact:true}).click();
        await page.getByRole('heading',{name:'Searching',exact:true}).waitFor();
      } else assert.equal(await page.getByRole('button',{name:'Resume',exact:true}).count(),0);
      await capture('chrome-return-task');
      await page.goto(server.base+'/app/#settings/'+otherId+'/chrome');
      await page.getByRole('heading',{name:'Task unavailable'}).waitFor();
      assert.equal(await page.getByRole('link',{name:'Return to this task'}).count(),0);
      await page.getByRole('link',{name:'Open task history'}).click();
      await page.getByRole('heading',{name:'Task history',exact:true}).waitFor();
      assert.deepEqual(writes,device==='mobile'?['/api/workspace/tasks/'+taskId+'/resume']:[]);assert.deepEqual(errors,[]);
      await context.close();
    }
  }finally{await browser.close();await server.close();}
});

test('workspace Gmail return and contact actions stay in context on desktop and mobile',async()=>{
  const server=await serve(),browser=await chromium.launch();
  const context=await browser.newContext({viewport:{width:1150,height:850}}),page=await context.newPage();
  const errors=[],writes=[],clicks=[];
  page.on('pageerror',e=>errors.push(e.message));
  // The Gmail check fails on purpose until the mailbox is connected.
  page.on('console',m=>{if(m.type()==='error' && !m.location().url.endsWith('/gmail-agent/capability'))errors.push(m.text());});
  page.setDefaultTimeout(6000);
  const contact={id:contactId,name:'Jordan Example',title:'Research Manager',company:'Sample Studio',email_tracking:true,
    progress:{stage:'Send unconfirmed',sent:false,drafted:true},task_origins:[
      {id:'first',name:'Earlier research',createdAt:'2026-09-07'},{id:'second',name:'Research leads',createdAt:'2026-09-08'}]};
  const tasks=[],notes=[];let showContacts=false, connected=false,startIntent,decision='cancelled',browserStatus='Stopped',browserReady=false,stateReads=0;
  const shots=process.env.ORBIT_SCREENSHOT_DIR;
  const capture=async name=>{if(shots){await mkdir(shots,{recursive:true});await page.screenshot({path:join(shots,name+'.png'),fullPage:name==='network-contact-mobile'});}};
  await context.addInitScript(value=>sessionStorage.setItem('orbit.web.session.v1',value),token);
  try {
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname,respond=(json,status=200)=>route.fulfill({status,json});
      if(url.origin==='https://accounts.google.com'){
        const hash=startIntent.view==='settings'?'settings':'task/'+startIntent.taskId;
        return route.fulfill({contentType:'text/html',body:`<a href="${server.base}/app/?gmail=${decision}#${hash}">Complete fixture consent</a>`});
      }
      if(!path.startsWith('/api/'))return route.continue();
      if(req.method()!=='GET')writes.push([path,req.method()]);
      if(path==='/api/workspace/config')return respond({enabled:true,extensionId:'a'.repeat(32)});
      if(path==='/api/auth/config')return respond({accountsEnabled:true});
      if(path==='/api/me')return respond({account:{email:'member@example.test'}});
      if(path==='/api/workspace/outreach-preparation/pending')return respond({id:null});
      if(path==='/api/workspace/profile')return respond({profile:{name:'Preview member',savedGoals:[]}});
      if(path==='/api/profile/resume')return respond({resume:{filename:'Recruiting resume.pdf'}});
      if(path==='/api/extension-beta/state'){stateReads++;return respond({status:browserStatus,browserReady,authorizedTabs:{linkedin:browserReady?1:0}});}
      if(path==='/api/extension-beta/offers'){browserStatus='Reconnecting';return respond({code:'fixture-pairing-code'});}
      if(path==='/api/workspace/migration')return respond({enabled:false,imports:[]});
      if(path==='/api/tracker/workspace-session')return respond({ok:true});
      if(path==='/api/tracker/gmail/start'){
        const {returnIntent,...access}=req.postDataJSON();
        startIntent=returnIntent;
        assert.deepEqual(access,{expectedEmail:'member@example.test',consent:true,allowRead:true,allowCompose:true,allowScheduledSend:false},'One button asks for everything Orbit uses');
        return respond({url:'https://accounts.google.com/o/oauth2/v2/auth'});
      }
      if(path==='/api/tracker/gmail/status')return respond(connected?{status:'connected',email:'member@example.test',compose_authorized:true,read_authorized:true}:{status:'not_connected'});
      if(path==='/api/workspace/tasks')return respond({tasks:[]});
      if(path==='/api/workspace/tasks/'+taskId)return respond({task:{id:taskId,goal:'Find research managers',status:'completed',stage:'results',people:[{name:'Jordan Example',profileUrl:'https://www.linkedin.com/in/example',title:'Research Manager',company:'Sample Studio'}]}});
      if(path==='/api/tracker/gmail-agent/capability')return connected?respond({available:true,email:'member@example.test'}):respond({error:'Gmail could not be checked.'},503);
      if(path.endsWith('/outreach'))return respond({drafts:[]});
      if(path==='/api/tracker/contacts')return respond({contacts:showContacts&&['','Jordan'].includes(url.searchParams.get('q')||'')?[contact]:[]});
      if(path==='/api/tracker/summary')return respond({contacts:showContacts?1:0,viewCounts:{all:showContacts?1:0,engaged:showContacts?1:0,replied:0,drafts:0,unconfirmed:showContacts?1:0}});
      if(path==='/api/tracker/analytics')return respond(analytics);
      if(path==='/api/tracker/catch-up')return respond({items:[],nextCursor:null});
      if(path==='/api/tracker/contacts/'+contactId)return respond({contact,events:[{kind:'drafted',source:'orbit',occurred_at:'2026-09-08'}],notes,tasks,progress:contact.progress});
      if(path.endsWith('/notes')){const {body}=req.postDataJSON();notes.push({body,visibility:'private',created_at:'2026-09-09'});return respond({ok:true});}
      if(path.endsWith('/tasks')&&req.method()==='POST'){const {title,requestId:id}=req.postDataJSON();tasks.push({id,title,status:'open',version:1});return respond({id});}
      if(path.startsWith('/api/tracker/tasks/')&&req.method()==='PATCH'){tasks[0].status='done';return respond({ok:true});}
      if(path.endsWith('/followups'))return respond({followups:[]});
      if(path.endsWith('/conversation'))return respond({messages:[{direction:'incoming',body:'Happy to meet next week.',at:'2026-09-09'}]});
      throw Error('Unexpected route '+path);
    });
    const click=async(role,name)=>{clicks.push(name);await page.getByRole(role,{name,exact:true}).click();};
    await page.goto(server.base+'/app/#task/'+taskId);
    await page.getByText('Prepare outreach',{exact:true}).click();
    await page.getByLabel('Message',{exact:true}).fill('Draft in progress');
    await click('button','Review Gmail connection');
    await click('button','Connect Gmail');await page.getByRole('link',{name:'Complete fixture consent'}).waitFor();assert.deepEqual(startIntent,{view:'task',taskId});
    await click('link','Complete fixture consent');
    await page.getByRole('heading',{name:'Gmail connection cancelled'}).waitFor();
    assert.equal(new URL(page.url()).hash,'#task/'+taskId);
    assert.equal(await page.getByLabel('Message',{exact:true}).inputValue(),'Draft in progress');
    await click('link','Open Gmail settings');
    if (!await page.locator('.account-menu').evaluate(node=>node.open)) await page.locator('.account-menu summary').click();await click('link','Settings');
    await page.getByRole('link',{name:/^Connected services/}).click();await page.waitForURL('**/#settings/connections');decision='connected';
    assert.equal(await page.locator('#mailbox input[type=checkbox]').count(),0,'Nothing to tick');
    await click('button','Connect Gmail');await page.getByRole('link',{name:'Complete fixture consent'}).waitFor();assert.deepEqual(startIntent,{view:'settings'});connected=true;
    await click('link','Complete fixture consent');await page.getByRole('heading',{name:'Gmail connected'}).waitFor();
    assert.equal(new URL(page.url()).hash,'#settings/connections');
    await page.getByText('Connected · member@example.test',{exact:true}).waitFor();
    await capture('gmail-return-settings');
    await page.evaluate(()=>{
      window.chrome??={};
      Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{sendMessage(id,msg,callback){
        callback(msg.type==='orbit-installed-ping'?{installed:true,extensionId:id}:{connected:true});
      }}});
    });
    await click('link','Manage');await page.waitForURL('**/#settings/chrome');
    await click('button','Refresh connection');
    await click('button','Connect extension');await page.getByText('Reconnecting to Orbit for Chrome…',{exact:true}).waitFor();
    browserStatus='Connected';
    await page.getByText('A Chrome extension is connected to this Orbit account.',{exact:true}).waitFor();
    await page.clock.install();
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
    const hiddenAt=stateReads;await page.clock.runFor(13000);assert.equal(stateReads,hiddenAt);
    browserReady=true;
    await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
    await page.getByText('Ready · LinkedIn tab authorized',{exact:true}).waitFor();
    await page.getByText(/It may be in another Chrome profile/).waitFor();
    assert.equal(writes.filter(([path])=>path.endsWith('/offers')).length,1);
    await page.evaluate(()=>{location.hash='history';});await page.getByRole('heading',{name:'Task history',exact:true}).waitFor();
    const leftAt=stateReads;await page.clock.runFor(13000);assert.equal(stateReads,leftAt);

    await click('link','Tracker');await page.getByRole('heading',{name:'Your people will be listed here'}).waitFor();
    await capture('network-empty');await click('link','Start an outreach task');assert.equal(new URL(page.url()).hash,'#outreach');
    await page.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
    await click('link','Tracker');await click('link','Review existing tasks');
    await page.getByRole('heading',{name:'Task history',exact:true}).waitFor();
    showContacts=true;await click('link','Tracker');await page.getByRole('searchbox',{name:'Search your network'}).fill('unmatched');
    await page.getByRole('heading',{name:'No people match this view.'}).waitFor();await click('button','Clear filters');
    await page.getByRole('table',{name:'People sheet'}).getByRole('cell',{name:'Check Gmail',exact:true}).waitFor();
    await page.getByText('Research leads',{exact:true}).waitFor();
    await capture('network-people');
    await page.getByText('Jordan Example',{exact:true}).click();
    await page.getByText('Orbit wrote the draft',{exact:true}).waitFor();await page.getByText('Notes and corrections').click();
    await page.getByLabel('Remind me to').fill('Prepare questions for Jordan');await click('button','Add reminder');await page.getByRole('button',{name:'Mark done'}).waitFor();
    await page.getByLabel('Private note').fill('Discuss the research team.');await click('button','Save note');
    await page.getByText('Discuss the research team.',{exact:true}).waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>window.scrollTo(0,0));await capture('network-contact-mobile');
    await click('button','Mark done');await page.getByText('Done',{exact:true}).waitFor();
    await click('button','View follow-up history');await page.getByText('No follow-ups recorded.').waitFor();
    await click('button','Read tracked conversation');await page.getByText('Happy to meet next week.').waitFor();
    await click('link','← Tracker');await page.getByRole('searchbox').waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.getByLabel(/^Account /).click();
    await click('link','Profile');
    await page.getByRole('heading',{name:'Personal details'}).waitFor();
    await page.evaluate(()=>{location.hash='profile/resume';});
    await page.getByText('On file · Recruiting resume.pdf',{exact:true}).waitFor();
    await capture('profile-mobile');
    await page.setViewportSize({width:1280,height:860});await capture('profile-desktop');
    assert.equal(new URL(page.url()).pathname,'/app/');assert.ok(clicks.length>=18);
    assert.deepEqual(errors,[]);assert.ok(!writes.some(([path])=>path.endsWith('/send')));
  }finally{await browser.close();await server.close();}
});

test('a plan without Gmail drafts still connects the mailbox with the same one click',async t=>{
  const server=await serve(),browser=await chromium.launch();
  t.after(async()=>{await browser.close();await server.close();});
  const page=await browser.newPage(),asked=[];
  page.setDefaultTimeout(6000);
  await page.addInitScript(value=>sessionStorage.setItem('orbit.web.session.v1',value),token);
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),reply=(json,status=200)=>route.fulfill({status,json});
    if(url.origin==='https://accounts.google.com')return route.fulfill({contentType:'text/html',body:'<p>Google consent</p>'});
    if(!url.pathname.startsWith('/api/'))return route.continue();
    if(url.pathname==='/api/workspace/config')return reply({enabled:true,gmailSendEnabled:true});
    if(url.pathname==='/api/auth/config')return reply({accountsEnabled:true});
    if(url.pathname==='/api/me')return reply({account:{email:'member@example.test',onboardingCompleted:true}});
    if(url.pathname==='/api/workspace/profile')return reply({profile:{name:'Preview member',goal:'',preferences:'',savedGoals:[]}});
    if(url.pathname==='/api/tracker/gmail/status')return reply({status:'not_connected'});
    if(url.pathname==='/api/tracker/gmail/start'){
      asked.push(req.postDataJSON());
      return asked.at(-1).allowCompose?reply({error:'my_network_requires_paid'},402):reply({url:'https://accounts.google.com/o/oauth2/v2/auth'});
    }
    return reply({});
  });
  await page.goto(server.base+'/app/#settings/gmail');
  await page.getByRole('button',{name:'Connect Gmail',exact:true}).click();
  await page.getByText('Google consent').waitFor();
  assert.deepEqual(asked.map(body=>[body.allowRead,body.allowCompose,body.allowScheduledSend]),[[true,true,true],[true,false,true]]);
});

test('the packaged extension is offered only to its matching workspace and device status guides setup',async()=>{
  const server=await serve(),browser=await chromium.launch();
  const context=await browser.newContext({viewport:{width:375,height:820}}),page=await context.newPage();
  const workspaceOrigin='https://app.orbit-reaches.com',id='iklepcigjgjccemdfajanmnkpogbnmma';
  let extensionId=id,connection={status:'Stopped'},mailbox={status:'not_connected'};
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    // Serve the named origins exclusively from this local fixture. No preview or provider traffic.
    await context.route('**/*',async route=>{
      const {pathname}=new URL(route.request().url());
      if(pathname==='/settings-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html>
        <meta name="viewport" content="width=device-width,initial-scale=1"><script src="/app/native-appearance.js"></script>
        <link rel="stylesheet" href="/app/native-ui.css"><link rel="stylesheet" href="/app/workspace.css">
        <link rel="stylesheet" href="/app/connections.css"><main></main><script type="module">
        import {settings} from '/app/settings.js';
        document.querySelector('main').append(await settings({config:{extensionId:${JSON.stringify(extensionId)}},
          account:{email:'member@example.test'},profile:{},owner:'member',signOut(){},signal:new AbortController().signal},
          {page:new URLSearchParams(location.search).get('page')}));
        </script>`});
      if(pathname==='/api/extension-beta/state')return route.fulfill({json:connection});
      if(pathname==='/api/tracker/gmail/status')return route.fulfill({json:mailbox});
      if(pathname.startsWith('/app/') || pathname.startsWith('/apply/profile/')){
        const resource=await fetch(server.base+pathname);
        return route.fulfill({status:resource.status,contentType:resource.headers.get('content-type'),body:Buffer.from(await resource.arrayBuffer())});
      }
      return route.abort();
    });
    const show=page_=>page.goto(workspaceOrigin+'/settings-fixture?page='+page_);
    await show('connections');
    const guide=page.getByText('Install in this Chrome profile',{exact:true});
    const download=page.getByRole('link',{name:'Download Orbit for Chrome'});
    await download.waitFor();
    assert.equal(await download.getAttribute('href'),'/app/assets/orbit-apply-preview.zip');
    assert.equal(await page.locator('.extension-guide ol li').count(),3);
    await page.getByText('Not connected',{exact:true}).last().waitFor();
    await page.getByRole('button',{name:'Connect Gmail',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await show('appearance');
    const scheme=()=>page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme);
    await page.emulateMedia({colorScheme:'dark'});
    assert.equal(await page.getByRole('radio',{name:'Light'}).isChecked(),true);
    assert.equal(await scheme(),'light');
    await page.getByText('Dark',{exact:true}).click();
    await page.reload();
    assert.equal(await page.getByRole('radio',{name:'Dark'}).isChecked(),true);
    await page.emulateMedia({colorScheme:'light'});
    assert.equal(await scheme(),'dark');
    await page.getByRole('radio',{name:'Dark'}).focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.getByRole('radio',{name:'System'}).isChecked(),true);
    assert.equal(await scheme(),'light');
    await page.emulateMedia({colorScheme:'dark'});
    assert.equal(await scheme(),'dark');
    if(process.env.ORBIT_SCREENSHOT_DIR){
      await mkdir(process.env.ORBIT_SCREENSHOT_DIR,{recursive:true});
      await page.screenshot({path:join(process.env.ORBIT_SCREENSHOT_DIR,'appearance-system-dark.png'),fullPage:true});
    }
    await page.getByText('Light',{exact:true}).click();
    await show('connections');await download.waitFor();
    if(process.env.ORBIT_SCREENSHOT_DIR){
      await mkdir(process.env.ORBIT_SCREENSHOT_DIR,{recursive:true});
      await page.screenshot({path:join(process.env.ORBIT_SCREENSHOT_DIR,'extension-install-mobile.png'),fullPage:true});
      await page.setViewportSize({width:1130,height:800});
      await page.screenshot({path:join(process.env.ORBIT_SCREENSHOT_DIR,'extension-install-desktop.png'),fullPage:true});
    }

    connection={status:'Connected',browserReady:true,agentReady:true,authorizedTabs:{linkedin:1}};
    mailbox={status:'connected',email:'different@example.test',read_authorized:true,compose_authorized:false};
    await page.reload();
    await page.getByText('Check this Chrome profile',{exact:true}).waitFor();
    assert.equal(await page.getByText('Ready · LinkedIn tab authorized').count(),0);
    assert.equal(await guide.isVisible(),true);
    assert.equal(await download.isVisible(),true,'An account-level connection does not install the extension in this browser');
    await page.getByText('Connected · different@example.test',{exact:true}).waitFor();
    // Drafts are written on Gmail's own page, so a mailbox without that permission is complete.
    assert.equal(await page.getByLabel('Mailbox to connect').isVisible(),false);
    assert.equal(await page.getByRole('button',{name:/^(Connect|Reconnect) Gmail$/}).count(),0);
    assert.equal(await page.locator('input[type=checkbox]').count(),0);
    await page.getByRole('button',{name:'Check for replies'}).waitFor();
    await show('chrome');
    await page.getByText(/Extension not detected in this browser/).waitFor();
    await show('connections');

    extensionId='a'.repeat(32);
    await page.reload();await page.getByRole('heading',{name:'Chrome extension'}).waitFor();
    assert.equal(await guide.count(),0);
    extensionId=id;
    await page.goto('https://another-workspace.example.test/settings-fixture?page=connections');
    await page.getByRole('heading',{name:'Chrome extension'}).waitFor();
    assert.equal(await guide.count(),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await server.close();}
});

test('Apply checks local installation separately from the account and preserves its return destination',async()=>{
  const server=await serve(),browser=await chromium.launch(),context=await browser.newContext(),page=await context.newPage();
  const extensionId='a'.repeat(32),messages=[],posts=[];
  const posting='https://jobs.lever.co/northline/573c9326-a09a-41d3-8d37-a6723a971aa8';
  let status='Connected';
  try {
    await page.addInitScript(value=>{
      sessionStorage.setItem('orbit.web.session.v1',value);
      window.chrome??={};
      window.fixtureExtensionMatches=false;
      Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{sendMessage(id,msg,callback){
        window.recordChromeMessage(msg.type);
        if(msg.type==='orbit-installed-ping')return callback({installed:true,extensionId:window.fixtureExtensionMatches?id:'b'.repeat(32)});
        if(msg.type==='orbit-connect')return callback({error:'Disconnect this browser before pairing it again.'});
        throw Error('Unexpected extension action');
      }}});
    },token);
    await page.exposeFunction('recordChromeMessage',type=>messages.push(type));
    await page.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      if(url.origin!==server.base)return route.abort();
      if(!path.startsWith('/api/'))return route.continue();
      if(req.method()!=='GET')posts.push(path);
      const json=value=>route.fulfill({json:value});
      if(path==='/api/workspace/config')return json({enabled:true,extensionId});
      if(path==='/api/auth/config')return json({accountsEnabled:true});
      if(path==='/api/me')return json({account:{email:'member@example.test'}});
      if(path==='/api/workspace/profile')return json({profile:{name:'Avery',savedGoals:[]}});
      if(path==='/api/workspace/tasks')return json({tasks:[]});
      if(path==='/api/workspace/tasks/'+taskId)return json({task:{id:taskId,kind:'web_application',goal:'Application at Northline',job:{url:posting}}});
      if(path==='/api/extension-beta/state')return json({status,browserReady:true,authorizedTabs:{linkedin:1}});
      if(path==='/api/extension-beta/stop'){
        status='Stopped';
        // The server hides a pending revocation from /state, even if the
        // relay has not yet confirmed it. Keep explicit retry available.
        if(posts.length===1)return route.fulfill({status:502,json:{error:'Retry to confirm disconnection.'}});
        return json({status});
      }
      if(path==='/api/extension-beta/offers')return json({code:'fixture-code'});
      return route.fulfill({status:404,json:{error:'Fixture route missing'}});
    });
    await page.goto(server.base+'/app/#settings/auto-apply/chrome');
    await page.getByRole('dialog').getByRole('heading',{name:'Connect Chrome'}).waitFor();
    await page.getByText('Check this Chrome profile',{exact:true}).waitFor();
    await page.getByText('Connection details',{exact:true}).click();
    await page.getByText(/Extension not detected in this browser/).waitFor();
    assert.equal(await page.getByRole('link',{name:/LinkedIn|employer form/}).count(),0);
    assert.equal(await page.getByRole('link',{name:'Back to Apply'}).getAttribute('href'),'#auto-apply');
    assert.equal(await page.getByText('Ready · LinkedIn tab authorized').count(),0);
    await page.goto(server.base+'/app/#settings/auto-apply/chrome/setup');
    assert.equal(await page.getByRole('link',{name:'Return to setup'}).getAttribute('href'),'#setup/auto-apply');
    await page.goto(server.base+'/app/#settings/outreach/chrome');
    assert.equal(await page.getByRole('link',{name:'Back to Outreach'}).getAttribute('href'),'#outreach');
    await page.goto(server.base+'/app/#settings/'+taskId+'/chrome');
    await page.getByText('Check this Chrome profile',{exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Open employer form'}).count(),0);
    assert.deepEqual(posts,[],'A different local extension must not receive an offer');
    await page.evaluate(()=>{window.fixtureExtensionMatches=true});
    await page.getByRole('button',{name:'Refresh connection'}).click();
    assert.equal(await page.getByRole('link',{name:'Open employer form'}).getAttribute('href'),posting+'/apply');
    assert.equal(await page.getByRole('link',{name:'Return to this task'}).getAttribute('href'),'#task/'+taskId);
    const earlierPage=await context.newPage();
    const earlierUrl=server.base+'/app/#task/3e21568b-f9e2-4b18-9005-3b6cec778127';
    await earlierPage.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<title>Earlier Orbit task</title>'}));
    await earlierPage.goto(earlierUrl);
    await context.route(posting+'/apply',route=>route.fulfill({contentType:'text/html',body:'<title>Employer form</title>'}));
    await page.bringToFront();
    const newPage=context.waitForEvent('page');
    await page.getByRole('link',{name:'Open employer form'}).click();
    const employer=await newPage;
    await employer.waitForURL(posting+'/apply');
    await page.waitForURL(server.base+'/app/#task/'+taskId);
    await earlierPage.bringToFront();
    assert.equal(earlierPage.url(),earlierUrl);
    await page.bringToFront();
    await page.getByRole('button',{name:'Check authorized form'}).waitFor();
    await employer.close();await earlierPage.close();
    await page.goto(server.base+'/app/#settings/'+taskId+'/chrome');
    assert.deepEqual(posts,[]);
    await page.evaluate(()=>{window.fixtureExtensionMatches=false});
    await page.getByRole('button',{name:'Refresh connection'}).click();
    await page.getByText('Check this Chrome profile',{exact:true}).waitFor();
    await page.getByText('Connection options',{exact:true}).click();
    const disconnect=page.getByRole('button',{name:'Disconnect Chrome from this account'});
    await disconnect.click();
    const warning=page.getByRole('group',{name:'Disconnect all Chrome profiles?'});
    await warning.getByText(/every device.*pauses queued or running browser tasks/).waitFor();
    await warning.getByRole('button',{name:'Cancel'}).click();
    assert.equal(await warning.isVisible(),false);
    assert.deepEqual(posts,[],'Opening and cancelling a warning must not revoke access');
    await disconnect.click();
    await warning.getByRole('button',{name:'Disconnect all profiles'}).click();
    await page.getByText('Disconnection not confirmed',{exact:true}).waitFor();
    assert.deepEqual(posts,['/api/extension-beta/stop'],'A failed revoke must never auto-retry');
    await warning.getByRole('button',{name:'Disconnect all profiles'}).click();
    await page.getByText('Orbit not detected',{exact:true}).waitFor();
    assert.equal(messages.includes('orbit-local-stop'),false);
    assert.equal(await page.getByRole('button',{name:'Connect extension'}).count(),0);
    assert.deepEqual(posts,['/api/extension-beta/stop','/api/extension-beta/stop'],'An unverified local extension must never receive an offer');
    await page.evaluate(()=>{window.fixtureExtensionMatches=true});
    await page.getByRole('button',{name:'Refresh connection'}).click();
    await page.getByText('The earlier Orbit Browser Connection is installed. Upgrade to Orbit for Chrome for the side panel.').waitFor();
    await page.getByRole('button',{name:'Connect extension'}).click();
    await page.getByText(/To switch accounts/).first().waitFor();
    assert.deepEqual(posts,['/api/extension-beta/stop','/api/extension-beta/stop','/api/extension-beta/offers']);
    assert.equal(messages.filter(type=>type==='orbit-connect').length,1);
    assert.equal(messages.includes('orbit-local-stop'),false);
  }finally{await browser.close();await server.close();}
});

// Browser fault tests. Every service, including billing and Gmail, is intercepted.
const analytics={range:'30d',timezone:'UTC',totals:{contacts:40,researched:36,contacted:8,peopleReached:9,replied:2,drafts:12,replyRate:.25,replyRateContacts:8,replyRateReplies:2,completedGoals:0},
  activity:[1,2,3,4,5,6,7].map(day=>({date:'2026-09-0'+day,researched:day*2,contacted:day,peopleReached:day,replied:day>5?1:0})),
  channels:[{id:'email',label:'Email',contacted:8,replied:2,sentMessages:9,invitationsSent:0}],
  coverage:{drafts:'recorded',replyTracking:'active',activityBucket:'day',notes:['Gmail is checked while connected.']},definitions:{}};

async function organizePage(t,dispatch){
  const server=await serve(),browser=await chromium.launch();
  t.after(async()=>{await browser.close();await server.close();});
  const page=await browser.newPage({viewport:{width:320,height:800}});
  page.setDefaultTimeout(5500);
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==server.base)return route.abort();
    if(url.pathname==='/fixture')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/app/bundle/styles.css"><div id="workspace"><main></main></div>'});
    if(url.pathname.startsWith('/api/'))return dispatch(route,url,request);
    return route.continue();
  });
  await page.goto(server.base+'/fixture');
  await page.evaluate(()=>{
    window.ctx={owner:'qa',account:{email:'person@example.test'},config:{releaseId:'test',followupSchedulingEnabled:true},signal:new AbortController().signal};
  });
  return page;
}

test('contact filters persist, a dated reminder keeps the follow-up edit, and a lost scheduling response is read back once',async t=>{
  const contact={id:contactId,name:'Jordan Example',progress:{reply:true}};
  const tasks=[],views=[],writes=[];
  let job={id:taskId,state:'draft',subject:'Checking in',body:'Draft',mailbox:'person@example.test',recipient:'test@example.test',sendingEnabled:true,canSchedule:true,version:1};
  const page=await organizePage(t,async(route,url,request)=>{
    const path=url.pathname,json=data=>route.fulfill({json:data});
    if(request.method()!=='GET')writes.push(path);
    if(path.endsWith('/contacts')){
      views.push(url.searchParams.get('view'));
      return json({contacts:[contact,contact]});
    }
    if(path.endsWith('/summary'))return json({contacts:1,viewCounts:{all:1,engaged:1,replied:1,drafts:0}});
    if(path.endsWith('/analytics'))return json(analytics);
    if(path.endsWith('/catch-up'))return json({items:[],nextCursor:null});
    if(path.endsWith('/'+contactId))return json({contact,tasks,events:[],notes:[]});
    if(path.endsWith('/followups'))return json({followups:[job]});
    if(path.endsWith('/gmail/status'))return json({status:'connected',email:job.mailbox,send_authorized:true,read_authorized:true});
    if(path.endsWith('/tasks')){
      const {requestId,title,dueAt}=request.postDataJSON();
      tasks.push({id:requestId,title,due_at:dueAt,status:'open',version:1});return json(tasks[0]);
    }
    if(path.endsWith('/approve')){
      job={...job,...request.postDataJSON(),state:'scheduled'};
      return route.abort();
    }
    return route.abort();
  });
  const mount=async detail=>page.evaluate(async({detail,contactId})=>{
    const {network}=await import('/app/network.js'),{contactView}=await import('/app/contact-page.js');
    document.querySelector('main').replaceChildren(await (detail?contactView(window.ctx,contactId):network(window.ctx)));
  },{detail,contactId});
  await mount(false);
  await page.getByText('Jordan Example').waitFor();
  await page.getByRole('button',{name:'Replied 1'}).click();
  await page.getByRole('button',{name:/Clear filters/}).waitFor();
  await page.getByText('Jordan Example').waitFor();
  assert.equal(await page.locator('.network-contact').count(),1);
  await mount(true);await page.getByText('Notes and corrections').click();
  await page.getByRole('button',{name:'View follow-up history'}).click();
  await page.getByRole('button',{name:'Review follow-up'}).click();
  const message=page.getByLabel('Follow-up message');
  await message.fill('Review this exact message');
  await page.getByLabel('When (optional)').fill('2028-04-04');
  const step=page.getByLabel('Remind me to');
  await step.fill('Prepare a question');
  await step.press('Enter');
  await page.getByRole('button',{name:'Mark done'}).waitFor();
  assert.equal(tasks.length,1);
  assert.ok(Number.isFinite(Date.parse(tasks[0].due_at)));
  assert.equal(await message.inputValue(),'Review this exact message');
  const future=await page.evaluate(()=>{const d=new Date(Date.now()+86400000);return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);});
  await page.getByLabel(/Send at ·/).fill(future);
  await page.getByLabel(/Send this reviewed follow-up/).check();
  await page.getByRole('button',{name:'Approve and schedule follow-up'}).click();
  await page.getByText(/Follow-up scheduled for/).waitFor();
  assert.equal(await message.count(),0);
  assert.deepEqual(writes,['/api/tracker/contacts/'+contactId+'/tasks','/api/tracker/followups/'+taskId+'/approve']);
  await mount(false);
  await page.getByText('Jordan Example').waitFor();
  assert.equal(await page.getByRole('button',{name:'Replied 1'}).getAttribute('aria-pressed'),'true');
  assert.deepEqual(views,['engaged','replied','replied']);
});

test('The Tracker shows its results from the start, they can be hidden, and the sheet keeps its filters and pages',async t=>{
  const people=Array.from({length:3},(_,i)=>({id:contactId.slice(0,-1)+i,name:['Zoe Park','Adam Lee','Mina Cho'][i],title:'Analyst',company:['Beta','Acme','Acme'][i],
    task_origins:[{id:'task-a',name:'Find bankers',createdAt:'2026-09-08'}],progress:{sent:true,lastInteraction:'2026-09-0'+(3-i)}}));
  const asked=[],ranges=[];let analyticsFails=true,exported=null;
  const page=await organizePage(t,async(route,url,request)=>{
    const path=url.pathname,q=Object.fromEntries(url.searchParams),json=data=>route.fulfill({json:data});
    assert.equal(request.method(),'GET');
    if(path.endsWith('/contacts')){
      asked.push(q);
      if(q.archived)return json({contacts:[{...people[0],name:'Old Friend',archived_at:'2026-01-01'}],nextCursor:null,taskOrigins:[]});
      return json({contacts:q.cursor?people.slice(2):people.slice(0,2),nextCursor:q.cursor?null:people[1].id,taskOrigins:[{id:'task-a',name:'Find bankers',createdAt:'2026-09-08'}]});
    }
    if(path.endsWith('/summary'))return json({contacts:829,viewCounts:{all:829,engaged:3,contacted:3,replied:0,drafts:386,following_up:0,unconfirmed:2}});
    if(path.endsWith('/analytics')){ranges.push(q.range);if(analyticsFails){analyticsFails=false;return route.fulfill({status:500,json:{}});}return json(analytics);}
    if(path.endsWith('/catch-up'))return json(q.cursor?{items:[{contactId:people[1].id,name:'Adam Lee',company:'Acme',title:'Analyst',stage:'reply',reason:'Replied to you'}],nextCursor:null}
      :{items:[{contactId:people[0].id,name:'Zoe Park',company:'Beta',title:'Analyst',stage:'due',reason:'No reply for 7 days'}],nextCursor:people[0].id});
    if(path.endsWith('/catch-up/activity'))return json({items:[{contactId:people[2].id,name:'Mina Cho',company:'Acme',state:'scheduled',sendAt:'2026-10-01T10:00:00Z'}]});
    if(path.endsWith('/export.xlsx')){exported=request.headers().authorization||'';return route.fulfill({status:200,body:'xlsx',contentType:'application/octet-stream'});}
    return route.abort();
  });
  await page.setViewportSize({width:1100,height:900});
  await page.evaluate(async()=>{const {network}=await import('/app/network.js');document.querySelector('main').append(await network(window.ctx));});
  await page.getByRole('link',{name:'Zoe Park'}).waitFor();
  // Open from the start; nothing to click first.
  await page.getByText('Results are temporarily unavailable').waitFor();
  await page.getByRole('button',{name:'Try again'}).click();
  await page.locator('.insight-metric').first().getByText('36').waitFor();
  await page.getByRole('button',{name:'7 days'}).click();
  await page.getByText('View data table').click();
  assert.equal(await page.locator('.insight-data-table tbody tr').count(),7);
  assert.deepEqual(ranges,['30d','30d','7d']);
  assert.deepEqual(await page.locator('.network-filters button').allInnerTexts(),['Conversations 3','Drafts 386','Reached out 3','Replied 0','Check Gmail 2']);
  await page.getByText('1 conversation ready. Choose people, then review their emails.').waitFor();
  await page.getByRole('button',{name:'1 reply to read'}).waitFor();
  if(process.env.ORBIT_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.ORBIT_SCREENSHOT_DIR,'contacts.png'),fullPage:true});
  await page.getByRole('button',{name:/Open follow-ups/}).click();
  const panel=page.getByRole('dialog');
  await panel.getByText('Ready for a follow-up · 1').waitFor();
  assert.equal(await panel.getByRole('link',{name:/Zoe Park/}).getAttribute('href'),'#contact/'+people[0].id);
  if(process.env.ORBIT_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.ORBIT_SCREENSHOT_DIR,'contacts-panel.png')});
  await panel.getByRole('button',{name:'Close'}).click();
  await page.getByRole('button',{name:'Sent & scheduled'}).click();
  await panel.getByText(/Scheduled ·/).waitFor();await page.keyboard.press('Escape');
  await panel.waitFor({state:'detached'});
  // The rest of the sheet follows without a click.
  await page.getByRole('link',{name:'Mina Cho'}).waitFor();
  assert.equal(await page.locator('.network-contact').count(),3);
  await page.getByLabel('Sort contacts').selectOption('name');
  assert.deepEqual(await page.locator('.network-contact').allInnerTexts(),['Adam Lee','Mina Cho','Zoe Park']);
  await page.getByLabel('Filter by task').selectOption('task-a');
  await page.waitForFunction(()=>document.querySelectorAll('.network-contact').length===3);
  assert.equal(asked.at(-1).taskId,'task-a');
  await page.getByRole('button',{name:/All found 829/}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.network-contact').length===3);
  assert.equal(asked.at(-1).view,undefined);
  await page.getByRole('button',{name:'Archived contacts'}).click();
  await page.getByText('Old Friend').waitFor();
  assert.equal(asked.at(-1).archived,'true');
  await page.getByRole('button',{name:/Back to active people/}).click();
  await page.getByText('Zoe Park').waitFor();
  const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Export',exact:true}).click()]);
  assert.equal(file.suggestedFilename(),'Orbit Contacts.xlsx');assert.notEqual(exported,null);
  await page.setViewportSize({width:320,height:800});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(process.env.ORBIT_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.ORBIT_SCREENSHOT_DIR,'contacts-mobile.png'),fullPage:true});
});

test('billing shows stale reads, keeps plan selection across balance updates, and switches to portal only on account evidence',async t=>{
  const writes=[];
  const page=await organizePage(t,(route,url,request)=>{
    writes.push(url.pathname);
    return route.fulfill({json:{url:'https://unexpected.example.test/'}});
  });
  await page.evaluate(async()=>{
    const {billing}=await import('/app/account.js');
    const ctx=window.ctx;
    ctx.auth={billingEnabled:true,stripeCheckoutEnabled:true,plans:[{id:'basic',priceUsd:10,credits:50},{id:'pro',priceUsd:20,credits:120}]};
    ctx.account.credits={remaining:14,included:20,reserved:3,used:3};
    ctx.stale=true;ctx.balanceUnavailable=()=>ctx.stale;
    ctx.refreshAccount=async()=>{ctx.stale=false;ctx.account.credits.remaining=0;window.dispatchEvent(new Event('orbit:balance-updated'));};
    document.querySelector('main').append(await billing(ctx));
  });
  await page.getByText('Balance unavailable',{exact:true}).waitFor();
  await page.getByLabel('Choose a plan').selectOption('pro');
  await page.getByRole('button',{name:'Refresh balance'}).click();
  await page.getByText(/No credits available/).waitFor();
  assert.equal(await page.getByLabel('Choose a plan').inputValue(),'pro');
  await page.evaluate(()=>{
    Object.assign(window.ctx.account,{hasBilling:true,billingProvider:'stripe'});
    window.dispatchEvent(new Event('orbit:balance-updated'));
  });
  assert.equal(await page.getByRole('button',{name:'Continue to Stripe'}).count(),0);
  await page.getByRole('button',{name:'Manage subscription'}).click();
  await page.getByText(/unexpected provider address/).waitFor();
  assert.deepEqual(writes,['/api/billing/portal']);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
});

test('profile pages in several tabs change only their own field, ask before overwriting and never restore deleted details',async t=>{
  const server=await serve(),browser=await chromium.launch();
  t.after(async()=>{await browser.close();await server.close();});
  const context=await browser.newContext();
  context.setDefaultTimeout(6000);
  await context.addInitScript(value=>sessionStorage.setItem('orbit.web.session.v1',value),token);
  let profile={name:'Jamie Example',goal:'Initial goal',preferences:'Initial preferences',savedGoals:[]};
  let details={accountId:'network-fixture',version:1,profile:{firstName:'Jamie',lastName:'Example'}};
  const writes=[];
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==server.base)return route.abort();
    if(!path.startsWith('/api/'))return route.continue();
    const reply=json=>route.fulfill({json});
    const read=req.method()==='GET',body=read?null:req.postDataJSON();
    if(path==='/api/workspace/config')return reply({enabled:true,releaseId:'0.10.1'});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/me')return reply({account:{email:'test@example.test',onboardingCompleted:true}});
    if(path==='/api/workspace/profile'){
      if(!read){
        writes.push(body);
        if(['goal','preferences','name'].some(key=>body.expectedProfile[key]!==profile[key]))
          return route.fulfill({status:409,json:{error:'Profile changed'}});
        profile={...profile,goal:body.goal,preferences:body.preferences,name:body.name};
      }
      return reply({profile,firstRunEligible:false});
    }
    if(path==='/api/workspace/application-profile'){
      if(!read){
        assert.equal(body.expectedVersion,details.version);
        details={...details,version:details.version+1,profile:body.profile || {}};
        profile.name=[details.profile.firstName,details.profile.lastName].filter(Boolean).join(' ');
      }
      return reply(details);
    }
    if(path==='/api/workspace/tasks')return reply({tasks:[]});
    return reply({});
  });
  const open=async(section,label)=>{
    const page=await context.newPage();
    await page.goto(server.base+'/app/#profile'+section);
    await page.getByLabel(label,{exact:true}).waitFor();
    return page;
  };
  const save=page=>page.locator('.profile-save button').click();
  const goal=page=>page.getByLabel('Roles or teams you want',{exact:true});
  const style=page=>page.getByLabel('Your instructions',{exact:true});
  const [a,b,c,school,d]=await Promise.all([open('/goals','Roles or teams you want'),open('/writing','Your instructions'),
    open('/goals','Roles or teams you want'),open('','School'),open('/writing','Your instructions')]);
  await school.waitForFunction(()=>!document.querySelector('[name=school]').disabled);
  await school.getByLabel('School',{exact:true}).fill('A new school');
  await style(b).fill('Keep it short');
  await goal(c).fill('Third tab goal');
  await goal(a).fill('First tab goal');
  await save(a);await a.waitForURL('**/#settings');
  await save(b);await b.waitForURL('**/#settings');
  await save(school);await school.waitForURL('**/#settings');
  assert.equal(details.profile.school,'A new school');
  assert.equal(profile.goal,'First tab goal');
  assert.equal(profile.preferences,'Keep it short');
  assert.equal(writes[1].expectedProfile.goal,'First tab goal');
  await save(c);
  await c.getByText('Interests & goals changed in another session.').waitFor();
  await save(c);
  assert.equal(await goal(c).inputValue(),'Third tab goal');
  assert.equal(writes.length,2,'retry alone never authorizes overwrite');
  await c.getByRole('button',{name:'Keep my Interests & goals'}).click();
  await save(c);await c.waitForURL('**/#settings');
  assert.equal(profile.goal,'Third tab goal');
  assert.equal(profile.preferences,'Keep it short');
  // The other choice takes the saved text and writes nothing by itself.
  await style(d).fill('My local style');
  await save(d);
  await d.getByText('Writing style changed in another session.').waitFor();
  await d.getByRole('button',{name:'Use saved Writing style'}).click();
  assert.equal(await style(d).inputValue(),'Keep it short');
  assert.equal(writes.length,3);
  // Deleting the details in one tab: another tab cannot bring the name back.
  const e=await open('','School');
  e.once('dialog',dialog=>dialog.accept());
  await e.getByRole('button',{name:'Delete from account'}).click();
  await e.getByText(/Deleted from your account/).waitFor();
  assert.equal(profile.name,'');
  await style(d).fill('A last change');
  await save(d);
  await d.getByText(/Add your name in/).waitFor();
  assert.equal(writes.length,3);
});
