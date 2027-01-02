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

async function workspace(t,{chrome:inChrome=null,isNew=false,name='',resume=null,details={},version=0,linkedin=null,viewport={width:1280,height:900},positions=[]}={}){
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
      desktopOutreachEnabled:true,desktopFirstResearch:true,gmailSendEnabled:true,ownProfileEnabled:Boolean(linkedin)});
    if(path==='/api/workspace/own-profile')return linkedin.start?reply(...linkedin.start):reply({id:'11111111-1111-4111-8111-111111111111',state:'working'},201);
    if(path.startsWith('/api/workspace/own-profile/'))return reply(linkedin.answers.length>1?linkedin.answers.shift():linkedin.answers[0]);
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
    if(path==='/api/profile/resume/content')return route.fulfill({contentType:'application/pdf',body:db.resumePdf || '%PDF-1.4'});
    if(path==='/api/workspace/resume-positions')return reply({positions});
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
  if(inChrome){
    await context.exposeFunction('orbitInChrome',message=>inChrome(message));
    await context.addInitScript(()=>{window.chrome??={};Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{sendMessage(to,message,done){window.orbitInChrome(message).then(done);}}});});
  }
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
  assert.equal(await rows.count(),11);
  for(let index=0;index<11;index++){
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
  assert.equal(seen.size,10);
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

// Orbit for Chrome as the page sees it: answers stay there, one place each.
function orbitInChrome({level=2,answered={},setUp=true,jobs=[]}={}){
  const messages=[],kept=setUp?{workAuthorizedUS:'yes',needsSponsorship:'no',workLocations:['New York','Boston'],gender:'decline',...answered}:{},state={level,jobs,off:['agreeToTerms']};
  const reply=message=>{
    messages.push(message);
    if(message.type==='orbit-installed-ping')return {installed:true,extensionId:'a'.repeat(32),releaseId:'0.11.20',capabilities:{unifiedWorkspace:1,applicationSetup:state.level}};
    if(message.type==='orbit-application-setup-status'){
      const {gender,...shown}=kept;
      return {checked:true,answered:[...Object.keys(shown).filter(key=>shown[key]),...(gender?['selfIdentification']:[]),...(state.jobs.length?['workExperience']:[])],off:state.off,hasResume:setUp,hasTranscript:false,
        ...(message.values && state.level>=2?{values:{...shown,workExperience:state.jobs,resume:'Sam.pdf',transcript:''}}:{})};
    }
    if(message.type==='orbit-application-setup'){
      if(state.fail)return {error:state.fail};
      for(const [key,value] of Object.entries(message.answers))if(key==='workExperience')state.jobs=value;else kept[key]=key==='workLocations'?value.split('\n'):value;
      return {saved:true};
    }
    if(message.type==='orbit-apply-queue' && state.forms)return {jobs:state.forms};
    return {error:'Not here.'};
  };
  return {reply,messages,kept,state,saved:()=>messages.filter(message=>message.type==='orbit-application-setup')};
}
test('Settings shows every Auto Apply answer, and each is changed in its row',async t=>{
  const orbit=orbitInChrome({jobs:[{title:'Intern',employer:'Example Partners',startDate:'2025-06',endDate:'2025-08'}]});
  const {writes,errors,open,shot}=await workspace(t,{name:'Sam Example',details:{firstName:'Sam',lastName:'Example'},version:3,chrome:orbit.reply});
  const page=await open('settings');
  await page.getByRole('navigation',{name:'Your applications'}).getByRole('link',{name:/^Auto Apply/}).click();
  await page.getByRole('heading',{level:1,name:'Auto Apply'}).waitFor();
  const group=name=>page.getByRole('group',{name,exact:true}),pressed=name=>group(name).locator('[aria-pressed=true]').allInnerTexts();
  await group('Are you 18 or older?').waitFor();
  assert.deepEqual(await pressed('Will you now or in the future need visa sponsorship?'),['No']);
  assert.deepEqual(await pressed('Are you authorized to work in the United States?'),['Yes']);
  assert.equal(await page.getByLabel('Where would you like to work?').inputValue(),'New York\nBoston');
  await page.getByText('Example Partners',{exact:true}).waitFor();
  assert.deepEqual(await pressed('Are you 18 or older?'),[]);
  await shot(page,'settings-apply-answered');
  await group('Are you 18 or older?').getByRole('button',{name:'Yes'}).click();
  await page.getByLabel('Where do you usually find jobs?').selectOption('linkedin');
  await page.getByLabel('Where would you like to work?').fill('Chicago');await page.getByLabel('Where would you like to work?').blur();
  await page.waitForFunction(()=>!document.querySelector('.apply-answers').innerText.includes('Saving…'));
  assert.deepEqual(orbit.saved().map(message=>[message.expectedVersion,message.answers]),[[3,{over18:'yes'}],[3,{howHeard:'linkedin'}],[3,{workLocations:'Chicago'}]]);
  // A second press takes the answer back; a refusal puts the old one back and says why.
  await group('Are you 18 or older?').getByRole('button',{name:'Yes'}).click();
  await page.waitForFunction(()=>!document.querySelector('.apply-answers').innerText.includes('Saving…'));
  assert.equal(orbit.kept.over18,'');
  orbit.state.fail='Your details changed in another tab. Reload Orbit and try again.';
  await group('Will you now or in the future need visa sponsorship?').getByRole('button',{name:'Yes'}).click();
  await page.getByText('Your details changed in another tab.').waitFor();
  assert.deepEqual(await pressed('Will you now or in the future need visa sponsorship?'),['No']);
  // A voluntary answer is not shown again, and nothing here goes to the account.
  assert.equal(await page.getByLabel('What is your gender?').inputValue(),'');
  await page.getByText(/^You have answers saved in Chrome/).waitFor();
  assert.deepEqual(writes,[]);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await shot(page,'settings-apply-phone');
  assert.deepEqual(errors,[]);
});
test('Auto Apply in Settings says what is missing: no Orbit, an older one, or no setup yet',async t=>{
  const older=orbitInChrome({level:1}),{open,shot}=await workspace(t,{version:1,chrome:older.reply}),page=await open('settings/apply');
  await page.getByText('Chrome still runs an older Orbit').waitFor();
  const choice=name=>page.getByRole('group',{name,exact:true}).getByRole('button',{name:'Yes'});
  assert.ok(await choice('Are you 18 or older?').isDisabled());assert.ok(await choice('Are you willing to relocate?').isEnabled());
  await shot(page,'settings-apply-older');
  older.state.level=2;await button(page,'Check again').click();
  await page.waitForFunction(()=>!document.body.innerText.includes('older Orbit'));
  assert.ok(await choice('Are you 18 or older?').isEnabled());
  const fresh=orbitInChrome({setUp:false}),second=await workspace(t,{version:1,chrome:fresh.reply}),empty=await second.open('settings/apply');
  await button(empty,'Set up Auto Apply').click();await empty.getByRole('dialog').waitFor();
  const without=await (await workspace(t,{})).open('settings/apply');
  assert.equal(await without.getByRole('link',{name:'Connect Chrome'}).getAttribute('href'),'#settings/auto-apply/chrome');
  assert.ok(await without.getByRole('group',{name:'Are you 18 or older?'}).getByRole('button',{name:'Yes'}).isDisabled());
});
test('Jobs on the résumé reach Chrome by themselves for somebody who set up Apply before',async t=>{
  const positions=[{title:'Private Equity Intern',employer:'Example Partners',location:'',startDate:'2025-06',endDate:'2025-08',current:false,description:''},{title:'Analyst',employer:'Sample Ventures',location:'',startDate:'2024-09',endDate:'',current:true,description:''}];
  const orbit=orbitInChrome(),{open,writes,errors}=await workspace(t,{version:2,resume:{filename:'Sam.doc',updatedAt:'2027-01-01'},chrome:orbit.reply,positions});
  const page=await open('settings/apply');
  await page.getByText('Example Partners, Sample Ventures',{exact:true}).waitFor();
  assert.deepEqual(orbit.saved().map(message=>message.answers),[{workExperience:positions}]);
  await page.reload();await page.getByText('Example Partners, Sample Ventures',{exact:true}).waitFor();
  assert.equal(orbit.saved().length,1);
  // Read once more when the person asks.
  await button(page,'Read again').click();
  await page.waitForFunction(()=>!document.body.innerText.includes('Reading your résumé'));
  assert.equal(orbit.saved().length,2);
  assert.deepEqual(writes.map(write=>write.path),['/api/workspace/resume-positions','/api/workspace/resume-positions']);assert.deepEqual(errors,[]);
});

test('GPA and college start come from the résumé, stay as the person changed them, and have a place in Settings',async t=>{
  const jobs=[{title:'Intern',employer:'Example Partners',startDate:'2025-06',endDate:'2025-08'}],orbit=orbitInChrome({jobs});
  const {db,open,writes,errors,shot}=await workspace(t,{version:2,resume:{filename:'Sam.pdf',updatedAt:'2027-01-02'},chrome:orbit.reply});
  const maker=await open('home');
  await maker.setContent('<h1>Sam Example</h1><p>EDUCATION</p><p>New York University, Aug 2023 - May 2027</p><p>Bachelor of Arts in Economics, GPA: 3.83/4.00</p><p>EXPERIENCE</p><p>Example Partners</p>');
  db.resumePdf=await maker.pdf();await maker.close();
  const page=await open('settings/apply'),gpa=page.getByLabel('GPA',{exact:true}),start=page.getByLabel('When you started college');
  await page.waitForFunction(()=>document.querySelector('[aria-label=GPA]')?.value==='3.83 / 4.00');
  assert.equal(await start.inputValue(),'2023-08');
  assert.deepEqual(orbit.saved().map(message=>message.answers),[{gpa:'3.83',gpaScale:'4.00',educationStart:'2023-08'}]);
  assert.deepEqual(writes,[],'The jobs were there already: nothing is read by the AI again');
  await shot(page,'settings-apply-gpa');
  await gpa.fill('about 4');await gpa.blur();
  await page.getByText('Write it like 3.8 / 4.0.').waitFor();
  assert.equal(orbit.saved().length,1);
  await gpa.fill('3.9 / 4.0');await gpa.blur();
  await page.waitForFunction(()=>!/Saving…|Write it like/.test(document.querySelector('.apply-answers').innerText));
  assert.equal(orbit.kept.gpa,'3.9');
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('[aria-label=GPA]')?.value==='3.9 / 4.0');
  assert.equal(orbit.saved().length,2);assert.deepEqual(errors,[]);
});

