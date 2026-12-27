// Connect Chrome for the Chrome Web Store edition, with API and extension fixtures.
import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const { serve }=await import('./static-server.mjs');
const test=(name,run)=>nodeTest(name,{timeout:30000},run);
const storeExtensionId='eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const code='c'.repeat(43);

async function fixture(t,{dispatch,extension}){
  const server=await serve();let browser;
  t.after(async()=>{await browser?.close();await server.close();});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const page=await (await browser.newContext()).newPage();
  page.setDefaultTimeout(6000);
  const requests=[],messages=[];
  await page.route('**/component-fixture*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><p id="notice" role="alert"></p><main id="root"></main></body></html>'}));
  await page.route('**/api/**',async route=>{
    const req=route.request(),call={path:new URL(req.url()).pathname,method:req.method(),body:req.postDataJSON()};requests.push(call);
    const response=await dispatch(call);
    return route.fulfill({status:response?.status || 200,json:response?.json ?? {}});
  });
  await page.exposeFunction('extensionBridge',async(id,message)=>{messages.push({id,message});return extension(message);});
  await page.goto(server.base+'/component-fixture');
  await page.evaluate(storeExtensionId=>{
    sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'owner'}))+'.test');
    window.chrome??={};
    Object.defineProperty(chrome,'runtime',{configurable:true,value:{lastError:undefined,sendMessage(id,message,done){
      window.extensionBridge(id,message).then(reply=>{if(reply===null)chrome.runtime.lastError={message:'missing'};done(reply ?? undefined);chrome.runtime.lastError=undefined;});
    }}});
    window.testContext={owner:'owner',account:{email:'alex@example.test'},profile:{name:'Alex'},signal:new AbortController().signal,
      config:{enabled:true,storeExtensionId}};
  },storeExtensionId);
  const mount=()=>page.evaluate(async()=>{
    const {chromeView}=await import('/app/chrome-account.js');
    document.getElementById('root').append(await chromeView(window.testContext));
  });
  return {page,requests,messages,mount};
}

test('Connect Chrome turns sharing on first, then hands Chrome only a one-use code',async t=>{
  let profile={accountId:'owner',version:4,profile:{firstName:'Alex'},profileSyncEnabled:false};
  const f=await fixture(t,{
    dispatch:call=>{
      if(call.path==='/api/extension-beta/offers'){assert.deepEqual(call.body,{extensionId:storeExtensionId});return {status:201,json:{code,expiresAt:Date.now()+90000}};}
      if(call.method==='PUT' && profile.version===4){assert.deepEqual(call.body,{profile:{firstName:'Alex'},expectedVersion:4,consent:true});profile={...profile,version:5,profileSyncEnabled:true};}
      else if(call.method==='PUT'){assert.equal(call.body.expectedVersion,5);profile={...profile,version:6,profile:call.body.profile};}
      return {json:profile};
    },
    extension:message=>message.type==='orbit-installed-ping'?{installed:true,edition:'store',signedIn:false}:message.type==='orbit-connect'?{connected:true}:{ok:true}
  });
  await f.mount();
  await f.page.getByRole('heading',{name:'Connect Chrome'}).waitFor();
  await f.page.getByRole('button',{name:'Connect Chrome'}).click();
  await f.page.getByText('Orbit is signed in on this Chrome profile.').waitFor();
  const order=f.requests.map(call=>call.method+' '+call.path);
  assert.ok(order.indexOf('PUT /api/workspace/application-profile')<order.indexOf('POST /api/extension-beta/offers'),'sharing before the code');
  assert.deepEqual(f.messages.map(entry=>entry.message),[{type:'orbit-installed-ping'},{type:'orbit-connect',code}]);
  assert.ok(f.messages.every(entry=>entry.id===storeExtensionId));
  assert.ok(!JSON.stringify(f.messages).includes('fixture.'),'the Orbit session never reaches Chrome');
  // Saving on the website tells Chrome to sync now.
  const first=f.page.getByLabel('First name',{exact:true});
  await first.waitFor();await f.page.waitForFunction(()=>document.querySelector('input[name=firstName]').value==='Alex');
  await first.fill('Alexis');
  await f.page.getByRole('button',{name:'Save',exact:true}).click();
  await f.page.getByText(/^Saved\.$/).waitFor();
  assert.deepEqual(f.messages.at(-1).message,{type:'orbit-profile-changed'});
  assert.equal(await f.page.getByRole('button',{name:'Review in Chrome'}).isHidden(),true,'no review step for the store edition');
});

