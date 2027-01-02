import {readFile} from 'node:fs/promises';
// Exercise the built workspace and its real routing, DOM and browser storage.
// All API requests stop here. These checks cannot establish provider delivery,
// credit debits or the behaviour of the live task runner.
import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const id='7cfdbbfa-8858-4238-97a9-284f6712c74e';
const tasks='/api/workspace/tasks';
const goals='/api/workspace/goal-tasks';
const decisionPath=goals+'/'+id+'/approve';
// Which review a goal opens. Reading it changes nothing, so it is no write.
const routePath='/api/workspace/task-route';
const flags={goalAgentEnabled:true,goalEmailEnabled:true,goalEmailSendEnabled:true};
const testGoal='Send introductions to two alumni';
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const outcome=(page,name)=>page.getByRole('radio',{name,exact:true});
const sendConsent=page=>page.getByRole('checkbox',{
  name:'I authorize sending to the recipients Orbit selects without reviewing each email.',exact:true
});

const prompt=page=>page.locator('#outreach-goal');
const reviewHeading=page=>page.getByRole('heading',{name:'Review task',exact:true});
const startResearch=page=>button(page,'Start research');
const startDrafts=page=>button(page,'Start with drafts');
const preferences=page=>page.getByText('Email preferences for this task',{exact:true});
const searchTerms=page=>page.getByRole('textbox',{name:'Search terms',exact:true});
const reviewedGoal=async(page,text)=>{
  const copy=page.locator('.review-mission').and(page.getByText(text,{exact:true}));
  await copy.waitFor();
  assert.ok(!await prompt(page).isVisible());
};
async function review(page,shortcut){
  const editor=prompt(page);
  await editor.waitFor();
  const text=await editor.inputValue();
  assert.ok(text.trim());
  assert.equal(await page.getByRole('group',{name:'Task outcome',exact:true}).count(),0);
  assert.equal(await page.getByRole('radio').count(),0);
  assert.equal(await searchTerms(page).count(),0);
  assert.equal(await page.getByRole('spinbutton',{name:'Maximum recipients',exact:true}).count(),0);
  assert.equal(await button(page,'Read my goal again').count(),0);
  for(const name of ['Start research','Start with drafts','Start Orbit','Start task']){
    assert.equal(await button(page,name).count(),0);
  }
  if(shortcut)await editor.press(shortcut);
  else await button(page,'Review task').click();
  await reviewHeading(page).waitFor();
  await reviewedGoal(page,text);
}

async function editGoal(page,value,save=true){
  await button(page,'Edit').click();
  const field=page.getByRole('textbox',{name:'Goal',exact:true});
  await field.fill(value);
  await button(page,save?'Save goal':'Cancel').click();
  await field.waitFor({state:'hidden'});
  if(save)await reviewedGoal(page,value);
}

async function workspace(t,config,handle=()=>{},history=[]){
  const server=await serve();
  let browser;
  // Stop Chromium first. A speculative socket can otherwise keep server.close pending.
  t.after(async()=>{try{await browser?.close();}finally{await server.close();}});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const errors=[],writes=[];
  t.after(()=>assert.deepEqual(errors,[]));
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  context.setDefaultTimeout(6000);
  context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
  await context.addInitScript(origin=>{
    if(location.origin!==origin)return;
    sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'journey'}))+'.test');
    for(const guide of ['task','history','outreach'])localStorage.setItem('orbit.web.feature-guide.v2.journey.'+guide,'1');
  },server.base);
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==server.base)return route.abort();
    if(!path.startsWith('/api/'))return route.continue();
    const reply=(json,status=200)=>route.fulfill({json,status});
    const method=req.method(),body=req.postDataJSON();
    if(method!=='GET' && path!==routePath)writes.push({path,method,body});
    if(path==='/api/workspace/config')return reply({enabled:true,...config});
    if(path==='/api/auth/config')return reply({accountsEnabled:true,...config.auth});
    if(path==='/api/me')return reply({account:{email:'qa@example.test',onboardingCompleted:true,...(typeof config.account==='function'?config.account():config.account)}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'QA Member',savedGoals:[]}});
    if(path==='/api/tracker/gmail-agent/capability')return reply({available:false});
    if(path===tasks && method==='GET')return reply({tasks:history});
    return handle({path,method,body,reply,url})??reply({},404);
  });
  async function open(hash='outreach/action',query=''){
    const page=await context.newPage();
    await page.goto(server.base+'/app/'+query+'#'+hash);
    return page;
  }
  return {open,writes};
}

test('Outreach remains a people search and both Action capabilities are required, including on direct navigation',async t=>{
  const config={...flags,goalAgentEnabled:false};
  const {open,writes}=await workspace(t,config,({path,reply})=>path===tasks?reply({message:'Search unavailable'},503):undefined);
  const page=await open('outreach');
  await prompt(page).fill(testGoal);
  assert.equal(await page.locator('a[href="#outreach/action"]').count(),0);
  await review(page);
  await searchTerms(page).fill('alumni');
  await startResearch(page).click();
  await page.getByText(/Search unavailable/).waitFor();
  assert.deepEqual(writes.map(w=>w.path),[tasks]);
  assert.equal(writes[0].body.emailDelivery,undefined);
  assert.equal(writes[0].body.prepareOutreach,undefined);
  for(const missing of ['goalAgentEnabled','goalEmailEnabled']){
    Object.assign(config,flags,{[missing]:false});
    const direct=await open();
    await prompt(direct).fill(testGoal);
    await review(direct);
    for(const name of ['Draft','Send','Browser task'])assert.equal(await outcome(direct,name).count(),0);
    await direct.close();
  }
  Object.assign(config,flags,{goalEmailSendEnabled:false});
  await page.reload();
  assert.equal(await prompt(page).inputValue(),testGoal);
  await review(page);
  await outcome(page,'Draft').check();
  await reviewedGoal(page,testGoal);
  assert.equal(await outcome(page,'Send').count(),0);
  assert.ok(await outcome(page,'Draft').isChecked());
  assert.equal(writes.length,1);
});

test('An 80% profile can continue to review without updating the profile or starting a task',async t=>{
  const {open,writes}=await workspace(t,{},({path,reply})=>{
    if(path==='/api/workspace/application-profile')return reply({accountId:'journey',profile:{school:'NYU',graduationYear:'2027'}});
    if(path==='/api/profile/resume')return reply({resume:{filename:'resume.pdf'}});
  });
  const page=await open('outreach');
  const goal='Find former classmates in Boston';
  await prompt(page).fill(goal);
  await button(page,'Review task').click();
  const dialog=page.getByRole('dialog',{name:'Your profile is incomplete.',exact:true});
  await dialog.waitFor();
  assert.equal(await dialog.getByRole('progressbar',{name:'Profile completion',exact:true}).getAttribute('aria-valuenow'),'80');
  await dialog.getByText('80% complete.',{exact:true}).waitFor();
  await dialog.getByText('Career interests',{exact:true}).waitFor();
  assert.ok(await button(dialog,'Complete my profile').isVisible());
  assert.deepEqual(writes,[]);
  await button(dialog,'Continue anyway').click();
  await dialog.waitFor({state:'detached'});
  await reviewHeading(page).waitFor();
  await reviewedGoal(page,goal);
  await searchTerms(page).fill('Boston alumni');
  assert.ok(await startResearch(page).isEnabled());
  await button(page,'Adjust task').click();
  await review(page);
  assert.equal(await dialog.count(),0,'Returning to the same task should skip the reminder');
  await button(page,'Adjust task').click();
  await prompt(page).fill('Find former classmates in Chicago');
  await review(page);
  await reviewedGoal(page,'Find former classmates in Chicago');
  assert.equal(await dialog.count(),0,'A second task in the same session should not repeat the reminder');
  assert.deepEqual(writes,[]);
});

for(const immediate of [true,false])test('Back from the profile restores review without launching it '+(immediate?'immediately':'after profile loads'),async t=>{
  const {open,writes}=await workspace(t,{},({path,reply})=>{
    if(path==='/api/workspace/application-profile')return reply({accountId:'journey',profile:{school:'NYU',graduationYear:'2027'}});
    if(path==='/api/profile/resume')return reply({resume:{filename:'resume.pdf'}});
  });
  const page=await open('outreach');
  const goal='Find former classmates in Boston';
  await prompt(page).fill(goal);
  await button(page,'Review task').click();
  await button(page,'Complete my profile').click();
  await page.waitForURL('**/#profile');
  if(!immediate)await page.getByText('About you',{exact:true}).waitFor();
  await page.goBack();
  await reviewHeading(page).waitFor();
  await reviewedGoal(page,goal);
  assert.equal(await page.getByRole('dialog').count(),0);
  assert.deepEqual(writes,[]);
});

test('The composer only opens review. Keyboard shortcuts, edits, changing outcomes and leaving review never start tasks',async t=>{
  const planner='/api/workspace/plan';
  const {open,writes}=await workspace(t,{...flags,plannerEnabled:true,outreachPreparationEnabled:true},
    ({path,reply})=>path===planner?reply({query:'NYU alumni',qualificationCriteria:[{field:'education',value:'NYU'}],
      planSignature:'a'.repeat(64),requestedAction:'email_outreach',targetCount:1}):undefined);
  const page=await open('outreach');
  await prompt(page).waitFor();
  assert.ok(await button(page,'Review task').isDisabled());
  assert.ok(await button(page,'Save as quick pick').isDisabled());
  assert.equal(await page.locator('a[href="#outreach/action"]').count(),0);
  assert.equal(await page.getByRole('link',{name:'Back to Outreach'}).count(),0);
  await prompt(page).fill(testGoal);
  assert.ok(await button(page,'Save as quick pick').isEnabled());
  assert.deepEqual(writes,[]);
  await review(page,'Control+Enter');
  await page.getByRole('group',{name:'Task outcome',exact:true}).waitFor();
  await outcome(page,'Draft').check();
  await preferences(page).click();
  const destination=page.getByLabel('Draft destination',{exact:true});
  assert.equal(await destination.inputValue(),'gmail');
  await destination.selectOption('draft');
  await startDrafts(page).waitFor();
  assert.equal(await destination.inputValue(),'draft');
  assert.ok(await outcome(page,'Draft').isChecked());
  await destination.selectOption('gmail');
  const consent=sendConsent(page);
  for(const name of ['Research','Draft','Send','Draft','Send']){
    await outcome(page,name).check();
    await reviewedGoal(page,testGoal);
    if(name==='Send'){
      assert.equal(await consent.isChecked(),false);
      assert.ok(await button(page,'Start Orbit').isDisabled());
      await consent.check();
    }else assert.equal(await consent.count(),0);
  }
  assert.deepEqual(writes.map(w=>[w.path,w.body.goal]),[[planner,testGoal]]);
  await button(page,'Adjust task').click();
  await prompt(page).waitFor();
  assert.equal(await prompt(page).inputValue(),testGoal);
  await review(page,'Meta+Enter');
  await outcome(page,'Send').check();
  assert.equal(await consent.isChecked(),false);
  await editGoal(page,'Discard this edit',false);
  await reviewedGoal(page,testGoal);
  await button(page,'Adjust task').click();
  await prompt(page).waitFor();
  assert.equal(await prompt(page).inputValue(),testGoal);
  assert.ok(writes.every(w=>w.path===planner));
});

test('Send requires an explicit choice and fresh consent for the current goal, limit and browser session',async t=>{
  const {open,writes}=await workspace(t,flags,({path,reply})=>path===goals?reply({message:'Not acknowledged'},503):undefined);
  const page=await open('outreach/action','?delivery=send&consent=true');
  const limit=page.getByLabel('Maximum recipients',{exact:true});
  const consent=sendConsent(page);
  const send=button(page,'Start Orbit');
  await prompt(page).fill(testGoal);
  await review(page);
  assert.equal(await outcome(page,'Draft').isChecked(),true);
  assert.equal(await consent.count(),0);
  await outcome(page,'Send').check();
  assert.equal(await send.isDisabled(),true);
  await consent.check();
  assert.equal(await send.isEnabled(),true);
  await limit.fill('2');
  assert.equal(await consent.isChecked(),false);
  await consent.check();
  const revised=testGoal+' in New York';
  await editGoal(page,revised);
  assert.ok(await outcome(page,'Draft').isChecked(),'Editing an authorized goal must revert to drafts');
  assert.equal(await consent.count(),0);
  await outcome(page,'Send').check();
  assert.equal(await consent.isChecked(),false);
  assert.equal(await send.isDisabled(),true);
  await consent.check();
  await outcome(page,'Draft').check();
  await outcome(page,'Send').check();
  assert.equal(await consent.isChecked(),false);
  await consent.check();
  await page.reload();
  assert.equal(await prompt(page).inputValue(),revised);
  await review(page);
  assert.equal(await outcome(page,'Draft').isChecked(),true);
  assert.equal(writes.length,0);
  await outcome(page,'Send').check();
  assert.equal(await send.isDisabled(),true);
  await consent.check();
  await send.click();
  await page.getByText(/Not acknowledged/).waitFor();
  assert.equal(await send.isDisabled(),true);
  assert.equal(await consent.isChecked(),false);
  assert.deepEqual(writes.map(w=>w.path),[goals]);
  assert.equal(writes[0].body.goal,revised);
  assert.deepEqual(writes[0].body.emailDelivery,{mode:'send',targetCount:2});
  assert.equal(writes[0].body.sendConsent,true);
  assert.equal(await page.evaluate(()=>[localStorage,sessionStorage].some(store=>
    Object.values(store).some(value=>value.includes('sendConsent')))),false);
  await page.reload();
  await review(page);
  assert.equal(await outcome(page,'Draft').isChecked(),true,'A pending send cannot silently re-authorize another send.');
  await outcome(page,'Send').check();
  assert.equal(await send.isDisabled(),true);
  assert.equal(writes.length,1);
});

const defaultsPath='/api/workspace/outreach-defaults';
const planPath='/api/workspace/plan';
const desktopFlags={...flags,desktopOutreachEnabled:true,plannerEnabled:true};
const resume={filename:'Profile résumé.pdf',version:'e'.repeat(64)};
const defaults={outreach:{emailTemplate:null,attachResume:false},resume};
const presetFor=page=>page.getByRole('combobox',{name:'How many people',exact:true});
const customFor=page=>page.getByLabel('Custom number of people',{exact:true});
const attachment=page=>page.getByLabel('Attach my current résumé',{exact:true});
const signed=(input,version='a')=>({requestedAction:input.requestedAction,targetCount:input.targetCount,
  campaignName:'NYU alumni',query:input.query || 'NYU',qualificationCriteria:[{field:'education',value:'NYU'}],
  planSignature:version.repeat(64)});

test('Review distinguishes the minimum cost from new-address costs without silently changing the draft target',async t=>{
  const {open,writes}=await workspace(t,desktopFlags,({path,reply,body})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath)return reply(signed(body));
  });
  const page=await open('outreach');
  let remaining=81;
  await page.route('**/api/me',route=>route.fulfill({json:{account:{credits:{remaining}}}}));
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:balance-changed')));
  await prompt(page).fill('Find alumni for coffee chats');
  await review(page);
  const budget=page.locator('.review-screen .goal-budget');
  assert.equal(await budget.isVisible(),false);
  await outcome(page,'Draft').check();
  assert.equal(await presetFor(page).inputValue(),'10','The same default as the desktop');
  await presetFor(page).selectOption('25');
  await budget.filter({hasText:/25 confirmed drafts cost at least 125 credits, or 200.*81 credits available/}).waitFor();
  assert.equal(await presetFor(page).inputValue(),'25');
  await startDrafts(page).and(page.locator(':enabled')).waitFor();
  remaining=125;
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:balance-changed')));
  await budget.filter({hasText:/125 credits available.*may need more/}).waitFor();
  await presetFor(page).selectOption('10');
  await budget.filter({hasText:/10 confirmed drafts cost at least 50 credits, or 80/}).waitFor();
  assert.equal(await page.locator('.goal-cost-warning').isVisible(),false);
  await outcome(page,'Research').check();
  assert.equal(await budget.isVisible(),false);
  assert.ok(writes.every(w=>w.path===planPath));
});

test('The number of people is the one the goal names, and ten only when it names none',async t=>{
  const {open,writes}=await workspace(t,desktopFlags,({path,reply,body})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath)return reply(signed(body));
  });
  const page=await open('outreach');
  for(const [goal,count,label] of [['Reach out by email to one alum of NYU who works in investment banking','1','1 person'],['Email three alumni at Evercore','3','3 people'],['Find 12 NYU alumni for coffee chats','12','12 people'],['Find alumni for coffee chats','10','10 people']]){
    await prompt(page).fill(goal);await review(page);await outcome(page,'Draft').check();
    assert.equal(await presetFor(page).inputValue(),count,goal);
    assert.equal(await presetFor(page).locator('option:checked').innerText(),label);
    assert.equal(writes.at(-1).body.targetCount,Number(count));
    await page.evaluate(()=>{for(const store of [localStorage,sessionStorage])for(const key of Object.keys(store))if(key.includes('cold-email'))store.removeItem(key);});
    await page.reload();await prompt(page).waitFor();
  }
});

test('Review task reads the goal on the start screen, then opens with its name and count',async t=>{
  let release,fail=false;
  const {open,writes}=await workspace(t,{...desktopFlags,goalAgentEnabled:false},async({path,reply,body})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path!==planPath)return;
    await new Promise(resolve=>{release=resolve;});
    return fail?reply({message:'Orbit could not read this task. Try again.'},502):reply(signed({...body,targetCount:3}));
  });
  const page=await open('outreach');
  const goal='Find 3 NYU alumni in banking';
  await prompt(page).fill(goal);
  const reading=button(page,'Reading…');
  fail=true;
  await button(page,'Review task').click();
  await reading.waitFor();
  assert.equal(await page.locator('.review-screen').count(),0,'The start screen stays until the task is read');
  assert.ok(await reading.isDisabled());
  assert.ok(await button(page,'Save as quick pick').isDisabled());
  assert.ok(await button(page,'Build my network').isDisabled());
  assert.equal(await prompt(page).isEditable(),false);
  await prompt(page).press('Control+Enter');
  release();
  await page.getByText('Orbit could not read this task. Try again.').waitFor();
  assert.equal(await page.locator('.review-screen').count(),0);
  assert.equal(await prompt(page).inputValue(),goal);
  assert.ok(await prompt(page).isEditable());
  assert.equal(writes.length,1,'Reading cannot be submitted twice');
  fail=false;
  await button(page,'Review task').click();
  await reading.waitFor();
  assert.equal(await page.getByText('Orbit could not read this task. Try again.').count(),0);
  release();
  await reviewHeading(page).filter({hasText:'NYU alumni'}).waitFor();
  assert.equal(await customFor(page).inputValue(),'3');
  await startResearch(page).and(page.locator(':enabled')).waitFor();
  assert.deepEqual(writes.map(w=>w.path),[planPath,planPath],'Opening the review does not plan again');
});

