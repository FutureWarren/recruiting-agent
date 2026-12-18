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
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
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
        startIntent=req.postDataJSON().returnIntent;
        return respond({url:'https://accounts.google.com/o/oauth2/v2/auth'});
      }
      if(path==='/api/tracker/gmail/status')return respond(connected?{status:'connected',email:'member@example.test',compose_authorized:true}:{status:'not_connected'});
      if(path==='/api/workspace/tasks')return respond({tasks:[]});
      if(path==='/api/workspace/tasks/'+taskId)return respond({task:{id:taskId,goal:'Find research managers',status:'completed',stage:'results',people:[{name:'Jordan Example',profileUrl:'https://www.linkedin.com/in/example',title:'Research Manager',company:'Sample Studio'}]}});
      if(path==='/api/tracker/gmail-agent/capability')return respond({available:connected,email:connected?'member@example.test':null});
      if(path.endsWith('/outreach'))return respond({drafts:[]});
      if(path==='/api/tracker/contacts')return respond({contacts:showContacts&&['','Jordan'].includes(url.searchParams.get('q'))?[contact]:[]});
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
    await click('button','Connect Gmail for this task');
    await click('button','Connect Gmail');await page.getByRole('link',{name:'Complete fixture consent'}).waitFor();assert.deepEqual(startIntent,{view:'task',taskId});
    await click('link','Complete fixture consent');
    await page.getByRole('heading',{name:'Gmail connection cancelled'}).waitFor();
    assert.equal(new URL(page.url()).hash,'#task/'+taskId);
    assert.equal(await page.getByLabel('Message',{exact:true}).inputValue(),'Draft in progress');
    await click('link','Open Gmail settings');
    if (!await page.locator('.account-menu').evaluate(node=>node.open)) await page.locator('.account-menu summary').click();await click('link','Settings');decision='connected';
    await click('button','Connect Gmail');await page.getByRole('link',{name:'Complete fixture consent'}).waitFor();assert.deepEqual(startIntent,{view:'settings'});connected=true;
    await click('link','Complete fixture consent');await page.getByRole('heading',{name:'Gmail connected'}).waitFor();
    await capture('gmail-return-settings');
    await page.evaluate(()=>{
      window.chrome??={};
      Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{sendMessage(id,msg,callback){
        callback(msg.type==='orbit-installed-ping'?{installed:true,extensionId:id}:{connected:true});
      }}});
    });
    await click('button','Refresh connection');
    await click('button','Connect extension');await page.getByText('Reconnecting to Orbit Apply…',{exact:true}).waitFor();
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
    await click('link','Open task history');await page.getByRole('heading',{name:'Task history',exact:true}).waitFor();
    const leftAt=stateReads;await page.clock.runFor(13000);assert.equal(stateReads,leftAt);

    await click('link','Contacts');await page.getByRole('heading',{name:'Save your first contact'}).waitFor();
    await capture('network-empty');await click('link','Start a networking task');assert.equal(new URL(page.url()).hash,'#outreach');
    await page.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
    await click('link','Contacts');await click('link','Review existing tasks');
    await page.getByRole('heading',{name:'Task history',exact:true}).waitFor();
    showContacts=true;await click('link','Contacts');await page.getByRole('searchbox',{name:'Search your network'}).fill('unmatched');await click('button','Search');
    await click('button','Clear search');
    await page.getByText('Check Gmail',{exact:true}).waitFor();
    await page.getByText('Research leads',{exact:true}).waitFor();
    await capture('network-people');
    await page.getByText('Jordan Example',{exact:true}).click();
    await page.getByText('Outreach prepared',{exact:true}).waitFor();
    await page.getByText(/Orbit recorded/).waitFor();
    await page.getByLabel('New next step').fill('Prepare questions for Jordan');await click('button','Add next step');await page.getByRole('button',{name:'Mark done'}).waitFor();
    await page.getByLabel('Private note').fill('Discuss the research team.');await click('button','Save note');
    await page.getByText('Discuss the research team.',{exact:true}).waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>window.scrollTo(0,0));await capture('network-contact-mobile');
    await click('button','Mark done');await page.getByText('Done',{exact:true}).waitFor();
    await click('button','View follow-up history');await page.getByText('No follow-ups recorded.').waitFor();
    await click('button','Read tracked conversation');await page.getByText('Happy to meet next week.').waitFor();
    await click('link','← My Network');await page.getByRole('searchbox').waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.getByLabel('Account',{exact:true}).click();
    await click('link','Profile');
    await page.locator('.profile-hero h1').waitFor();
    await page.getByText('On file · Recruiting resume.pdf',{exact:true}).waitFor();
    await capture('profile-mobile');
    await page.setViewportSize({width:1280,height:860});await capture('profile-desktop');
    assert.equal(new URL(page.url()).pathname,'/app/');assert.ok(clicks.length>=18);
    assert.deepEqual(errors,[]);assert.ok(!writes.some(([path])=>path.endsWith('/send')));
  }finally{await browser.close();await server.close();}
});

