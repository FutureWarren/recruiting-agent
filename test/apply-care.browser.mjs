// Isolated browser routes with real DOCX files and the production reader.
import assert from 'node:assert/strict';
import test from 'node:test';
import {zipSync,strToU8} from 'fflate';
import {chromium} from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');

function resumeFile(email){
  const text='<w:t>Lee Park</w:t><w:br/><w:t>'+email+'</w:t><w:tab/><w:t>github.com/leepark</w:t>';
  const xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+
    [text,'<w:t>Education</w:t>','<w:t>Example University</w:t>','<w:t>B.S. in Economics</w:t>',
      '<w:t>Expected graduation May 2028</w:t>','<w:t>Experience</w:t>','<w:t>US Citizen</w:t>']
      .map(row=>'<w:p><w:r>'+row+'</w:r></w:p>').join('')+'</w:body></w:document>';
  return {name:'profile.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer:Buffer.from(zipSync({'word/document.xml':strToU8(xml)}))};
}

async function fixture(t){
  const server=await serve();t.after(server.close);
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:375,height:800}});
  page.setDefaultTimeout(5000);
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'care'})).toString('base64url')+'.test';
  await page.addInitScript(token=>sessionStorage.setItem('orbit.web.session.v1',token),token);
  let profile={accountId:'care',version:1,profileSyncEnabled:false,profile:{firstName:'Saved',lastName:'Name'}};
  const writes=[];
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==server.base)return route.abort();
    if(!path.startsWith('/api/'))return route.continue();
    const read=req.method()==='GET',body=read?null:req.postDataJSON();
    if(!read)writes.push({path,method:req.method(),body});
    const reply=json=>route.fulfill({json});
    if(path==='/api/workspace/config')return reply({enabled:true,releaseId:'0.10.1',extensionId:'a'.repeat(32)});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/me')return reply({account:{onboardingCompleted:true,email:'signed-in@example.test'}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'Saved Name',goal:'',preferences:'',savedGoals:[]},firstRunEligible:false});
    if(path==='/api/workspace/tasks')return reply({tasks:[]});
    if(path==='/api/profile/resume')return reply({resume:read?null:{filename:body.filename}});
    if(path==='/api/extension-beta/state')return reply({status:'Stopped'});
    if(path==='/api/workspace/application-profile'){
      if(!read)profile={...profile,version:profile.version+1,profile:body.profile||{},profileSyncEnabled:req.method()==='PUT'};
      return reply(profile);
    }
    return reply({});
  });
  return {page,writes,base:server.base};
}

test('Personal details open résumé review without a connection, keeps confirmed fields and shares only on Save',async t=>{
  const {page,writes,base}=await fixture(t);
  await page.goto(base+'/app/#auto-apply');
  await page.getByRole('dialog').getByRole('button',{name:'Set up later'}).click();
  await page.evaluate(()=>{location.hash='profile';});
  const input=name=>page.locator('#application-profile [name='+name+']');
  const file=page.locator('#profile-resume input[type=file]');
  assert.equal(await page.locator('.settings-page details').count(),0,'Nothing to unfold');
  await input('school').fill('My school');
  await file.setInputFiles(resumeFile('lee@example.test'));
  await page.getByRole('button',{name:'Review résumé suggestions'}).click();
  assert.equal(await input('firstName').inputValue(),'Saved');
  assert.equal(await input('email').inputValue(),'lee@example.test');
  assert.equal(await input('school').inputValue(),'My school');
  assert.equal(await input('github').isVisible(),true);
  assert.equal(await input('github').inputValue(),'https://github.com/leepark');
  await input('major').fill('My correction');
  await file.setInputFiles(resumeFile('replacement@example.test'));
  await page.waitForFunction(()=>document.querySelector('input[name=email]').value==='replacement@example.test');
  await page.getByRole('button',{name:'Discard suggestions'}).click();
  assert.equal(await input('email').inputValue(),'');
  assert.equal(await input('major').inputValue(),'My correction');
  assert.deepEqual(writes.map(call=>call.path),['/api/profile/resume','/api/profile/resume']);
  assert.equal(writes[0].body.attachToOutreach,'preserve');
  await input('github').fill('http://github.com/invalid');
  const save=page.getByRole('button',{name:'Save',exact:true});
  await save.click();
  assert.equal(await input('github').isVisible(),true);
  assert.equal(writes.length,2);
  await input('github').fill('https://github.com/leepark');
  await save.click();
  await page.waitForURL(url=>url.hash==='#auto-apply');
  const changes=writes.filter(call=>call.path==='/api/workspace/application-profile');
  assert.equal(changes.length,1);
  assert.equal(changes[0].body.consent,true);
  assert.equal(changes[0].body.profile.major,'My correction');
  assert.equal(changes[0].body.profile.school,'My school');
  assert.equal(changes[0].body.profile.citizenship,undefined);
});

