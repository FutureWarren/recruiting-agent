// Settings after the desktop, and an onboarding that remembers, continues and
// covers every section. Isolated API fixture; nothing leaves this machine.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import nodeTest from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const { serve }=await import('./static-server.mjs');
const test=(name,run)=>nodeTest(name,{timeout:45000},run);
const shots=process.env.ORBIT_SCREENSHOT_DIR;

async function workspace(t,{isNew=false,name='',resume=null,details={},version=0,viewport={width:1280,height:900}}={}){
  const server=await serve(),browser=await chromium.launch();
  t.after(async()=>{await browser.close();await server.close();});
  const context=await browser.newContext({viewport});
  context.setDefaultTimeout(6000);
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'member'})).toString('base64url')+'.test';
  await context.addInitScript(token=>sessionStorage.setItem('orbit.web.session.v1',token),token);
  const errors=[],writes=[];
  const db={profile:{name,goal:'',preferences:'',savedGoals:[]},details:{accountId:'member',version,profileSyncEnabled:false,profile:details},
    eligible:{outreach:isNew,'auto-apply':isNew},outreach:{emailTemplate:null,attachResume:false},resume};
  await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,read=req.method()==='GET',reply=(json,status=200)=>route.fulfill({json,status});
    if(url.origin!==server.base)return route.abort();
    if(!path.startsWith('/api/'))return route.continue();
    const body=read?null:req.postDataJSON();
    if(!read)writes.push({path,method:req.method(),body});
    if(path==='/api/workspace/config')return reply({enabled:true,plannerEnabled:true,releaseId:'0.10.1',extensionId:'a'.repeat(32),applicationProfileEnabled:true,
      desktopOutreachEnabled:true,desktopFirstResearch:true,gmailSendEnabled:true});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/me')return reply({account:{email:'sam@example.test',plan:'free',credits:{remaining:200},onboardingCompleted:!isNew}});
    if(path==='/api/workspace/profile'){
      if(!read){
        for(const key of ['name','goal','preferences'])if(body.expectedProfile[key]!==db.profile[key])return reply({error:'Changed'},409);
        const {expectedProfile,onboardingProduct,...values}=body;
        Object.assign(db.profile,values);
        if(onboardingProduct)db.eligible[onboardingProduct]=false;
      }
      return reply({profile:db.profile,firstRunEligible:isNew && !db.profile.name,firstRunEligibleByProduct:db.eligible});
    }
    if(path==='/api/workspace/application-profile'){
      if(!read){
        if(body.expectedVersion!==db.details.version)return reply({error:'Changed'},409);
        db.details={...db.details,version:db.details.version+1,profile:body.profile || {},profileSyncEnabled:body.consent===true || db.details.profileSyncEnabled};
        db.profile.name=[db.details.profile.firstName,db.details.profile.lastName].filter(Boolean).join(' ') || db.profile.name;
      }
      return reply(db.details);
    }
    if(path==='/api/profile/resume')return reply({resume:db.resume});
    if(path==='/api/workspace/outreach-defaults'){
      if(!read)db.outreach=body.outreach;
      return reply({outreach:db.outreach,resume:db.resume});
    }
    if(path==='/api/tracker/gmail/status')return reply({status:'not_connected'});
    if(path==='/api/extension-beta/state')return reply({status:'Stopped'});
    if(path==='/api/workspace/tasks')return reply({tasks:[]});
    if(path==='/api/tracker/contacts')return reply({contacts:[]});
    if(path==='/api/tracker/summary')return reply({contacts:0,viewCounts:{all:0}});
    if(path==='/api/tracker/config')return reply({enabled:true});
    if(path==='/api/tracker/analytics')return reply({timezone:'UTC',totals:{contacts:0,replyRate:null},activity:[],channels:[],coverage:{}});
    return reply({},404);
  });
  const open=async hash=>{
    const page=await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(server.base+'/app/'+(hash?'#'+hash:''));
    return page;
  };
  const shot=async(page,name)=>{if(shots){await mkdir(shots,{recursive:true});await page.waitForTimeout(350);await page.screenshot({path:join(shots,name+'.png'),fullPage:true});}};
  return {db,writes,errors,open,shot};
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});