test('the packaged extension is offered only to its matching preview and device status guides setup',async()=>{
  const server=await serve(),browser=await chromium.launch();
  const context=await browser.newContext({viewport:{width:375,height:820}}),page=await context.newPage();
  const preview='https://web-first-preview-staging.up.railway.app',id='iklepcigjgjccemdfajanmnkpogbnmma';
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
        import {settings} from '/app/account.js';
        document.querySelector('main').append(await settings({config:{extensionId:${JSON.stringify(extensionId)}},
          account:{email:'member@example.test'},signOut(){},signal:new AbortController().signal}));
        </script>`});
      if(pathname==='/api/extension-beta/state')return route.fulfill({json:connection});
      if(pathname==='/api/tracker/gmail/status')return route.fulfill({json:mailbox});
      if(pathname.startsWith('/app/') || pathname.startsWith('/apply/profile/')){
        const resource=await fetch(server.base+pathname);
        return route.fulfill({status:resource.status,contentType:resource.headers.get('content-type'),body:Buffer.from(await resource.arrayBuffer())});
      }
      return route.abort();
    });
    await page.goto(preview+'/settings-fixture');
    const guide=page.getByText('Install in this Chrome profile',{exact:true});
    const download=page.getByRole('link',{name:'Download Orbit for Chrome'});
    await download.waitFor();
    assert.equal(await download.getAttribute('href'),'/app/assets/orbit-apply-preview.zip');
    assert.equal(await page.locator('.extension-guide ol li').count(),3);
    await page.getByText('Gmail is not connected.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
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
    await page.evaluate(()=>scrollTo(0,0));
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
    await page.getByText(/Extension not detected in this browser/).waitFor();
    await page.getByText('Connected · different@example.test',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Mailbox to connect').inputValue(),'different@example.test');
    assert.equal(await page.getByLabel('Read conversation history for replies').isChecked(),true);
    assert.equal(await page.getByLabel('Create drafts I approve').isChecked(),false);
    await page.getByRole('button',{name:'Check for replies'}).waitFor();

    extensionId='a'.repeat(32);
    await page.reload();await page.getByRole('heading',{name:'Chrome extension'}).waitFor();
    assert.equal(await guide.count(),0);
    extensionId=id;
    await page.goto('https://another-workspace.example.test/settings-fixture');
    await page.getByRole('heading',{name:'Chrome extension'}).waitFor();
    assert.equal(await guide.count(),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await server.close();}
});

test('Auto Apply checks local installation separately from the account and preserves its return destination',async()=>{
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
    assert.equal(await page.getByRole('link',{name:'Back to Auto Apply'}).getAttribute('href'),'#auto-apply');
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
    await page.getByText('The earlier Orbit Browser Connection is installed. Upgrade to Orbit Apply for the side panel.').waitFor();
    await page.getByRole('button',{name:'Connect extension'}).click();
    await page.getByText(/To switch accounts/).first().waitFor();
    assert.deepEqual(posts,['/api/extension-beta/stop','/api/extension-beta/stop','/api/extension-beta/offers']);
    assert.equal(messages.filter(type=>type==='orbit-connect').length,1);
    assert.equal(messages.includes('orbit-local-stop'),false);
  }finally{await browser.close();await server.close();}
});