test('a résumé added on its own page carries what Orbit found into Personal details',async t=>{
  const {page,writes,base}=await fixture(t);
  await page.goto(base+'/app/#profile/resume');
  await page.locator('#profile-resume input[type=file]').setInputFiles(resumeFile('lee@example.test'));
  await page.getByText(/Orbit also found \d+ details for your profile/).waitFor();
  await page.getByRole('button',{name:'Review and add'}).click();
  await page.getByRole('heading',{name:'Personal details'}).waitFor();
  await page.waitForFunction(()=>document.querySelector('[name=email]')?.value==='lee@example.test');
  assert.equal(await page.locator('[name=firstName]').inputValue(),'Saved');
  assert.deepEqual(writes.map(call=>call.path),['/api/profile/resume'],'Found details are saved only by the person');
});

test('deletion cannot silently restore application identity from the previous account snapshot',async t=>{
  const {page,writes,base}=await fixture(t);
  await page.goto(base+'/app/#profile/application');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Delete from account'}).click();
  await page.getByText(/Deleted from your account/).waitFor();
  assert.equal(await page.locator('[name=firstName]').inputValue(),'');
  assert.equal(await page.locator('[name=lastName]').inputValue(),'');
  assert.deepEqual(writes.map(call=>call.method),['DELETE']);
});

test('a text PDF can be reviewed from an existing profile without losing an unsaved edit',async t=>{
  const {page,writes,base}=await fixture(t);
  await page.setContent('<p>Lee Park</p><p>lee@example.test</p><p>Education</p><p>Example University</p><p>B.S. in Economics</p>');
  const buffer=await page.pdf();
  await page.goto(base+'/app/#profile/application');
  await page.locator('[name=phone]').fill('212-555-0123');
  const file=page.locator('#profile-resume input[type=file]');
  await file.setInputFiles({name:'review.pdf',mimeType:'application/pdf',buffer});
  await page.getByRole('button',{name:'Review résumé suggestions',exact:true}).waitFor();
  assert.equal(await page.locator('[name=phone]').inputValue(),'212-555-0123');
  assert.equal(await page.locator('[name=school]').inputValue(),'Example University');
  assert.equal(await page.locator('[name=email]').inputValue(),'lee@example.test');
  assert.deepEqual(writes.map(call=>call.path),['/api/profile/resume']);
});