test('Settings is one overview and every row opens a page of its own',async t=>{
  const {db,errors,open,shot}=await workspace(t,{name:'Sam Example',details:{firstName:'Sam',lastName:'Example'},version:1});
  const page=await open('settings');
  const card=page.getByRole('region',{name:'Complete your profile'});
  await card.getByText('20%').waitFor();
  await card.getByText(/never prevent you from running Orbit/).waitFor();
  await shot(page,'settings');
  const rows=page.locator('.settings-destination'),seen=new Map();
  assert.equal(await rows.count(),10);
  for(let index=0;index<10;index++){
    const row=rows.nth(index),href=await row.getAttribute('href');
    if(!href.startsWith('#') || href==='#billing')continue;
    const title=await row.locator('strong').innerText();
    await row.click();
    await page.waitForURL('**/'+href);
    await page.getByRole('heading',{level:1,name:title}).waitFor();
    const text=await page.locator('.settings-topic').innerText();
    assert.ok(![...seen.values()].includes(text),title+' repeats another page');
    seen.set(title,text);
    assert.equal(await page.locator('.settings-topic input[type=checkbox]:not([role=switch])').count(),0,title+' has nothing to tick');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await shot(page,href.slice(1).replace('/','-'));
    await page.locator('.settings-back').click();
    await page.waitForURL('**/#settings');
    await rows.first().waitFor();
  }
  assert.equal(seen.size,8);
  // Filling it in moves the card, and a complete profile no longer shows it.
  await card.getByRole('link',{name:/Career interests/}).click();
  await button(page,'Consulting').click();await button(page,'Technology').click();
  await shot(page,'goals-chosen');
  await button(page,'Save goals').click();
  await card.getByText('40%').waitFor();
  assert.equal(db.profile.goal,'Consulting, Technology');
  await card.getByRole('link',{name:/Personal details/}).click();
  await page.waitForFunction(()=>document.querySelector('[name=firstName]')?.value==='Sam');
  await page.getByLabel('School',{exact:true}).fill('NYU');
  await page.getByLabel('Graduation year',{exact:true}).fill('2027');
  await button(page,'Save').click();
  await card.getByText('80%').waitFor();
  await shot(page,'settings-80');
  db.resume={filename:'sam.pdf',version:'e'.repeat(64)};
  await page.reload();
  await page.locator('.settings-destination').first().waitFor();
  await page.waitForTimeout(300);
  assert.equal(await card.count(),0);
  // The style page keeps the school that onboarding stores in the same field.
  db.profile.preferences='School: NYU';
  await page.evaluate(()=>{location.hash='profile/writing';});
  const words=page.getByLabel('Your instructions');
  await words.waitFor();
  assert.equal(await words.inputValue(),'');
  await button(page,'Formal').click();
  await button(page,'Save').click();
  for(let i=0;i<60 && !db.profile.preferences.includes('formally');i++)await page.waitForTimeout(50);
  assert.match(db.profile.preferences,/^School: NYU\nWrite formally/);
  assert.deepEqual(errors,[]);
});

test('Onboarding answers are in the profile at once, and coming back continues with the next question',async t=>{
  const {db,writes,errors,open,shot}=await workspace(t,{isNew:true});
  let page=await open('');
  await page.getByRole('button',{name:/Find people to email/}).click();
  await page.getByLabel('Your name',{exact:true}).fill('Sam van Example');
  await button(page,'Continue').click();
  await page.getByLabel('Your university').fill('New York University');
  await button(page,'Continue').click();
  await page.getByRole('heading',{name:'Which industry interests you?'}).waitFor();
  for(let i=0;i<60 && db.details.profile.school!=='New York University';i++)await page.waitForTimeout(50);
  assert.deepEqual(db.details.profile,{firstName:'Sam van',lastName:'Example',school:'New York University'});
  assert.equal(db.details.profileSyncEnabled,false,'Answering a question shares nothing with Chrome');
  assert.ok(writes.every(write=>write.body.onboardingProduct===undefined));
  await page.close();
  // Halfway through: opening Orbit on another page picks the questions up again.
  page=await open('network');
  await page.getByRole('heading',{name:'Which industry interests you?'}).waitFor();
  assert.equal(new URL(page.url()).hash,'#outreach');
  await shot(page,'onboarding-continued');
  await button(page,'Consulting').click();
  for(let i=0;i<60 && db.profile.goal!=='Consulting';i++)await page.waitForTimeout(50);
  assert.equal(db.profile.goal,'Consulting');
  // "Set up later" ends it. The answers stay, and nothing asks again.
  await button(page,'Finish setup later').click();
  await page.close();
  page=await open('network');
  await page.locator('.network-page, .network-empty').first().waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(new URL(page.url()).hash,'#network');
  await page.evaluate(()=>{location.hash='profile';});
  await page.waitForFunction(()=>document.querySelector('[name=school]')?.value==='New York University');
  assert.equal(await page.locator('[name=firstName]').inputValue(),'Sam van');
  assert.equal(await page.locator('[name=lastName]').inputValue(),'Example');
  await shot(page,'profile-prefilled');
  assert.deepEqual(errors,[]);
});