test('A finished run closes like the desktop, by confirmed results against its target',async t=>{
  const people=['Alex','Lee','Taylor'].map(name=>({name,company:'Delta',profileUrl:'https://www.linkedin.com/in/'+name.toLowerCase()}));
  const receipt=(p,i)=>({profileUrl:p.profileUrl,status:'draft_saved',messageId:'m'+i,threadId:'t'+i,draftId:'d'+i});
  let task;
  const {open}=await workspace(t,desktopFlags,({path,reply})=>path===tasks+'/'+id?reply({task}):undefined);
  const email=n=>({id,kind:'web_goal',goal:'Draft emails',status:'completed',people,
    goalContract:{emailDelivery:{mode:'draft',targetCount:2}},agentState:{emailOutcomes:people.slice(0,n).map(receipt)}});
  const research=matched=>({id,kind:'web_people_search',goal:'Find alumni',query:'alumni',status:'completed',desktopResearch:true,
    people:people.slice(0,matched),targetCount:2,researchProgress:{page:1,examined:9,matched,targetCount:2}});
  for(const [next,heading,state,figures] of [
    [email(2),'Target reached','success',['2Gmail drafts','3People found']],
    [email(1),'Run ended — target not reached','idle',['1Gmail drafts','3People found']],
    [email(0),'No target results yet','idle',['0Gmail drafts','3People found']],
    [research(2),'Target reached','success',['2People found','9People reviewed']],
    [research(1),'Run ended — target not reached','idle',['1People found','9People reviewed']]
  ]){
    task=next;
    const page=await open('task/'+id);
    await page.getByRole('heading',{level:1,name:heading,exact:true}).waitFor();
    const progress=page.getByRole('region',{name:'Task progress'});
    const orb=progress.locator('orbit-native-orb');
    assert.deepEqual([await orb.getAttribute('state'),await orb.getAttribute('size')],[state,'92']);
    assert.deepEqual(await progress.locator('.result-metric').allTextContents(),figures);
    assert.equal(await progress.getByRole('progressbar').count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.close();
  }
});

test('A goal that saves Gmail drafts asks for email, and one that forbids it does not',async()=>{
  const source=await readFile(new URL('../app/tasks.js',import.meta.url),'utf8');
  const asks=new Function(source.match(/const NO_EMAIL=.*;/)[0]+source.match(/export (function goalAsksForEmail[\s\S]*?\n})/)[1]+';return goalAsksForEmail')();
  for(const goal of ['Find 3 alumni and save personalized Gmail drafts. Do not send anything.','Save them as drafts in Gmail','找10个校友，存草稿'])assert.equal(asks(goal),true,goal);
  for(const goal of ['Find NYU alumni in banking','Find people, do not save Gmail drafts','找10个校友，不要写草稿'])assert.equal(asks(goal),false,goal);
});

test('A drafts goal opens on Draft and tells the server which Orbit for Chrome is installed',async t=>{
  const extensionId='a'.repeat(32),asked=[],starts=[];
  const {open}=await workspace(t,{...flags,extensionId,outreachDraftsEnabled:true},({path,method,body,reply})=>{
    if(path==='/api/workspace/goal-tasks'){starts.push(body);return reply({error:'Install the latest Orbit for Chrome in this browser before starting with drafts.'},409);}
    if(path==='/api/workspace/draft-route'){asked.push({method,body});return reply({page:body?.releaseId==='0.11.2',account:'sam@school.edu'});}
    if(path==='/api/tracker/gmail/status')return reply({status:'not_connected'});
    if(path==='/api/extension-beta/state')return reply({status:'Stopped'});
  });
  const page=await open('settings');
  await page.addInitScript(id=>{
    window.chrome??={};
    Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{sendMessage(to,message,done){
      if(to===id && message.type==='orbit-installed-ping')done({installed:true,extensionId:id,releaseId:'0.11.2',outreachWindow:1,outreachTabVersion:1,capabilities:{}});
      else done({error:'This Orbit could not connect.'});
    }}});
  },extensionId);
  await page.goto(page.url().split('#')[0]+'#outreach');await page.reload();
  await prompt(page).fill('Find 3 alumni and save personalized Gmail drafts. Do not send anything.');
  await review(page);
  assert.ok(await outcome(page,'Draft').isChecked());
  await page.waitForFunction(()=>!document.body.innerText.includes('connect the latest Orbit for Chrome'));
  assert.ok(asked.length);
  assert.ok(asked.every(call=>call.method==='POST' && call.body.releaseId==='0.11.2'),JSON.stringify(asked));
  assert.equal(await page.getByText(/connect the latest Orbit for Chrome/).count(),0);
  // It cannot be connected, then it is gone: the page says what to do, and nothing starts.
  await page.getByLabel('Maximum recipients',{exact:true}).fill('3');
  await button(page,'Continue').click();
  await button(page,'Try again').waitFor();
  await page.evaluate(()=>{window.chrome.runtime.sendMessage=null;});
  await button(page,'Try again').click();
  await page.getByText('Install Orbit for Chrome in this Chrome profile, then try again.').waitFor();
  assert.equal(await page.getByRole('link',{name:'Set up Chrome',exact:true}).getAttribute('href'),'#settings/outreach/chrome');
  assert.ok(await startDrafts(page).isDisabled());
  assert.deepEqual(starts,[]);
});

// Chrome is signed in to a school account first. A page of its own stands
// between the review and the start: LinkedIn and the Gmail the drafts go to.
async function connectPage(t,{signedIn,last,goal='Draft emails to 3 alumni from work@orbit.test. Do not send anything.',able=true,linkedIn={authorized:true},online=true}){
  const extensionId='a'.repeat(32),starts=[],asked=[],choices=[];
  let made;
  const f={starts,asked,choices,linkedIn};
  const {open}=await workspace(t,{...flags,extensionId,outreachDraftsEnabled:true,applicationProfileEnabled:true},({path,body,reply})=>{
    if(path===tasks+'/'+id)return reply({task:made});
    if(path===goals && body){starts.push(body);return reply({task:made={id,kind:'web_goal',goal:body.goal,status:'queued',people:[],gmailAccount:body.gmailAccount,
      goalContract:{emailDelivery:body.emailDelivery},agentState:{emailOutcomes:[]}}});}
    if(path==='/api/workspace/draft-route')return reply({page:true,...(last?{account:last}:{})});
    if(path==='/api/extension-beta/state')return reply({status:'Connected',releaseId:'0.11.20',agentReady:true,goalBrowserReady:online,authorizedTabs:{browser:online?1:0}});
    if(path==='/api/workspace/application-profile')return reply({accountId:'journey',profile:{}});
  });
  const page=await open('settings');
  await page.exposeFunction('orbitChrome',message=>{
    if(message.type==='orbit-apply-readiness')return {checked:true,ready:true};
    if(message.type==='orbit-outreach-window'){asked.push(message);return f.linkedIn;}
    asked.push(message);
    if(message.action==='choose'){f.choosing=true;return {accounts:[],state:'waiting'};}
    if(message.action==='cancel'){f.choosing=false;return {accounts:[],state:'closed'};}
    if(message.action==='choice'){
      const account=choices.shift();
      if(account)f.choosing=false;
      return account?{accounts:[account],account,state:'chosen'}:{accounts:[],state:f.choosing?'waiting':'closed'};
    }
    // Like Gmail: an account it does not know becomes the first one.
    return {accounts:[],...(message.look?signedIn.length?{account:signedIn.includes(message.account)?message.account:signedIn[0]}:{account:null,problem:'sign_in'}:{})};
  });
  await page.addInitScript(({id,able})=>{
    window.chrome??={};
    Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{sendMessage(to,message,done){
      if(message.type==='orbit-installed-ping')done({installed:true,extensionId:id,releaseId:'0.11.20',orbitApplyPanel:true,...(able?{gmailAccount:1}:{}),outreachWindow:1,outreachTabVersion:1,
        capabilities:{unifiedWorkspace:1,nativeProfileSync:1}});
      else window.orbitChrome(message).then(done);
    }}});
  },{id:extensionId,able});
  await page.goto(page.url().split('#')[0]+'#outreach');await page.reload();
  await prompt(page).fill(goal);await review(page);
  await page.getByLabel('Maximum recipients',{exact:true}).fill('3');
  await button(page,'Continue').waitFor();
  // Nothing is looked up or opened while the person still reads the review.
  assert.deepEqual(asked,[]);
  assert.equal(await startDrafts(page).count(),0);
  const row=name=>page.getByRole('group',{name,exact:true});
  return Object.assign(f,{page,gmail:row('Gmail'),work:row('LinkedIn'),shot:async name=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+name+'.png'});},
    async next(){await button(page,'Continue').click();await page.getByRole('heading',{level:1,name:/^(?:Connect your accounts|Ready to go)$/}).waitFor();}});
}
const readyToGo=page=>page.getByRole('heading',{name:'Ready to go',exact:true});
test('Accounts have their own page, and drafts start only in the Gmail account the goal names',async t=>{
  const signedIn=['sam@school.edu'],f=await connectPage(t,{signedIn});
  await f.next();
  await f.gmail.getByText('work@orbit.test isn’t signed in to this Chrome.').waitFor();
  await f.work.getByText('Connected',{exact:true}).waitFor();
  assert.ok(await startDrafts(f.page).isDisabled());
  assert.equal(await f.page.getByRole('textbox').count(),0);
  await f.shot('mismatch');
  // The person presses the account on Google's page. Nobody types it.
  await button(f.gmail,'Choose account').click();
  await f.gmail.getByText('Choose an account in the window Orbit opened.').waitFor();
  await f.shot('choosing');
  signedIn.push('work@orbit.test');f.choices.push('work@orbit.test');
  await readyToGo(f.page).waitFor();
  await f.gmail.getByText('work@orbit.test',{exact:true}).waitFor();
  await f.shot('ready');
  assert.deepEqual(f.starts,[]);
  // Signed out between the page and the click: nothing starts.
  signedIn.pop();
  await startDrafts(f.page).click();
  await f.page.getByText('Check the Gmail account above, then start again.').waitFor();
  assert.deepEqual(f.starts,[]);
  signedIn.push('work@orbit.test');f.choices.push('work@orbit.test');
  await button(f.gmail,'Choose account').click();
  await readyToGo(f.page).waitFor();
  await startDrafts(f.page).click();
  await f.page.waitForURL(url=>url.hash==='#task/'+id);
  assert.deepEqual(f.starts.map(body=>body.gmailAccount),['work@orbit.test']);
  await f.page.getByText('0 / 3 Gmail drafts confirmed in work@orbit.test').first().waitFor({state:'attached'});
});
test('Change opens Google’s list, and the choice stays with the task',async t=>{
  const f=await connectPage(t,{signedIn:['sam@school.edu','work@orbit.test'],goal:'Draft emails to 3 alumni. Do not send anything.',last:'sam@school.edu'});
  await f.next();await readyToGo(f.page).waitFor();
  await f.gmail.getByText('sam@school.edu',{exact:true}).waitFor();
  // Closed or cancelled without a choice: the account is the one it was.
  await button(f.gmail,'Change').click();
  assert.ok(await startDrafts(f.page).isDisabled());
  await button(f.gmail,'Cancel').click();
  await f.gmail.getByText('sam@school.edu',{exact:true}).waitFor();
  assert.ok(await startDrafts(f.page).isEnabled());
  await button(f.gmail,'Change').click();f.choices.push('work@orbit.test');
  await f.gmail.getByText('work@orbit.test',{exact:true}).waitFor();
  // Back to the review and forward again, also after a reload.
  await button(f.page,'Back').click();await button(f.page,'Continue').click();
  await f.gmail.getByText('work@orbit.test',{exact:true}).waitFor();
  await f.page.reload();await review(f.page);await f.next();
  await readyToGo(f.page).waitFor();
  await startDrafts(f.page).click();
  await f.page.waitForURL(url=>url.hash==='#task/'+id);
  assert.deepEqual(f.starts.map(body=>body.gmailAccount),['work@orbit.test']);
});
test('Without a known account the page connects Gmail and LinkedIn first',async t=>{
  const signedIn=[],f=await connectPage(t,{signedIn,goal:'Draft emails to 3 alumni. Do not send anything.',linkedIn:{needsSignIn:true},online:false});
  await f.next();
  await f.work.getByText('Sign in to LinkedIn in the window Orbit opened.').waitFor();
  await button(f.gmail,'Connect').waitFor();
  assert.ok(await startDrafts(f.page).isDisabled());
  await f.shot('connect');
  f.linkedIn={authorized:true};
  await button(f.work,'Check again').click();
  await f.work.getByText('Connected',{exact:true}).waitFor();
  assert.ok(await startDrafts(f.page).isDisabled());
  signedIn.push('sam@school.edu');f.choices.push('sam@school.edu');
  await button(f.gmail,'Connect').click();
  await readyToGo(f.page).waitFor();
  assert.ok(await startDrafts(f.page).isEnabled());
  await f.page.setViewportSize({width:375,height:720});await f.shot('phone');
  assert.equal(await f.page.evaluate(()=>document.documentElement.scrollWidth),375);
});
test('An Orbit for Chrome that cannot open the list still gets the account the person names once',async t=>{
  const f=await connectPage(t,{signedIn:[],able:false,goal:'Draft emails to 3 alumni. Do not send anything.'});
  await f.next();
  await f.gmail.getByText('Which Gmail account should the drafts go to?').waitFor();
  assert.ok(await startDrafts(f.page).isDisabled());
  await button(f.gmail,'Another account').click();
  await f.page.getByRole('textbox',{name:'Gmail account for these drafts'}).fill('Work@orbit.test');
  await f.shot('older');
  await button(f.page,'Use this account').click();
  await readyToGo(f.page).waitFor();
  await startDrafts(f.page).click();
  await f.page.waitForURL(url=>url.hash==='#task/'+id);
  assert.deepEqual([f.starts[0].gmailAccount,f.asked.filter(message=>message.type==='orbit-gmail-account').length],['work@orbit.test',0]);
});

test('An older Orbit for Chrome is asked to update in words the review screen shows',async t=>{
  const extensionId='a'.repeat(32);
  const {open}=await workspace(t,{...flags,extensionId},({path,reply})=>{
    if(path==='/api/workspace/draft-route')return reply({page:false});
    if(path==='/api/tracker/gmail/status')return reply({status:'not_connected'});
  });
  const page=await open();
  await prompt(page).fill('Find 3 alumni and save personalized Gmail drafts. Do not send anything.');
  await review(page);
  const notice=page.getByText(/^To save Gmail drafts, connect the latest Orbit for Chrome\./);
  await notice.waitFor();
  assert.match(await notice.textContent(),/Or choose Research to find people first\.$/);
  assert.equal(await notice.getByRole('link',{name:'Open Chrome settings'}).getAttribute('href'),'#settings/connections');
  await outcome(page,'Research').waitFor({state:'attached'});
});

test('An expired sign-in says so and returns to the same page after signing in',async t=>{
  const server=await serve();
  let browser;
  t.after(async()=>{try{await browser?.close();}finally{await server.close();}});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(6000);
  await page.addInitScript(()=>{if(!localStorage.getItem('opened')){localStorage.setItem('opened','1');sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'late'}))+'.test');}});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==server.base)return route.abort();
    if(!url.pathname.startsWith('/api/'))return route.continue();
    if(url.pathname==='/api/workspace/config')return route.fulfill({json:{enabled:true}});
    if(url.pathname==='/api/auth/config')return route.fulfill({json:{accountsEnabled:true,linkedinEnabled:true}});
    return route.fulfill({status:401,json:{error:'Orbit sign-in expired',code:'signin_required'}});
  });
  await page.goto(server.base+'/app/#history');
  await page.locator('#notice.error').getByText('Your sign-in expired. Sign in to pick up where you left off.').waitFor();
  assert.equal(new URL(page.url()).hash,'#history');
  assert.equal(await button(page,'Continue with LinkedIn').isEnabled(),true);
  await page.reload();
  await button(page,'Continue with LinkedIn').waitFor();
  assert.equal(await page.locator('#notice').textContent(),'');
});

test('A busy campus network gets a plain explanation, and the page opens on its own a moment later',async t=>{
  const {open}=await workspace(t,{...flags});
  const page=await open('settings');
  await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();
  let refusals=1;
  await page.route('**/api/auth/config',route=>refusals-->0?route.fulfill({status:429,headers:{'Retry-After':'1'},
    json:{error:'rate limit exceeded, try again shortly'}}):route.fallback());
  await page.reload();
  await page.getByRole('heading',{name:'Orbit is busy right now'}).waitFor();
  await page.getByText('This page tries again on its own in a second.',{exact:false}).waitFor();
  await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();
  assert.equal(new URL(page.url()).hash,'#settings');
});

test('Desktop data appears in Settings only where the server offers the import, and names a wrong file',async t=>{
  let enabled=false;
  const {open}=await workspace(t,{...flags},({path,reply})=>{
    if(path==='/api/workspace/migration')return reply({enabled,imports:[]});
  });
  const page=await open('settings/account');
  const section=page.locator('summary',{hasText:'Desktop data'});
  const answered=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/workspace/migration');
  await page.reload();await answered;
  await page.getByRole('heading',{name:'Account & app'}).waitFor();
  assert.equal(await section.isVisible(),false);
  enabled=true;
  await page.reload();
  await section.click();
  await page.getByLabel('Preview your desktop export').setInputFiles({name:'notes.json',mimeType:'application/json',buffer:Buffer.from('hello')});
  await page.getByText('This file isn’t an Orbit export.',{exact:false}).waitFor();
});

test('A tracked conversation that needs its mailbox says so next to the button and links to Gmail settings',async t=>{
  let connected=false;
  const contact={id,name:'Jordan Example',title:'Research Manager',company:'Sample Studio',email_tracking:true,progress:{stage:'Replied',sent:true},task_origins:[]};
  const {open}=await workspace(t,{...flags},({path,reply})=>{
    if(path==='/api/tracker/config')return reply({enabled:true});
    if(path==='/api/tracker/contacts/'+id)return reply({contact,events:[{kind:'sent',source:'gmail',occurred_at:'2026-12-20'}],notes:[],tasks:[],progress:contact.progress});
    if(path.endsWith('/conversation'))return connected?reply({messages:[{direction:'incoming',body:'Happy to meet next week.',at:'2026-12-21'}]})
      :reply({error:'Connect the Gmail account that owns this conversation.'},409);
  });
  const page=await open('contact/'+id);
  await page.getByText('Notes and corrections').click();
  await button(page,'Read tracked conversation').click();
  await page.getByText(/^Connect the Gmail account that owns this conversation\./).waitFor();
  const settings=page.getByRole('link',{name:'Open Gmail settings'});
  assert.equal(await settings.getAttribute('href'),'#settings/gmail');
  connected=true;
  await button(page,'Read tracked conversation').click();
  await page.getByText('Happy to meet next week.').waitFor();
  assert.equal(await settings.count(),0);
});