test('Apply shows one next step, preserves setup progress and never treats it as a live Chrome grant',async t=>{
  const {page,writes,base}=await fixture(t);
  await page.goto(base+'/app/#auto-apply');
  await page.getByRole('dialog').getByRole('button',{name:'Set up later'}).click();
  const surface=page.getByRole('region',{name:'Apply with Orbit'});
  const primary=surface.locator('.primary');
  await primary.waitFor();
  assert.equal(await primary.innerText(),'Set up Apply');
  const progress=state=>page.evaluate(value=>{
    localStorage.setItem('orbit.web.first-run.care.apply-tutorial',JSON.stringify(value));
    window.dispatchEvent(new Event('orbit:apply-guide'));
  },state);
  await progress({step:1,completed:false});
  assert.equal(await primary.innerText(),'Continue setup');
  await progress({completed:true});
  assert.equal(await primary.innerText(),'Choose roles');
  assert.equal(await surface.getByRole('link',{name:'Try practice application',exact:true}).getAttribute('href'),'#demo-application');
  await progress({completed:true});
  const review=surface.getByRole('button',{name:'Review setup',exact:true});
  assert.equal(await review.count(),1);
  assert.equal(await review.getAttribute('aria-describedby'),'apply-alternative');
  assert.equal(await review.locator('#apply-alternative').count(),1);
  assert.equal(await surface.getByRole('link',{name:'Your profile',exact:true}).getAttribute('href'),'#profile/application');
  assert.equal(await surface.getByText(/Chrome is connected/i).count(),0);
  await page.reload();
  await primary.waitFor();
  assert.equal(await primary.innerText(),'Choose roles');
  await page.setViewportSize({width:320,height:700});
  for(const control of await surface.locator('a,button').all()){
    const box=await control.boundingBox();
    assert.ok(box.height>=44 && box.x>=0 && box.x+box.width<=320);
  }
  assert.equal(await page.getByRole('link',{name:'Search employer job boards'}).count(),0);
  assert.deepEqual(writes,[]);
});

test('a first résumé starts the setup, which counts its questions only once it has read the file',async t=>{
  const {page,base}=await fixture(t);
  await page.goto(base+'/app/#auto-apply');
  const dialog=page.getByRole('dialog'),next=dialog.getByRole('button',{name:'Continue'}),count=dialog.locator('.first-count');
  await dialog.getByRole('heading',{name:'Add your résumé'}).waitFor();
  assert.ok(await next.isDisabled());
  assert.equal(await count.count(),0);
  await dialog.locator('input[type=file]').setInputFiles(resumeFile('lee@example.test'));
  await dialog.getByText('Use a different file').waitFor();
  assert.ok(await next.isEnabled());
  await next.click();
  await count.waitFor();
});

test('the Apply page shows a résumé added during setup without a reload',async t=>{
  const {page,base}=await fixture(t);
  let saved=null;
  await page.route('**/api/profile/resume',route=>route.fulfill({json:{resume:saved}}));
  await page.goto(base+'/app/#auto-apply');
  await page.getByRole('dialog').getByRole('button',{name:'Set up later'}).click();
  await page.getByText('Add a résumé or enter your details').waitFor();
  saved={filename:'Lee Park.pdf'};
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:apply-guide')));
  await page.getByText('On file · Lee Park.pdf').waitFor();
});

test('setup reads the résumé on file with the signed-in account, and a failed read can be retried',async t=>{
  const {page,base}=await fixture(t),saved=resumeFile('lee@example.test'),seen=[];
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'care'})).toString('base64url')+'.test';
  let fail=true;
  await page.route('**/api/profile/resume',route=>route.fulfill({json:{resume:{filename:'Lee 100% Resume.docx'}}}));
  await page.route('**/api/profile/resume/content',route=>{
    seen.push(route.request().headers().authorization);
    // The real endpoint refuses a request without the account's bearer.
    if(seen.at(-1)!=='Bearer '+token)return route.fulfill({status:401,json:{error:'Sign in to download the resume on file'}});
    if(fail){fail=false;return route.fulfill({status:503,json:{}});}
    return route.fulfill({contentType:saved.mimeType,body:saved.buffer});
  });
  await page.goto(base+'/app/#auto-apply');
  const dialog=page.getByRole('dialog');
  await dialog.getByText('Lee 100% Resume.docx').waitFor();
  await dialog.getByRole('button',{name:'Continue'}).click();
  await dialog.getByText(/couldn’t open the résumé on file/).waitFor();
  await dialog.getByRole('button',{name:'Continue'}).click();
  await dialog.getByText(/couldn’t open the résumé on file/).waitFor({state:'detached'});
  assert.deepEqual(seen,['Bearer '+token,'Bearer '+token]);
});
