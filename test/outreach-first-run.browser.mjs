import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT = 'dist-web';
const { serve } = await import('./static-server.mjs');
const id='c498deab-361a-4c7b-aba2-35003cc3de52';
const profileUrl='https://www.linkedin.com/in/example-alum';

async function setupBrowser(t){
  const server=await serve();
  let browser;
  t.after(async()=>{
    try{await browser?.close();}
    finally{await server.close();}
  });
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  return {server,browser};
}

test('The test server releases a pending page request on teardown',{timeout:5000},async t=>{
  const {base,close}=await serve();
  const url=new URL(base);
  const socket=connect(Number(url.port),url.hostname);
  t.after(()=>socket.destroy());
  await once(socket,'connect');
  // An in-flight page can close while a second browser tab is still loading.
  socket.write('GET /app/ HTTP/1.1\r\nHost: localhost\r\n');
  await close();
});

test('A returning unfinished alumni intake resumes, lets the user edit or defer, and requires a final click before a single research-only task',async t=>{
  const {server,browser}=await setupBrowser(t);
  const context=await browser.newContext({viewport:{width:390,height:844}});
  context.setDefaultTimeout(6500);
  const token='header.'+Buffer.from(JSON.stringify({sub:'first-user'})).toString('base64url')+'.fixture';
  await context.addInitScript(token=>sessionStorage.setItem('orbit.web.session.v1',token),token);
  let page=await context.newPage();
  const calls=[], profileWrites=[], planRequests=[], taskRequests=[], unexpected=[];
  const firstRunEligibleByProduct={'auto-apply':true,outreach:true};
  let profile={name:'',goal:'',preferences:'',savedGoals:[]},task;
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method();
    if(url.origin!==server.base)return route.abort();
    if(!path.startsWith('/api/'))return route.continue();
    const send=(json,status=200)=>route.fulfill({json,status});
    if(method!=='GET')calls.push(path);
    if(path==='/api/workspace/config')return send({enabled:true,plannerEnabled:true,outreachPreparationEnabled:true});
    if(path==='/api/auth/config')return send({accountsEnabled:true});
    if(method==='GET' && path==='/api/tracker/gmail-agent/capability')return send({enabled:false});
    if(method==='GET' && path==='/api/profile/resume')return send({resume:null});
    if(path==='/api/me')return send({account:{onboardingCompleted:false}});
    if(path==='/api/workspace/outreach-preparation/pending')return send({id:null});
    if(path==='/api/workspace/profile'){
      if(method==='PUT'){
        const {expectedProfile,onboardingProduct,...values}=req.postDataJSON();
        if(Object.keys(profile).some(key=>JSON.stringify(expectedProfile[key])!==JSON.stringify(profile[key]))) {
          return send({error:'The profile has changed.'},409);
        }
        // Answers are kept as they are given. Only the final click finishes onboarding.
        if(onboardingProduct){
          assert.equal(onboardingProduct,'outreach');
          firstRunEligibleByProduct[onboardingProduct]=false;
        }
        profileWrites.push({onboardingProduct,...values});
        Object.assign(profile,values);
      }
      return send({profile,firstRunEligible:!profile.name,firstRunEligibleByProduct});
    }
    if(path==='/api/workspace/tasks' && method==='GET')return send({tasks:task?[task]:[]});
    if(path==='/api/workspace/plan'){
      const {firstResearch}=req.postDataJSON();
      planRequests.push(firstResearch);
      return send({query:firstResearch.school+' '+firstResearch.industry,qualificationCriteria:[{field:'education',value:firstResearch.school}],
        goal:'Find one alum of '+firstResearch.school,planSignature:'f'.repeat(64)});
    }
    if(path==='/api/workspace/tasks' && method==='POST'){
      const body=req.postDataJSON();
      taskRequests.push(body);
      task={id,kind:'web_people_search',status:'completed',stage:'results',goal:body.goal,firstResearch:body.firstResearch,people:[{
        name:'Alex Example',title:'Designer',profileUrl,evidence:[{field:'education',quote:body.firstResearch.school,sourceUrl:profileUrl}],
        qualification:{status:'matched',criteria:[{field:'education',value:body.firstResearch.school,status:'met',evidenceIndex:0}]}
      }]};
      // A committed task whose first HTTP receipt is lost.
      if(taskRequests.length===1)return route.abort();
      return send({task});
    }
    if(path==='/api/workspace/tasks/'+id)return send({task});
    if(path==='/api/workspace/tasks/'+id+'/outreach')return send({drafts:[]});
    // Opening Apply setup reads (never writes) the saved application details.
    if(path==='/api/workspace/application-profile' && method==='GET')return send({},404);
    // The Apply page reads the open roles and the person's own list.
    if(['/api/workspace/job-lists','/api/workspace/application-tracker'].includes(path) && method==='GET')return send({},404);
    unexpected.push([path,method]);return send({},404);
  });
  await page.goto(server.base+'/app/#details/outreach');
  const main=page.getByRole('main');
  await page.getByRole('heading',{name:'What’s your name?'}).waitFor();
  await page.getByLabel('Your name',{exact:true}).fill('Sam Example');
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByLabel('Your university').fill('First University');
  await page.getByRole('button',{name:'I have something specific in mind'}).click();
  await page.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
  await page.getByRole('link',{name:'Continue your first alumni search'}).click();
  assert.equal(await page.getByLabel('Your university').inputValue(),'First University');
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('heading',{name:'Which industry interests you?'}).waitFor();
  await page.close();
  page=await context.newPage();
  await page.goto(server.base+'/app/');
  await page.getByRole('heading',{name:'Which industry interests you?',exact:true}).waitFor();
  await page.getByRole('button',{name:'Consulting',exact:true}).click();
  await page.getByRole('button',{name:'Edit School'}).click();
  await page.getByLabel('Your university').fill('Example University');
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByLabel('Or type your own').fill('Industrial design');
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('heading',{name:'Ready to meet your first connection?'}).waitFor();
  for(let i=0;i<50 && profile.goal!=='Industrial design';i++)await page.waitForTimeout(50);
  assert.ok(calls.every(path=>path==='/api/workspace/profile'),'Only the profile is written before the final click');
  assert.ok(profileWrites.length && profileWrites.every(write=>write.onboardingProduct===undefined));
  assert.deepEqual([profile.name,profile.goal,profile.preferences],['Sam Example','Industrial design','School: Example University'],'Corrected answers replace the earlier ones');
  const kept=calls.length;
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  // A second tab can already be reviewing the same saved answers.
  const other=await context.newPage();
  await other.goto(server.base+'/app/#setup/outreach');
  await other.getByRole('heading',{name:'Ready to meet your first connection?'}).waitFor();
  await page.getByRole('button',{name:'Yes, start research'}).click();
  await page.locator('#notice.error').waitFor();
  await page.reload();
  await page.getByRole('button',{name:'Yes, start research'}).click();
  await page.getByRole('heading',{name:'You found your first connection.'}).waitFor();
  await page.getByText('School verified',{exact:true}).waitFor();
  assert.deepEqual(planRequests,[{school:'Example University',industry:'Industrial design'}]);
  assert.equal(taskRequests.length,2);
  assert.deepEqual(taskRequests[0],taskRequests[1]);
  assert.equal(taskRequests[0].prepareOutreach,undefined);
  assert.deepEqual(calls.slice(kept),['/api/workspace/profile','/api/workspace/plan','/api/workspace/tasks','/api/workspace/tasks']);
  assert.equal(profileWrites.at(-1).onboardingProduct,'outreach');
  assert.deepEqual(unexpected,[]);
  assert.equal(profile.name,'Sam Example');
  assert.equal(profile.goal,'Industrial design');
  assert.match(profile.preferences,/Example University/);
  await other.getByRole('button',{name:'Yes, start research'}).click();
  await other.getByRole('heading',{name:'You found your first connection.'}).waitFor();
  assert.equal(taskRequests.length,3);
  assert.deepEqual(taskRequests[2],taskRequests[0]);
  assert.deepEqual(unexpected,[]);
  const writesAfterResearch=[...calls];
  await page.getByRole('link',{name:'Finish for now'}).click();
  await page.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
  await page.reload();
  const repeat=page.getByRole('main').locator('a[href="#setup/outreach"]');
  await repeat.waitFor();
  const products=page.getByRole('navigation',{name:'Workspace tools'});
  await page.goto(server.base+'/app/#details/auto-apply');
  await page.getByRole('heading',{name:'Apply',exact:true}).waitFor();
  await page.getByRole('dialog').getByRole('button',{name:'Set up later'}).click();
  assert.equal(new URL(page.url()).hash,'#auto-apply');
  await page.getByRole('link',{name:'Your profile',exact:true}).click();
  await page.getByRole('heading',{name:'Personal details'}).waitFor();
  assert.equal(await page.getByLabel('Name',{exact:true}).inputValue(),'Sam Example');
  await page.goto(server.base+'/app/#outreach');
  await page.goto(server.base+'/app/#details/outreach');
  await page.getByRole('heading',{name:'Which industry interests you?'}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  assert.equal(await page.getByLabel('Your university').inputValue(),'Example University');
  await page.getByRole('button',{name:'Back',exact:true}).click();
  assert.equal(await page.getByLabel('Your name',{exact:true}).inputValue(),'Sam Example');
  assert.deepEqual(calls,writesAfterResearch);
  assert.deepEqual(unexpected,[]);
});