test('The page guide scrolls to and marks the thing each step talks about',async t=>{
  const contact={id,name:'Jordan Example',title:'Research Manager',company:'Sample Studio',progress:{stage:'Replied',sent:true},task_origins:[]};
  const {open}=await workspace(t,{...flags},({path,reply})=>{
    if(path==='/api/tracker/config')return reply({enabled:true});
    if(path==='/api/tracker/contacts')return reply({contacts:[contact]});
    if(path==='/api/tracker/summary')return reply({contacts:1,viewCounts:{all:1,engaged:1,replied:1,drafts:0}});
    if(path==='/api/tracker/analytics')return reply({timezone:'UTC',totals:{contacts:1,replyRate:null},activity:[],channels:[],coverage:{}});
    if(path==='/api/profile/resume')return reply({resume:null});
  });
  for(const [hash,title,target] of [['network','Find anyone','.network-search-input'],
    ['settings','Connect Chrome and Gmail','.settings-overview [href="#settings/connections"]']]){
    const page=await open(hash);
    await page.locator(target).first().waitFor({state:'attached'});
    const panel=page.locator('.workspace-feature-panel');
    if(!await panel.isVisible())await page.getByRole('button',{name:/^How to use /}).click();
    while(await panel.getByRole('heading',{name:title}).count()===0)await panel.getByRole('button',{name:'Next →'}).click();
    await panel.getByRole('heading',{name:title}).waitFor();
    await page.waitForFunction(selector=>{
      const at=el=>el.getBoundingClientRect(),ring=document.querySelector('.workspace-feature-ring'),card=at(document.querySelector('.workspace-feature-panel'));
      const mark=at(ring),thing=at(document.querySelector(selector));
      return !ring.hidden && thing.top>=0 && thing.top<innerHeight && Math.abs(mark.left-Math.max(4,thing.left-5))<2 && Math.abs(mark.top-Math.max(4,thing.top-5))<2 &&
        card.top>=0 && card.bottom<=innerHeight && card.left>=0 && card.right<=innerWidth;
    },target);
    await page.close();
  }
});

test('The email Orbit is writing appears live, then stays findable in Gmail drafts',async t=>{
  const person={name:'Alex Lee',company:'Delta',title:'Analyst',profileUrl:'https://www.linkedin.com/in/alex'};
  let stage='lookup',tick=0,drafts=[];
  const task=()=>({id,kind:'web_goal',goal:'Draft emails',status:stage==='done'?'completed':'running',stage:'profile_read',people:[person],updatedAt:new Date(1767225600000+ ++tick*1000).toISOString(),
    ...(stage==='done'?{}:{emailWriting:{profileUrl:person.profileUrl,stage,at:new Date(1767225600000).toISOString()}}),
    goalContract:{emailDelivery:{mode:'draft',targetCount:1}},agentState:{emailOutcomes:stage==='done'?[{profileUrl:person.profileUrl,status:'draft_saved',messageId:'msg-a:r-12345',threadId:'thread-a:r-1',draftId:'r-12345'}]:[]}});
  const {open,writes}=await workspace(t,desktopFlags,({path,reply})=>path===tasks+'/'+id?reply({task:task()}):path===tasks+'/'+id+'/outreach'?reply({drafts}):undefined);
  const page=await open('task/'+id),card=page.getByRole('region',{name:'Email in progress'});
  await card.getByRole('heading',{name:'Alex Lee'}).waitFor();
  await card.getByText('Finding the email address').waitFor();
  // The line under the orb is about the same person, not about the profile read before.
  await page.getByText('Now working on the email to Alex Lee.',{exact:true}).waitFor();
  stage='writing';await card.getByText('Writing the email',{exact:true}).waitFor();
  assert.equal(await card.getByText('Hello from NYU').count(),0);
  drafts=[{requestId:'r',profileUrl:person.profileUrl,recipient:'alex@delta.example',subject:'Hello from NYU',body:'Hi Alex,\n\nI read about your work.',approvedMailbox:'sam@example.com'}];
  stage='gmail';await card.getByText('Writing it in Gmail, in Orbit’s own window').waitFor();
  for(const words of ['alex@delta.example','Hello from NYU','I read about your work.'])await card.getByText(words).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.CARD_SHOT){await page.waitForTimeout(900);await page.screenshot({path:process.env.CARD_SHOT});}
  await page.getByText('Now working on the email to Alex Lee.',{exact:true}).waitFor();
  stage='saved';await card.getByText('Draft saved in Gmail. Nothing sent.').waitFor();
  await page.getByText('Checking the current profile against your criteria.',{exact:true}).waitFor();
  stage='done';await card.waitFor({state:'detached'});
  const gmail=page.getByRole('link',{name:/Open in Gmail/});
  await page.waitForFunction(()=>[...document.querySelectorAll('.person-gmail')].some(a=>a.href.includes('#search')));
  assert.equal(await gmail.getAttribute('href'),'https://mail.google.com/mail/?authuser=sam%40example.com#search/in%3Adrafts%20to%3Aalex%40delta.example');
  assert.deepEqual(writes,[]);
});

test('A running task names who Orbit is looking at, counts each match at once and lists who was passed over',async t=>{
  const at=slug=>'https://www.linkedin.com/in/'+slug,oam={name:'Oam Example',title:'Partner',company:'Empire Capital',profileUrl:at('oam')};
  let tick=0,change={stage:'linkedin_search',reviewedPeople:[]};
  const task=()=>({id,kind:'web_goal',goal:'Draft emails',status:'running',people:[],updatedAt:new Date(1767225600000+ ++tick*1000).toISOString(),
    goalContract:{emailDelivery:{mode:'draft',targetCount:3}},agentState:{emailOutcomes:[]},...change});
  const {open}=await workspace(t,desktopFlags,({path,reply})=>path===tasks+'/'+id?reply({task:task()}):path===tasks+'/'+id+'/outreach'?reply({drafts:[]}):undefined);
  const page=await open('task/'+id),card=page.getByRole('region',{name:'Looking at now'}),line=text=>page.getByText(text,{exact:true}).waitFor();
  await line('Searching LinkedIn for people matching your goal.');
  assert.equal(await card.count(),0);
  // The name comes from the search page, before the profile has been read.
  change={stage:'profile_read',reviewedPeople:[],lookingAt:{profileUrl:oam.profileUrl,name:oam.name,headline:'Partner at Empire Capital'}};
  await line('Looking at Oam Example, Partner at Empire Capital.');
  await card.getByRole('heading',{name:'Oam Example'}).waitFor();
  if(process.env.LOOK_SHOT)await page.screenshot({path:process.env.LOOK_SHOT+'-1.png'});
  change={...change,reviewedPeople:[{...oam,decision:'match'}]};
  await line('Oam Example is a match.');
  await card.waitFor({state:'detached'});
  await page.locator('.person-row',{hasText:'Oam Example'}).getByText('Email next').waitFor();
  await page.getByText('1 profile read · 1 person found').waitFor();
  change={...change,lookingAt:{profileUrl:at('kai'),name:'Kai Example'},reviewedPeople:[{...oam,decision:'match'},{name:'Lou Example',title:'Principal',company:'Delta',profileUrl:at('lou')},{name:'Ana Example',title:'Recruiter',company:'Delta',profileUrl:at('ana'),decision:'skip',reason:'Recruiter, not an investor.'}]};
  await line('Looking at Kai Example.');
  await page.locator('.person-row',{hasText:'Lou Example'}).getByText('Reviewing').waitFor();
  await page.getByText('3 profiles read · 1 person found').waitFor();
  const others=page.locator('.reviewed-others');
  await others.getByText('Not a match · 1').click();
  await others.getByText('Recruiter, not an investor.').waitFor();
  change={...change,lookingAt:null};
  await line('Choosing the next person.');
  change={...change,lookingAt:{profileUrl:at('lee')}};
  await line('Looking at a LinkedIn profile.');
  assert.ok(await others.getByText('Recruiter, not an investor.').isVisible(),'the list stays open while the task keeps reporting');
  if(process.env.LOOK_SHOT)await page.screenshot({path:process.env.LOOK_SHOT+'-2.png'});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});

test('Tracker keeps applications next to contacts: add, move along, find people, remove',async t=>{
  const shared={id:'0b6f0a52-6d0f-4c1e-9a57-0d3f8f0c1a11',company:'Example Bank',title:'Analyst',url:'https://jobs.example.test/1',stage:'applied',deadline:'',notes:'',source:'chrome',updatedAt:'2026-12-01T00:00:00Z'};
  const published=process.env.TRACK_JOBS?JSON.parse(await readFile(process.env.TRACK_JOBS)):null;
  let jobs=[],refuse=false;const writes=[];
  const role={id:'r1',company:'Evercore',title:'2028 Summer Analyst',group:'Elite Boutique',locations:['New York'],places:['New York'],opens:'2020-01-01',closes:'2999-01-31',lastOpened:'',stage:'',cv:true,coverLetter:'',written:false,visa:'Yes',note:'',url:'https://evercore.test/job'};
  const {open}=await workspace(t,desktopFlags,({path,method,body,reply})=>{
    if(path==='/api/workspace/job-lists')return reply(published??{cities:{'New York':[-74,40.7]},lists:[{id:'us',label:'Finance · Summer 2028'}],id:'us',checkedAt:'2026-12-23T10:00:00Z',
      jobs:[role,{...role,id:'r2',company:'Lazard',opens:'',closes:'',url:''},{...role,id:'r3',company:'Moelis',closes:'2021-01-01'}]});
    if(!path.startsWith('/api/workspace/application-tracker'))return;
    if(method==='GET')return reply({applications:jobs,sharing:jobs.length>0});
    const id=path.split('/').pop();writes.push(method);
    if(refuse)return reply({error:'Try again.'},503);
    if(method==='DELETE'){jobs=jobs.filter(job=>job.id!==id);return reply({deleted:true});}
    jobs=[{people:[],peopleCount:0,source:'web',updatedAt:'2026-12-26T00:00:00Z',...jobs.find(job=>job.id===id),id,...body},...jobs.filter(job=>job.id!==id)];
    return reply({application:{id,...body}});
  });
  const page=await open('network');
  await page.getByRole('navigation',{name:'Tracker'}).getByRole('link',{name:'Applications'}).click();
  await page.getByRole('heading',{name:'Track your first application'}).waitFor();
  await page.getByText('Jobs you save with Orbit for Chrome can appear here too.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Tracker',exact:true}).getAttribute('aria-current'),'page');
  await page.getByRole('button',{name:'Add an application'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Add',exact:true}).click();
  await dialog.getByText('Add a company or a role.').waitFor();
  await dialog.getByLabel('Company').fill('Citi');await dialog.getByLabel('Role').fill('Summer Analyst');
  await dialog.getByLabel('Job link').fill('jobs.citi.test/9');await dialog.getByLabel('Deadline').fill('2999-02-01');
  await dialog.getByRole('button',{name:'Add',exact:true}).click();
  await dialog.waitFor({state:'detached'});
  const stage=page.getByRole('combobox',{name:'Stage of Summer Analyst at Citi'});
  await stage.waitFor();
  // A refused change goes back instead of pretending.
  refuse=true;await stage.selectOption('interview');
  await page.getByText('This change was not saved.',{exact:false}).waitFor();
  assert.equal(await stage.inputValue(),'saved');
  refuse=false;await stage.selectOption('interview');
  await page.getByRole('button',{name:'Interview 1'}).click();
  await page.getByRole('button',{name:'Open Summer Analyst at Citi'}).click();
  assert.equal(await dialog.getByRole('link',{name:'Open posting ↗'}).getAttribute('href'),'https://jobs.citi.test/9');
  assert.equal(await dialog.getByRole('link',{name:'Start HireVue'}).getAttribute('href'),'#prompter');
  page.on('dialog',ask=>ask.accept());
  await dialog.getByRole('button',{name:'Remove'}).click();
  await page.getByRole('heading',{name:'Track your first application'}).waitFor();
  assert.deepEqual(writes,['PUT','PUT','PUT','DELETE']);
  // A published role is added on the Apply page with one click, and offered only once.
  await page.getByRole('link',{name:'See open roles'}).click();
  await page.waitForURL('**/#auto-apply');
  const roles=page.getByRole('table',{name:'Open roles'});
  if(!process.env.TRACK_JOBS){
    await roles.getByRole('button',{name:'Add 2028 Summer Analyst at Evercore'}).waitFor();
    assert.equal(await roles.locator('tbody tr').count(),1,'closed and coming roles are not among the open ones');
    await page.getByLabel('Role status').selectOption('all');assert.equal(await roles.locator('tbody tr').count(),3);
    await page.getByLabel('Role status').selectOption('open');
    refuse=true;await roles.getByRole('button',{name:'Add 2028 Summer Analyst at Evercore'}).click();
    await page.getByText('This role was not added.',{exact:false}).waitFor();refuse=false;
    await roles.getByRole('button',{name:'Add 2028 Summer Analyst at Evercore'}).click();
    await roles.getByRole('button',{name:'Added 2028 Summer Analyst at Evercore'}).waitFor();
    assert.equal(writes.at(-1),'PUT');assert.deepEqual([jobs[0].company,jobs[0].location,jobs[0].deadline],['Evercore','New York','2999-01-31']);
    await page.reload();await roles.getByRole('button',{name:'Added 2028 Summer Analyst at Evercore'}).waitFor();
  }
  await page.goto(page.url().replace('#auto-apply','#applications'));
  await page.getByRole('table',{name:'Applications sheet'}).or(page.getByRole('heading',{name:'Track your first application'})).first().waitFor();
  assert.equal(await page.getByRole('region',{name:'Open roles map'}).count(),0,'the map lives on Apply');
  // A job shared from Chrome is listed too; it is removed in Chrome, not here.
  jobs=[shared,...['Citi','Lazard','Moelis'].map((company,i)=>({...shared,id:shared.id.slice(0,-1)+(i+2),company,title:'2028 Summer Analyst, Investment Banking',stage:['interview','saved','rejected'][i],deadline:['','2999-02-01',''][i],source:'web',location:'New York',appliedOn:i===1?'':'2026-12-15'}))]
    .map((job,i)=>({...job,people:i<2?[{id:shared.id,name:'Ana Diaz',title:'Associate',state:['replied','emailed'][i],at:'2026-12-24T12:00:00Z'}]:[],peopleCount:i<2?1:0}));
  await page.reload();
  await page.getByRole('button',{name:'Open Analyst at Example Bank'}).waitFor();
  const applications=page.getByRole('table',{name:'Applications sheet'});
  assert.equal(await applications.locator('tfoot').innerText().then(text=>/4 applications/.test(text) && /2 of 4 with a contact/.test(text)),true);
  await applications.getByRole('button',{name:'1 · Replied Dec 24'}).waitFor();
  await applications.getByRole('button',{name:'Find people at Lazard'}).waitFor();
  const applied=applications.getByRole('combobox',{name:'Stage of 2028 Summer Analyst, Investment Banking at Lazard'});
  await applied.selectOption('applied');
  await page.waitForFunction(()=>/\d/.test(document.querySelector('[aria-label="Applied on for 2028 Summer Analyst, Investment Banking at Lazard"]')?.value));
  if(process.env.TRACK_SHOT)for(const [name,width] of [['wide',1304],['phone',390]]){await page.setViewportSize({width,height:828});await page.waitForTimeout(500);await page.screenshot({path:process.env.TRACK_SHOT+'-'+name+'.png'});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name);}
  await page.getByRole('button',{name:'Open Analyst at Example Bank'}).click();
  assert.equal(await dialog.getByRole('button',{name:'Remove'}).count(),0);
  if(process.env.TRACK_SHOT){await page.setViewportSize({width:1304,height:828});await page.screenshot({path:process.env.TRACK_SHOT+'-dialog.png'});}
  await dialog.getByRole('link',{name:/Ana Diaz/}).waitFor();
  await dialog.getByRole('button',{name:'Find more people at Example Bank'}).click();
  await page.waitForURL('**/#outreach');
  assert.match(await page.locator('.native-task-part textarea').inputValue(),/Find people working at Example Bank to discuss the Analyst role/);
});