test('The store extension is offered once its page is public; before that only a Chrome that already has it uses it',async t=>{
  const downloaded='cccccccccccccccccccccccccccccccc', store=storeExtensionId;
  const f=await fixture(t,{dispatch:()=>({json:{}}),extension:()=>null});
  for(const [storeListed,installed,expected] of [
    [false,[],downloaded],[false,[store],store],[false,[downloaded],downloaded],[false,[downloaded,store],downloaded],
    [true,[],store],[true,[store],store],[true,[downloaded],downloaded],[true,[downloaded,store],store]]){
    const chosen=await f.page.evaluate(async([downloaded,installed,storeListed])=>{
      window.extensionBridge=async(id,message)=>installed.includes(id) && message.type==='orbit-installed-ping'?{installed:true,extensionId:id}:null;
      const {chooseBrowserExtension}=await import('/app/chrome-account.js');
      return (await chooseBrowserExtension({...window.testContext.config,extensionId:downloaded,storeListed})).extensionId;
    },[downloaded,installed,storeListed]);
    assert.equal(chosen,expected,(storeListed?'public: ':'in review: ')+(installed.join(',') || 'none installed'));
  }
});

test('Someone with the downloaded copy is told how to move to the store version, once that is public',async t=>{
  const downloaded='cccccccccccccccccccccccccccccccc';
  const f=await fixture(t,{dispatch:call=>({json:call.path==='/api/extension-beta/state'?{status:'Connected',releaseId:'0.10.1',agentReady:true,authorizedTabs:{linkedin:0}}:{}}),
    extension:message=>message.type==='orbit-installed-ping'?{installed:true,extensionId:downloaded,releaseId:'0.10.1',orbitApplyPanel:true,outreachWindow:1,outreachTabVersion:1,
      capabilities:{unifiedWorkspace:1,nativeProfileSync:1}}:{checked:true,ready:true}});
  const link=f.page.getByRole('link',{name:'Add it to Chrome'});
  for(const storeListed of [false,true]){
    await f.page.evaluate(async([downloaded,storeListed])=>{
      const {browserConnection}=await import('/app/browser-connection.js');
      document.getElementById('root').replaceChildren(browserConnection({...window.testContext,config:{...window.testContext.config,releaseId:'0.10.1',extensionId:downloaded,storeListed}}));
    },[downloaded,storeListed]);
    await f.page.getByText('Installed in this profile · Orbit 0.10.1.').waitFor();
    assert.equal(await link.isVisible().catch(()=>false),storeListed);
  }
  assert.equal(await link.getAttribute('href'),'https://chromewebstore.google.com/detail/'+storeExtensionId);
});

test('Without the extension, Connect Chrome offers Add to Chrome; already signed in skips the button',async t=>{
  const missing=await fixture(t,{dispatch:()=>({json:{}}),extension:()=>null});
  await missing.mount();
  await missing.page.getByRole('link',{name:'Add to Chrome'}).waitFor();
  assert.equal(await missing.page.getByRole('link',{name:'Add to Chrome'}).getAttribute('href'),'https://chromewebstore.google.com/detail/'+storeExtensionId);
  assert.equal(missing.requests.length,0,'nothing is read or created before Chrome is there');

  const signedIn=await fixture(t,{dispatch:()=>({json:{accountId:'owner',version:1,profile:{},profileSyncEnabled:true}}),
    extension:message=>message.type==='orbit-installed-ping'?{installed:true,edition:'store',signedIn:true}:{ok:true}});
  await signedIn.mount();
  await signedIn.page.getByText('Orbit is signed in on this Chrome profile.').waitFor();
  assert.equal(await signedIn.page.getByRole('button',{name:'Connect Chrome'}).isHidden(),true);
  assert.equal(signedIn.requests.filter(call=>call.path==='/api/extension-beta/offers').length,0);
});

test('the old profile page sends people to the account profile',async t=>{
  const server=await serve();let browser;
  t.after(async()=>{await browser?.close();await server.close();});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const page=await (await browser.newContext()).newPage();
  await page.route('**/app/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>app</title>'}));
  await page.goto(server.base+'/apply/profile/');
  await page.waitForURL(url=>url.pathname==='/app/' && url.hash==='#profile');
});

test('footer and privacy links point at the account profile',async()=>{
  const {readFile}=await import('node:fs/promises');
  for(const file of ['dist-web/index.html','dist-web/pricing/index.html','dist-web/chrome/privacy/index.html']){
    const html=await readFile(file,'utf8');
    assert.ok(!html.includes('href="/apply/profile/"'),file);
    assert.ok(html.includes('href="/app/#profile"'),file);
  }
});

