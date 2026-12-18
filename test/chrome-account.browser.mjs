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
  browser=await chromium.launch();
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

test('The workspace uses the store extension for browser features when the internal connector is not installed',async t=>{
  const connectorId='cccccccccccccccccccccccccccccccc';
  for(const [installed,expected] of [[[storeExtensionId],storeExtensionId],[[connectorId,storeExtensionId],connectorId],[[],storeExtensionId]]){
    const f=await fixture(t,{dispatch:()=>({json:{}}),extension:()=>null});
    const chosen=await f.page.evaluate(async([connectorId,installed])=>{
      window.extensionBridge=async(id,message)=>installed.includes(id) && message.type==='orbit-installed-ping'?{installed:true,extensionId:id}:null;
      const {chooseBrowserExtension}=await import('/app/chrome-account.js');
      return (await chooseBrowserExtension({...window.testContext.config,extensionId:connectorId})).extensionId;
    },[connectorId,installed]);
    assert.equal(chosen,expected,installed.join(',') || 'none installed');
  }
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
  browser=await chromium.launch();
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