test('The Networking sheet lists everyone written to, keeps calls and referrals, and finds replies in Gmail',async t=>{
  const firms=['Goldman Sachs','Evercore','J.P. Morgan','Lazard','Citi','Moelis'],titles=['Analyst, TMT','Associate','VP, Healthcare','Analyst','Summer Analyst Recruiter','Director'];
  const names=['Ana Diaz','Ben Cole','Chloe Tan','Daniel Reyes','Elena Rossi','Farid Khan','Grace Lin'];
  const people=Array.from({length:134},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),name:names[i%7]+(i<7?'':' '+i),company:firms[i%6],title:titles[i%6],email:'person'+i+'@firm.test',
    progress:{drafted:true,sent:i%3!==0,reply:i%5===1,call:i===1?'completed':i===16?'scheduled':'none',referral:i===1?'submitted':'none',lastInteraction:i%3?'2026-12-'+String(24-i%9).padStart(2,'0')+'T12:00:00Z':null},
    dates:{drafted:'2026-12-20T12:00:00Z',emailed:i%3?'2026-12-'+String(24-i%9).padStart(2,'0')+'T12:00:00Z':null,replied:i%5===1?'2026-12-25T12:00:00Z':null,replySeen:i%5===1,call:i===1?'2026-12-22T12:00:00Z':i===16?'2027-01-06T12:00:00Z':null},
    task_origins:[{id:'t',name:'NYU alumni in banking',createdAt:'2026-12-20'}],next_action:i===16?{title:'Prepare questions',due_at:'2027-01-05T12:00:00Z'}:null}));
  const saved=[],extensionId='a'.repeat(32),releaseId='0.11.9';let refuse=false,reads=false,permitted=false,gmail={on:false,chosen:true,checking:false,done:0,total:0,checkedAt:null,problem:null,sent:0,replied:0,foundAt:null};const asked=[];
  const {open}=await workspace(t,{...desktopFlags,extensionId,storeExtensionId:extensionId,releaseId},({path,method,body,reply,url})=>{
    if(path.endsWith('/progress')){
      saved.push(body);if(refuse)return reply({message:'Try again.'},503);
      const person=people.find(item=>path.includes(item.id));
      person.progress={...person.progress,[body.field]:body.value};person.dates={...person.dates,[body.field]:body.on?body.on+'T12:00:00Z':null};
      return reply({progress:person.progress,dates:person.dates});
    }
    if(path==='/api/tracker/contacts'){const from=Number(url.searchParams.get('cursor')||0);return reply({contacts:people.slice(from,from+100),nextCursor:from+100<people.length?String(from+100):null,taskOrigins:[]});}
    if(path==='/api/tracker/summary')return reply({contacts:134,viewCounts:{all:134,engaged:134,replied:27,drafts:45}});
  });
  const page=await open('');
  await page.exposeFunction('extensionBridge',message=>{
    if(message.type==='orbit-installed-ping')return {installed:true,extensionId,releaseId,orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,...(reads?{gmailWatch:1}:{}),capabilities:{unifiedWorkspace:1,nativeProfileSync:1}};
    if(message.type==='orbit-gmail'){
      if(message.action!=='status')asked.push([message.action,message.accountId]);
      if(message.action==='on')gmail=permitted?{...gmail,on:true,chosen:true}:{...gmail,needsPermission:true};
      if(message.action==='check')gmail={...gmail,checking:true,total:89};
      else if(message.action==='status' && gmail.checking){people[0].progress.sent=true;people[1].dates.answer='Open to talk';gmail={...gmail,checking:false,checkedAt:Date.parse('2026-12-26T18:00:00Z'),sent:1,foundAt:1};}
      return gmail;
    }
    return {checked:true,ready:true};
  });
  await page.evaluate(()=>{
    window.chrome??={};
    Object.defineProperty(chrome,'runtime',{configurable:true,value:{lastError:undefined,sendMessage(_id,message,done){window.extensionBridge(message).then(done);}}});
  });
  // An older extension cannot look into Gmail, so nothing is offered.
  await page.evaluate(()=>{location.hash='network';});
  await page.getByRole('table',{name:'People sheet'}).waitFor();await page.waitForTimeout(400);
  assert.equal(await page.getByRole('button',{name:'Turn on'}).isVisible(),false);
  reads=true;await page.evaluate(()=>{location.hash='';});await page.getByRole('table',{name:'People sheet'}).waitFor({state:'detached'});
  await page.evaluate(()=>{location.hash='network';});
  const sheet=page.getByRole('table',{name:'People sheet'});
  await page.waitForFunction(()=>document.querySelectorAll('.sheet tbody tr').length===134);
  assert.match(await sheet.locator('tfoot').innerText(),/134 people/);
  assert.match(await sheet.locator('tfoot').innerText(),/89 · 66%/);
  const call=sheet.getByRole('combobox',{name:'Call for Ana Diaz',exact:true});
  await call.selectOption('scheduled');
  await sheet.getByLabel('Call date for Ana Diaz',{exact:true}).fill('2027-01-08');
  await page.waitForFunction(()=>[...document.querySelectorAll('.sheet-date')].some(node=>/Jan 8/.test(node.textContent)));
  assert.deepEqual(saved,[{field:'call',value:'scheduled',on:null},{field:'call',value:'scheduled',on:'2027-01-08'}]);
  refuse=true;const referral=sheet.getByRole('combobox',{name:'Referral for Ana Diaz',exact:true});
  await referral.selectOption('submitted');await page.getByText('This change was not saved.',{exact:false}).waitFor();
  await page.waitForFunction(()=>!document.querySelector('.sheet [aria-busy]'));
  assert.equal(await referral.inputValue(),'none');refuse=false;
  await sheet.getByRole('button',{name:'Name'}).click();
  assert.equal(await sheet.locator('tbody th').first().innerText(),'Ana Diaz');
  assert.equal(await sheet.locator('th[aria-sort=ascending]').innerText(),'Name');
  // Chrome's own question about Gmail can only be answered in the side panel.
  await page.getByRole('button',{name:'Turn on'}).click();
  await page.getByText('One more step: click the Orbit icon in Chrome',{exact:false}).waitFor();
  permitted=true;gmail={...gmail,needsPermission:false,on:true};await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.getByText('Orbit looks in your Gmail for the people in this sheet',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Check now'}).click();
  await page.getByText('Checking Gmail · 0 of 89…').waitFor();
  assert.deepEqual(asked.map(([action])=>action),['on','check']);assert.ok(asked.every(([,owner])=>owner==='journey'));
  if(process.env.TRACK_SHOT)for(const [name,width,scheme] of [['net',1304,'light'],['net-dark',1304,'dark'],['net-phone',390,'light']]){
    await page.evaluate(value=>{document.documentElement.dataset.theme=value;},scheme);await page.setViewportSize({width,height:900});await page.evaluate(()=>{document.querySelector('.sheet-scroll').scrollTo(0,0);document.querySelector('.network-people-toolbar').scrollIntoView();document.getElementById('notice').textContent='';});await page.waitForTimeout(500);await page.screenshot({path:process.env.TRACK_SHOT+'-'+name+'.png'});}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByText('1 sent email and 0 replies found.').waitFor();
  await page.waitForFunction(()=>/90 · 67%/.test(document.querySelector('.sheet tfoot').innerText));
  await sheet.getByText('· Open to talk',{exact:false}).waitFor();
  // Something new was seen while the person was in Gmail.
  people[2].progress.sent=true;people[3].progress.sent=true;gmail={...gmail,foundAt:2};await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(()=>/91 · 68%/.test(document.querySelector('.sheet tfoot').innerText));
  gmail={...gmail,problem:'GMAIL_SIGN_IN_REQUIRED'};await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.getByText('Sign in to Gmail in Orbit’s window, then check again.').waitFor();
  // Nobody chose yet: it is on from the first visit, says so, and can be turned off.
  gmail={...gmail,on:false,chosen:false,problem:null};asked.length=0;
  const again=async()=>{await page.evaluate(()=>{location.hash='';});await sheet.waitFor({state:'detached'});await page.evaluate(()=>{location.hash='network';});await sheet.waitFor();};
  await again();await page.getByText('Orbit looks in your Gmail for the people in this sheet',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Turn off'}).waitFor();assert.deepEqual(asked,[['on','journey']]);
  gmail={...gmail,on:false,chosen:true};asked.length=0;await again();
  await page.getByText('Off. Orbit can fill in',{exact:false}).waitFor();assert.deepEqual(asked,[]);
});

test('The map shows where roles are open, follows a city into the sheet and replays the season',async t=>{
  const day=ago=>new Date(Date.now()-ago*86400000).toLocaleDateString('en-CA'),job=(id,company,places,opens,closes='')=>({id,company,title:'Summer Analyst',group:'Bulge Bracket',locations:places,places,opens,closes,
    lastOpened:'',stage:'',cv:true,coverLetter:'',written:false,visa:'',note:'',url:'https://jobs.example.test/'+id});
  const real=process.env.TRACK_JOBS?JSON.parse(await readFile(process.env.TRACK_JOBS)):null;
  let fail=true;const asked=[];
  const {open}=await workspace(t,desktopFlags,({path,url,reply})=>{
    if(path==='/api/workspace/application-tracker')return reply({applications:[],sharing:true});
    if(path!=='/api/workspace/job-lists')return;
    asked.push(url.searchParams.get('id'));
    if(fail){fail=false;return reply({message:'Later.'},502);}
    if(real)return reply(real);
    return reply({id:url.searchParams.get('id')||'fin',lists:[{id:'fin',label:'Finance'},{id:'tech',label:'Tech'}],checkedAt:'2026-12-23T10:00:00Z',
      cities:{'New York':[-74,40.7],Dallas:[-96.8,32.78],Houston:[-95.37,29.76],Boston:[-71.06,42.36],Toronto:null},
      jobs:[job('1','Citi',['New York','Dallas'],day(80)),job('2','Evercore',['Houston'],day(3),day(-9)),job('3','Lazard',['Dallas'],day(40)),job('4','Moelis',['Boston'],day(60),day(20)),job('5','RBC',['Toronto'],day(30)),job('6','PJT',[],day(20))]});
  });
  const page=await open('auto-apply');
  if(!real){
    await page.getByText('Open roles are temporarily unavailable').waitFor();
  }
  await page.getByRole('button',{name:'Try again'}).click();
  const map=page.getByRole('region',{name:'Open roles map'});
  if(real){
    const shot=name=>page.screenshot({path:process.env.TRACK_SHOT+'-'+name+'.png'});
    await page.setViewportSize({width:1304,height:1000});
    if(!Object.keys(real.cities).length){await map.getByText('Just opened').waitFor();assert.equal(await map.locator('figure').isVisible(),false);await page.waitForTimeout(500);await shot('plain');return;}
    await map.locator('.map-city').first().waitFor();await page.waitForTimeout(700);await page.screenshot({path:process.env.TRACK_SHOT+'-full.png',fullPage:true});await shot('top');console.log(await map.getByRole('slider').evaluate(n=>[n.value,n.max,getComputedStyle(n).padding,n.clientWidth].join(' ')));await shot('map');
    await map.getByRole('button',{name:/^Dallas,/}).click();await page.waitForTimeout(500);await shot('map-dallas');
    await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});await page.getByRole('button',{name:'Clear city'}).click();await page.waitForTimeout(500);await shot('map-dark');
    await page.evaluate(()=>{document.documentElement.dataset.theme='light';});await map.getByRole('slider').fill('150');await page.waitForTimeout(500);await shot('map-past');
    await page.setViewportSize({width:390,height:1000});await page.waitForTimeout(500);await map.evaluate(node=>node.scrollIntoView());await shot('map-phone');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));return;
  }
  await page.setViewportSize({width:1304,height:900});
  assert.deepEqual(await map.locator('.insight-metric strong').allInnerTexts(),['5','1','1','3']);
  assert.equal(await map.locator('.map-city:not([hidden])').count(),3,'a role that closed is off the map');
  // North is up and west is left.
  const at=async name=>{const box=await map.locator('.map-city[aria-label^="'+name+'"] .map-dot').boundingBox();return [box.x+box.width/2,box.y+box.height/2];};
  const [york,dallas,houston]=[await at('New York'),await at('Dallas'),await at('Houston')];
  assert.ok(dallas[0]<houston[0] && houston[0]<york[0] && york[1]<dallas[1] && dallas[1]<houston[1]);
  await map.getByText('1 open role does not name a city',{exact:false}).waitFor();
  await map.getByRole('button',{name:'Toronto 1'}).waitFor();
  await map.getByRole('button',{name:'Dallas, 2 open roles'}).click();
  const sheet=page.getByRole('table',{name:'Open roles'});
  assert.deepEqual(await sheet.locator('tbody th').allInnerTexts(),['Citi','Lazard']);
  assert.equal(await page.getByLabel('City',{exact:true}).inputValue(),'Dallas');
  await map.getByRole('heading',{name:'Dallas'}).waitFor();
  // The keyboard reaches a city too, and the select moves the map.
  await map.getByRole('button',{name:'Houston, 1 open role'}).focus();await page.keyboard.press('Enter');
  assert.deepEqual(await sheet.locator('tbody th').allInnerTexts(),['Evercore']);
  await page.getByLabel('City',{exact:true}).selectOption('');await map.getByRole('heading',{name:'Just opened'}).waitFor();
  // Two months back only the first two had opened; Moelis was still open then.
  await map.getByRole('slider').fill('25');
  assert.deepEqual((await map.locator('.map-city:not([hidden])').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')))).sort(),['Boston, 1 open role','Dallas, 1 open role','New York, 1 open role']);
  await map.getByRole('button',{name:'Play the season'}).click();
  await map.getByRole('button',{name:'Pause'}).waitFor();
  await map.getByText('Today',{exact:true}).waitFor();
  await map.getByRole('button',{name:'Play the season'}).waitFor();
  await page.getByLabel('Role list').selectOption('tech');
  await page.waitForFunction(()=>localStorage.getItem('orbit.web.role-list')==='tech');
  assert.deepEqual(asked,[null,null,'tech']);
});

test('Ticked roles start Auto Apply from the list, show how far each one is, and move along in Tracker',async t=>{
  const extensionId='a'.repeat(32),releaseId='0.11.9',day=ago=>new Date(Date.now()-ago*86400000).toLocaleDateString('en-CA'),real=process.env.TRACK_JOBS?JSON.parse(await readFile(process.env.TRACK_JOBS)):null;
  const uuid='0f8e8e1c-1111-4c4c-9d9d-123456789abc',role=(id,company,url,opens=day(20))=>({id,company,title:'Summer Analyst',group:'Boutique',locations:['New York'],places:['New York'],opens,closes:'',lastOpened:'',stage:'',cv:true,coverLetter:'',written:false,visa:'',note:'',url});
  const jobs=[role('1','Citi','https://citi.wd5.myworkdayjobs.com/en-US/2/job/New-York/Summer-Analyst_24001?source=T'),role('2','Evercore','https://job-boards.greenhouse.io/evercore/jobs/77'),
    role('3','Lazard','https://lazard.example.test/careers'),role('4','Moelis','https://jobs.lever.co/moelis/'+uuid,day(-9)),
    {...role('5','StepStone','https://www.stepstone.example.test/?gh_jid=8112319'),apply:'https://job-boards.greenhouse.io/embed/job_app?for=stepstone&token=8112319'}];
  const saved=[],tracked=new Map();let version='old',ready=false,queue=[],questions=[],denied=true;const sent=[];
  const {open}=await workspace(t,{...desktopFlags,extensionId,storeExtensionId:extensionId,releaseId},({path,method,body,reply})=>{
    // The receipt handler re-reads the persisted Tracker, including earlier PUTs.
    if(path==='/api/workspace/application-tracker')return reply({applications:[...tracked.values()],sharing:true});
    if(path.startsWith('/api/workspace/application-tracker/')){
      const id=path.split('/').at(-1);
      tracked.set(id,{id,...body});saved.push([body.company,body.stage]);return reply({application:body});
    }
    if(path==='/api/workspace/job-lists')return reply(real || {id:'fin',lists:[{id:'fin',label:'Finance'}],checkedAt:'2026-12-23T10:00:00Z',cities:{'New York':[-74,40.7]},jobs});
  });
  const page=await open('');
  await page.exposeFunction('extensionBridge',message=>{
    if(message.type==='orbit-installed-ping')return {installed:true,extensionId,releaseId,orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,...(version==='old'?{}:{applyQueue:1}),...(version==='forms'?{applyForms:1}:{}),capabilities:{unifiedWorkspace:1,nativeProfileSync:1}};
    if(message.type!=='orbit-apply-queue')return {checked:true,ready:true,answered:[]};
    const state=()=>({version:1,ready,missing:[],notice:'',questions,jobs:queue});
    if(message.action==='status')return state();
    sent.push(message.action);
    if(message.action==='start'){
      if(denied){denied=false;return {...state(),denied:true};}
      const states=['attention','review','applying'];
      queue=message.roles.map((role,index)=>({scope:'s'+index,from:role.url,title:role.title,status:states[index] || 'queued',waiting:false,reason:index?'':'What interests you about this firm?',finishedAt:null}));
      questions=[{label:'What interests you about this firm?',count:1}];
      return {...state(),results:message.roles.map(role=>({from:role.url,added:true,reason:''}))};
    }
    if(message.action==='open')queue=queue.map(job=>job.scope===message.scope?{...job,status:'submitted',finishedAt:Date.now()}:job);
    if(message.action==='remove')queue=queue.filter(job=>job.scope!==message.scope);
    return state();
  });
  await page.evaluate(()=>{window.chrome??={};Object.defineProperty(chrome,'runtime',{configurable:true,value:{lastError:undefined,sendMessage(_id,message,done){window.extensionBridge(message).then(done);}}});
    localStorage.setItem('orbit.web.first-run.care.apply-tutorial',JSON.stringify({completed:true}));});
  const show=async()=>{await page.evaluate(()=>{location.hash='';});await page.waitForTimeout(200);await page.evaluate(()=>{location.hash='auto-apply';});};
  await show();
  const sheet=page.getByRole('table',{name:'Open roles'}),box=name=>sheet.getByRole('checkbox',{name}),start=page.getByRole('button',{name:/^Auto apply/});
  if(real){
    version='new';ready=true;denied=false;await page.setViewportSize({width:1304,height:1000});await show();const shot=name=>page.screenshot({path:process.env.TRACK_SHOT+'-'+name+'.png'});
    await sheet.waitFor();const free=sheet.locator('tbody input:enabled');for(let i=0;i<9;i++)await free.nth(i).check();
    await page.locator('.auto-apply-bar').evaluate(node=>node.scrollIntoView());await page.mouse.wheel(0,-140);await page.waitForTimeout(500);await shot('picked');
    await start.click();const list=page.getByRole('region',{name:'Your applications'});await list.waitFor();await page.waitForTimeout(400);await shot('started');
    await list.evaluate(node=>node.scrollIntoView({block:'center'}));await page.waitForTimeout(400);await shot('queue');
    await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});await page.waitForTimeout(300);await shot('queue-dark');await page.evaluate(()=>{document.documentElement.dataset.theme='light';});
    await page.setViewportSize({width:390,height:900});await page.waitForTimeout(400);await list.evaluate(node=>node.scrollIntoView());await shot('queue-phone');await page.locator('.auto-apply-bar').evaluate(node=>node.scrollIntoView());await shot('picked-phone');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));return;
  }
  await page.setViewportSize({width:1304,height:900});
  await sheet.waitFor();assert.ok(await start.isDisabled());
  // A link that leads to no single form, and a role that is not open yet, are not offered.
  assert.deepEqual([await box('Select Summer Analyst at Citi').isEnabled(),await box('Select Summer Analyst at Lazard').isEnabled()],[true,false]);
  // Clicking such a box says why.
  await box('Select Summer Analyst at Lazard').click({force:true});await page.getByText('Lazard: Orbit can’t fill this one in from the list.',{exact:false}).waitFor();
  await sheet.getByText('StepStone',{exact:true}).click({force:true});await page.getByText('StepStone: Orbit can fill this one in after its next update',{exact:false}).waitFor();
  await page.getByLabel('Role status').selectOption('all');assert.equal(await box('Select Summer Analyst at Moelis').isEnabled(),false);
  await box('Select every role shown').check();
  assert.equal(await start.innerText(),'Auto apply to 2 roles');
  await start.click();await page.getByText('Starting from this list comes with the next update',{exact:false}).waitFor();assert.deepEqual(sent,[]);
  version='new';await show();await sheet.waitFor();
  // Setup comes first, and the ticked roles start by themselves once it is done.
  await box('Select Summer Analyst at Citi').check();await box('Select Summer Analyst at Evercore').check();await start.click();
  const dialog=page.getByRole('dialog');await dialog.waitFor();assert.deepEqual(sent,[]);
  ready=true;await dialog.getByRole('button',{name:'Set up later'}).click();
  await page.getByText('Chrome needs your OK',{exact:false}).waitFor();assert.deepEqual([sent,saved],[['start'],[]]);
  await start.click();
  // Started: the page is Orbit at work, like an Outreach task, with one next step.
  const mine=page.getByRole('region',{name:'Your applications'}),strip=page.getByRole('region',{name:'Applications under way'}),back=page.getByRole('button',{name:'All roles'}),look=()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.getByRole('heading',{name:'1 form needs you'}).waitFor();await page.getByRole('button',{name:'Open the form: Summer Analyst at Citi'}).first().waitFor();
  assert.equal(await page.locator('.job-map').count(),0);
  // What the form asks is asked at the form, never here.
  assert.equal(await page.getByText('What interests you about this firm?').count(),0);assert.equal(await page.locator('#content input').count(),0);
  await back.click();await strip.getByText('1 form needs you, 1 is ready to submit.').waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('.sheet tbody tr')].some(row=>/Citi/.test(row.textContent) && /Needs you/.test(row.textContent)));
  assert.equal(await box('Select Summer Analyst at Citi').isDisabled(),true);assert.ok(await start.isDisabled());
  assert.deepEqual(saved,[['Citi','saved'],['Citi','applying'],['Evercore','saved'],['Evercore','applying']]);
  await strip.getByRole('button',{name:'Continue'}).click();
  queue[0]={...queue[0],status:'review',reason:''};questions=[];await look();
  await page.getByRole('heading',{name:'2 forms are ready'}).waitFor();
  await mine.getByRole('button',{name:'Check and submit: Summer Analyst at Citi'}).click();
  await mine.getByText('Applied',{exact:true}).waitFor();await page.getByRole('heading',{name:'1 form is ready'}).waitFor();
  for(let i=0;i<20 && saved.length<5;i++)await page.waitForTimeout(100);
  assert.deepEqual(saved.at(-1),['Citi','applied']);
  assert.deepEqual([...tracked.values()].map(job=>[job.url,job.stage]),[[jobs[0].url,'applied'],[jobs[1].url,'applying']]);
  await mine.getByRole('button',{name:'Remove: Summer Analyst at Evercore'}).click();
  await page.getByRole('heading',{name:'You applied to 1 role'}).waitFor();await page.getByRole('button',{name:'Choose more roles'}).click();
  assert.equal(await box('Select Summer Analyst at Evercore').isEnabled(),true);
  assert.deepEqual(sent,['start','start','open','remove']);
  // The form behind the firm's own page: the newest extension fills it in, and the role keeps the firm's link.
  version='forms';await show();await sheet.waitFor();
  await box('Select Summer Analyst at StepStone').check();await start.click();await mine.getByText('StepStone',{exact:true}).waitFor();
  assert.equal(queue[0].from,'https://job-boards.greenhouse.io/embed/job_app?for=stepstone&token=8112319');
  for(let i=0;i<20 && saved.at(-1)[1]!=='applying';i++)await page.waitForTimeout(100);
  assert.deepEqual(saved.slice(-2),[['StepStone','saved'],['StepStone','applying']]);
  await back.click();assert.equal(await box('Select Summer Analyst at StepStone').isDisabled(),true);
  // Stopped: what it needs in plain words. The questions themselves wait at the form.
  const asked='Have you ever been employed previously by TD Bank or any of its affiliates, or a company that was acquired by or merged with TD Bank, including a TD Co-op or Internship Program?';
  queue=[{scope:'t0',from:jobs[0].url,title:'Summer Analyst at Citi',status:'attention',waiting:false,reason:'This site asks you to sign in or create an account.',finishedAt:null,
      stop:{title:'Sign in to continue',text:'This site asks you to sign in or create an account. Do that on the application page. Orbit continues on its own once you’re in.',asks:[],auto:true}},
    {scope:'t1',from:jobs[1].url,title:'Summer Analyst at TD Securities',status:'attention',waiting:false,reason:asked+' · Passport number',finishedAt:null,
      stop:{title:'2 questions for you',text:'Orbit never enters ID numbers. Answer here. Orbit continues on its own after that.',asks:[asked,'Passport number'],auto:true}}];
  questions=[{label:asked,count:1,options:['Yes','No']}];
  await show();await strip.getByText('2 forms need you.').waitFor();
  if(process.env.STOP_SHOT)await page.screenshot({path:process.env.STOP_SHOT+'.png'});
  await strip.getByRole('button',{name:'Continue'}).click();
  await mine.getByText('Sign in to continue. This site asks you to sign in',{exact:false}).waitFor();
  await mine.getByRole('button',{name:'Open to sign in: Summer Analyst at Citi'}).waitFor();
  await mine.getByText('2 questions left for you. You answer on the form.').waitFor();
  assert.equal(await page.getByText(asked).count(),0);assert.equal(await page.getByText('Passport number').count(),0);
  // What only a look can settle goes on when the person says so.
  queue[1]={...queue[1],stop:{title:'Check the AI draft',text:'Check this on the page, then choose Continue.',asks:['Why us?'],auto:false}};await look();
  await mine.getByText('Check the AI draft. Read them on the form, then choose Continue.').waitFor();
  await mine.getByRole('button',{name:'Continue: Summer Analyst at TD Securities'}).click();await page.getByText('Orbit is going on with TD Securities.').waitFor();
  assert.equal(sent.at(-1),'retry');
  // Coming back while Orbit works opens the map with progress still reachable.
  queue=[{...queue[1],status:'advancing',stop:undefined},{...queue[0],status:'queued',stop:undefined}];await show();
  await page.locator('.job-map').waitFor();
  await strip.getByRole('button',{name:'See progress'}).click();
  await page.getByRole('heading',{name:'Orbit is filling in TD Securities'}).waitFor();await page.getByText('This page is done. Moving on to the next one.',{exact:false}).waitFor();
  await mine.getByText('Live').waitFor();await mine.getByText('Up next').waitFor();
  await page.setViewportSize({width:390,height:900});await page.waitForTimeout(300);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});

