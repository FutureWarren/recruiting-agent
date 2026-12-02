import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const origin='https://web-first-preview-staging.up.railway.app';
const extension='iklepcigjgjccemdfajanmnkpogbnmma';
const root=process.env.ORBIT_APPLY_STORE_ROOT;
if(!root)throw Error('Set ORBIT_APPLY_STORE_ROOT to the unpacked combined staging extension.');

test('one installed Orbit Apply extension keeps its local profile and restores Outreach without a website tab',async t=>{
  const server=await serve();t.after(server.close);
  const dir=resolve(root);
  const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,
    args:['--disable-extensions-except='+dir,'--load-extension='+dir]});
  t.after(()=>context.close());
  const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:15000});
  assert.equal(new URL(worker.url()).host,extension);
  const accountToken='fixture.'+Buffer.from(JSON.stringify({sub:'panel-member'})).toString('base64url')+'.fixture';
  const id='c498deab-361a-4c7b-aba2-35003cc3de52';
  const task={id,kind:'web_people_search',goal:'Research Example University alumni',status:'paused_browser',people:[]};
  let framedSession=false;
  await context.route(origin+'/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const reply=json=>route.fulfill({json});
    if(!path.startsWith('/api/')){
      const response=await fetch(server.base+path);
      return route.fulfill({status:response.status,contentType:response.headers.get('content-type'),body:Buffer.from(await response.arrayBuffer())});
    }
    if(path==='/api/workspace/config')return reply({enabled:true,browserSessionEnabled:true,agentEnabled:true,extensionId:extension});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/workspace/browser-session'){
      const headers=await req.allHeaders();
      assert.match(headers.cookie || '',/member_session=/);
      if(req.frame().parentFrame())framedSession=true;
      return reply({token:accountToken});
    }
    assert.equal(req.headers().authorization,'Bearer '+accountToken);
    if(path==='/api/me')return reply({account:{}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'Alex',goal:'',preferences:'',savedGoals:[]},firstRunEligible:false});
    if(path==='/api/workspace/tasks/'+id)return reply({task});
    if(path==='/api/workspace/tasks')return reply({tasks:[task]});
    if(path==='/api/extension-beta/state')return reply({status:'Stopped'});
    return route.fulfill({status:404,json:{}});
  });
  await context.addCookies([{name:'member_session',value:'isolated-qa',url:origin,httpOnly:true,secure:true,sameSite:'Strict'}]);
  const site=await context.newPage();
  await site.goto(origin+'/app/#task/'+id);
  await site.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
  const detected=await site.evaluate(id=>chrome.runtime.sendMessage(id,{type:'orbit-installed-ping'}),extension);
  assert.equal(detected.orbitApplyPanel,true);
  await site.close();
  const panel=await context.newPage();
  await panel.setViewportSize({width:430,height:880});
  await panel.goto('chrome-extension://'+extension+'/popup.html#apply');
  await panel.getByRole('button',{name:'Outreach',exact:true}).click();
  const workspace=panel.frameLocator('iframe[title="Orbit research workspace"]');
  await workspace.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
  assert.equal(framedSession,true);
  if(process.env.ORBIT_PANEL_SHOTS){
    await mkdir(process.env.ORBIT_PANEL_SHOTS,{recursive:true});
    await panel.screenshot({path:resolve(process.env.ORBIT_PANEL_SHOTS,'Outreach-panel.png'),animations:'disabled'});
  }
  assert.equal(context.pages().filter(page=>page.url().startsWith(origin)).length,0);
  await panel.getByRole('button',{name:'Apply',exact:true}).click();
  await panel.locator('#profile-firstName').fill('Alex');
  await panel.getByRole('button',{name:'Save profile',exact:true}).click();
  await panel.getByText('Saved locally on this Chrome profile.').waitFor({state:'attached'});
  assert.equal(await worker.evaluate(async()=>(await chrome.storage.local.get('orbitAutofillProfileV1')).orbitAutofillProfileV1.firstName),'Alex');
  await panel.getByRole('button',{name:'Outreach',exact:true}).click();
  await workspace.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
});
