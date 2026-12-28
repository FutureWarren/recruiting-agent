import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
process.env.SITE_TEST_ROOT='dist-web';
const { serve }=await import('./static-server.mjs');

const origin='https://app.orbit-reaches.com', store='e'.repeat(32), downloaded='iklepcigjgjccemdfajanmnkpogbnmma';
const id='c498deab-361a-4c7b-aba2-35003cc3de52',task={id,kind:'web_people_search',status:'running',stage:'linkedin_search',goal:'Find one alum',firstResearch:{school:'New York University',industry:'Investment Banking'},people:[]};
const token='fixture.'+Buffer.from(JSON.stringify({sub:'new-user'})).toString('base64url')+'.fixture';

async function setup(t,storeListed,guided=false) {
  const server=await serve(), browser=await chromium.launch();
  t.after(async()=>{await browser.close();await server.close();});
  const ctx=await browser.newContext({viewport:{width:1120,height:820}});ctx.setDefaultTimeout(6000);
  const state={installed:false,paired:false,window:false,started:[]};
  await ctx.exposeFunction('fixtureExtension',(id,type)=>{
    if(!state.installed || id!==store)return null;
    if(type==='orbit-outreach-window'){state.window=true;return {authorized:true};}
    if(type==='orbit-installed-ping')return {...(guided?{outreachWindow:1,outreachTabVersion:1}:{}),installed:true,extensionId:store,releaseId:'0.11.15',orbitApplyPanel:true,capabilities:{nativeProfileSync:1,unifiedWorkspace:1}};
    if(type==='orbit-connect'){state.paired=true;return {connected:true};}
    if(type==='orbit-apply-readiness')return state.paired?{checked:true,ready:true}:{error:'Connect this Chrome profile to Orbit before continuing.'};
    return {error:'unused'};
  });
  await ctx.addInitScript(()=>{
    window.chrome??={};
    Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{sendMessage(id,message,done){window.fixtureExtension(id,message.type).then(done);}}});
  });
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin==='https://chromewebstore.google.com')return route.fulfill({contentType:'text/html',body:'<title>Store</title>'});
    if(url.origin!==origin)return route.abort();
    if(!path.startsWith('/api/')){
      const response=await fetch(server.base+path);
      return route.fulfill({status:response.status,contentType:response.headers.get('content-type'),body:Buffer.from(await response.arrayBuffer())});
    }
    const json=(body,status=200)=>route.fulfill({json:body,status});
    if(path==='/api/workspace/config')return json({...(guided?{desktopFirstResearch:true,desktopOutreachEnabled:true,firstEmailEnabled:true}:{}),enabled:true,releaseId:'0.10.1',minimumReleaseId:'0.10.1',minimumExtensionVersion:'0.10.0',browserSessionEnabled:true,extensionId:downloaded,storeExtensionId:store,storeListed,
      capabilities:{job_search:{status:'Integrated'},auto_fill:{status:'Integrated'}}});
    if(path==='/api/auth/config')return json({accountsEnabled:true,googleClientId:'fixture'});
    if(path==='/api/workspace/browser-session')return json({token});
    if(path==='/api/me')return json({account:{email:'alex@example.test'}});
    if(path==='/api/workspace/profile')return json({profile:{name:'Alex Morgan',goal:'',preferences:'',savedGoals:[]},firstRunEligibleByProduct:{outreach:true,'auto-apply':true}});
    if(path==='/api/extension-beta/state')return json({status:state.paired?'Connected':'Not connected',releaseId:'0.10.1',agentReady:true,goalBrowserReady:state.window,authorizedTabs:state.window?{browser:1}:{}});
    if(path==='/api/workspace/application-profile')return json({accountId:'new-user',version:0,profile:{}});
    if(path==='/api/workspace/plan')return json({goal:'Find one alum',query:'alum',qualificationCriteria:[{field:'education',value:'New York University'}],planSignature:'f'.repeat(64)});
    if(path==='/api/workspace/tasks/'+id)return json({task});
    if(path==='/api/workspace/tasks' && req.method()==='POST'){state.started.push(req.postDataJSON());return json({task});}
    if(path==='/api/extension-beta/offers'){assert.equal(req.postDataJSON().extensionId,store);return json({code:'a'.repeat(43),expiresAt:Date.now()+90000},201);}
    if(path==='/api/workspace/tasks')return json({tasks:[]});
    return json({});
  });
  const page=await ctx.newPage();
  await page.goto(origin+'/app/#home');
  await page.getByRole('button',{name:/Find people to email/}).click();
  await page.getByLabel('Your university',{exact:true}).fill('New York University');
  await page.keyboard.press('Enter');
  await page.getByRole('button',{name:'Investment Banking'}).click();
  return {ctx,page,state,panel:page.locator('.compact-browser-connection')};
}

test('a new user gets one button to the Chrome Web Store, and Orbit connects by itself afterwards',async t=>{
  const {ctx,page,state,panel}=await setup(t,true);
  const add=panel.getByRole('link',{name:'Add to Chrome'});
  await add.waitFor();
  assert.equal(await add.getAttribute('href'),'https://chromewebstore.google.com/detail/'+store);
  assert.doesNotMatch(await panel.innerText(),/Download|Unzip|chrome:\/\/extensions|Developer mode|Load unpacked/);
  assert.equal(await panel.getByRole('button').count(),0);
  const [tab]=await Promise.all([ctx.waitForEvent('page'),add.click()]);
  state.installed=true;await tab.close();await page.bringToFront();
  await add.waitFor({state:'hidden'});
  for(let i=0;i<50 && !state.paired;i++)await page.waitForTimeout(100);
  assert.equal(state.paired,true);
});

test('the download stays on offer until the store page is public',async t=>{
  const {panel}=await setup(t,false);
  await panel.getByRole('link',{name:'Download Orbit for Chrome'}).waitFor();
  assert.equal(await panel.getByRole('link',{name:'Add to Chrome'}).count(),0);
});

test('once Chrome is there, the first search starts without another click, and only once',async t=>{
  const {ctx,page,state,panel}=await setup(t,true,true);
  const add=panel.getByRole('link',{name:'Add to Chrome'});
  await add.waitFor();
  assert.equal(await page.getByRole('button',{name:'Finish setup later'}).count(),1,'without Chrome there is a way to wait');
  const [tab]=await Promise.all([ctx.waitForEvent('page'),add.click()]);
  state.installed=true;await tab.close();
  // The store sends people back into the same page, sometimes freshly loaded.
  await page.reload();
  await page.waitForURL('**/#task/'+id,{timeout:12000});
  assert.equal(state.started.length,1);
  assert.deepEqual(state.started[0].firstResearch,{school:'New York University',industry:'Investment Banking'});
  const saved=await page.evaluate(()=>localStorage.getItem('orbit.web.first-run.new-user.first-email'));
  assert.deepEqual(JSON.parse(saved),{taskId:id},'the email comes after the search');
});