const oneCurrency={creditSystem:{version:2,unified:{person:10,opened:5,application:5,freeOnce:200,hirevueMembers:true,hirevueTrial:5}},billingEnabled:true,stripeCheckoutEnabled:true,
  plans:[{id:'free',priceUsd:0,credits:200},{id:'pro',priceUsd:39,credits:6000},{id:'basic',priceUsd:19,credits:2000},{id:'jobpass',priceUsd:99,credits:20000},{id:'power',priceUsd:149,credits:30000}]};

test('Auto Apply shows what it costs, holds credits for what it starts and reports how each application ended',async t=>{
  const extensionId='a'.repeat(32),releaseId='0.11.9',opens=new Date(Date.now()-20*86400000).toLocaleDateString('en-CA');
  const jobs=['Evercore','Lazard','Moelis'].map((company,index)=>({id:String(index),company,title:'Summer Analyst',group:'Boutique',locations:['New York'],places:['New York'],opens,closes:'',lastOpened:'',stage:'',cv:true,coverLetter:'',written:false,visa:'',url:'https://job-boards.greenhouse.io/x/jobs/'+(index+1)}));
  let remaining=12,queue=[],refuse=false;const calls=[],sent=[];
  const {open}=await workspace(t,{...desktopFlags,extensionId,storeExtensionId:extensionId,releaseId,auth:oneCurrency,account:()=>({plan:'free',credits:{remaining,included:200,used:200-remaining,reserved:0}})},({path,body,reply})=>{
    if(path==='/api/workspace/application-tracker')return reply({applications:[],sharing:true});
    if(path.startsWith('/api/workspace/application-tracker/'))return reply({application:body});
    if(path==='/api/workspace/job-lists')return reply({id:'fin',lists:[{id:'fin',label:'Finance'}],checkedAt:'2026-12-23T10:00:00Z',cities:{'New York':[-74,40.7]},jobs});
    if(path==='/api/workspace/application-credits/hold'){calls.push(['hold',body.jobs]);if(refuse)return reply({code:'insufficient_credits',error:'There are not enough credits for these applications.',needed:5,available:0},402);remaining-=5*body.jobs.length;return reply({held:body.jobs.length});}
    if(path==='/api/workspace/application-credits/report'){calls.push(['report',Object.fromEntries(body.jobs.map(job=>[job.scope,job.outcome]))]);return reply({charged:1,released:0});}
  });
  const page=await open('');
  await page.exposeFunction('extensionBridge',message=>{
    if(message.type==='orbit-installed-ping')return {installed:true,extensionId,releaseId,orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,applyQueue:1,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}};
    if(message.type!=='orbit-apply-queue')return {checked:true,ready:true,answered:[]};
    const state=()=>({version:1,ready:true,missing:[],notice:'',questions:[],jobs:queue});
    if(message.action==='status')return state();
    sent.push(message.action);
    if(message.action==='start'){
      const added=message.roles.map(role=>({scope:'s'+role.url.at(-1),from:role.url,title:role.title,status:'queued',waiting:false,reason:'',finishedAt:null}));queue=[...queue,...added];
      return {...state(),results:message.roles.map(role=>({from:role.url,added:true,reason:''}))};
    }
    if(message.action==='remove')queue=queue.filter(job=>job.scope!==message.scope);
    return state();
  });
  await page.evaluate(()=>{window.chrome??={};Object.defineProperty(chrome,'runtime',{configurable:true,value:{lastError:undefined,sendMessage(_id,message,done){window.extensionBridge(message).then(done);}}});
    localStorage.setItem('orbit.web.first-run.care.apply-tutorial',JSON.stringify({completed:true}));});
  await page.setViewportSize({width:1304,height:900});
  await page.evaluate(()=>{location.hash='auto-apply';});
  const sheet=page.getByRole('table',{name:'Open roles'}),box=name=>sheet.getByRole('checkbox',{name:'Select Summer Analyst at '+name}),start=page.getByRole('button',{name:/^Auto apply/}),bar=page.locator('.auto-apply-bar');
  await sheet.waitFor();
  assert.match(await bar.innerText(),/for 5 credits/);
  for(const name of ['Evercore','Lazard','Moelis'])await box(name).check();
  assert.match(await bar.innerText(),/3 roles cost 15 credits, and you have 12\./);assert.ok(await start.isDisabled());
  assert.equal(await bar.getByRole('link',{name:'Get credits'}).getAttribute('href'),'#plans');
  if(process.env.CREDIT_SHOT)await bar.screenshot({path:process.env.CREDIT_SHOT+'-short.png'});
  await box('Moelis').uncheck();
  assert.match(await bar.innerText(),/Up to 10 credits/);
  if(process.env.CREDIT_SHOT)await bar.screenshot({path:process.env.CREDIT_SHOT+'-picked.png'});
  await start.click();await page.getByRole('heading',{name:'Orbit is starting'}).waitFor();
  assert.deepEqual(calls,[['report',{}],['hold',['s1','s2']]]);
  await page.locator('[data-credits]').filter({hasText:/^2 credits/}).waitFor({state:'attached'});
  const reported=async want=>{for(let i=0;i<60 && JSON.stringify(calls.at(-1)?.[1])!==JSON.stringify(want);i++)await page.waitForTimeout(100);assert.deepEqual(calls.at(-1),['report',want]);};
  // Questions left for the person still mean the form is filled in; a page that never opened does not.
  queue=[{...queue[0],status:'attention',reason:'What interests you about this firm? · Start date'},{...queue[1],status:'attention',reason:'The employer page did not finish loading.'}];
  await reported({s1:'filled',s2:'failed'});
  const count=calls.length;await page.waitForTimeout(2500);assert.equal(calls.length,count,'Nothing is told twice');
  // Someone else spent the credits meanwhile: the roles leave the list again.
  remaining=5;await page.evaluate(()=>window.dispatchEvent(new Event('orbit:balance-changed')));
  await page.locator('[data-credits]').filter({hasText:/^5 credits/}).waitFor({state:'attached'});
  await page.getByRole('button',{name:'All roles'}).click();
  refuse=true;await box('Moelis').check();await start.click();
  await page.getByText('There are not enough credits for these applications.').waitFor();
  assert.deepEqual(sent,['start','start','remove']);assert.equal(queue.length,2);
});

test('Billing shows one balance, the price of each tool, what it was used for and the way to the plans',async t=>{
  const {open}=await workspace(t,{...desktopFlags,auth:oneCurrency,account:{plan:'free',starterIntroEligible:true,credits:{remaining:135,included:200,used:65,reserved:0}}},({path,reply})=>{
    if(path==='/api/workspace/application-credits')return reply({enabled:true,networking:40,applications:25});
  });
  const page=await open('billing'),prices=page.locator('.credit-prices');
  await prices.getByText('40 used').waitFor();await prices.getByText('25 used').waitFor();
  assert.match(await prices.innerText(),/10 credits per person[\s\S]*for someone you found yourself: 5\.[\s\S]*5 credits per role[\s\S]*No credits[\s\S]*every paid plan\. 5 free answers/);
  await page.getByText('They are given once for each LinkedIn and do not refill.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Choose a plan'}).getAttribute('href'),'#plans');
  assert.equal(await page.getByRole('link',{name:'Compare plans'}).count(),0);
  // The orbit counts whole people and applications, never more than the balance pays for.
  const reach=page.locator('.plans-stage strong');
  await reach.getByText('13 people',{exact:true}).waitFor();
  await page.locator('.billing-reach label').filter({hasText:'Apply'}).click();await reach.getByText('27 applications',{exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.CREDIT_SHOT){
    await page.screenshot({path:process.env.CREDIT_SHOT+'-billing-phone.png',fullPage:true});
    await page.setViewportSize({width:1304,height:1000});await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(1500);await page.screenshot({path:process.env.CREDIT_SHOT+'-billing.png',fullPage:true});
    await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});await page.waitForTimeout(300);await page.screenshot({path:process.env.CREDIT_SHOT+'-billing-dark.png',fullPage:true});
  }
});

const plansFor=(t,account,handle)=>workspace(t,{...desktopFlags,auth:oneCurrency,account:()=>({plan:'free',credits:{remaining:0,included:200,used:200,reserved:0},...account})},handle);

test('Plans shows what each plan reaches and starts checkout for the one chosen',async t=>{
  const {open,writes}=await plansFor(t,{starterIntroEligible:true},({path,reply})=>path==='/api/billing/checkout'?reply({url:'https://unexpected.example.test/'}):undefined);
  const page=await open('plans'),rows=page.locator('.plans-choices label'),stage=page.locator('.plans-stage');
  await page.getByRole('heading',{name:'Choose your orbit.'}).waitFor();
  assert.deepEqual(await rows.locator('b').allInnerTexts(),['Starter','$9.99','Pro','$39','Recruiting Season Pass','$99','Power','$149']);
  // The first-month discount belongs to Starter alone.
  assert.match(await rows.nth(0).innerText(),/first month, then \$19/);
  assert.doesNotMatch((await rows.allInnerTexts()).slice(1).join(),/9\.99|first month/);
  await stage.getByText('200 people',{exact:true}).waitFor();
  await page.getByText('$9.99 today, then $19 a month until you cancel.',{exact:false}).waitFor();
  await rows.nth(2).click();
  await stage.getByText('2,000 people',{exact:true}).waitFor();
  await stage.getByText('or 4,000 applications, over three months.').waitFor();
  await page.getByText('$99 every three months until you cancel.',{exact:false}).waitFor();
  await page.keyboard.press('ArrowDown');
  await stage.getByText('3,000 people',{exact:true}).waitFor();
  await page.keyboard.press('ArrowUp');
  await page.getByRole('button',{name:'Continue with Recruiting Season Pass'}).click();
  await page.getByText(/unexpected provider address/).waitFor();
  assert.deepEqual(writes.filter(w=>w.path.startsWith('/api/billing/')).map(w=>[w.path,w.body]),[['/api/billing/checkout',{plan:'jobpass'}]]);
  for(const [width,height,name] of [[390,844,'phone'],[820,1100,'tablet'],[1088,760,'small'],[1440,900,'desktop']]){
    await page.setViewportSize({width,height});await page.waitForTimeout(process.env.CREDIT_SHOT?1800:50);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name);
    if(process.env.CREDIT_SHOT)await page.screenshot({path:process.env.CREDIT_SHOT+'-plans-'+name+'.png',fullPage:true});
  }
  if(process.env.CREDIT_SHOT){
    for(const [i,name] of [[0,'starter'],[1,'pro'],[3,'power']]){await rows.nth(i).click();await page.waitForTimeout(1800);await page.screenshot({path:process.env.CREDIT_SHOT+'-plans-'+name+'.png'});}
    await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});await page.waitForTimeout(400);await page.screenshot({path:process.env.CREDIT_SHOT+'-plans-dark.png'});
  }
});

test('Plans leaves the first-month price out for someone who already had a plan',async t=>{
  const {open}=await plansFor(t,{starterIntroEligible:false});
  const page=await open('plans'),row=page.locator('.plans-choices label').first();await row.waitFor();
  assert.match(await row.innerText(),/\$19\s+a month/);assert.doesNotMatch(await page.locator('.plans-page').innerText(),/9\.99/);
});

test('Plans opens on the plan someone has, never sells it twice and leaves a paying member to Stripe',async t=>{
  const account={plan:'pro',hasBilling:false,billingProvider:'stripe'};
  const {open,writes}=await plansFor(t,account,({path,reply})=>path==='/api/billing/portal'?reply({url:'https://unexpected.example.test/'}):undefined);
  let page=await open('plans');
  await page.getByText('600 people',{exact:true}).waitFor();
  assert.ok(await page.getByRole('button',{name:'You have Pro'}).isDisabled());
  account.hasBilling=true;page=await open('plans');
  await page.getByRole('button',{name:'Manage subscription'}).click();
  await page.getByText(/unexpected provider address/).waitFor();
  assert.deepEqual(writes.filter(w=>w.path.startsWith('/api/billing/')).map(w=>w.path),['/api/billing/portal']);
});

test('A finished run asks how Orbit did, saves one tap, and adds details to the same record',async t=>{
  let fail=true;
  const task={id,kind:'web_goal',name:'NYU coffee chats',goal:'Draft emails to alumni',status:'completed',people:[],
    goalContract:{emailDelivery:{mode:'draft',targetCount:2}},agentState:{emailOutcomes:[]}};
  const {open,writes}=await workspace(t,desktopFlags,({path,reply})=>{
    if(path===tasks+'/'+id)return reply({task});
    if(path==='/api/feedback')return fail?reply({message:'Unavailable'},503):reply({id:'41'});
  });
  const page=await open('task/'+id);
  const card=page.getByRole('region',{name:'Feedback'});
  const rate=name=>card.getByRole('button',{name,exact:true});
  await card.getByRole('heading',{name:'How did Orbit do?'}).waitFor();
  assert.equal(await card.getByRole('textbox').count(),0);
  await rate('Needs work').click();
  await card.getByText(/Could not send feedback/).waitFor();
  assert.equal(await card.getByText(/Rating received/).count(),0,'A failed rating is never shown as saved');
  fail=false;writes.length=0;
  await rate('Needs work').click();
  await card.getByText(/Rating received/).waitFor();
  await rate('Email quality').click();
  await card.getByRole('textbox').fill('Shorter, please');
  await rate('Save details').click();
  await card.getByText(/goes straight to the Orbit team/).waitFor();
  const brief={campaignName:'NYU coffee chats',targetCount:2,capability:'email_outreach',sendingMode:'draft'};
  const base={campaignId:null,runId:id,rating:2,source:'completion',appVersion:'web',taskBrief:brief,userInstructions:'',instructionsConsent:false};
  assert.deepEqual(writes.map(w=>w.body),[{...base,category:'',message:''},
    {...base,category:'Email quality',message:'Shorter, please',feedbackId:'41'}]);
  await page.reload();
  await card.getByText(/goes straight to the Orbit team/).waitFor();
  assert.equal(await rate('Great').count(),0,'A task is rated once');
  task.status='running';
  await page.reload();
  await page.getByRole('region',{name:'Task progress'}).waitFor();
  assert.equal(await card.count(),0,'A running task asks for nothing');
});

