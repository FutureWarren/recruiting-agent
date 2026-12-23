import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const tokenFor=owner=>'fixture.'+Buffer.from(JSON.stringify({sub:owner})).toString('base64url')+'.test';
// An optional local integration server lets the same browser journey exercise PostgreSQL.
const upstream=process.env.ORBIT_TEST_PROMPTER_ORIGIN && new URL(process.env.ORBIT_TEST_PROMPTER_ORIGIN);
if(upstream && (upstream.protocol!=='http:' || upstream.hostname!=='127.0.0.1'))throw Error('Use a loopback test server.');
const accounts=new Map(['alice','ben'].map(owner=>['Bearer '+tokenFor(owner),owner]));

// Use separate cookie jars for the two devices and the real signed-in workspace shell.
test('Script Prompter preserves edits across conflicts, account changes, restores and in-flight saves',async()=>{
  const server=await serve(),browser=await chromium.launch();
  const scripts=new Map();
  let pauseNextSave;
  async function device(owner,oldDraft=''){
    const context=await browser.newContext();
    await context.addInitScript(({token,owner,oldDraft})=>{
      if(!sessionStorage.getItem('test.initialized')){
        sessionStorage.setItem('orbit.web.session.v1',token);
        sessionStorage.setItem('test.initialized','1');
        if(oldDraft)localStorage.setItem('orbit.web.prompter.'+owner,oldDraft);
      }
    },{owner,token:tokenFor(owner),oldDraft});
    await context.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      const respond=(json,status=200)=>route.fulfill({status,json});
      if(path.endsWith('/workspace/config'))return respond({enabled:true});
      if(path.endsWith('/auth/config'))return respond({accountsEnabled:true});
      const who=accounts.get(req.headers().authorization);
      if(!who)return respond({error:'Sign in'},401);
      if(path.endsWith('/api/me'))return respond({account:{email:who+'@example.test'}});
      if(path.endsWith('/workspace/profile'))return respond({profile:{name:who}});
      if(!path.endsWith('/workspace/prompter'))return respond({},404);
      let script;
      if(upstream){
        const response=await route.fetch({url:new URL(path,upstream).href});
        if(req.method()==='GET' || !response.ok())return route.fulfill({response});
        ({script}=await response.json());
      } else {
        const current=scripts.get(who)??{text:'',version:0};
        if(req.method()==='GET')return respond({script:current});
        const {text,expectedVersion}=req.postDataJSON();
        if(expectedVersion!==current.version)return respond({error:'Conflict'},409);
        script={text,version:expectedVersion+1};
      }
      scripts.set(who,script);
      if(pauseNextSave){const pause=pauseNextSave;pauseNextSave=null;await pause();}
      return respond({script});
    });
    const page=await context.newPage();page.setDefaultTimeout(6000);
    await page.goto(server.base+'/app/#prompter');
    await page.getByLabel('Interview script').waitFor();
    return page;
  }
  const notes=page=>page.getByLabel('Interview script');
  const button=(page,name)=>page.getByRole('button',{name,exact:true});
  async function save(page){await button(page,'Save script to account').click();await page.getByText('Script saved to your account.',{exact:true}).waitFor();}
  try {
    const first=await device('alice','Old browser-only notes'),second=await device('alice');
    assert.equal(await notes(first).inputValue(),'');
    await button(first,'Use previous browser draft').click();
    assert.equal(await notes(first).inputValue(),'Old browser-only notes');
    assert.equal(scripts.size,0);
    await save(first);
    await notes(second).fill('Second device edit');await button(second,'Save script to account').click();
    await second.getByLabel('Latest account version').waitFor();
    assert.equal(await second.getByLabel('Latest account version').inputValue(),'Old browser-only notes');
    assert.equal(await notes(second).inputValue(),'Second device edit');
    assert.equal(await button(second,'Save script to account').isDisabled(),true);
    await button(second,'Keep my edits').click();await save(second);
    await button(first,'Restore saved script').click();
    await first.waitForFunction(()=>document.querySelector('textarea').value==='Second device edit');
    let release,started;
    const pending=new Promise(resolve=>{started=resolve;});
    pauseNextSave=()=>new Promise(resolve=>{release=resolve;started();});
    await notes(first).fill('Snapshot sent for saving');
    await button(first,'Save script to account').click();await pending;
    await notes(first).fill('Continued typing while saving');release();
    await first.getByText('Script saved. Your newer edits are ready to save.').waitFor();
    assert.equal(scripts.get('alice').text,'Snapshot sent for saving');
    await first.reload();await notes(first).waitFor();
    assert.equal(await notes(first).inputValue(),'Continued typing while saving');
    await button(first,'Restore saved script').click();await button(first,'Use account version').click();
    assert.equal(await notes(first).inputValue(),'Snapshot sent for saving');
    await notes(first).fill('Private unsaved Alice edit');
    await first.evaluate(token=>sessionStorage.setItem('orbit.web.session.v1',token),tokenFor('ben'));
    await first.reload();await notes(first).waitFor();
    assert.equal(await notes(first).inputValue(),'');
    assert.equal(await button(first,'Use previous browser draft').count(),0);
    await notes(first).fill('Ben private notes');await save(first);
    await first.evaluate(token=>sessionStorage.setItem('orbit.web.session.v1',token),tokenFor('alice'));
    await first.reload();await notes(first).waitFor();
    assert.equal(await notes(first).inputValue(),'Private unsaved Alice edit');
    assert.equal(scripts.get('ben').text,'Ben private notes');
  } finally {await browser.close();await server.close();}
});