test('forms that stopped on a question go on once an answer is saved in Settings and the person leaves',async t=>{
  const orbit=orbitInChrome({level:3}),{open,errors}=await workspace(t,{version:2,chrome:orbit.reply});
  const stop=(title,asks)=>({title,text:'',asks,auto:true});
  orbit.state.forms=[{scope:'asks',title:'A',status:'attention',stop:stop('2 questions for you',['SAT score?','Essay'])},{scope:'tick',title:'B',status:'attention',stop:stop('One thing to agree to',['I agree'])},
    {scope:'login',title:'C',status:'attention',stop:stop('Sign in to continue',[])},{scope:'done',title:'D',status:'review'}];
  const retried=()=>orbit.messages.filter(message=>message.type==='orbit-apply-queue' && message.action==='retry').map(message=>message.scope);
  let page=await open('settings/apply');
  await page.getByLabel('SAT total').waitFor();
  await page.evaluate(()=>{location.hash='home';});await page.getByLabel('SAT total').waitFor({state:'detached'});await page.waitForTimeout(300);
  assert.deepEqual(retried(),[],'nothing was answered: nothing starts');
  await page.evaluate(()=>{location.hash='settings/apply';});
  await page.getByLabel('SAT total').fill('1480');await page.getByLabel('SAT total').blur();
  await page.waitForFunction(()=>!document.querySelector('.apply-answers').innerText.includes('Saving…'));
  for(let i=0;i<40 && !orbit.kept.satTotal;i++)await page.waitForTimeout(50);
  assert.deepEqual(retried(),[],'the person may still be answering');
  await page.evaluate(()=>{location.hash='home';});
  for(let i=0;i<60 && !retried().length;i++)await page.waitForTimeout(50);
  assert.deepEqual(retried(),['asks']);
  assert.deepEqual(errors,[]);
});