test('Outreach checks this Chrome profile and LinkedIn before creation, without a grant or resume side effect',async t=>{
  const releaseId='0.10.1', id='7e07a305-4233-43f2-89a4-6041a04c25a1';
  let installed=false, account=false, grant=false, agentReady=true, online=false, malformed=true;
  const f=await fixture(t,{
    dispatch:call=>{
      if(call.path==='/api/extension-beta/state' && malformed)return {json:{}};
      if(call.path==='/api/extension-beta/state')return {json:{status:online?'Connected':'Stopped',releaseId,agentReady,
        browserReady:grant,authorizedTabs:{linkedin:grant?1:0}}};
      if(call.method==='POST')return {json:{task:{id}}};
      return {json:{tasks:[]}};
    },
    extension:message=>{
      if(message.type==='orbit-installed-ping')return installed?{extensionId:storeExtensionId,installed,releaseId,
        orbitApplyPanel:true,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}}:null;
      assert.equal(message.type,'orbit-apply-readiness');
      assert.equal(message.expectedAccountId,'owner');
      return account?{checked:true,ready:false}:{error:'These are different Orbit accounts.'};
    }
  });
  const {page,requests}=f;
  await page.evaluate(async releaseId=>{
    const {outreachPage}=await import('/app/tasks.js');
    const {config}=window.testContext;
    Object.assign(config,{releaseId,extensionId:config.storeExtensionId});
    document.getElementById('root').append(await outreachPage(window.testContext));
  },releaseId);
  const goal=page.locator('#outreach-goal');
  await goal.fill('Find scientists');
  await page.getByRole('button',{name:'Review task',exact:true}).click();
  await page.getByRole('heading',{name:'Review task',exact:true}).waitFor();
  await page.getByLabel('Search terms',{exact:true}).fill('scientists');
  const submit=page.getByRole('button',{name:'Start research',exact:true});
  await submit.click();
  await page.getByText(/Chrome status is unavailable/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Create task anyway'}).count(),0);
  malformed=false;
  await submit.click();
  await page.getByRole('link',{name:'Review Chrome setup'}).waitFor();
  await page.getByRole('button',{name:'Create task anyway'}).waitFor();
  installed=online=grant=true;
  await submit.click();
  await page.getByText(/different Orbit account/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Create task anyway'}).count(),0);
  account=true;grant=false;
  await submit.click();
  await page.getByText(/Use this LinkedIn tab/).waitFor();
  grant=true;agentReady=false;
  await submit.click();
  await page.getByText(/browser agent is unavailable/).waitFor();
  assert.equal(requests.filter(call=>call.method==='POST').length,0);
  assert.equal(await goal.inputValue(),'Find scientists');
  agentReady=true;
  await submit.click();
  await page.waitForURL(url=>url.hash==='#task/'+id);
  assert.deepEqual(requests.filter(call=>call.method==='POST').map(call=>call.path),['/api/workspace/tasks']);
});

test('The side panel stays quiet while Chrome is connected and never takes a LinkedIn tab by itself',async t=>{
  const {readFile}=await import('node:fs/promises');
  const source=await readFile(new URL('../scripts/apply-preview/panel.js',import.meta.url),'utf8');
  const {page}=await fixture(t,{dispatch:()=>({}),extension:()=>null});
  await page.route('**/panel.js',route=>route.fulfill({contentType:'text/javascript',body:source}));
  await page.route('**/staging-config.js',route=>route.fulfill({contentType:'text/javascript',body:'export const ORBIT_WORKSPACE_ORIGIN=location.origin;'}));
  await page.evaluate(()=>{
    const root=document.getElementById('root');
    root.classList.add('popup-content');
    for(const id of ['settings-browser','settings-foot'])root.append(Object.assign(document.createElement('div'),{id}));
    const listener={addListener(){},removeListener(){}};
    window.panelStatus={paired:false,connected:false,selected:false,selectedHere:false,state:'missing'};
    window.commands=[];
    Object.defineProperty(chrome,'tabs',{value:{query:async()=>[{url:'https://www.linkedin.com/feed/'}],onActivated:listener,onUpdated:listener}});
    Object.defineProperty(chrome,'storage',{value:{onChanged:{...listener,addListener(fn){window.panelRefresh=fn;}}}});
    chrome.runtime.getManifest=()=>({version:'0.10.1'});
    chrome.runtime.sendMessage=async({type})=>{
      if(type==='orbit-panel-status')return window.panelStatus;
      window.commands.push(type);
      return {};
    };
  });
  await page.addScriptTag({type:'module',url:'/panel.js'});
  const status=page.getByLabel('Browser connection'),here=page.getByRole('button',{name:'Use this LinkedIn tab'});
  await status.getByText('Connect Chrome to your Orbit account').waitFor();
  assert.ok((await status.getByRole('link',{name:'Connect',exact:true}).getAttribute('href')).endsWith('#settings/outreach/chrome'));
  assert.equal(await here.count(),0);
  const update=patch=>page.evaluate(value=>{
    Object.assign(window.panelStatus,value);
    window.panelRefresh({selection:{}},'session');
  },patch);
  // Connected: nothing at the top, the button for older tasks in Settings.
  await update({paired:true,connected:true});
  await status.waitFor({state:'hidden'});
  await page.locator('#settings-foot').getByRole('button',{name:'Use this LinkedIn tab'}).waitFor();
  await update({state:'ready',selected:true,selectedHere:false});
  await page.getByRole('button',{name:'Stop using my tabs'}).waitFor();
  assert.equal(await status.isVisible(),false);
  await update({state:'missing',selected:true,selectedHere:false});
  await status.getByText('Orbit lost its LinkedIn tab').waitFor();
  assert.equal(await here.count(),1);
  await update({state:'verification'});
  await status.getByText('LinkedIn needs you').waitFor();
  await update({state:'ready',selectedHere:true});
  await status.waitFor({state:'hidden'});
  await here.waitFor({state:'detached'}).catch(()=>{});
  assert.equal(await here.count(),0);
  assert.deepEqual(await page.evaluate(()=>window.commands),[]);
});

test('An Action tab is distinct from a LinkedIn search grant, including at Resume',async t=>{
  const releaseId='0.10.1',id='2c5d7593-7fe7-43bc-a760-14fe4b0dc129';
  let grant=false;
  const f=await fixture(t,{
    dispatch:({path})=>path==='/api/extension-beta/state'
      ?{json:{status:'Connected',releaseId,agentReady:true,browserReady:true,goalBrowserReady:grant,
          authorizedTabs:{linkedin:1,browser:grant?1:0}}}
      :{json:{task:{id,kind:'web_goal',status:'paused_browser'}}},
    extension:message=>message.type==='orbit-installed-ping'
      ?{installed:true,extensionId:storeExtensionId,releaseId,orbitApplyPanel:true,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}}
      :{checked:true,ready:true}
  });
  const {page,requests}=f;
  await page.evaluate(async({releaseId,id})=>{
    const {browserConnection}=await import('/app/browser-connection.js');
    const ctx=window.testContext;
    Object.assign(ctx.config,{extensionId:ctx.config.storeExtensionId,releaseId});
    document.getElementById('root').append(browserConnection(ctx,{goalTask:true,taskId:id,taskStatus:'paused_browser'}));
  },{releaseId,id});
  const resume=page.getByRole('button',{name:'Continue this task'});
  const missing=page.getByText('Outreach needs a browser tab',{exact:true});
  await missing.waitFor();
  assert.equal(await resume.isVisible(),false);
  assert.equal(await page.getByRole('link',{name:/Open LinkedIn/i}).count(),0);
  grant=true;
  await page.getByRole('button',{name:'Refresh connection'}).click();
  await resume.waitFor();
  grant=false;
  await resume.click();
  await missing.waitFor();
  assert.deepEqual(requests.filter(r=>r.method!=='GET'),[]);
});