test('Desktop task names, reference files, templates and résumé selections survive retries and stay out of the mission',async t=>{
  const {open,writes}=await workspace(t,desktopFlags,({path,reply,body})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath)return reply(signed(body));
    if(path==='/api/workspace/documents')return reply({documents:[{id,name:'notes.txt',sizeBytes:4,textStatus:'ready'}]});
    if(path===tasks || path===goals)return reply({message:'No receipt'},503);
  });
  const page=await open('outreach');
  const goal='Find analytics alumni in New York';
  await prompt(page).fill(goal);
  await page.getByText('Saved files',{exact:true}).click();
  await page.getByLabel('Use notes.txt').check();
  await review(page);
  await reviewHeading(page).filter({hasText:'NYU alumni'}).waitFor();
  await button(page,'Rename campaign').click();
  const name=page.getByRole('textbox',{name:'Campaign name',exact:true});
  await name.fill('New York alumni');
  await name.press('Enter');
  assert.equal(await reviewHeading(page).textContent(),'New York alumni');
  await reviewedGoal(page,goal);
  await outcome(page,'Draft').check();
  await preferences(page).click();
  await page.getByText('Use my own email template',{exact:true}).click();
  const emailTemplate={subject:'Coffee in New York?',body:'I would love to hear about your team.'};
  await page.getByLabel('Subject',{exact:true}).fill(emailTemplate.subject);
  await page.getByLabel('Email body',{exact:true}).fill(emailTemplate.body);
  await attachment(page).check();
  await page.getByText(/Profile résumé.pdf · Uses/).waitFor();
  await button(page,'Done').click();
  assert.deepEqual(writes.map(w=>w.path),[planPath]);
  await outcome(page,'Research').check();
  await startResearch(page).click();
  await page.getByText('No receipt Check task history',{exact:true}).waitFor();
  assert.deepEqual(writes.map(w=>w.path),[planPath,tasks]);
  const {campaignName,...plan}=signed(writes[0].body);
  assert.deepEqual(writes[1].body,{goal,...plan,name:'New York alumni',documentIds:[id],requestId:writes[1].body.requestId});
  await outcome(page,'Draft').check();
  await startDrafts(page).click();
  await page.getByText('No receipt Check task history',{exact:true}).waitFor();
  assert.deepEqual(writes.map(w=>w.path),[planPath,tasks,goals]);
  assert.deepEqual(writes[2].body,{goal,name:'New York alumni',outreach:{emailTemplate,attachResume:true},documentIds:[id],
    resumeVersion:resume.version,requestId:writes[2].body.requestId,emailDelivery:{mode:'draft',targetCount:10}});
  await page.reload();
  await review(page);
  await startDrafts(page).click();
  await page.getByText(/No receipt/).waitFor();
  assert.deepEqual(writes[3],writes[2]);
  await preferences(page).click();
  await outcome(page,'Send').check();
  await sendConsent(page).check();
  await attachment(page).uncheck();
  assert.equal(await sendConsent(page).isChecked(),false);
  await sendConsent(page).check();
  await button(page,'Edit email template').click();
  await button(page,'Clear and let Orbit write').click();
  assert.equal(await sendConsent(page).isChecked(),false);
  await sendConsent(page).check();
  await button(page,'Start Orbit').click();
  await page.getByText(/No receipt/).waitFor();
  assert.deepEqual(writes[4].body.outreach,{emailTemplate:null,attachResume:false});
  assert.equal(writes[4].body.resumeVersion,undefined);
  assert.equal(writes[4].body.sendConsent,true);
  assert.notEqual(writes[4].body.requestId,writes[3].body.requestId);
});

test('Review re-signs committed counts and edited terms, keeps the goal count hint and ignores late or mismatched plans',async t=>{
  let release;
  const delayed=new Promise(resolve=>{release=resolve;});
  const {open,writes}=await workspace(t,desktopFlags,({path,body,reply})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath){
      if(body.targetCount===50)return delayed.then(()=>reply(signed(body,'c')));
      if(body.targetCount===7)return reply(signed({...body,targetCount:1}));
      return reply(signed({...body,targetCount:body.preferGoalCount?12:body.targetCount},body.preferGoalCount?'a':'b'));
    }
    if(path===tasks)return reply({message:'Search unavailable'},503);
  });
  const page=await open('outreach');
  // Only the server reads this number, so the page asks it to.
  const goal='Find a dozen NYU alumni for coffee chats';
  await prompt(page).fill(goal);
  await review(page);
  await reviewHeading(page).filter({hasText:'NYU alumni'}).waitFor();
  assert.deepEqual(writes[0].body,{goal,requestedAction:'people_research',targetCount:10,preferGoalCount:true});
  const preset=presetFor(page),custom=customFor(page);
  assert.deepEqual(await preset.locator('option').allTextContents(),['10 people','25 people','50 people','Custom number']);
  assert.equal(await custom.inputValue(),'12');
  await custom.fill('201');
  await custom.press('Enter');
  assert.ok(await startResearch(page).isDisabled());
  await custom.fill('150');
  assert.equal(writes.length,1);
  await custom.press('Enter');
  await page.getByText('Up to 150 verified matches',{exact:true}).waitFor();
  await reviewHeading(page).filter({hasText:'NYU alumni'}).waitFor();
  assert.deepEqual(writes[1].body,{goal,requestedAction:'people_research',targetCount:150,
    previousPlan:signed({requestedAction:'people_research',targetCount:12})});
  await preset.selectOption('50');
  await button(page,'Updating plan…').waitFor();
  assert.ok(await button(page,'Updating plan…').isDisabled());
  await preset.selectOption('10');
  await startResearch(page).waitFor();
  release();
  await page.locator('.search-terms summary').click();
  await searchTerms(page).fill('NYU analysts');
  await searchTerms(page).press('Enter');
  await startResearch(page).waitFor();
  assert.equal(writes.at(-1).body.query,'NYU analysts');
  assert.equal(writes.at(-1).body.previousPlan.targetCount,10);
  assert.equal(await preset.inputValue(),'10');
  await outcome(page,'Draft').check();
  assert.equal(await preset.inputValue(),'10');
  await outcome(page,'Research').check();
  await preset.selectOption('custom');
  await custom.fill('7');
  await custom.press('Enter');
  await page.getByText(/did not match/).waitFor();
  assert.ok(await startResearch(page).isDisabled());
  await custom.fill('200');
  await custom.press('Enter');
  await startResearch(page).waitFor();
  assert.ok(writes.every(w=>w.path===planPath));
  await startResearch(page).click();
  await page.getByText(/Search unavailable/).waitFor();
  const body=writes.at(-1).body;
  assert.equal(body.targetCount,200);
  assert.equal(body.requestedAction,'people_research');
  assert.equal(body.query,'NYU analysts');
  assert.equal(body.planSignature,'b'.repeat(64));
  assert.equal(body.goal,goal);
  assert.equal(body.outreach,undefined);
  await page.reload();
  await review(page);
  assert.equal(await custom.inputValue(),'200');
  await startResearch(page).click();
  await page.getByText(/Search unavailable/).waitFor();
  assert.deepEqual(writes.at(-1).body,body);
});

test('Profile defaults are account settings, task overrides are local, and missing files or preferences block email only',async t=>{
  let stored=defaults,failed=false;
  const {open,writes}=await workspace(t,desktopFlags,({path,method,body,reply})=>{
    if(path===defaultsPath){
      if(failed)return reply({error:'Unavailable'},503);
      if(method==='PUT')stored={outreach:body.outreach,resume};
      return reply(stored);
    }
    if(path==='/api/profile/resume')return reply({resume});
    if(path===planPath)return reply(signed(body));
    if(path===goals)return reply({message:'No receipt'},503);
  });
  const profile=await open('profile/outreach');
  await profile.getByLabel('Subject',{exact:true}).fill('From the profile');
  await button(profile,'Save').click();
  await profile.waitForURL('**/#settings');
  await profile.evaluate(()=>{location.hash='profile/resume';});
  await profile.getByRole('switch',{name:/Attach it to my emails/}).check();
  await profile.getByText('New emails carry your résumé.').waitFor();
  assert.deepEqual(writes.map(w=>[w.path,w.method,w.body.outreach.attachResume,w.body.outreach.emailTemplate.subject,w.body.resumeVersion]),
    [[defaultsPath,'PUT',false,'From the profile',resume.version],[defaultsPath,'PUT',true,'From the profile',resume.version]]);
  const page=await open('outreach');
  await prompt(page).fill('Find analysts at NYU');
  await review(page);
  await outcome(page,'Draft').check();
  await preferences(page).click();
  await page.getByText('Your profile template',{exact:true}).waitFor();
  assert.ok(await attachment(page).isChecked());
  await button(page,'Edit email template').click();
  await button(page,'Clear and let Orbit write').click();
  await attachment(page).uncheck();
  await startDrafts(page).click();
  await page.getByText(/No receipt/).waitFor();
  assert.deepEqual(writes.at(-1).body.outreach,{emailTemplate:null,attachResume:false});
  assert.equal(writes.filter(w=>w.path===defaultsPath).length,2);
  failed=true;
  await page.reload();
  await review(page);
  await button(page,'Retry preferences').waitFor();
  assert.ok(await startDrafts(page).isDisabled());
  await outcome(page,'Research').check();
  assert.ok(await startResearch(page).isEnabled());
  await outcome(page,'Draft').check();
  failed=false;stored={...stored,resume:null};
  await button(page,'Retry preferences').click();
  await attachment(page).check();
  await page.getByRole('link',{name:'Upload a résumé',exact:true}).waitFor();
  assert.ok(await startDrafts(page).isDisabled());
  await attachment(page).uncheck();
  assert.ok(await startDrafts(page).isEnabled());
});

test('Changing a preset never carries a 25-draft limit or prior consent into a send',async t=>{
  const {open,writes}=await workspace(t,flags);
  const page=await open();
  await prompt(page).fill('Draft introductions to alumni');
  await review(page);
  const preset=page.getByRole('combobox',{name:'How many people',exact:true});
  const limits=page.getByRole('group',{name:'Task limits',exact:true});
  const count=page.getByLabel('Maximum recipients',{exact:true});
  await outcome(page,'Draft').check();
  await preset.selectOption('25');
  await limits.getByText('Up to 25 drafts',{exact:true}).waitFor();
  assert.ok(await count.isHidden());
  assert.ok(await startDrafts(page).isEnabled());
  await outcome(page,'Send').check();
  assert.equal(await preset.inputValue(),'custom');
  assert.equal(await count.inputValue(),'25');
  assert.equal(await count.getAttribute('aria-invalid'),'true');
  await sendConsent(page).check();
  const send=button(page,'Start Orbit');
  assert.ok(await send.isDisabled());
  await preset.selectOption('20');
  await limits.getByText('Up to 20 emails',{exact:true}).waitFor();
  assert.ok(!await sendConsent(page).isChecked());
  assert.ok(await send.isDisabled());
  await sendConsent(page).check();
  assert.ok(await send.isEnabled());
  await preset.selectOption('10');
  assert.ok(!await sendConsent(page).isChecked());
  assert.ok(await send.isDisabled());
  assert.deepEqual(writes,[]);
});

test('Selecting Gmail drafts keeps the current goal and files even when a different legacy draft exists',async t=>{
  const file={id,name:'private-legacy.txt',sizeBytes:7,textStatus:'ready'};
  const {open,writes}=await workspace(t,flags,({path,reply})=>
    path==='/api/workspace/documents'?reply({documents:[file]}):undefined);
  const page=await open('outreach');
  await prompt(page).waitFor();
  await page.evaluate(({goal,id})=>{
    const key='orbit.web.cold-email-editor.journey';
    const legacy=JSON.stringify({unified:true,goal,delivery:'send',targetCount:2,consent:true,documentIds:[id]});
    sessionStorage.setItem(key,legacy);
    localStorage.setItem(key,legacy);
  },{goal:testGoal,id});
  await page.reload();
  assert.equal(await prompt(page).inputValue(),'');
  const archived=await open('outreach/action');
  assert.equal(await prompt(archived).inputValue(),testGoal);
  await button(archived,'Remove '+file.name+' from this task').waitFor();
  await review(archived);
  assert.ok(await outcome(archived,'Draft').isChecked());
  await outcome(archived,'Send').check();
  assert.ok(await button(archived,'Start Orbit').isDisabled());
  await archived.close();
  const current='Research local renewable energy firms';
  await prompt(page).fill(current);
  await review(page);
  for(const name of ['Draft','Send','Research']){
    await outcome(page,name).check();
    await reviewedGoal(page,current);
    assert.equal(await page.locator('.document-chip').count(),0);
    if(name==='Send')assert.ok(await button(page,'Start Orbit').isDisabled());
  }
  assert.deepEqual(writes,[]);
});

test('Draft retry after a lost response reuses one request across tabs and never opts into sending',async t=>{
  const task={id,kind:'web_goal',goal:testGoal,status:'completed',goalContract:{emailDelivery:{mode:'draft',targetCount:2}}};
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  let attempts=0;
  const {open,writes}=await workspace(t,flags,({path,reply})=>{
    if(path===goals)return ++attempts===1?hold.then(()=>reply({message:'Receipt unavailable'},503)):reply({task},201);
    if(path===tasks+'/'+id)return reply({task});
  });
  const page=await open();
  await prompt(page).fill(testGoal);
  await review(page);
  const count=page.getByLabel('Maximum recipients',{exact:true});
  await count.fill('26');
  assert.ok(await startDrafts(page).isDisabled());
  await count.fill('2');
  await page.getByText('Each new email address costs 3 credits, even if skipped. 5 per confirmed Gmail draft.',{exact:true}).waitFor();
  // Keep the request in flight through the second click.
  try{await startDrafts(page).dblclick();}finally{release();}
  await page.getByText(/Receipt unavailable/).waitFor();
  assert.equal(writes.length,1);
  await page.close();
  const restored=await open();
  assert.equal(await prompt(restored).inputValue(),testGoal);
  await review(restored);
  await restored.getByText(/A previous request may already have started/).waitFor();
  assert.equal(await restored.getByLabel('Maximum recipients',{exact:true}).inputValue(),'2');
  await startDrafts(restored).click();
  await restored.waitForURL(url=>url.hash==='#task/'+id);
  await restored.getByRole('heading',{level:1,name:'No target results yet'}).waitFor();
  assert.deepEqual(writes.map(w=>[w.method,w.path]),[['POST',goals],['POST',goals]]);
  const {requestId}=writes[0].body;
  assert.match(requestId,/^[a-f\d-]{36}$/i);
  assert.deepEqual(writes[0].body,{goal:testGoal,requestId,emailDelivery:{mode:'draft',targetCount:2}});
  assert.deepEqual(writes[1].body,writes[0].body);
  const fresh=await open();
  assert.equal(await prompt(fresh).inputValue(),'');
});

const unread='Orbit could not read this goal just now. Please try again.';
const actionMode=page=>page.getByRole('region',{name:'Action mode',exact:true});
const startAction=page=>button(page,'Continue in Action mode');
const messageGoal='Send a LinkedIn message to 3 NYU alumni at Evercore';
const sending={mode:'action',deliverable:'send',permission:'send_authorized'};
const actionTaskFor=(body,permission)=>({id,kind:'web_goal',goal:body.goal,name:body.name,status:'queued',
  goalContract:{revision:1,permission,deliverable:body.deliverable}});

test('A goal that is neither an email nor a people search is reviewed in Action mode and starts exactly that',async t=>{
  const compare='Compare five consulting firms in New York',email='Draft cold emails to 3 NYU alumni';
  const answers={[messageGoal]:sending,[compare]:{mode:'action',deliverable:'research',permission:'research_only'},[email]:{mode:'email'}};
  let task,failing=true;
  const {open,writes}=await workspace(t,desktopFlags,({path,body,reply})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath)return reply(signed(body));
    if(path===routePath)return failing?reply({error:unread},502):reply(answers[body.goal]);
    if(path===goals){task=actionTaskFor(body,answers[body.goal].permission);return reply({task},201);}
    if(path===tasks+'/'+id)return reply({task});
  });
  const page=await open('outreach'),mode=actionMode(page);
  await prompt(page).fill(messageGoal);
  // A goal Orbit could not read opens no review at all: guessing could send.
  await button(page,'Review task').click();
  await page.getByText(unread).waitFor();
  assert.equal(await page.locator('.review-screen').count(),0);
  failing=false;
  await button(page,'Review task').click();
  await mode.getByRole('heading',{name:'Orbit will follow your goal.',exact:true}).waitFor();
  await reviewedGoal(page,messageGoal);
  assert.equal(await page.getByText(unread).count(),0);
  await mode.getByText(/^Orbit will carry out the actions you requested/).waitFor();
  await mode.getByText('Each LinkedIn message or invitation that goes out costs 5 credits.',{exact:true}).waitFor();
  // The goal says what and how many. Email choices have no place here.
  assert.equal(await page.getByRole('radio').count(),0);
  assert.equal(await presetFor(page).count(),0);
  assert.equal(await preferences(page).isVisible(),false);
  assert.equal(await page.getByText('Browser task').count(),0);

  // Other words can ask for something else, so an edited goal is read again.
  await button(page,'Edit').click();
  const field=page.getByRole('textbox',{name:'Goal',exact:true});
  await field.fill(compare);
  failing=true;
  await button(page,'Save goal').click();
  await page.getByText(unread).waitFor();
  assert.equal(await field.inputValue(),compare);
  assert.ok(await startAction(page).isDisabled());
  failing=false;
  await button(page,'Save goal').click();
  await mode.getByText(/This goal does not authorize contacting anyone\.$/).waitFor();
  assert.equal(await mode.getByText(/5 credits/).isVisible(),false);
  await editGoal(page,email);
  assert.ok(await outcome(page,'Draft').isChecked());
  assert.equal(await mode.isVisible(),false);
  await editGoal(page,messageGoal);
  assert.deepEqual(writes.filter(w=>w.path===goals),[]);

  await startAction(page).click();
  await page.waitForURL(url=>url.hash==='#task/'+id);
  const started=writes.filter(w=>w.path===goals).map(w=>w.body);
  assert.equal(started.length,1);
  assert.deepEqual({...started[0],requestId:0},{goal:messageGoal,name:'Send a LinkedIn message to 3 NYU…',requestId:0,deliverable:'send'});
  await page.getByRole('heading',{level:1,name:'Queued'}).waitFor();
});

test('An Action mode start whose answer was lost is repeated as it was reviewed, without reading the goal again',async t=>{
  let answer,readings=0;
  const {open,writes}=await workspace(t,desktopFlags,({path,body,reply})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===routePath){readings++;return reply(sending);}
    if(path===goals)return answer?reply({task:answer(body)},201):reply({error:'The connection was lost.'},500);
    if(path===tasks+'/'+id)return reply({task:actionTaskFor({goal:messageGoal},'send_authorized')});
  });
  const page=await open('outreach');
  await prompt(page).fill(messageGoal);
  await review(page);
  await startAction(page).click();
  await page.getByText(/The connection was lost/).waitFor();
  // The person comes back in a new tab. The server now says something else
  // than the review did: that is not the task they started.
  answer=body=>actionTaskFor(body,'draft_only');
  const again=await open('outreach');
  await review(again);
  await startAction(again).click();
  await again.getByText(/could not confirm the reviewed task settings/).waitFor();
  assert.equal(new URL(again.url()).hash,'#outreach');
  answer=body=>actionTaskFor(body,'send_authorized');
  await startAction(again).click();
  await again.waitForURL(url=>url.hash==='#task/'+id);
  assert.equal(readings,1);
  assert.deepEqual(writes.map(w=>w.path),[goals,goals,goals]);
  assert.deepEqual(writes[1].body,writes[0].body);
  assert.deepEqual(writes[2].body,writes[0].body);
});

test('A workspace without Action mode keeps Research, Draft and Send for every goal',async t=>{
  const readings=[];
  const {open}=await workspace(t,desktopFlags,({path,body,reply})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath)return reply(signed(body));
    if(path===routePath){readings.push(body.goal);return reply({code:'goal_agent_unavailable',error:'The goal agent is not enabled in this workspace.'},503);}
  });
  const page=await open('outreach');
  await prompt(page).fill('Draft cold emails to 3 NYU alumni');
  await review(page);
  assert.ok(await outcome(page,'Draft').isChecked());
  await editGoal(page,messageGoal);
  assert.ok(await outcome(page,'Research').isChecked());
  assert.equal(await actionMode(page).isVisible(),false);
  await button(page,'Adjust task').click();
  await review(page);
  assert.deepEqual(readings,['Draft cold emails to 3 NYU alumni',messageGoal],'One goal is read once');
});