test('SAT and ACT have a place in Settings: a score, its parts, or not taken',async t=>{
  const orbit=orbitInChrome({level:3}),{open,errors,shot}=await workspace(t,{version:2,chrome:orbit.reply}),page=await open('settings/apply');
  const total=page.getByLabel('SAT total'),math=page.getByLabel('SAT Math');
  await total.waitFor();assert.equal(await math.isVisible(),false);
  await total.fill('1480');await total.blur();await math.waitFor();
  await math.fill('780');await math.blur();
  await page.waitForFunction(()=>!document.querySelector('.apply-answers').innerText.includes('Saving…'));
  const act=page.locator('.apply-answer').filter({has:page.getByLabel('ACT composite')}),none=act.getByRole('button',{name:'Didn’t take it'});
  await none.click();await page.waitForFunction(()=>document.querySelectorAll('.apply-answer-test>[aria-pressed=true]').length===1);
  assert.deepEqual([orbit.kept.satTotal,orbit.kept.satMath,orbit.kept.actTotal],['1480','780','none']);
  await shot(page,'settings-apply-tests');
  orbit.state.fail='SAT total goes from 400 to 1600.';
  await total.fill('1700');await total.blur();await page.getByText('SAT total goes from 400 to 1600.').waitFor();
  assert.equal(await total.inputValue(),'1480');orbit.state.fail='';
  await page.reload();await math.waitFor();
  assert.deepEqual([await total.inputValue(),await math.inputValue(),await none.getAttribute('aria-pressed')],['1480','780','true']);
  await page.setViewportSize({width:390,height:800});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await shot(page,'settings-apply-tests-phone');
  const older=await (await workspace(t,{version:2,chrome:orbitInChrome().reply})).open('settings/apply');
  await older.getByLabel('GPA',{exact:true}).waitFor();assert.equal(await older.getByLabel('SAT total').count(),0,'an older Orbit would refuse the answer');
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
  // A question has no way around it. Only a missing Chrome can wait.
  await page.getByRole('heading',{name:'Find your first connection'}).waitFor();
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
  assert.equal(await page.getByRole('button',{name:/later|Explore|Skip/}).count(),0,'signing up, there is no skip');
  await shot(page,'first-choice');
  await page.evaluate(()=>{for(const [key,value] of [['unified-onboarding',JSON.stringify({choice:'tools'})],['outreach.deferred','1']])localStorage.setItem('orbit.web.first-run.member.'+key,value);});
  await page.reload();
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
  // Apply explains itself too. It asks for details only once a role is started.
  await panel.getByRole('heading',{name:'See who is hiring'}).waitFor();
  assert.equal(await page.getByRole('dialog').count(),0);
  await panel.getByRole('button',{name:'Skip'}).click();
  // A form never opens behind a card.
  for(const hash of ['settings/connections','settings/apply','settings/data','profile','profile/goals','settings/account']){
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
  await page.getByRole('dialog').getByRole('button',{name:'Close setup'}).click();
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

test('the own LinkedIn profile fills empty fields, and nothing is saved before the person says so',async t=>{
  const fields={firstName:'Samantha',lastName:'Lee',city:'New York City',school:'New York University',degree:'Bachelor of Arts',major:'Economics',graduationYear:'2027',linkedin:'https://www.linkedin.com/in/sam-lee'};
  const linkedin={answers:[{state:'working'},{state:'ready',fields}]};
  const {db,writes,errors,open,shot}=await workspace(t,{name:'Sam Lee',version:1,details:{firstName:'Sam',lastName:'Lee',school:'NYU'},linkedin});
  const page=await open('profile'),fill=page.getByRole('button',{name:'Fill in from LinkedIn'});
  await fill.click();
  await page.getByText('Orbit is reading your profile in its own Chrome window.').waitFor();
  assert.equal(await fill.isDisabled(),true);
  await shot(page,'linkedin-reading');
  await page.getByText(/^Check 5 suggested fields before saving\./).waitFor();
  const value=name=>page.locator('input[name='+name+']').inputValue();
  // What the person already said stays.
  assert.deepEqual([await value('firstName'),await value('school'),await value('city'),await value('major'),await value('graduationYear'),await value('linkedin')],['Sam','NYU','New York City','Economics','2027',fields.linkedin]);
  assert.equal(await page.locator('.list-row:has(input[name=city]) .list-label').evaluate(node=>getComputedStyle(node,'::after').content),'" · from LinkedIn"');
  await button(page,'Review LinkedIn suggestions').waitFor();
  await shot(page,'linkedin-suggestions');
  assert.equal(writes.some(write=>write.method==='PUT'),false);
  await button(page,'Discard suggestions').click();
  await page.getByText('Suggestions removed.',{exact:true}).waitFor();
  assert.equal(await value('city'),'');
  await fill.click();
  await page.getByText(/^Check 5 suggested fields/).waitFor();
  await button(page,'Save').click();
  await page.waitForURL(/#settings$/);
  assert.deepEqual([db.details.profile.firstName,db.details.profile.school,db.details.profile.graduationYear,db.details.profile.linkedin],['Sam','NYU','2027',fields.linkedin]);
  assert.deepEqual(errors,[]);
});

test('a LinkedIn profile that cannot be read says what to do, and older servers do not offer it',async t=>{
  const linkedin={start:[{code:'chrome',error:'Connect Orbit for Chrome first.'},409],answers:[{state:'stopped',error:'Sign in to LinkedIn in Chrome, then try again.'}]};
  const {open,errors,shot}=await workspace(t,{name:'Sam Lee',linkedin});
  const page=await open('profile'),fill=page.getByRole('button',{name:'Fill in from LinkedIn'});
  await fill.click();
  await page.getByText('Connect Orbit for Chrome first.').waitFor();
  await shot(page,'linkedin-no-chrome');
  assert.equal(await page.getByRole('link',{name:'Connect Chrome'}).getAttribute('href'),'#settings/connections');
  delete linkedin.start;
  await fill.click();
  await page.getByText('Sign in to LinkedIn in Chrome, then try again.').waitFor();
  assert.equal(await page.getByRole('link',{name:'Connect Chrome'}).count(),0);
  assert.equal(await fill.isEnabled(),true);
  assert.deepEqual(errors,[]);
  const without=await workspace(t,{name:'Sam Lee'}),old=await without.open('profile');
  await old.getByText('Add your résumé and Orbit fills in what it finds.').waitFor();
  assert.equal(await old.getByRole('button',{name:'Fill in from LinkedIn'}).count(),0);
});

test('Apply and HireVue lead through their own setup and on to the other sections',async t=>{
  const {errors,open,shot}=await workspace(t,{isNew:true});
  let page=await open('');
  await page.getByRole('button',{name:/Fill a job application/}).click();
  await page.waitForURL('**/#auto-apply');
  await page.getByRole('heading',{name:'Add your résumé'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Set up later'}).count(),0,'chosen first, it is not put off');
  await shot(page,'apply-first');
  const other=await workspace(t,{isNew:true});
  page=await other.open('');
  await page.getByRole('button',{name:/Get answers in a HireVue/}).click();
  await page.waitForURL('**/#practice-interview');
  await page.getByRole('heading',{name:'Try HireVue'}).waitFor();
  await page.getByRole('button',{name:'Open HireVue'}).waitFor();
  await other.shot(page,'hirevue-first');
  assert.equal(await page.getByRole('button',{name:'Skip tutorial'}).count(),0,'chosen first, it is not skipped');
  // The steps themselves need a shared screen; this ends them the way "Finish" does.
  await page.evaluate(async()=>{const {lesson}=await import('/app/practice-interview.js');lesson.remember('member');lesson.end();lesson.leave();});
  await page.waitForURL('**/#outreach');
  await page.locator('.workspace-feature-panel').getByRole('heading',{name:'Tell Orbit who to meet'}).waitFor();
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.deepEqual([...errors,...other.errors],[]);
});