test('post-install onboarding respects a deferred setup across tabs and keeps explicit Getting started available',async t=>{
  const {server,browser}=await setupBrowser(t);
  const context=await browser.newContext();
  context.setDefaultTimeout(6000);
  const token='header.'+Buffer.from(JSON.stringify({sub:'install-user'})).toString('base64url')+'.fixture';
  await context.addInitScript(token=>sessionStorage.setItem('orbit.web.session.v1',token),token);
  const writes=[];
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==server.base)return route.abort();
    if(!path.startsWith('/api/'))return route.continue();
    if(req.method()!=='GET')writes.push(path);
    const reply=json=>route.fulfill({json});
    if(path==='/api/workspace/config')return reply({enabled:true,releaseId:'0.10.1',extensionId:'a'.repeat(32)});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/me')return reply({account:{onboardingCompleted:false}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'',goal:'',preferences:'',savedGoals:[]},firstRunEligible:true});
    if(path==='/api/workspace/application-profile')return reply({accountId:'install-user',profile:{}});
    if(path==='/api/workspace/tasks')return reply({tasks:[]});
    return reply({});
  });
  const installed=server.base+'/app/?orbitInstall=1#onboarding';
  const page=await context.newPage();
  await page.setViewportSize({width:360,height:800});
  await page.goto(installed);
  const dialog=page.getByRole('dialog');
  const tour=dialog.getByText('See how Orbit works',{exact:true});
  await tour.click();
  await dialog.getByRole('button',{name:'Apply',exact:true}).click();
  await dialog.getByRole('button',{name:/Autofill/}).click();
  assert.equal(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
  await tour.click();
  assert.deepEqual(writes,[],'The tour never starts a task.');
  await page.getByRole('button',{name:/Find people to email/}).click();
  const step=dialog.getByRole('progressbar',{name:'Onboarding question'});
  await step.waitFor();
  assert.equal(await step.getAttribute('aria-valuenow'),'1');
  assert.equal(await dialog.getByRole('button',{name:'Continue',exact:true}).isDisabled(),true);
  await page.getByLabel('Your name',{exact:true}).fill('  ');
  assert.equal(await dialog.getByRole('button',{name:'Continue',exact:true}).isDisabled(),true);
  await page.getByLabel('Your name',{exact:true}).fill('Taylor');
  assert.equal(await page.getByRole('button',{name:/later|Skip/}).count(),0);
  await page.getByRole('button',{name:'Close setup'}).click();
  await page.waitForURL(server.base+'/app/#outreach');
  const tab=await context.newPage();
  await tab.goto(installed);
  await tab.waitForURL(server.base+'/app/#outreach');
  await tab.reload();
  await tab.locator('#outreach-goal').waitFor();
  assert.equal(await tab.getByRole('dialog').count(),0);
  await tab.goto(server.base+'/app/#onboarding');
  await tab.getByRole('button',{name:/Find people to email/}).click();
  assert.equal(await tab.getByLabel('Your name',{exact:true}).inputValue(),'Taylor','Previously saved answer was reused.');
  assert.deepEqual(writes,[],'Deferring and reopening never pairs the browser or creates a task.');
  await tab.getByLabel('Your name',{exact:true}).press('Enter');
  await tab.getByLabel('Your university').waitFor();
  assert.equal(await tab.getByRole('progressbar',{name:'Onboarding question'}).getAttribute('aria-valuenow'),'2');
  // The answer itself is saved as it is given.
  assert.deepEqual(writes.filter(path=>!['/api/workspace/profile','/api/workspace/application-profile'].includes(path)),[],'Answering never pairs the browser or creates a task.');
});