test('Same-version Outreach upgrade checks the active worker without inheriting a LinkedIn or remote tab grant',async t=>{
  const id='2c5d7593-7fe7-43bc-a760-14fe4b0dc129',releaseId='0.10.1';
  let upgraded=false,grant=true;
  const {page,requests}=await fixture(t,{
    dispatch:({path})=>path==='/api/extension-beta/state'
      ?{json:{status:'Connected',releaseId,agentReady:true,browserReady:true,goalBrowserReady:grant,authorizedTabs:{linkedin:1,browser:grant?1:0}}}
      :path==='/api/workspace/tasks'?{json:{tasks:[]}}
      :{json:{task:{id,kind:'web_goal',status:'paused_browser'}}},
    extension:message=>message.type==='orbit-installed-ping'
      ?{installed:true,extensionId:storeExtensionId,releaseId,orbitApplyPanel:true,capabilities:{unifiedWorkspace:1,nativeProfileSync:1},
        ...(upgraded?{outreachTabVersion:1}:{})}:{checked:true,ready:true}
  });
  await page.evaluate(async({releaseId,id})=>{
    const {browserConnection}=await import('/app/browser-connection.js');
    const {outreachPage}=await import('/app/tasks.js');
    const ctx=window.testContext;
    Object.assign(ctx.config,{extensionId:ctx.config.storeExtensionId,storeExtensionId:null,releaseId,goalEmailEnabled:true,outreachDraftsEnabled:true});
    document.getElementById('root').append(await outreachPage(ctx,{initialAction:true}),browserConnection(ctx,{goalTask:true,taskId:id,taskStatus:'paused_browser'}));
  },{releaseId,id});
  const resume=page.getByRole('button',{name:'Continue this task'});
  const start=page.getByRole('button',{name:'Start with drafts',exact:true});
  await page.locator('#outreach-goal').fill('Save three drafts');
  assert.equal(await page.getByRole('spinbutton',{name:'Maximum recipients',exact:true}).count(),0);
  await page.getByRole('button',{name:'Review task',exact:true}).click();
  await page.getByRole('heading',{name:'Review task',exact:true}).waitFor();
  assert.ok(await page.getByRole('radio',{name:'Draft',exact:true}).isChecked());
  await page.getByLabel('Maximum recipients',{exact:true}).fill('3');
  await page.getByText('Outreach extension update required',{exact:true}).waitFor();
  await page.locator('form.action-editor').getByText(/chrome:\/\/extensions/).waitFor();
  assert.equal(await start.isDisabled(),true);
  assert.equal(await resume.isVisible(),false);
  upgraded=true;grant=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.getByRole('button',{name:'Refresh connection'}).click();
  await page.getByText('Outreach needs a browser tab',{exact:true}).waitFor();
  assert.equal(await start.isDisabled(),false);
  assert.equal(await resume.isVisible(),false);
  assert.equal(await page.locator('#outreach-goal').inputValue(),'Save three drafts');
  grant=true;
  await page.getByRole('button',{name:'Refresh connection'}).click();
  await resume.waitFor();
  await resume.click();
  await page.waitForFunction(id=>location.hash==='#task/'+id,id);
  // Reporting the installed release is the only other write; nothing else may start.
  assert.deepEqual([...new Set(requests.filter(r=>r.method!=='GET').map(r=>r.path))],['/api/workspace/draft-route','/api/workspace/tasks/'+id+'/resume']);
  assert.equal(requests.filter(r=>r.path.endsWith('/resume')).length,1);
});