const alumna={name:'Robin Lee',url:'https://www.linkedin.com/in/robin-lee/'};
test('An Action mode task puts its decision first, then results, plan and activity in one column',async t=>{
  const note='Hi Robin, I study finance at NYU and would love to hear how you found your way to Evercore.';
  const quote='Robin Lee · You: Hi Robin';
  const done=(key,kind,name,more={})=>({id:key,actionId:key,kind,result:'done',recipientName:name,verification:'observed_browser_evidence',
    targetUrl:'https://www.linkedin.com/in/'+name.toLowerCase().replace(' ','-')+'/',evidence:[{quote}],...more});
  const contract={revision:3,permission:'send_authorized',targetCount:3,executionMode:'action',desktopAction:true};
  const action={plan:['Find three alumni','Write to each of them'],actions:[
    {id:'a1',operation:'click',label:'Send',status:'executed',effect:'linkedin_message',value:'Hi Sam',evidence:'The message is in the conversation.'},
    {id:'a2',operation:'click',label:'Show all results',status:'blocked',evidence:'The control was gone.'}],
    completion:{requestedCount:3,completedCount:1,remainingCount:2,unresolvedActionIds:[]},
    reportedProgress:{definition:{unit:'messages',requestedCount:3,successCriteria:'Each alum received one message.'},results:[
      {id:'r1',title:'Sam Reed',content:'Message sent',basis:'Seen in the conversation',verification:'observed_browser_evidence',sourceUrls:['https://www.linkedin.com/in/sam-reed/','javascript:alert(1)']},
      {id:'r2',title:'Kai Moss',content:'Works at Evercore',basis:'Told by a search page',verification:'needs_verification'}]}};
  let task={id,kind:'web_goal',name:'Evercore alumni',goal:messageGoal,status:'paused_user',errorCode:'GOAL_ACTION_REVIEW',updatedAt:'2026-12-25T10:00:00Z',goalContract:contract,
    agentState:{action,outcomes:[done('o1','linkedin_message','Sam Reed'),
      done('o2','linkedin_message','Sam Reed',{targetUrl:'https://linkedin.com/in/Sam-Reed/recent-activity/all/'}),done('o3','linkedin_message','Kai Moss',{result:'failed'}),
      done('o4','linkedin_comment','Sam Reed',{resourceUrl:'https://www.linkedin.com/feed/update/urn:li:activity:1/'})]},
    pendingBrowserAction:{status:'pending',actionId:actionIdFor(3),goalRevision:3,countsTowardLimit:true,
      authorizationReason:'You are not connected on LinkedIn, so this message costs 1 InMail credit.',
      proposal:{actionId:actionIdFor(3),effect:'linkedin_message',title:'Messaging | LinkedIn',url:'https://www.linkedin.com/messaging/compose/?recipient=robin-lee',
        pageContext:'New message to Robin Lee',action:{kind:'click',ref:'c7'},target:{role:'button',name:'Send'},text:note,person:alumna}}};
  const {open,writes}=await workspace(t,desktopFlags,({path,reply})=>{
    if(path===tasks+'/'+id)return reply({task});
    if(path===decisionPath){task={...task,status:'running',errorCode:null,pendingBrowserAction:null,updatedAt:'2026-12-25T10:01:00Z'};return reply({task});}
  });
  const page=await open('task/'+id);
  await page.getByRole('heading',{level:1,name:'Waiting for you'}).waitFor();
  const panel=page.getByRole('region',{name:'Goal plan and action history'});
  const decision=panel.getByRole('region',{name:'Send a LinkedIn message',exact:true});
  // Whom it reaches, the exact words and what it costs, before the button.
  for(const text of [alumna.name,alumna.url,note,'You are not connected on LinkedIn, so this message costs 1 InMail credit.'])
    await decision.getByText(text,{exact:true}).waitFor();
  assert.equal(await button(page,'Resume').count(),0);
  assert.ok(await button(decision,'Decline and replan').isEnabled());
  const cards=()=>panel.locator(':scope > .dash-card').evaluateAll(nodes=>nodes.map(node=>node.querySelector('h2,summary').textContent));
  assert.deepEqual(await cards(),['Send a LinkedIn message','Results so far','Saved results','Plan for your goal','Browser activity · 2 actions']);
  // One person counts once, and a failed message is no result.
  const figures=()=>panel.locator('.goal-outcome-counts > div').evaluateAll(nodes=>nodes.map(node=>node.textContent));
  assert.deepEqual(await figures(),['1Messages sent','1Comments posted']);
  assert.match(await panel.getByText(/counted/).first().textContent(),/^1 counted · 1 backed by a page Orbit opened · 1 not verified yet \(not counted\)$/);
  assert.deepEqual(await panel.locator('.goal-sources a').evaluateAll(links=>links.map(a=>[a.textContent,a.href,a.rel])),
    [['www.linkedin.com ↗','https://www.linkedin.com/in/sam-reed/','noopener noreferrer']]);
  assert.equal(await page.locator('.native-people:visible').count(),0,'No empty people list beside the task');
  const widths=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
  assert.ok(widths[0]<=widths[1],'The page never scrolls sideways');
  // What a person opened stays open while the task goes on.
  await panel.getByText('View people and evidence').click();
  await button(decision,'Confirm: Send a LinkedIn message').click();
  await page.getByRole('heading',{level:1,name:'Working'}).waitFor();
  assert.deepEqual(writes,[{method:'POST',path:decisionPath,body:{decision:'approve',goalRevision:3,actionId:actionIdFor(3)}}]);
  assert.equal(await decision.count(),0);
  assert.ok(await panel.getByText(quote,{exact:true}).first().isVisible());

  const result={summary:'Wrote to three alumni.',disposition:'completed',evidence:[{quote}],verification:'observed_browser_evidence'};
  task={...task,status:'completed',updatedAt:'2026-12-25T10:09:00Z',agentState:{...task.agentState,result,summary:result.summary}};
  await button(page,'Refresh status').click();
  await page.getByRole('heading',{level:1,name:'Target reached'}).waitFor();
  await page.getByText('Here’s what Orbit produced.',{exact:true}).waitFor();
  assert.deepEqual(await cards(),['Results so far','Saved results','Agent’s working notes','Agent reported complete','Browser activity · 2 actions']);
  await panel.getByText(result.summary,{exact:true}).waitFor();
  assert.equal(await page.locator('.native-run-main').getByText(result.summary,{exact:true}).count(),1);
  task={...task,status:'stopped',errorCode:'GOAL_PARTIAL',updatedAt:'2026-12-25T10:10:00Z',agentState:{...task.agentState,result:{...result,disposition:'partial'}}};
  await button(page,'Refresh status').click();
  await page.getByRole('heading',{level:1,name:'Partial results'}).waitFor();
  assert.equal(await page.locator('.task-control-error').textContent(),'');
});

test('Action results count unique, complete receipts only for the selected delivery mode',async t=>{
  const people=['Alex','Lee','Taylor'].map(name=>({name,profileUrl:'https://www.linkedin.com/in/'+name.toLowerCase()}));
  const draft={profileUrl:people[0].profileUrl,status:'draft_saved',messageId:'m1',threadId:'t1',draftId:'d1'};
  const sent={profileUrl:people[1].profileUrl,status:'sent',messageId:'m2',threadId:'t2'};
  const task={id,kind:'web_goal',goal:testGoal,status:'completed',people,
    goalContract:{emailDelivery:{mode:'draft',targetCount:3}},
    agentState:{emailOutcomes:[draft,{...draft},sent,{...sent},
      {...draft,profileUrl:people[2].profileUrl,draftId:'d2',threadId:''},
      {...sent,profileUrl:people[2].profileUrl,messageId:' '},
      {profileUrl:people[2].profileUrl,status:'withheld',reason:'missing_consent'}]}};
  const {open,writes}=await workspace(t,flags,({path,reply})=>path===tasks+'/'+id?reply({task}):undefined);
  const page=await open('task/'+id);
  const results=page.getByRole('region',{name:'Email receipts'});
  const recipient=name=>results.getByRole('article').filter({has:page.getByRole('heading',{name,exact:true})});
  for(const mode of ['draft','send']){
    const sending=mode==='send';
    if(sending){task.goalContract.emailDelivery.mode=mode;await page.reload();}
    await page.getByRole('heading',{level:1,name:'Run ended — target not reached'}).waitFor();
    await results.getByText(sending?'1 / 3 emails sent':'1 / 3 Gmail drafts confirmed',{exact:true}).waitFor();
    await recipient('Alex').getByText(sending?'Draft saved, not sent':'Draft saved',{exact:true}).waitFor();
    await recipient('Lee').getByText(sending?'Sent':'Sent, not counted as a draft',{exact:true}).waitFor();
    await results.getByText(/Orbit could not find enough people it could verify\. 1 person was skipped\./).waitFor();
    await results.getByText('Missing consent.',{exact:true}).waitFor();
    await recipient('Taylor').getByText('Withheld',{exact:true}).waitFor();
  }
  task.agentState.emailOutcomes=[{...sent,threadId:null},draft];
  await page.reload();
  await page.getByRole('heading',{level:1,name:'No target results yet'}).waitFor();
  await results.getByText('0 / 3 emails sent',{exact:true}).waitFor();
  assert.deepEqual(writes,[]);
});

const actionIdFor=revision=>'f6071c6b-7195-4009-9d96-695734fe085'+revision;
function reviewTask(permission,revision=3){
  return {id,kind:'web_goal',goal:'Review an isolated form',status:'paused_user',
    goalContract:{revision,permission},
    pendingBrowserAction:{status:'pending',actionId:actionIdFor(revision),goalRevision:revision,
      proposal:{actionId:actionIdFor(revision),action:{kind:'click'},url:'https://employer.example.test/form',target:{name:'Continue'}}}};
}

test('A stale or incomplete browser review cannot trigger an approval or bypass review via Resume',async t=>{
  const task=reviewTask('send_authorized');
  task.pendingBrowserAction.goalRevision=2;
  const {open,writes}=await workspace(t,flags,({path,reply})=>path===tasks+'/'+id?reply({task}):undefined);
  const page=await open('task/'+id);
  const review=page.locator('.action-review');
  await review.getByText(/out of date/).waitFor();
  assert.equal(await review.getByRole('button').count(),0);
  assert.equal(await button(page,'Resume').count(),0);
  task.pendingBrowserAction.goalRevision=3;
  task.pendingBrowserAction.proposal.actionId=actionIdFor(4);
  await page.reload();
  await button(review,'Decline and replan').waitFor();
  assert.equal(await button(review,'Approve this action').count(),0);
  task.pendingBrowserAction.proposal.actionId=actionIdFor(3);
  delete task.pendingBrowserAction.proposal.url;
  await page.reload();
  await button(review,'Decline and replan').waitFor();
  assert.equal(await button(review,'Approve this action').count(),0);
  assert.equal(await button(page,'Resume').count(),0);
  assert.deepEqual(writes,[]);
});

for(const [permission,decision] of [['draft_only','reject'],['send_authorized','approve']]){
  test('A current '+permission+' browser review submits one revision-bound '+decision+' decision',async t=>{
    let task=reviewTask(permission);
    const {open,writes}=await workspace(t,flags,({path,reply})=>{
      if(path===tasks+'/'+id)return reply({task});
      if(path===decisionPath){
        task={...task,status:'completed',pendingBrowserAction:null};
        return reply({task});
      }
    });
    const page=await open('task/'+id);
    await page.getByRole('heading',{name:'Review the next action'}).waitFor();
    const review=page.locator('.action-review');
    await button(review,'Decline and replan').waitFor();
    assert.equal(await button(page,'Resume').count(),0);
    assert.equal(await button(review,'Approve this action').count(),decision==='approve'?1:0);
    await button(review,decision==='approve'?'Approve this action':'Decline and replan').click();
    await page.getByRole('heading',{level:1,name:'Task ended'}).waitFor();
    assert.deepEqual(writes,[{method:'POST',path:decisionPath,body:{decision,goalRevision:3,actionId:actionIdFor(3)}}]);
    assert.equal(await review.count(),0);
  });
}

test('A conflicting decision locks the old review and refreshes permissions before the next decision',async t=>{
  let task=reviewTask('send_authorized');
  const {open,writes}=await workspace(t,flags,({path,reply})=>{
    if(path===tasks+'/'+id)return reply({task});
    if(path===decisionPath){
      task=reviewTask('draft_only',4);
      return reply({message:'Review changed'},409);
    }
  });
  const page=await open('task/'+id);
  const approve=button(page,'Approve this action');
  await approve.click();
  const check=button(page,'Check latest review');
  await check.waitFor();
  assert.equal(await approve.isDisabled(),true);
  await check.click();
  await approve.waitFor({state:'detached'});
  await button(page,'Decline and replan').waitFor();
  assert.equal(await button(page,'Resume').count(),0);
  assert.deepEqual(writes,[{method:'POST',path:decisionPath,body:{decision:'approve',goalRevision:3,actionId:actionIdFor(3)}}]);
});

for(const scenario of ['immediately','after status refresh','after full reload']){
  test('A changed browser authorization requires explicit recovery and a fresh decision '+scenario,async t=>{
    let task=reviewTask('send_authorized');
    const resumePath=tasks+'/'+id+'/resume';
    const {open,writes}=await workspace(t,flags,({path,body,reply})=>{
      if(path===tasks+'/'+id)return reply({task});
      if(path===resumePath){
        task=reviewTask('send_authorized',4);
        task.pendingBrowserAction.proposal.target.name='New review';
        return reply({task});
      }
      if(path===decisionPath){
        if(body.actionId===actionIdFor(3))return reply({message:'Browser authorization changed. Resume the task to prepare a fresh review.'},409);
        task={...task,status:'completed',pendingBrowserAction:null};
        return reply({task});
      }
    });
    const page=await open('task/'+id);
    const approve=button(page,'Approve this action'),prepare=button(page,'Prepare fresh review');
    await approve.click();
    const locked=page.getByRole('button',{name:/^(Approve this action|Decline and replan)$/,disabled:true});
    await prepare.waitFor();
    assert.equal(await locked.count(),2);
    if(scenario!=='immediately'){
      task.agentState={summary:'Waiting for a new browser grant.'};
      if(scenario==='after full reload'){
        const stored=await page.evaluate(()=>JSON.stringify([sessionStorage,localStorage]));
        assert.ok(!stored.includes(task.pendingBrowserAction.proposal.url),'Recovery storage must not include browser proposal contents.');
        await page.reload();
      }else await button(page,'Refresh status').click();
      await page.getByText('Waiting for a new browser grant.',{exact:true}).first().waitFor();
      assert.equal(await locked.count(),2,'An unchanged proposal must stay locked after refresh.');
      await prepare.waitFor();
    }
    assert.deepEqual(writes.map(w=>w.path),[decisionPath]);
    await prepare.click();
    await page.locator('.action-review').getByText(/New review/).waitFor();
    assert.deepEqual(writes.map(w=>w.path),[decisionPath,resumePath]);
    assert.equal(await approve.isEnabled(),true);
    await approve.click();
    await page.getByRole('heading',{level:1,name:'Task ended'}).waitFor();
    assert.deepEqual(writes,[
      {path:decisionPath,method:'POST',body:{actionId:actionIdFor(3),goalRevision:3,decision:'approve'}},
      {path:resumePath,method:'POST',body:{}},
      {path:decisionPath,method:'POST',body:{actionId:actionIdFor(4),goalRevision:4,decision:'approve'}}
    ]);
  });
}

test('Submitting a migrated request clears the legacy draft without reviving or clearing the independent search',async t=>{
  const task={id,kind:'web_goal',goal:testGoal,status:'completed'};
  const {open,writes}=await workspace(t,flags,({path,reply})=>{
    if(path===goals || path===tasks+'/'+id)return reply({task});
  });
  const page=await open('outreach');
  await prompt(page).waitFor();
  const legacy={goal:testGoal,requestId:'a9acc928-3758-43af-a606-9b76d862f0da',emailDelivery:{mode:'draft',targetCount:2}};
  await page.evaluate(body=>{
    sessionStorage.setItem('orbit.web.pending-task.journey.cold-email.goal',JSON.stringify(body));
    localStorage.setItem('orbit.web.cold-email-editor.journey',JSON.stringify({unified:true,goal:body.goal,targetCount:2}));
  },legacy);
  await page.reload();
  const current='Keep this independent people search';
  await prompt(page).fill(current);
  await page.evaluate(()=>{location.hash='outreach/action';});
  await page.waitForFunction(text=>document.getElementById('outreach-goal')?.value===text,testGoal);
  await review(page);
  assert.ok(await outcome(page,'Draft').isChecked());
  await startDrafts(page).click();
  await page.waitForURL(url=>url.hash==='#task/'+id);
  assert.deepEqual(writes,[{path:goals,method:'POST',body:legacy}]);
  await page.evaluate(()=>{location.hash='outreach';});
  assert.equal(await prompt(page).inputValue(),current);
  await review(page);
  await outcome(page,'Draft').check();
  await reviewedGoal(page,current);
  assert.equal(await page.getByText(/A previous request may already have started/).count(),0);
});

test('Go to uses last loaded tasks, supports keyboard selection and retains history filters on return',async t=>{
  const task={id,goal:'Meet climate alumni',kind:'web_people_search',status:'paused_browser',people:[]};
  const other={...task,id:'55555555-5555-4555-8555-555555555555',goal:'Find recruiters',status:'completed'};
  const {open,writes}=await workspace(t,{},({path,reply})=>path===tasks+'/'+id?reply({task}):undefined,[task,other]);
  const page=await open('history');
  const search=page.getByLabel('Search tasks');
  await page.locator('.task-row').first().waitFor();
  await page.getByLabel('Filter tasks').selectOption('attention');
  await search.fill('climate');
  await page.getByText('1 of 2 tasks').waitFor();
  await page.keyboard.press('Control+k');
  const dialog=page.getByRole('dialog',{name:'Go to'});
  await dialog.getByRole('searchbox').fill('alumni');
  await page.keyboard.press('ArrowUp');
  assert.equal(await dialog.locator('a:focus').getAttribute('href'),'#task/'+id);
  await page.keyboard.press('Enter');
  await page.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
  await page.locator('.task-history-link').click();
  await page.getByText('1 of 2 tasks').waitFor();
  assert.equal(await search.inputValue(),'climate');
  assert.equal(await page.getByLabel('Filter tasks').inputValue(),'attention');
  await search.fill('definitely absent');
  await button(page,'Clear filters').click();
  assert.equal(await page.locator('.task-row').count(),2);
  assert.deepEqual(writes,[]);
});

test('Cancelled LinkedIn sign-in returns to working sign-in choices and a non-transactional tour',async t=>{
  const server=await serve();
  let browser;
  // Stop Chromium first. A speculative socket can otherwise keep server.close pending.
  t.after(async()=>{try{await browser?.close();}finally{await server.close();}});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const page=await browser.newPage({viewport:{width:320,height:790},reducedMotion:'reduce'});
  page.setDefaultTimeout(6000);
  const unexpected=[];
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==server.base)return route.abort();
    if(!url.pathname.startsWith('/api/'))return route.continue();
    if(url.pathname==='/api/workspace/config')return route.fulfill({json:{enabled:true}});
    if(url.pathname==='/api/auth/config')return route.fulfill({json:{accountsEnabled:true,linkedinEnabled:true}});
    unexpected.push(url.pathname);
    return route.abort();
  });
  await page.goto(server.base+'/app/?flowId=expired&state=invalid');
  await page.locator('#notice.error').waitFor();
  assert.match(await page.locator('#notice').textContent(),/cancelled/);
  assert.equal(new URL(page.url()).search,'');
  assert.equal(await button(page,'Continue with LinkedIn').isEnabled(),true);
  await button(page,'Match').click();
  await page.getByText('Common ground').waitFor();
  await button(page,'Apply').click();
  await button(page,'Autofill').click();
  await page.getByText('Suggested from résumé',{exact:false}).waitFor();
  await button(page,'Goal').click();
  await page.getByText('Prepare an application',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(unexpected,[]);
});