test('Every section explains itself once after sign-up, and leads to the next one',async t=>{
  const {errors,open,shot}=await workspace(t,{isNew:true});
  let page=await open('');
  await page.getByRole('button',{name:/Explore tools/}).click();
  const panel=page.locator('.workspace-feature-panel');
  const finish=async()=>{for(;;){const next=panel.locator('button').filter({hasText:/^(Next|Done)/}).last(),label=await next.innerText();if(label!=='Next →'){await next.click();return label;}await next.click();}};
  await page.evaluate(()=>{location.hash='outreach';});
  await panel.getByRole('heading',{name:'Tell Orbit who to meet'}).waitFor();
  await shot(page,'tour-networking');
  assert.equal(await finish(),'Next: Tracker →');
  await page.waitForURL('**/#network');
  await panel.getByRole('heading',{name:'Two sheets, one place'}).waitFor();
  await shot(page,'tour-tracker');
  assert.equal(await finish(),'Next: Apply →');
  await page.waitForURL('**/#auto-apply');
  // Apply asks its own questions first. Putting them off also puts off its tour.
  await page.getByRole('dialog').getByRole('button',{name:'Set up later'}).click();
  await page.waitForTimeout(300);
  assert.equal(await panel.isVisible(),false);
  // A form never opens behind a card.
  for(const hash of ['settings/connections','profile','profile/goals','settings/account']){
    await page.evaluate(hash=>{location.hash=hash;},hash);
    await page.locator('.settings-topic h1').waitFor();
    await page.waitForTimeout(300);
    assert.equal(await panel.isVisible(),false,hash);
  }
  // Each opens by itself only once.
  await page.evaluate(()=>{location.hash='network';});
  await page.locator('.network-page, .network-empty').first().waitFor();
  await page.waitForTimeout(300);
  assert.equal(await panel.isVisible(),false);
  assert.deepEqual(errors,[]);
});

test('Someone who closed the welcome is left alone',async t=>{
  const {open}=await workspace(t,{isNew:true});
  const page=await open('');
  await page.getByRole('dialog').getByRole('button',{name:'Set up later'}).click();
  for(const hash of ['network','settings','outreach']){
    await page.evaluate(hash=>{location.hash=hash;},hash);
    await page.waitForTimeout(350);
    assert.equal(await page.locator('.workspace-feature-panel').isVisible(),false,hash);
    assert.equal(await page.locator('dialog[open]').count(),0,hash);
  }
});

test('Settings fit a phone and the dark theme',async t=>{
  const {errors,open,shot}=await workspace(t,{name:'Sam Example',details:{firstName:'Sam',lastName:'Example',school:'NYU'},version:1,viewport:{width:390,height:844}});
  const page=await open('settings');
  await page.evaluate(()=>window.orbitAppearance.set('dark'));
  for(const hash of ['settings','profile','profile/goals','settings/connections','settings/gmail']){
    await page.evaluate(hash=>{location.hash=hash;},hash);
    await page.locator('.settings-page h1').waitFor();
    if(hash==='profile')await page.waitForFunction(()=>document.querySelector('[name=school]')?.value==='NYU');
    await shot(page,'phone-dark-'+hash.replace('/','-'));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,hash);
  }
  assert.deepEqual(errors,[]);
});