test('Setup continues once the person has signed in to LinkedIn in Orbit’s own window',async t=>{
  const releaseId='0.10.1';
  let signedIn=false,grant=false;
  const {page,messages}=await fixture(t,{
    dispatch:({path})=>path==='/api/extension-beta/state'
      ?{json:{status:'Connected',releaseId,agentReady:true,browserReady:true,goalBrowserReady:grant,authorizedTabs:{linkedin:0,browser:grant?1:0}}}
      :{json:{accountId:'owner',version:1,profile:{},profileSyncEnabled:true}},
    extension:message=>{
      if(message.type==='orbit-installed-ping')return {installed:true,extensionId:storeExtensionId,releaseId,orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,
        capabilities:{unifiedWorkspace:1,nativeProfileSync:1}};
      if(message.type!=='orbit-outreach-window')return {checked:true,ready:true};
      grant=signedIn;
      return signedIn?{authorized:true}:{opened:true,needsSignIn:true};
    }
  });
  await page.evaluate(async releaseId=>{
    const {browserConnection}=await import('/app/browser-connection.js');
    const ctx=window.testContext;
    Object.assign(ctx.config,{extensionId:ctx.config.storeExtensionId,releaseId});
    document.getElementById('root').append(browserConnection(ctx,{product:'outreach',goalTask:true,compact:true,embeddedSetup:true}));
  },releaseId);
  await page.getByText('Sign in to LinkedIn',{exact:true}).waitFor();
  const opened=()=>messages.filter(entry=>entry.message.type==='orbit-outreach-window').length;
  assert.equal(opened(),1);
  assert.equal(await page.getByText(/Authorize this page/).count(),0);
  signedIn=true;
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByText('Chrome is ready',{exact:true}).waitFor();
  assert.equal(opened(),2);
  assert.equal(await page.getByRole('button',{name:/Continue|Check again/}).count(),0);
});