test('reinstall with empty browser storage honors completed Outreach even if another product is new',async t=>{
  const {server,browser}=await setupBrowser(t);
  const ctx=await browser.newContext();
  ctx.setDefaultTimeout(6000);
  const token='header.'+Buffer.from(JSON.stringify({sub:'returning-user'})).toString('base64url')+'.fixture';
  await ctx.addInitScript(token=>sessionStorage.setItem('orbit.web.session.v1',token),token);
  const writes=[];
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==server.base)return route.abort();
    if(!path.startsWith('/api/'))return route.continue();
    if(req.method()!=='GET')writes.push(path);
    const reply=json=>route.fulfill({json});
    if(path==='/api/workspace/config')return reply({enabled:true,releaseId:'0.10.1',extensionId:'a'.repeat(32)});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/me')return reply({account:{onboardingCompleted:false}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'Taylor',goal:'NYU',preferences:'',savedGoals:[]},
      firstRunEligible:false,firstRunEligibleByProduct:{outreach:false,'auto-apply':true}});
    if(path==='/api/workspace/tasks')return reply({tasks:[]});
    if(path==='/api/extension-beta/state')return reply({status:'Stopped'});
    return reply({});
  });
  const page=await ctx.newPage();
  await page.goto(server.base+'/app/?orbitInstall=1#onboarding');
  await page.waitForURL(server.base+'/app/#settings/outreach/chrome');
  await page.getByRole('heading',{name:'Connect Chrome',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForURL(server.base+'/app/#outreach');
  await page.reload();
  await page.locator('#outreach-goal').waitFor();
  assert.equal(await page.getByRole('dialog').count(),0);
  await page.goto(server.base+'/app/#onboarding');
  await page.getByRole('button',{name:/Find people to email/}).waitFor();
  assert.deepEqual(writes,[]);
});