test('A rejected alumni signature is re-planned on request without changing the task identity',async t=>{
  const submissions=[],plans=[];
  const {open,writes}=await workspace(t,{plannerEnabled:true},({path,body,reply})=>{
    if(path==='/api/workspace/plan'){
      plans.push(body);
      return reply({query:'NYU engineer',goal:'Find an alum',qualificationCriteria:[{field:'education',value:'NYU'}],
        planSignature:String(plans.length).repeat(64)});
    }
    if(path===tasks){
      submissions.push(body);
      return reply({message:submissions.length===1?'The plan changed.':'Receipt unavailable'},submissions.length===1?409:503);
    }
  });
  const page=await open('history');
  await page.evaluate(()=>{
    localStorage.setItem('orbit.web.first-run.journey.outreach',JSON.stringify({
      name:'QA Member',school:'NYU',industry:'Engineering',step:3,draftId:crypto.randomUUID()
    }));
    location.hash='setup/outreach';
  });
  const start=button(page,'Yes, start research');
  await start.click();
  await page.locator('#notice.error').filter({hasText:'fresh plan'}).waitFor();
  assert.equal(plans.length,1);
  await page.reload();
  await start.click();
  await page.locator('#notice.error').filter({hasText:'Receipt unavailable'}).waitFor();
  assert.equal(plans.length,2);
  assert.equal(submissions[0].requestId,submissions[1].requestId);
  assert.notEqual(submissions[0].planSignature,submissions[1].planSignature);
  // An unfinished setup from before answers were kept brings them along first.
  assert.deepEqual(writes.map(w=>w.path),['/api/workspace/profile','/api/workspace/plan',tasks,'/api/workspace/plan',tasks]);
});

test('Outreach can start 25 drafts without enabling other browser tasks or sending',async t=>{
  const {open,writes}=await workspace(t,{...flags,goalAgentEnabled:false,goalEmailSendEnabled:false,outreachDraftsEnabled:true},
    ({path,reply})=>path===goals?reply({message:'Receipt unavailable'},503):undefined);
  const page=await open('outreach');
  await prompt(page).fill('Draft introductions for 25 alumni');
  await review(page);
  await outcome(page,'Draft').check();
  assert.equal(await outcome(page,'Browser task').count(),0);
  assert.equal(await outcome(page,'Send').count(),0);
  const count=page.getByLabel('Maximum recipients',{exact:true});
  await count.fill('');
  assert.ok(await startDrafts(page).isDisabled());
  await count.fill('25');
  await startDrafts(page).click();
  await page.getByText(/Receipt unavailable/).waitFor();
  assert.deepEqual(writes.map(w=>[w.path,w.body.emailDelivery]),[[goals,{mode:'draft',targetCount:25}]]);
  assert.equal(writes[0].body.sendConsent,undefined);
});

test('A lost people search receipt survives a new browser session and switching outcomes during review',async t=>{
  const {open,writes}=await workspace(t,flags,({path,reply})=>path===tasks?reply({message:'No receipt'},503):undefined);
  const original=await open('outreach');
  const text='Find alumni in Boston.';
  await prompt(original).fill(text);
  await review(original);
  await outcome(original,'Research').check();
  await searchTerms(original).fill('Boston alumni');
  await startResearch(original).click();
  await original.getByText(/No receipt/).waitFor();
  assert.equal(writes.length,1);
  await original.close();
  // This tab shares only localStorage, not the previous tab’s editor or retry receipt.
  const restored=await open('outreach');
  assert.equal(await prompt(restored).inputValue(),text);
  await review(restored);
  await outcome(restored,'Draft').check();
  await outcome(restored,'Research').check();
  assert.equal(await searchTerms(restored).inputValue(),'Boston alumni');
  await reviewedGoal(restored,text);
  assert.equal(writes.length,1);
  await startResearch(restored).click();
  await restored.getByText(/No receipt/).waitFor();
  assert.deepEqual(writes.map(w=>w.path),[tasks,tasks]);
  assert.match(writes[0].body.requestId,/^[a-f\d-]{36}$/i);
  assert.deepEqual(writes[1].body,writes[0].body);
});

test('The current task keeps its files across review and outcome changes. Changing files cancels send consent',async t=>{
  const file={id,name:'private-overview.txt',sizeBytes:7,textStatus:'ready'};
  const documents='/api/workspace/documents';
  let available=true;
  const {open,writes}=await workspace(t,flags,({path,method,reply})=>{
    if(path===documents && method==='POST')return reply({document:file},201);
    if(path===documents)return reply({documents:available?[file]:[]});
    if(path===tasks || path===goals)return reply({message:'No receipt'},503);
  });
  const page=await open('outreach');
  const text='Find alumni in Boston.';
  await prompt(page).fill(text);
  await page.locator('.task-documents input[type=file]').setInputFiles({
    name:file.name,mimeType:'text/plain',buffer:Buffer.from('private')
  });
  const remove=button(page,'Remove '+file.name+' from this task');
  await remove.waitFor();
  await page.reload();
  await remove.waitFor();
  const saved=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]));
  assert.ok(saved.includes(id));
  assert.doesNotMatch(saved,/private-overview|cHJpdmF0ZQ==/);
  await review(page);
  await outcome(page,'Research').check();
  await searchTerms(page).fill('Boston alumni');
  await startResearch(page).click();
  await page.getByText(/No receipt/).waitFor();
  await page.reload();
  await review(page);
  await startResearch(page).click();
  await page.getByText(/No receipt/).waitFor();
  let requests=writes.filter(w=>w.path===tasks);
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0].body.documentIds,[id]);
  assert.deepEqual(requests[0].body,requests[1].body);
  await outcome(page,'Draft').check();
  await reviewedGoal(page,text);
  await remove.waitFor();
  await outcome(page,'Send').check();
  const consent=sendConsent(page);
  await consent.check();
  await remove.click();
  assert.equal(await consent.isChecked(),false);
  assert.ok(await button(page,'Start Orbit').isDisabled());
  await page.locator('.document-saved summary').click();
  const use=page.getByLabel('Use '+file.name,{exact:true});
  await use.waitFor();
  assert.ok(!await use.isChecked());
  await consent.check();
  await use.check();
  assert.equal(await consent.isChecked(),false);
  assert.ok(await button(page,'Start Orbit').isDisabled());
  await page.reload();
  await remove.waitFor();
  await review(page);
  assert.ok(await outcome(page,'Draft').isChecked());
  await startDrafts(page).click();
  await page.getByText(/No receipt/).waitFor();
  const draft=writes.find(w=>w.path===goals);
  assert.equal(draft.body.emailDelivery.mode,'draft');
  assert.equal(draft.body.sendConsent,undefined);
  assert.equal(draft.body.goal,text);
  assert.deepEqual(draft.body.documentIds,[file.id]);
  assert.notEqual(draft.body.requestId,requests[0].body.requestId);
  available=false;
  await page.reload();
  await page.getByText(/A selected file is unavailable/).waitFor();
  assert.ok(await button(page,'Review task').isDisabled());
  await button(page,'Remove Unavailable file from this task').click();
  await review(page);
  await outcome(page,'Research').check();
  await searchTerms(page).fill('Boston alumni');
  await startResearch(page).click();
  await page.getByText(/No receipt/).waitFor();
  requests=writes.filter(w=>w.path===tasks);
  assert.equal(requests.length,3);
  assert.equal(requests[2].body.documentIds,undefined);
  assert.notEqual(requests[0].body.requestId,requests[2].body.requestId);
  assert.deepEqual(writes.map(w=>w.path),[documents,tasks,tasks,goals,tasks]);
});

test('Replacing a task with a quick pick, example or saved job clears private file context',async t=>{
  const file={id,name:'previous-task.txt',sizeBytes:7,textStatus:'ready'};
  const {open,writes}=await workspace(t,flags,({path,reply})=>{
    if(path==='/api/workspace/documents')return reply({documents:[file]});
    if(path===tasks)return reply({message:'No receipt'},503);
  });
  const page=await open('outreach');
  await page.route('**/api/workspace/profile',route=>route.fulfill({json:{profile:{name:'Member',savedGoals:['Find a mentor']}}}));
  await page.locator('#outreach-goal').fill('Original brief');
  await page.evaluate(()=>sessionStorage.setItem('orbit.web.application-handoff.journey',JSON.stringify({
    goal:'Find colleagues',query:'New company',expires:Date.now()+60000
  })));
  await page.reload();
  const remove=button(page,'Remove '+file.name+' from this task');
  for(const choice of ['Find a mentor','Build my network','Use this job in my search']){
    await page.locator('.document-saved summary').click();
    await page.getByLabel('Use '+file.name).check();
    await remove.waitFor();
    if(choice==='Find a mentor')await page.locator('.saved-picks summary').click();
    await button(page,choice).click();
    await remove.waitFor({state:'detached'});
  }
  await page.reload();
  assert.equal(await page.locator('#outreach-goal').inputValue(),'Find colleagues');
  await review(page);
  await outcome(page,'Research').check();
  await startResearch(page).click();
  await page.getByText(/No receipt/).waitFor();
  assert.deepEqual(writes.map(w=>[w.path,w.body.query,w.body.documentIds]),[[tasks,'New company',undefined]]);
});

test('Reviewing and editing a long Gmail prompt never truncates it or sends it to the search planner',async t=>{
  const {open,writes}=await workspace(t,{...flags,plannerEnabled:true,outreachPreparationEnabled:true});
  const page=await open('outreach/action');
  const long='Find local mentors and save a draft. '+('Additional context. '.repeat(45))+'Keep this ending.';
  await prompt(page).fill(long);
  assert.ok(await button(page,'Save as quick pick').isDisabled());
  await review(page,'Control+Enter');
  assert.ok(await outcome(page,'Draft').isChecked());
  const edited=long+' Stay within my list.';
  await editGoal(page,edited);
  await outcome(page,'Research').check();
  await reviewedGoal(page,edited);
  assert.ok(await startResearch(page).isDisabled());
  await outcome(page,'Draft').check();
  await reviewedGoal(page,edited);
  await button(page,'Adjust task').click();
  await prompt(page).waitFor();
  assert.equal(await prompt(page).inputValue(),edited);
  assert.deepEqual(writes,[]);
});

test('missing education evidence gives research a distinct resumable status',async t=>{
  const task={id,kind:'web_people_search',stage:'research_incomplete',status:'paused_attention',
    errorCode:'RESEARCH_EDUCATION_UNAVAILABLE',firstResearch:{school:'NYU',industry:'Banking'},
    goal:'Find one alum',people:[],targetCount:1}
  const {open,writes}=await workspace(t,flags,({path,reply})=>path===tasks+'/'+id?reply({task}):undefined)
  const page=await open('task/'+id)
  await page.getByRole('heading',{name:'Research incomplete',exact:true}).waitFor()
  await page.getByText(/could not read their education/).waitFor()
  assert.equal(await button(page,'Resume').isVisible(),true)
  assert.equal(await page.getByRole('link',{name:'Edit search criteria'}).getAttribute('href'),'#setup/outreach')
  assert.equal(writes.length,0)
})

test('Research history and task detail use saved names and honest partial counts through the search limit',async t=>{
  const task={id,kind:'web_people_search',goal:'Find analysts at NYU',name:'Alumni research',targetCount:50,desktopResearch:true,
    status:'paused_attention',errorCode:'RESEARCH_PARTIAL',people:[],
    researchProgress:{page:3,examined:24,matched:4,targetCount:50,reason:'repeated_page'}};
  const {open,writes}=await workspace(t,desktopFlags,({path,reply})=>{
    if(path===tasks+'/'+id)return reply({task});
    if(path===tasks+'/'+id+'/outreach')return reply({drafts:[]});
  },[task]);
  const page=await open('history');
  const row=page.getByRole('link',{name:/Alumni research.*4 \/ 50 matches.*Partial results/});
  await row.click();
  await page.getByText('Alumni research',{exact:true}).waitFor();
  await page.getByRole('heading',{name:'Partial results',exact:true}).waitFor();
  assert.equal(await page.locator('.run-figure').innerText(),'4 / 50');
  await page.getByText('Page 3 · 24 profiles examined',{exact:true}).waitFor();
  task.errorCode='RESEARCH_LIMIT_REACHED';
  task.researchProgress={...task.researchProgress,page:50,examined:250,reason:'profile_limit'};
  await button(page,'Refresh status').click();
  await page.getByText(/Orbit reached the research limit/).waitFor();
  await page.getByText('Page 50 · 250 profiles examined',{exact:true}).waitFor();
  assert.equal(await button(page,'Resume').count(),0);
  await page.getByRole('link',{name:'Edit search criteria'}).click();
  assert.equal(await prompt(page).inputValue(),task.goal);
  assert.deepEqual(writes,[]);
});

test('An Orbit draft previews one match, then restores the original Gmail count and checks the exact server receipt',async t=>{
  let mismatch=true;
  const {open,writes}=await workspace(t,{...desktopFlags,outreachPreparationEnabled:true},({path,body,reply})=>{
    if(path===defaultsPath)return reply({...defaults,outreach:{emailTemplate:null,attachResume:true}});
    if(path===planPath)return reply(signed(body));
    if(path===tasks)return reply({message:'No receipt'},503);
    if(path===goals){
      const task={goal:body.goal,name:body.name,id,kind:'web_goal',status:'queued',outreach:body.outreach,
        goalContract:{emailDelivery:{mode:'draft',targetCount:mismatch?1:body.emailDelivery.targetCount}}};
      mismatch=false;
      return reply({task});
    }
    if(path===tasks+'/'+id)return reply({task:{goal:testGoal,id,name:'NYU alumni',kind:'web_goal',status:'completed',
      outreach:{emailTemplate:null,attachResume:true,resume},goalContract:{emailDelivery:{mode:'draft',targetCount:50}}}});
  });
  const page=await open('outreach');
  await prompt(page).fill(testGoal);
  await review(page);
  await outcome(page,'Draft').check();
  await presetFor(page).selectOption('50');
  await startDrafts(page).waitFor();
  await preferences(page).click();
  const destination=page.getByLabel('Draft destination',{exact:true});
  await destination.selectOption('draft');
  await page.getByText('Up to 1 verified match',{exact:true}).waitFor();
  await startDrafts(page).click();
  await page.getByText(/No receipt/).waitFor();
  const preview=writes.at(-1);
  assert.equal(preview.path,tasks);
  assert.equal(preview.body.prepareOutreach,true);
  assert.equal(preview.body.targetCount,1);
  assert.equal(preview.body.requestedAction,'email_outreach');
  assert.equal(preview.body.outreach.attachResume,true);
  assert.equal(preview.body.resumeVersion,resume.version);
  await destination.selectOption('gmail');
  assert.equal(await presetFor(page).inputValue(),'50');
  await startDrafts(page).click();
  await page.getByText(/could not confirm the reviewed task settings/).waitFor();
  await startDrafts(page).click();
  await page.waitForURL('**/#task/'+id);
  assert.deepEqual(writes.at(-1),writes.at(-2));
  assert.equal(writes.at(-1).body.emailDelivery.targetCount,50);
  await page.getByText('Selected · '+resume.filename,{exact:true}).waitFor();
});

test('A legacy blank Gmail count cannot lock an upgraded research draft to the old planner limit',async t=>{
  const {open,writes}=await workspace(t,desktopFlags,({path,body,reply})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath)return reply(signed(body));
  });
  const page=await open('outreach');
  await prompt(page).waitFor();
  await page.evaluate(old=>{
    sessionStorage.setItem('orbit.web.cold-email-editor.journey',JSON.stringify(old));
  },{...signed({targetCount:1,requestedAction:'people_research'}),goal:'Find alumni',outcome:'people',
    goalOptions:{targetCount:'',customCount:true}});
  await page.reload();
  await review(page);
  await startResearch(page).waitFor();
  assert.equal(await presetFor(page).inputValue(),'10');
  assert.deepEqual(writes.map(w=>w.body),[{goal:'Find alumni',targetCount:10,requestedAction:'people_research',preferGoalCount:true}]);
});

test('A draft saved with the old default count is read again, and a count the person chose is kept',async t=>{
  const {open,writes}=await workspace(t,desktopFlags,({path,body,reply})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath)return reply(signed(body));
  });
  const page=await open('outreach');
  await prompt(page).waitFor();
  const restore=async(targetCount,explicitCount)=>{
    await page.evaluate(old=>{
      for(const store of [sessionStorage,localStorage])store.setItem('orbit.web.cold-email-editor.journey',JSON.stringify(old));
    },{...signed({targetCount,requestedAction:'people_research'},'b'),goal:'Draft emails to alumni',outcome:'gmail',plannedCount:true,
      goalOptions:{targetCount:String(targetCount),customCount:false,explicitCount}});
    await page.reload();
    await button(page,'Review task').click();
    await reviewHeading(page).waitFor();
    await startDrafts(page).and(page.locator(':enabled')).waitFor();
    return presetFor(page).inputValue();
  };
  assert.equal(await restore(25,false),'10');
  assert.deepEqual(writes.map(w=>w.body),
    [{goal:'Draft emails to alumni',targetCount:10,requestedAction:'people_research',preferGoalCount:true}]);
  assert.equal(await restore(50,true),'50');
  assert.equal(writes.length,1,'The plan for a chosen count is still current');
});

test('An email goal opens on Draft until the person picks a mode, and never opens on Send',async t=>{
  const {open}=await workspace(t,desktopFlags,({path,body,reply})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath)return reply(signed(body));
  });
  const page=await open('outreach');
  await prompt(page).fill('Find 5 NYU alumni at Goldman and send them cold emails');
  await review(page);
  const draft=page.locator('input[type=radio][name=outcome]:checked');
  await draft.waitFor({state:'attached'});
  assert.notEqual(await draft.getAttribute('value'),'people');
  assert.notEqual(await draft.getAttribute('value'),'send');
  await page.locator('input[type=radio][name=outcome][value=people]').check({force:true});
  assert.equal(await page.locator('input[type=radio][name=outcome]:checked').getAttribute('value'),'people');
});

test('A new goal that asks for no email opens on Research, whatever mode the last goal used',async t=>{
  const {open}=await workspace(t,desktopFlags,({path,body,reply})=>{
    if(path===defaultsPath)return reply(defaults);
    if(path===planPath)return reply(signed(body));
  });
  const page=await open('outreach');
  const mode=()=>page.locator('input[type=radio][name=outcome]:checked').getAttribute('value');
  await prompt(page).fill('Draft an email to partners in New York');
  await review(page);
  assert.equal(await mode(),'gmail');
  await button(page,'Adjust task').click();
  await prompt(page).fill('Find 5 NYU alumni in banking');
  await review(page);
  await startResearch(page).waitFor();
  assert.equal(await mode(),'people');
  await page.locator('input[type=radio][name=outcome][value=gmail]').check({force:true});
  await button(page,'Adjust task').click();
  await review(page);
  await startDrafts(page).waitFor();
  assert.equal(await mode(),'gmail','A mode picked for this goal stays');
});