test('A claimed profile waits for the relay and connects without a second click or grant',async t=>{
  const releaseId='0.10.1';
  let claimed=false, relayOnline=false;
  const {page,messages,requests}=await fixture(t,{
    dispatch:({path})=>path==='/api/extension-beta/state'
      ?{json:{status:relayOnline?'Connected':'Stopped',releaseId,agentReady:true,browserReady:false,authorizedTabs:{linkedin:0}}}
      :{json:{code}},
    extension:message=>{
      if(message.type==='orbit-installed-ping')return {installed:true,extensionId:storeExtensionId,releaseId,
        orbitApplyPanel:true,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}};
      if(message.type==='orbit-connect'){claimed=true;return {connected:true};}
      return claimed?{checked:true,ready:false}:{error:'Connect this Chrome profile to Orbit before continuing'};
    }
  });
  await page.evaluate(async releaseId=>{
    const {browserConnection}=await import('/app/browser-connection.js');
    const ctx=window.testContext;
    Object.assign(ctx.config,{extensionId:ctx.config.storeExtensionId,releaseId});
    document.getElementById('root').append(browserConnection(ctx,{}));
  },releaseId);
  await page.getByRole('button',{name:'Connect extension',exact:true}).click();
  await page.getByText('Reconnecting to Orbit for Chrome…',{exact:true}).waitFor();
  const connected=page.getByText('Chrome connected',{exact:true});
  assert.equal(await connected.isVisible(),false);
  relayOnline=true;
  await connected.waitFor({timeout:4500});
  assert.equal(messages.filter(m=>m.message.type==='orbit-connect').length,1);
  assert.deepEqual(requests.filter(r=>r.method==='POST').map(r=>r.path),['/api/extension-beta/offers']);
  assert.equal(await page.getByText(/LinkedIn tab authorized/).isVisible(),false);
});

test('Desktop research requires a current goal grant on LinkedIn and shows the reviewed count after launch',async t=>{
  const releaseId='0.10.1', id='2c5d7593-7fe7-43bc-a760-14fe4b0dc129';
  let granted=false;
  const {page,requests}=await fixture(t,{
    dispatch:({path,method,body})=>{
      if(path==='/api/extension-beta/state')return {json:{status:'Connected',releaseId,agentReady:true,browserReady:true,
        goalBrowserReady:granted,authorizedTabs:{linkedin:1,browser:granted?1:0}}};
      if(path==='/api/workspace/plan')return {json:{requestedAction:body.requestedAction,targetCount:body.targetCount,
        campaignName:'Studio leads',query:'Design',qualificationCriteria:[],planSignature:'f'.repeat(64)}};
      if(path==='/api/workspace/tasks' && method==='POST')return {json:{task:{...body,id,kind:'web_people_search',desktopResearch:true}}};
      return {json:{tasks:[]}};
    },
    extension:message=>message.type==='orbit-installed-ping'
      ?{installed:true,extensionId:storeExtensionId,releaseId,orbitApplyPanel:true,outreachTabVersion:1,
        capabilities:{unifiedWorkspace:1,nativeProfileSync:1}}:{checked:true,ready:true}
  });
  await page.evaluate(async releaseId=>{
    const {outreachPage}=await import('/app/tasks.js');
    const ctx=window.testContext;
    Object.assign(ctx.config,{releaseId,extensionId:ctx.config.storeExtensionId,desktopOutreachEnabled:true,plannerEnabled:true});
    document.getElementById('root').append(await outreachPage(ctx));
  },releaseId);
  await page.locator('#outreach-goal').fill('Find studio leads');
  await page.getByRole('button',{name:'Review task',exact:true}).click();
  const submit=page.getByRole('button',{name:'Start research',exact:true});
  await submit.click();
  await page.getByText(/https:\/\/www.linkedin.com.*Authorize this page for goal tasks/).waitFor();
  const attempts=()=>requests.filter(r=>r.path==='/api/workspace/tasks' && r.method==='POST');
  assert.equal(attempts().length,0);
  assert.equal(await page.getByRole('button',{name:'Create task anyway'}).count(),0);
  granted=true;
  await submit.click();
  await page.waitForURL(url=>url.hash==='#task/'+id);
  assert.equal(attempts().length,1);
  assert.equal(attempts()[0].body.targetCount,10);
  assert.equal(attempts()[0].body.name,'Studio leads');
});
