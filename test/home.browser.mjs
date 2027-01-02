// Home: one suggestion and what the person can say to it. The Tracker: the sheets behind it.
// Isolated API fixture; nothing leaves this machine.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import nodeTest from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const { serve }=await import('./static-server.mjs');
const test=(name,run)=>nodeTest(name,{timeout:45000},run);
const shots=process.env.ORBIT_SCREENSHOT_DIR,EXTENSION='a'.repeat(32);
const uuid=n=>'c498deab-361a-4c7b-aba2-'+String(n).padStart(12,'0'),TASK=uuid(1),ANN=uuid(2),BANK=uuid(3),FUND=uuid(4);
const scope={aim:'conversation',field:'investment banking',role:'analyst',firm:'boutique investment bank',company:'',place:'New York',people:'any',school:'New York University',count:2,delivery:'draft',applicationId:null,note:''};
const advice=(id,kind,title,action,more={})=>({id,kind,rank:50,title,why:[{text:'You marked the reply yourself.',source:'you'}],does:'I have a short answer ready.',after:'You send it yourself in Gmail.',yes:'Show me the answer',action,...more});
const LOOK=advice('goal:x:1','goal','Look for two analysts in investment banking?',{type:'outreach',scope,goal:'Find two analysts.'},{why:[{text:'You told me you are interested in investment banking.',source:'you'}],
  does:'I look for two analysts and write the drafts into your Gmail.',after:'I send nothing. Each finished draft costs 10 credits.',yes:'Yes, look',about:null,to:1});
const REPLY=advice('reply:'+ANN+':2026-12-27','reply','Ann is open to talk. Answer now?',{type:'write',contactId:ANN,mode:'reply'},{why:[{text:'I saw the reply in your Gmail on Dec 27.',source:'gmail'}],about:ANN,to:3,short:'Answer'});
const DRAFT=advice('draft:'+ANN,'draft','Your email to Ann is waiting in Gmail. Send it?',{type:'gmail',contactId:ANN,url:'https://mail.google.com/mail/u/0/#drafts'},{yes:'Open the draft',fact:{label:'I sent it',value:'sent'}});
const DUE=advice('deadline:'+BANK+':2026-12-29','deadline','Example Bank closes tomorrow. Finish that application first?',{type:'apply',applicationId:BANK,url:'https://jobs.lever.co/example/'+uuid(9),company:'Example Bank',title:'Summer Analyst'},{due:'2026-12-29',yes:'Finish it',about:BANK,to:2});
const toward=(id,title,why,open)=>({...advice('toward:'+id,'start',title,{type:'outreach',scope:{...scope,field:title.toLowerCase(),people:'alumni',count:1,delivery:'find'},goal:'g'}),why:[why],what:'What one does all day.',does:'I look on LinkedIn for an NYU alum and show you what they do.',after:'I only look. Nothing is written and no credits are used.',yes:'Find me someone',about:null,to:1,open});
const PATHS=[toward('equity','Private equity',{text:'Close to investment banking, which you already have in mind.',source:'orbit'},12),toward('consulting','Consulting',{text:'Close to investment banking, which you already have in mind.',source:'orbit'},31),toward('trading','Sales and trading',{text:'Builds on your economics studies.',source:'profile'},1),toward('assets','Asset management',{text:'Builds on your economics studies.',source:'profile'},0)];
const body=(id,name,detail,level,kind='person')=>({id,kind,name,detail,level,href:kind==='person'?'#contact/'+id:'#applications/'+id});
const ORBIT={bodies:[body(ANN,'Ann Lee','Analyst, Example Partners',2),body(uuid(5),'Ben Ode','Associate, Example Capital',1),body(BANK,'Example Bank','Summer Analyst',1,'role'),body(FUND,'Example Fund','Intern',3,'role')],counts:{found:2,reached:1,talking:1},people:2,roles:2};
const NOBODY={bodies:[],counts:{found:0,reached:0,talking:0},people:0,roles:0};
const view=more=>({you:{name:'Sam',school:'New York University',major:'Economics',city:'New York',graduationYear:'2029'},brief:[{text:'You want to find out about investment banking.'},{text:'Here’s what I’d do next.'}],suggestion:null,others:[],rows:[],ask:null,orbit:ORBIT,directions:PATHS,goal:{text:'investment banking',scope},working:[],lost:false,canPropose:false,people:1,gmail:{reads:true},...more});
const QUIET={brief:[{text:'You wrote to Ann today.',href:'#contact/'+ANN},{text:'Nothing needs you today.'}]};
const jobs=[{id:BANK,company:'Example Bank',title:'Summer Analyst',url:DUE.action.url,location:'New York',stage:'applying',deadline:'2026-12-29',appliedOn:'',notes:'',source:'web',updatedAt:'2026-12-28T10:00:00Z',people:[],peopleCount:0},
  {id:FUND,company:'Example Fund',title:'Intern',url:'',location:'Boston',stage:'interview',deadline:'',appliedOn:'2026-12-01',notes:'',source:'web',updatedAt:'2026-12-20T10:00:00Z',people:[],peopleCount:0}];

const PING={installed:true,extensionId:EXTENSION,releaseId:'0.10.1',orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}};
async function start(t,{home,hash='',extension={},viewport={width:1280,height:900},api={},storage={},reducedMotion='reduce'}={}){
  const server=await serve(),browser=await chromium.launch();
  t.after(async()=>{await browser.close();await server.close();});
  const context=await browser.newContext({viewport,reducedMotion,permissions:['clipboard-read','clipboard-write']});
  context.setDefaultTimeout(6000);
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'member'})).toString('base64url')+'.test';
  await context.addInitScript(({token,extension,storage,EXTENSION})=>{
    sessionStorage.setItem('orbit.web.session.v1',token);
    for(const page of ['home','outreach','apply','task','contacts'])localStorage.setItem('orbit.web.feature-guide.v2.member.'+page,'1');
    localStorage.setItem('orbit.web.first-run.member.unified-onboarding',JSON.stringify({choice:'outreach'}));
    localStorage.setItem('orbit.web.first-run.member.outreach.deferred','1');
    if(!sessionStorage.getItem('fixture'))for(const [key,value] of Object.entries(storage))sessionStorage.setItem(key,value);
    sessionStorage.setItem('fixture','1');
    window.sent=[];window.opened=[];window.open=url=>{window.opened.push(url);return null;};
    const answers={'orbit-installed-ping':{installed:true,extensionId:EXTENSION,releaseId:'0.10.1',applyQueue:1,applyForms:1,gmailWatch:1,outreachWindow:1},'orbit-gmail':{on:true,checkedAt:new Date().toISOString()},'orbit-apply-queue':{ready:true,jobs:[],questions:[]},...extension};
    window.chrome={runtime:{sendMessage(id,message,reply){
      window.sent.push(message);let answer=answers[message.type];
      if(message.type==='orbit-apply-queue' && message.action==='start'){answer=answers[message.type]={ready:true,questions:[],jobs:message.roles.map((role,n)=>({scope:'s'+n,from:role.url,title:role.title,status:'queued'})),results:message.roles.map(role=>({from:role.url,added:true}))};}
      setTimeout(()=>reply(answer),0);
    }}};
  },{token,extension,storage,EXTENSION});
  const errors=[],calls=[],db={home,jobs:structuredClone(jobs)};
  await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method(),reply=(json,status=200)=>route.fulfill({json,status});
    if(url.origin!==server.base)return route.abort();
    if(!path.startsWith('/api/'))return route.continue();
    const body=method==='GET'?null:req.postDataJSON?.() ?? null;
    if(method!=='GET')calls.push({path:path.replace('/api/workspace/',''),method,body});
    const own=api[path.replace('/api/workspace/','')];
    if(own)return reply(...[].concat(typeof own==='function'?own(body,db):own));
    if(path==='/api/workspace/config')return reply({enabled:true,plannerEnabled:true,releaseId:'0.10.1',extensionId:EXTENSION,applicationProfileEnabled:true,desktopOutreachEnabled:true,desktopFirstResearch:true,goalAgentEnabled:true,goalEmailEnabled:true,firstEmailEnabled:true,nextStepEnabled:true});
    if(path==='/api/auth/config')return reply({accountsEnabled:true,creditSystem:{unified:{person:10,opened:5,application:5,freeOnce:200}}});
    if(path==='/api/me')return reply({account:{email:'sam@example.test',plan:'free',credits:{remaining:200},onboardingCompleted:true}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'Sam Example',goal:'Investment Banking',preferences:'',savedGoals:[]},firstRunEligible:false,firstRunEligibleByProduct:{outreach:false,'auto-apply':false}});
    if(path==='/api/workspace/next')return reply(db.home);
    if(path==='/api/workspace/application-tracker')return reply({applications:db.jobs,sharing:true});
    if(path.startsWith('/api/workspace/application-tracker/')){const job=db.jobs.find(item=>path.endsWith(item.id));if(job)Object.assign(job,body);return reply({application:{...body}});}
    if(path.startsWith('/api/tracker/contacts'))return reply(method==='GET'?{contacts:[{id:ANN,name:'Ann Lee',company:'Example Partners',title:'Analyst',email:'ann@example.test',progress:{sent:true},dates:{emailed:'2026-12-20'},task_origins:[]}],nextCursor:null}:{progress:{}});
    if(path==='/api/tracker/summary')return reply({contacts:1,viewCounts:{all:1,engaged:1}});
    if(path==='/api/workspace/outreach-defaults')return reply({outreach:{emailTemplate:null,attachResume:false},resume:null});
    if(path==='/api/workspace/tasks')return reply({tasks:[]});
    return reply({},404);
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.base+'/app/'+hash);
  const shot=async name=>{if(shots){await mkdir(shots,{recursive:true});await page.waitForTimeout(400);await page.screenshot({path:join(shots,name+'.png')});}};
  return {page,calls,errors,db,shot,button:name=>page.getByRole('button',{name}),heading:name=>page.getByRole('heading',{name}),fits:()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)};
}

test('Home greets by name, suggests one step with its reasons, and shows it in the orbit',async t=>{
  const {page,errors,shot,button,heading,fits,db}=await start(t,{home:view({suggestion:REPLY,others:[DUE],rows:[REPLY],brief:[{text:'Ann wrote back yesterday.',href:'#contact/'+ANN},{text:'Here’s what I’d do next.'}]})});
  await heading('Ann is open to talk. Answer now?').waitFor();
  assert.equal(new URL(page.url()).hash,'#home');
  assert.deepEqual(await page.locator('.product-nav a').allTextContents(),['Home','Outreach','Apply','HireVue','Tracker']);
  assert.equal(await page.title(),'Home · Orbit');
  await heading('Hi, Sam.').waitFor();
  assert.equal(await page.getByRole('link',{name:'Ann wrote back yesterday.'}).getAttribute('href'),'#contact/'+ANN);
  assert.equal(await page.locator('[data-focus=main] b').innerText(),'Ann Lee');
  assert.equal(await page.locator('.focus-orbit a').count(),0);
  assert.ok(!await page.getByText('Seen in your Gmail').isVisible());
  assert.ok(!await page.getByText('Here’s what I’d do next.').isVisible());
  await button('Why this?').click();
  await page.getByText('Seen in your Gmail').waitFor();
  await page.getByText('Here’s what I’d do next.').waitFor();
  await button('Why this?').click();
  await shot('home-reply');
  // Switching suggestions moves the highlight, and folds the alternatives again.
  await button('Preview: '+DUE.title).click();await heading('Example Bank closes tomorrow.').waitFor();
  await button('Preview: '+REPLY.title).waitFor();
  assert.equal(await page.locator('[data-focus=main] b').innerText(),'Example Bank');
  // However far the map has turned, it never makes the page wider than the window.
  for(const at of [32e3,65e3,130e3]){await page.evaluate(at=>{for(const move of document.getAnimations())if(move.animationName==='sky-turn')move.currentTime=at;},at);assert.ok(await fits(),'at '+at);}
  // Home holds nothing but the next step: no sheet, no figures, no season chart.
  assert.equal(await page.locator('.sheet,.contact-insights,.interview-card').count(),0);
  assert.deepEqual(errors,[]);
});
test('the Tracker is a page of its own, and a step in a line leads to Home',async t=>{
  const home=view({suggestion:DUE,others:[],rows:[REPLY]}),{page,errors,shot,button,heading,fits,db}=await start(t,{home,hash:'#home/network'});
  // The address it had inside Home still leads here.
  await page.waitForURL('**/#network');await heading('Tracker').waitFor();
  assert.equal(await page.locator('.product-nav [aria-current]').innerText(),'Tracker');
  await page.getByRole('table',{name:'People sheet'}).getByText('Ann Lee').waitFor();
  // The figures over time stand open from the start, and can be hidden.
  await page.getByRole('heading',{name:'What we’ve done so far'}).waitFor();await shot('tracker-people');
  await button('Hide details').click();await page.locator('.contact-insights').waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Answer',exact:true}).click();
  // Home opens with exactly this step, although another one would come first.
  await page.waitForURL('**/#home');await heading(REPLY.title).waitFor();await button('Preview: '+DUE.title).waitFor();
  await page.getByRole('link',{name:'Tracker',exact:true}).click();await page.getByRole('link',{name:'Applications',exact:true}).click();
  await button('Open Summer Analyst at Example Bank').waitFor();assert.equal(new URL(page.url()).hash,'#applications');await shot('tracker-applications');
  db.home=view({suggestion:DRAFT});
  await page.getByLabel('Stage of Summer Analyst at Example Bank').selectOption('applied');
  // Saved Tracker entries without a suggested action are absent from the task orbit.
  await page.getByRole('link',{name:'Home',exact:true}).click();await heading(DRAFT.title).waitFor();
  assert.equal(await page.locator('.focus-orbit').getByText('Example Bank').count(),0);
  assert.ok(await fits());assert.deepEqual(errors,[]);
});
test('the Orbit keeps every suggestion reachable and preserves a draft and running work',async t=>{
  const more=Array.from({length:9},(_,n)=>({...DRAFT,id:'draft:'+uuid(30+n),title:'Your email to Person '+(n+1)+' is waiting in Gmail. Send it?'}));
  const {page,heading,calls,errors}=await start(t,{home:view({suggestion:REPLY,others:more,working:[{taskId:TASK,name:"Finding analysts"}]})});
  await page.emulateMedia({reducedMotion:'reduce'});
  await heading(REPLY.title).waitFor();
  await page.locator('.advisor-voice').getByRole('link',{name:'Finding analysts'}).waitFor();
  const toggle=page.locator('.advisor-side .orbit-suggestions summary'),field=page.locator('.advisor-say textarea');
  await field.fill('Try New York');
  assert.equal(await page.locator('.orbit-bubble').count(),7);
  assert.equal(await page.locator('.advisor-voice .orbit-suggestions').count(),0);
  await toggle.focus();await page.keyboard.press('Enter');
  const last=more.at(-1);
  const option=page.locator('.orbit-suggestions').getByRole('button',{name:last.title,exact:true});
  await option.focus();await page.keyboard.press('Enter');
  await heading(last.title).waitFor();
  assert.equal(await page.getByRole('button',{name:'Preview: '+last.title,exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await field.inputValue(),'Try New York');
  assert.equal(new URL(page.url()).hash,'#home');
  assert.ok(!calls.some(c=>c.path.startsWith('next/')));
  assert.deepEqual(errors,[]);
});
test('a yes with conditions keeps the goal and starts the narrower search once',async t=>{
  const narrow={...scope,people:'alumni',delivery:'find'},requestId=uuid(20);
  let made=0,looks=0,agreed=false;
  const {page,calls,errors,button,heading}=await start(t,{home:view({suggestion:LOOK}),extension:{
    'orbit-installed-ping':{installed:true,extensionId:EXTENSION,releaseId:'0.10.1',orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}},
    'orbit-apply-readiness':{checked:true,ready:true},'orbit-outreach-window':{authorized:true}},api:{
    'next/say':{move:'yes',go:true,changed:['only alumni of New York University','no email, only looking'],suggestion:{...LOOK,id:'own:y',action:{type:'outreach',scope:narrow,goal:'g'}}},
    'next/start':()=>(agreed=true,{requestId,taskId:made?TASK:null,goal:'Find two alumni. Research only: do not draft or send anything.',name:'Two alumni'}),
    plan:body=>({goal:body.goal,query:'NYU analyst',qualificationCriteria:[],planSignature:'sig',requestedAction:'people_research',targetCount:2}),
    // The first answer gets lost: the same request finds the task that is already there.
    tasks:(body,db)=>body?(made++,[{error:'Exists'},409]):{tasks:[]},
    ['tasks/'+TASK]:{task:{id:TASK,kind:'web_people_search',status:'queued',goal:'g',people:[]}},
    'application-profile':{accountId:'member',profile:{},version:0},
    // Orbit's LinkedIn window is not open yet. The yes opens it.
    '/api/extension-beta/state':()=>({status:'Connected',releaseId:'0.10.1',agentReady:true,...(agreed && looks++?{browserReady:true,goalBrowserReady:true,authorizedTabs:{linkedin:1,browser:1}}:{})})
  }});
  await heading(LOOK.title).waitFor();
  await page.evaluate(()=>{window.ready=true;});
  await page.getByLabel('Tell your agent in your own words').fill('好，但只找我们学校的校友，先别发邮件');
  await button('Send').click();
  const said=calls.find(call=>call.path==='next/say').body;
  assert.deepEqual([said.id,said.scope],[LOOK.id,scope]);
  await page.waitForFunction(()=>location.hash.startsWith('#task'));
  const begun=calls.filter(call=>call.path==='next/start'),created=calls.filter(call=>call.path==='tasks');
  assert.deepEqual(begun[0].body,{id:'own:y',scope:narrow});
  assert.equal(await page.evaluate(()=>window.sent.filter(message=>message.type==='orbit-outreach-window').length),1);
  assert.deepEqual([created.length,created[0].body.requestId,made],[1,requestId,1]);
  assert.deepEqual(errors,[]);
});
test('a draft search is one request, also after a lost answer',async t=>{
  let made=0;
  const {page,calls,heading,button}=await start(t,{home:view({suggestion:LOOK}),extension:{'orbit-installed-ping':PING,'orbit-apply-readiness':{checked:true,ready:true},'orbit-outreach-window':{authorized:true}},api:{
    'application-profile':{accountId:'member',profile:{},version:0},'/api/extension-beta/state':()=>({status:'Connected',releaseId:'0.10.1',agentReady:true,browserReady:true,goalBrowserReady:true,authorizedTabs:{linkedin:1,browser:1}}),
    'next/start':()=>({requestId:uuid(21),taskId:made?TASK:null,goal:'Find two. Do not send.',name:'Two analysts'}),
    'goal-tasks':()=>{made++;return [{error:'This request already exists.'},409];},
    'draft-route':{page:true,account:'sam@school.edu'},
    ['tasks/'+TASK]:{task:{id:TASK,kind:'web_goal',status:'queued',goal:'g',people:[]}}}});
  await heading(LOOK.title).waitFor();await button('Yes, look').click();
  await page.waitForURL(url=>url.hash==='#task/'+TASK);
  const [sent,...rest]=calls.filter(call=>call.path==='goal-tasks');
  assert.equal(rest.length,0);
  assert.deepEqual(sent.body,{goal:'Find two. Do not send.',requestId:uuid(21),name:'Two analysts',emailDelivery:{mode:'draft',targetCount:2},outreach:{emailTemplate:null,attachResume:false},releaseId:'0.10.1',gmailAccount:'sam@school.edu'});
});
test('a yes never writes in another Gmail account than last time without asking',async t=>{
  const {page,calls,heading,button}=await start(t,{home:view({suggestion:LOOK}),extension:{'orbit-installed-ping':{...PING,gmailAccount:1},'orbit-apply-readiness':{checked:true,ready:true},'orbit-outreach-window':{authorized:true},
    'orbit-gmail-account':{accounts:[],account:'sam@school.edu'}},api:{
    'application-profile':{accountId:'member',profile:{},version:0},'/api/extension-beta/state':()=>({status:'Connected',releaseId:'0.10.1',agentReady:true,browserReady:true,goalBrowserReady:true,authorizedTabs:{linkedin:1,browser:1}}),
    'next/start':()=>({requestId:uuid(21),taskId:null,goal:'Find two. Do not send.',name:'Two analysts'}),
    'draft-route':{page:true,account:'work@orbit.test'},'goal-tasks':{task:{id:TASK}},
    ['tasks/'+TASK]:{task:{id:TASK,kind:'web_goal',status:'queued',goal:'g',people:[]}}}});
  await heading(LOOK.title).waitFor();await button('Yes, look').click();
  await page.getByText('Chrome opens sam@school.edu, not work@orbit.test.').waitFor();
  assert.equal(calls.filter(call=>call.path==='goal-tasks').length,0);
  await button('Use another account').waitFor();
  await button('Use sam@school.edu').click();
  await page.waitForURL(url=>url.hash==='#task/'+TASK);
  assert.deepEqual(calls.filter(call=>call.path==='goal-tasks').map(call=>call.body.gmailAccount),['sam@school.edu']);
});
test('somebody without a direction chooses one that fits them, and the yes starts exactly that',async t=>{
  const intro=[{text:'I’m your recruiting agent. I find people worth talking to, fill in applications and practice interviews with you.'}];
  const {page,calls,errors,shot,button,heading,fits}=await start(t,{home:view({lost:true,goal:null,brief:intro,orbit:NOBODY}),viewport:{width:390,height:844},extension:{'orbit-installed-ping':{installed:false}},api:{'next/start':()=>[{error:'Later.'},409]}});
  await heading('Which of these could be you?').waitFor();
  assert.equal(await page.locator('.paths label').count(),4);
  await shot('home-start-phone');
  await page.locator('.paths label').filter({hasText:'Consulting'}).click();
  assert.equal(await page.locator('[data-focus=main] b').innerText(),'Consulting');
  assert.equal(await button('Preview: Consulting').getAttribute('aria-pressed'),'true');
  await button('Find me someone').click();await page.getByRole('alert').getByText('Later.').waitFor();
  assert.deepEqual(calls.find(call=>call.path==='next/start').body,{id:'toward:consulting',scope:PATHS[1].action.scope});
  assert.ok(await fits());assert.deepEqual(errors,[]);
});
test('another direction is one click away and leads back',async t=>{
  const {page,errors,button,heading,shot}=await start(t,{home:view({suggestion:LOOK})});
  await heading(LOOK.title).waitFor();await button('Something else').click();
  await heading('Where should I look next?').waitFor();await page.getByText('12 open roles').waitFor();
  await page.getByText('I picked these from your Economics studies and your interest in investment banking.').waitFor();
  await shot('home-directions');
  await button('Back').click();await heading(LOOK.title).waitFor();
  await button('Preview: Look into another direction').click();await heading('Where should I look next?').waitFor();
  assert.deepEqual(errors,[]);
});
test('the résumé makes the directions fit better while the choice is already there',async t=>{
  const own={...toward('banking','Investment banking',{text:'Your résumé says: “Researched three retail companies”',source:'profile'},109)};
  const {page,shot,heading}=await start(t,{home:view({lost:true,canPropose:true,goal:null,orbit:NOBODY}),api:{'next/propose':{suggestion:null,directions:[own,...PATHS.slice(0,3)]}}});
  await heading('Which of these could be you?').waitFor();await page.getByText('Your résumé says: “Researched three retail companies”').waitFor();
  assert.equal(await page.locator('.paths :checked').inputValue(),'toward:banking');
  await shot('home-idea');
});
test('one question at a time makes Home more personal',async t=>{
  const ask={id:'ask:year',text:'Which year are you in? What you should do now depends on it.',options:[{label:'Junior',value:'2028'},{label:'Sophomore',value:'2029'}]},known={...view({}).you,graduationYear:''};
  const {page,calls,errors,button}=await start(t,{home:view({suggestion:LOOK,you:known,ask}),api:{'next/know':view({suggestion:LOOK})}});
  // Without the year no advice would be right, so this question stands where the advice stands.
  await page.getByRole('heading',{name:'Which year are you in?'}).waitFor();assert.equal(await page.getByText(LOOK.title).count(),0);
  await button('Sophomore').click();await page.getByRole('heading',{name:LOOK.title}).waitFor();
  assert.equal(await page.locator('.focus-orbit a').count(),0);
  assert.equal(calls.find(call=>call.path==='next/know').body.graduationYear,'2029');
  assert.equal(await page.getByText(ask.text).count(),0);assert.deepEqual(errors,[]);
});
const PLAN=advice('plan:x','plan','Get two NYU alumni at boutique banks to know you',{type:'outreach',scope,goal:'g'},{prompt:'Find 2 alumni of New York University. Do not send.',why:[{text:'Regional offices are open.',source:'orbit'},{text:'“Search Fund Intern”',source:'resume'}],after:'I send nothing.',yes:'Start now',about:null,to:1});
const WATCH=advice('plan:watch:1','plan','Be there the day Goldman Sachs opens',{type:'watch',roles:[{company:'Goldman Sachs',title:'2028 Summer Analyst'}]},{yes:'Keep watch for me'});
test('suggestion bubbles switch the card without acting and retain their place when the plan changes',async t=>{
  const {page,heading,calls,errors,button,db}=await start(t,{home:view({suggestion:DUE,others:[PLAN]})});
  await heading('Example Bank closes tomorrow.').waitFor();
  const main=page.locator('[data-focus=main] b');
  assert.equal(await main.innerText(),'Example Bank');
  const slot=await page.locator('.orbit-slot').filter({hasText:'NYU alumni'}).elementHandle();
  await page.emulateMedia({reducedMotion:'reduce'});
  await button('Preview: '+PLAN.title).click();
  await heading(PLAN.title).waitFor();
  assert.equal(await main.innerText(),'NYU alumni');
  assert.equal(await slot.getAttribute('data-focus'),'main');
  assert.equal(await page.locator('[data-focus=related]').count(),0);
  await button('Preview: '+DUE.title).click();
  await heading('Example Bank closes tomorrow.').waitFor();
  assert.equal(await main.innerText(),'Example Bank');
  assert.equal(await page.evaluate(()=>window.sent.filter(m=>m.action==='start').length),0);
  assert.ok(!calls.some(c=>c.path.startsWith('next/')));
  db.home=view({suggestion:REPLY,others:[DUE]});
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:records-changed')));
  await button('Preview: '+REPLY.title).waitFor();
  assert.equal(await main.innerText(),'Example Bank','background ranking keeps the current suggestion');
  db.home=view({suggestion:REPLY,others:[]});
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:records-changed')));
  await heading(REPLY.title).waitFor();
  assert.equal(await main.innerText(),'Ann Lee');
  assert.deepEqual(errors,[]);
});
test('idle bubbles orbit upright, pause to read, and turn toward a new recommendation',async t=>{
  const {page,db,heading,errors}=await start(t,{home:view({suggestion:null,others:[DUE,PLAN],...QUIET}),reducedMotion:'no-preference'});
  const field=page.locator('.focus-orbit');
  const bank=field.locator('.orbit-seat').filter({hasText:'Example Bank'});
  await bank.waitFor();
  await page.locator('.focus-orbit[data-motion=idle]').waitFor();
  const point=()=>bank.evaluate(seat=>{
    const box=seat.getBoundingClientRect(),ring=seat.closest('figure').getBoundingClientRect();
    const label=seat.querySelector('b').getBoundingClientRect();
    return {x:box.left+box.width/2-ring.left-ring.width/2,y:box.top+box.height/2-ring.top-ring.height/2,
      width:box.width,labelHeight:label.height};
  });
  const before=await point();
  await page.waitForTimeout(650);
  const after=await point();
  assert.ok(Math.hypot(after.x-before.x,after.y-before.y)>1);
  assert.ok(Math.abs(before.labelHeight-after.labelHeight)<.1);
  const box=await bank.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.waitForTimeout(100);
  const paused=await point();
  await page.waitForTimeout(240);
  assert.deepEqual(await point(),paused);
  await page.mouse.move(1,1);
  db.home=view({suggestion:DUE,others:[PLAN]});
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:records-changed')));
  await heading('Example Bank closes tomorrow.').waitFor();
  await page.locator('.focus-orbit[data-motion=reading]').waitFor();
  await page.waitForTimeout(500);
  const docked=await point();
  assert.ok(docked.x<0 && Math.abs(docked.y)<1 && docked.width>before.width*1.2);
  const other=field.locator('.orbit-seat').filter({hasText:'NYU alumni'});
  const peer=await other.boundingBox();
  await page.waitForTimeout(4550);
  assert.deepEqual(await point(),docked,'the previous four-second timer must not release the recommendation');
  const moved=await other.boundingBox();
  assert.ok(Math.hypot(peer.x-moved.x,peer.y-moved.y)>5);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(150);
  const phone=await point();
  assert.ok(phone.y<0 && Math.abs(phone.x)<1);
  await page.waitForTimeout(200);
  assert.deepEqual(await point(),phone);
  assert.deepEqual(errors,[]);
});
test('the judgement arrives by itself, with the task written out and what it knows',async t=>{
  let judged=0;
  const about={experience:[{where:'Harbor Lane',what:'Search Fund Intern'}],school:'New York University',studies:'Economics',skills:['Excel'],languages:['Spanish'],interests:['Basketball'],activities:['Investment Club']},you={...view({}).you,year:'sophomore'};
  const {page,calls,errors,button,heading,shot,fits}=await start(t,{home:view({thinking:true,reading:true,you}),api:{'next/plan':()=>(judged++,view({suggestion:PLAN,others:[WATCH],you:{...you,about},brief:[{text:'This is the year that counts.'}]})),'next/answer':view({suggestion:PLAN,you:{...you,about}})}});
  await heading(PLAN.title).waitFor();await page.getByText('This is the year that counts.').waitFor();
  assert.equal(judged,1);await page.getByText(PLAN.prompt).waitFor();await button('Why this?').click();await page.getByText('From your résumé').waitFor();
  assert.equal(await page.locator('[data-focus=main] b').innerText(),'NYU alumni');
  for(const name of ['Harbor Lane','Investment Club','Basketball','Excel','Spanish']){
    assert.equal(await page.locator('.advisor-side').getByText(name,{exact:true}).count(),0);
  }
  assert.equal(await page.locator('.advisor-side a[href^="#profile"]').count(),0);
  assert.equal(await page.getByRole('link',{name:'See the season'}).count(),0);
  await shot('home-judged');
  await button('Preview: '+WATCH.title).click();await button('Keep watch for me').click();await page.getByText('I look twice a day and tell you here when it opens.').waitFor();
  const saved=calls.filter(call=>call.path.startsWith('application-tracker/'));assert.deepEqual([saved.length,saved[0].body.company,saved[0].body.url,saved[0].body.stage],[1,'Goldman Sachs','','saved']);
  assert.deepEqual(calls.find(call=>call.path==='next/answer').body.id,WATCH.id);
  assert.ok(await fits());assert.deepEqual(errors,[]);
});
test('what cannot wait stands there while it still thinks, and a lost judgement is no dead end',async t=>{
  let tries=0;
  const {page,errors,button,heading}=await start(t,{home:view({thinking:true}),api:{'next/plan':()=>tries++?view({suggestion:PLAN}):[{error:'Busy'},503]}});
  await page.getByText('I could not finish that thought.').waitFor();await page.locator('.advisor').getByRole('button',{name:'Try again'}).click();await heading(PLAN.title).waitFor();
  assert.equal(tries,2);assert.deepEqual(errors,[]);
});
const pick=(n,company,title,why,url,where)=>advice('role:'+n,'plan',company+', '+title,{type:'apply',applicationId:null,url,company,title},{why:[{text:why,source:'orbit'},{text:company+', '+title+'. '+where,source:'orbit'}],after:'I stop before the last button. You submit it yourself. 10 credits.',yes:'Yes, start it'});
const PICKS=[pick(1,'Example Partners','Full-Time Analyst 2027','You already built a DCF there last summer.','https://jobs.lever.co/example/'+uuid(8),'Open now, closes Jan 17, in New York.'),pick(2,'Example Trust','Credit Analyst 2027','Your logistics screening is this work.','https://careers.example.test/2','Open now, in Boston and 2 more.')];
test('Apply opens on the map, then the role sheet, without requesting suggestions',async t=>{
  let requests=0;
  const ask={id:'ask:year',options:[{label:'Senior',value:'2027'}]};
  const apply={say:'Start with Example Partners.',picks:PICKS,soon:WATCH};
  const selected=PICKS[0].action;
  const role={id:'sample-listed-role',company:selected.company,title:selected.title,url:selected.url,group:'Banking',
    locations:['New York'],places:['New York'],opens:'2020-01-01',closes:new Date(Date.now()+86400000).toISOString().slice(0,10)};
  const pending={scope:'pending-role',from:DUE.action.url,title:'Summer Analyst at Example Bank',status:'queued'};
  const {page,calls,errors,fits}=await start(t,{home:view({ask,apply}),hash:'#auto-apply',
    extension:{'orbit-apply-queue':{ready:true,questions:[],jobs:[pending]}},
    api:{next:()=>{requests++;return view({ask,apply});},
      'job-lists':{id:'us',lists:[{id:'us',label:'United States'}],jobs:[role],cities:{'New York':[-74,40.7]}}}});
  const sheet=page.getByRole('table',{name:'Open roles'});
  await sheet.getByText('Closing soon',{exact:true}).waitFor();
  assert.ok(await page.locator('.job-map').evaluate(map=>Boolean(map.compareDocumentPosition(document.querySelector('.job-board')) & Node.DOCUMENT_POSITION_FOLLOWING)));
  assert.equal(await page.getByRole('region',{name:'Where to apply now'}).count(),0);
  assert.equal(await page.getByRole('heading',{name:'Which year are you in?'}).count(),0);
  const select=sheet.getByRole('checkbox',{name:'Select '+role.title+' at '+role.company});
  assert.equal(await select.isChecked(),false);
  await select.check();
  await page.getByRole('button',{name:'Auto apply to 1 role'}).waitFor();
  assert.equal(await sheet.getByRole('link',{name:role.title,exact:true}).getAttribute('href'),role.url);
  assert.equal(await page.evaluate(()=>window.sent.some(one=>one.type==='orbit-apply-queue' && one.action==='start')),false);
  await page.getByRole('region',{name:'Applications under way'}).getByRole('button',{name:'See progress'}).click();
  await page.getByRole('heading',{name:'Orbit is starting'}).waitFor();
  await page.getByRole('button',{name:'All roles'}).click();
  await page.locator('.job-map').waitFor();
  assert.equal(requests,0);assert.ok(!calls.some(call=>call.path.startsWith('next/')));
  assert.ok(await fits());assert.deepEqual(errors,[]);
});
test('the AI role picks appear on Home and open only when the user confirms',async t=>{
  const apply={say:'Start with Example Partners.',picks:PICKS,soon:WATCH};
  const {page,button,heading,calls,errors,db}=await start(t,{home:view({suggestion:DUE,others:[PICKS[0]],apply}),
    api:{'next/answer':view({suggestion:DUE,apply:{...apply,picks:[PICKS[1]]}})}});
  await heading('Example Bank closes tomorrow.').waitFor();
  assert.equal(await button('Preview: '+PICKS[0].title).count(),1,'the plan and role picks can contain the same suggestion');
  await button('Preview: '+PICKS[0].title).click();
  await heading(PICKS[0].title).waitFor();
  db.home=view({suggestion:REPLY,apply});
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:records-changed')));
  await button('Preview: '+REPLY.title).waitFor();
  assert.ok(await heading(PICKS[0].title).isVisible(),'the selected pick survives a background refresh');
  assert.equal(await page.evaluate(()=>window.sent.some(one=>one.type==='orbit-apply-queue' && one.action==='start')),false);
  await button(PICKS[0].yes).click();
  await heading('Example Bank closes tomorrow.').waitFor();
  const kept=calls.filter(call=>call.path.startsWith('application-tracker/') && call.body.company==='Example Partners');
  assert.deepEqual(kept.map(call=>call.body.stage),['saved','applying']);
  assert.deepEqual(calls.filter(call=>call.path==='next/answer').map(call=>[call.body.id,call.body.answer]),[['role:1','later']]);
  assert.deepEqual(errors,[]);
});
test('without a résumé it can be added on the spot, or later',async t=>{
  const ask={id:'ask:resume',text:'I haven’t seen your résumé yet.'};
  const {page,calls,button,errors}=await start(t,{home:view({suggestion:LOOK,ask}),api:{'next/answer':view({suggestion:LOOK})}});
  await page.getByLabel('Choose a résumé').waitFor({state:'attached'});await button('Later').click();
  await page.getByText(ask.text).waitFor({state:'detached'});
  assert.deepEqual([calls.find(call=>call.path==='next/answer').body.id,errors],['ask:resume',[]]);
});
test('the menu says whether the extension is connected, and when it needs an update',async t=>{
  const ping={installed:true,extensionId:EXTENSION,releaseId:'0.10.1',orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}},ready={checked:true,ready:true};
  for(const [label,extension,device] of [['Connected',{'orbit-installed-ping':ping,'orbit-apply-readiness':ready},{status:'Connected',releaseId:'0.10.1'}],['Update',{'orbit-installed-ping':ping,'orbit-apply-readiness':ready},{status:'Connected',releaseId:'0.10.1',updateRequired:true}],
    ['Add',{'orbit-installed-ping':{installed:false}},{status:'Not connected'}],['Connect',{'orbit-installed-ping':ping,'orbit-apply-readiness':ready},{status:'Not connected'}]])
    await t.test(label,async t=>{
      const {page,errors,shot}=await start(t,{home:view({suggestion:LOOK}),extension,api:{'/api/extension-beta/state':()=>device}});
      await page.locator('.rail-status').getByText(label,{exact:true}).waitFor();await shot('rail-'+label.toLowerCase());assert.deepEqual(errors,[]);
    });
});
const SENDS={'orbit-installed-ping':{installed:true,extensionId:EXTENSION,releaseId:'0.11.21',gmailWatch:1,gmailReply:1},'orbit-gmail-reply':{started:true}};
const MESSAGE={name:'Ann Lee',email:'ann@example.test',last:'2026-12-27T15:00:00.000Z',resume:'Sam.pdf',subject:'',note:'',text:'Hi Ann,\n\nThursday at 3pm ET works for me. Looking forward to it.\n\nBest,\nSam',url:'https://mail.google.com/mail/u/0/#search/ann'};
const TALK={...REPLY,title:'Ann is open to talk. Answer now?',why:[{text:'Ann is happy to talk and offers Thursday at 3pm ET.',source:'gmail'},...REPLY.why]};

test('Home: the answer stands there, and Send answers in Gmail without leaving the page',async t=>{
  let now=view({suggestion:TALK,others:[LOOK]}),status={id:'r1',state:'approved',reason:''},posts=[];
  const {page,errors,calls,shot,button,heading,fits}=await start(t,{home:now,extension:SENDS,api:{next:()=>now,'next/message':()=>MESSAGE,['next/contact/'+ANN]:{},'next/reply':body=>{posts.push(body);return {id:'r1',state:'approved',reason:''};},'next/reply/r1':()=>status}});
  const box=page.getByRole('textbox',{name:'Your message to Ann Lee'});await box.waitFor();
  assert.match(await page.locator('.move').innerText(),/Ann is happy to talk and offers Thursday at 3pm ET\./);assert.equal(await button('Show me the answer').count(),0);await shot('home-answer');assert.equal(await fits(),true);
  // What is being changed survives a look at the server, with the cursor where it was.
  await box.fill('Hi Ann,\n\nThursday at 3pm ET works.\n\nSam');await box.evaluate(node=>node.setSelectionRange(3,3));
  now={...now,brief:[{text:'Something else changed.'}]};await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.getByText('Something else changed.').waitFor();
  assert.equal(await box.inputValue(),'Hi Ann,\n\nThursday at 3pm ET works.\n\nSam');assert.deepEqual(await box.evaluate(node=>[document.activeElement===node,node.selectionStart]),[true,3]);
  await page.locator('.move .send-row').getByRole('button',{name:'Send',exact:true}).click();await page.getByText('Orbit is answering in Gmail.',{exact:false}).waitFor();
  // A change on the server while it goes out takes nothing away.
  now=view({suggestion:LOOK});await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.waitForTimeout(500);assert.equal(await box.isVisible(),true);await shot('home-answer-sending');
  status={id:'r1',state:'sent',reason:''};await heading(LOOK.title).waitFor();await page.getByText('Sent. I tell you here when Ann writes back.').waitFor();await shot('home-answer-sent');
  assert.deepEqual(posts,[{contactId:ANN,text:'Hi Ann,\n\nThursday at 3pm ET works.\n\nSam',last:MESSAGE.last,resume:false}]);assert.equal(calls.some(call=>call.path==='next/answer'),false);
  assert.equal(await page.evaluate(()=>location.hash),'#home');assert.deepEqual(errors,[]);
});

test('Home: an answer on its way is not offered again, a typed yes never sends, and Not now puts it aside',async t=>{
  let sending={id:'r1',state:'uncertain',reason:'GMAIL_SEND_UNCONFIRMED'};
  const {page,errors,calls,button,heading}=await start(t,{home:view({suggestion:TALK}),extension:SENDS,api:{'next/message':()=>({...MESSAGE,text:'Hi Ann,\n\n[Two times that suit you.]\n\nSam'}),['next/contact/'+ANN]:()=>sending?{sending}:{},'next/reply/r1/not-sent':()=>{sending=null;return {id:'r1',state:'failed',reason:'NOT_THERE'};},
    'next/say':()=>({suggestion:TALK,go:true,changed:[]}),'next/answer':view({suggestion:LOOK})}});
  await button('Look again').waitFor();assert.equal(await page.locator('.send-answer textarea').count(),0);
  await button('It is not there').click();const box=page.getByRole('textbox',{name:'Your message to Ann Lee'});await box.waitFor();
  const send=page.locator('.move .send-row').getByRole('button',{name:'Send',exact:true});assert.equal(await send.isDisabled(),true);
  const say=page.getByRole('textbox',{name:'Tell your agent in your own words'});await say.fill('yes');await say.press('Enter');
  await page.getByText('Read it once, then press Send under it.').waitFor();assert.equal(await send.isDisabled(),true);
  assert.equal(calls.some(call=>call.path==='next/reply'),false);assert.equal(await page.evaluate(()=>window.sent.some(message=>message.type==='orbit-gmail-reply')),false);
  await button('Not now').click();await heading(LOOK.title).waitFor();assert.deepEqual(calls.find(call=>call.path==='next/answer').body.answer,'later');assert.deepEqual(errors,[]);
});

test('Home: the day of a call is settled with one tap',async t=>{
  const AGREED=advice('agreed:'+ANN+':2027-01-08','call','Do you talk to Ann on Jan 8?',{type:'callon',contactId:ANN,day:'2027-01-08'},{after:'',does:'I put the call into your Tracker.',yes:'Yes, on Jan 8',about:ANN});
  const {page,errors,calls,button,heading}=await start(t,{home:view({suggestion:AGREED}),api:{'next/answer':view({suggestion:LOOK})}});
  await heading(AGREED.title).waitFor();await button('Yes, on Jan 8').click();await heading(LOOK.title).waitFor();
  assert.deepEqual(calls.find(call=>call.path.endsWith('/progress'))?.body,{field:'call',value:'scheduled',on:'2027-01-08'});await page.getByText('The call is in your Tracker.').waitFor();assert.deepEqual(errors,[]);
});

test('a reply is answered by hand, and a date goes into the Tracker',async t=>{
  const {page,calls,errors,shot,button,heading}=await start(t,{home:view({suggestion:REPLY}),api:{'next/message':{name:'Ann Lee',email:'ann@example.test',subject:'',text:'Hi Ann,\n\nI would be glad to talk.',note:'Put in two times that really suit you.',url:'https://mail.google.com/mail/u/0/#search/x'},
    'next/answer':view(QUIET)}});
  await heading(REPLY.title).waitFor();await button('Show me the answer').click();
  const text=page.getByLabel('Your message to Ann Lee',{exact:true}).locator('textarea').or(page.locator('.note-panel textarea'));
  await text.first().fill('Hi Ann, Tuesday at 4 suits me.');
  await shot('home-note');
  await button('Copy and open in Gmail').click();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'Hi Ann, Tuesday at 4 suits me.');
  assert.deepEqual(await page.evaluate(()=>window.opened),['https://mail.google.com/mail/u/0/#search/x']);
  assert.equal(calls.some(call=>call.path==='next/answer'),false,'opening Gmail is not an answer yet');
  await page.getByLabel('Did you agree on a day?').fill('2027-01-05');await button('I sent it').click();
  await page.getByText('Nothing needs you today.').waitFor();
  assert.ok(calls.some(call=>call.path.endsWith('/progress') && call.body.on==='2027-01-05' && call.body.field==='call'));
  await shot('home-quiet');assert.deepEqual(errors,[]);
});
test('deadline cards keep costs and submission visible on a phone, and defer without starting a form',async t=>{
  const step={...DUE,does:'I open this one form and fill in what I know about you.',after:'I stop before the last button. You check everything and submit it yourself. 17 credits for a form I have not filled in before.'};
  const {page,button,heading,calls,fits,errors}=await start(t,{home:view({suggestion:step,others:[LOOK]}),viewport:{width:375,height:812},api:{'next/answer':view({suggestion:LOOK})}});
  await heading('Example Bank closes tomorrow.').waitFor();
  await page.locator('.move-tool').getByText('Summer Analyst').waitFor();
  await page.getByText('You review and submit. 17 credits on first fill.').waitFor();
  assert.ok(await page.locator('.advisor-say textarea').evaluate(input=>input.getBoundingClientRect().bottom<innerHeight));
  assert.ok(await fits());
  await button('Not now').click();await heading(LOOK.title).waitFor();
  assert.equal(calls.find(call=>call.path==='next/answer').body.answer,'later');
  assert.equal(await page.evaluate(()=>window.sent.filter(m=>m.action==='start').length),0);
  assert.deepEqual(errors,[]);
});
test('a deadline opens exactly that form and moves exactly that application',async t=>{
  const {page,calls,errors,button,heading}=await start(t,{home:view({suggestion:DUE}),api:{'next/answer':view({others:[DUE],...QUIET})}});
  await heading('Example Bank closes tomorrow.').waitFor();await page.waitForFunction(()=>window.sent.some(message=>message.type==='orbit-apply-queue'));
  await page.waitForTimeout(100);await button('Finish it').click();
  await page.getByText('I’m on the form for Example Bank. I stop before Submit.').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.sent.filter(message=>message.action==='start').map(message=>message.roles)),[[{url:DUE.action.url,title:'Summer Analyst at Example Bank'}]]);
  await page.getByText('I’m filling in one form.').waitFor();
  // Already on the form: a second yes goes back to it and starts nothing.
  await button(DUE.title).click();await button('Finish it').click();
  await page.waitForFunction(()=>window.sent.some(message=>message.action==='open'));
  assert.equal(await page.evaluate(()=>window.sent.filter(message=>message.action==='start').length),1);
  assert.ok(calls.every(call=>!call.path.startsWith('application-tracker/') || call.path.endsWith(BANK)));assert.deepEqual(errors,[]);
});
// The small window where Chrome has one, the same view at the side elsewhere.
async function hireVue(page,open){
  const opened=page.context().waitForEvent('page',{timeout:8000});
  await open();
  const pip=await opened;await pip.getByRole('button',{name:'Share screen'}).waitFor();
  return pip;
}
test('Start HireVue on Home opens the small window, without a page in between',async t=>{
  const step=advice('practice:x','practice','Got a HireVue?',{type:'link',href:'#prompter'});step.yes='Start HireVue';
  const {page,errors,button,shot}=await start(t,{home:view({suggestion:step}),api:{'interview/config':{enabled:true,creditsPerAnswer:0}}});
  await button('Start HireVue').waitFor();await shot('hirevue-home');
  const first=await hireVue(page,()=>button('Start HireVue').click());
  // The very first time a sample question shows how it works, behind the window.
  await page.waitForURL('**/#practice-interview');
  await page.getByRole('heading',{name:'Try HireVue'}).waitFor();
  await first.close();
  await page.evaluate(()=>{localStorage.setItem('orbit.web.script-copilot.tutorial.v2.member','1');location.hash='home';});
  const pip=await hireVue(page,()=>button('Start HireVue').click());
  assert.equal(new URL(page.url()).hash,'#home');
  assert.doesNotMatch(await pip.locator('body').innerText(),/practi[cs]/i);
  // An old bookmark is one click away from the same window.
  await page.evaluate(()=>{location.hash='prompter';});
  await page.getByRole('heading',{name:'HireVue',exact:true}).waitFor();await shot('hirevue-bookmark');
  await hireVue(page,()=>page.getByRole('link',{name:'Start HireVue'}).click());
  assert.deepEqual(errors,[]);
});
test('HireVue for one application knows that application only',async t=>{
  const brief=(id,company,title,description,people=[])=>({application:{id,company,title,url:'',stage:'interview',description,descriptionFrom:'you',resume:null,people}}),asked=[];
  const step=(id,name)=>{const one=advice('interview:'+id,'interview','Got the HireVue from '+name+'?',{type:'practice',applicationId:id});one.yes='Start HireVue';return one;};
  const {page,errors,button,db}=await start(t,{home:view({suggestion:step(FUND,'Example Fund')}),api:{
    ['next/applications/'+FUND]:brief(FUND,'Example Fund','Intern','Fund description',[{id:ANN,name:'Ann Lee',title:'',state:'call',notes:'They like Costco.'}]),['next/applications/'+BANK]:brief(BANK,'Example Bank','Summer Analyst',''),
    'interview/config':{enabled:true,creditsPerAnswer:0},'interview/coach':body=>{asked.push(body);return {question:body.question,answer:'Because.',answerStyle:'full'};}}});
  await page.evaluate(()=>localStorage.setItem('orbit.web.script-copilot.interview.v1.member',JSON.stringify({company:'Old Company',role:'Old role',description:'Old text'})));
  const ask=async pip=>{await pip.getByRole('button',{name:'Text',exact:true}).click();await pip.getByLabel('Interview question').fill('Why us?');await pip.getByRole('button',{name:'Generate answer'}).click();await pip.getByText('Because.').waitFor();};
  let pip=await hireVue(page,()=>button('Start HireVue').click());
  await pip.getByText('Intern at Example Fund',{exact:true}).waitFor({state:'attached'});
  await ask(pip);
  assert.deepEqual([asked[0].applicationId,asked[0].company,asked[0].description,asked[0].background],[FUND,'Example Fund','Fund description','']);
  await pip.getByRole('button',{name:'Answer style'}).click();await pip.getByLabel('Use my notes on Ann Lee').check();await pip.getByRole('button',{name:'Save',exact:true}).click();
  await ask(pip);assert.equal(asked[1].background,'My notes on Ann Lee: They like Costco.');
  await pip.close();
  db.home=view({suggestion:step(BANK,'Example Bank')});
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:records-changed')));
  await page.getByRole('heading',{name:/Example Bank/}).first().waitFor();
  pip=await hireVue(page,()=>button('Start HireVue').click());await ask(pip);
  assert.deepEqual([asked[2].applicationId,asked[2].company,asked[2].description,asked[2].background],[BANK,'Example Bank','','']);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('orbit.web.script-copilot.interview.v1.member')).company),'Old Company');
  assert.deepEqual(errors,[]);
});
test('a whole task fits the box on Home and reaches the Outreach review uncut',async t=>{
  const brief="Find 50 people at 50 independent U.S. manufacturers’ rep firms that sell commercial HVAC, industrial ventilation, or air-handling equipment. Look for owners, principals, or sales leads at small firms that win business by building relationships with consulting engineers and mechanical contractors. Prioritize people who personally handle business development and could decide to try Orbit.\n\nFind a verified work email for each person and create one personalized Gmail draft per person. Use a real detail about the firm’s product line or territory, then show how Orbit could help them reach a specific type of customer. Use the sample as a guide. Save the drafts without sending.\n\nSubject: Reaching more engineering firms in [region]\n\nHi [First name],\n\nI saw that [Company] represents [verified product line] in [region]. If there’s an engineering firm you’d like to get in front of, Orbit can help you find the right person and their work email, then write an introduction for you to review.\n\nWould you be up for a 15-minute demo? We can try it with a firm you’ve been meaning to reach.\n\nBest,\nSam";
  const {page,calls,heading,button,shot,errors}=await start(t,{home:view({suggestion:LOOK}),api:{'next/say':body=>({move:'task',goal:body.text}),'task-route':{mode:'email'},
    plan:body=>({query:'HVAC rep firm',campaignName:'HVAC rep firms',qualificationCriteria:[{field:'current_role',value:'Partner'}],planSignature:'signed',requestedAction:body.requestedAction,targetCount:body.preferGoalCount?50:body.targetCount}),
    'draft-route':{page:true,account:'sam@example.test'}}});
  await heading(LOOK.title).waitFor();
  const field=page.locator('.advisor-say textarea'),height=()=>field.evaluate(node=>node.offsetHeight);
  const one=await height();assert.ok(one<=56,'one line to begin with, '+one);
  await field.fill('First line');await field.press('Shift+Enter');await field.pressSequentially('second');
  assert.equal(await field.inputValue(),'First line\nsecond');assert.ok(await height()>one+15,'it grows');
  await field.fill(brief);
  const full=await height(),inner=await field.evaluate(node=>[node.scrollHeight,node.clientHeight,innerHeight]);
  assert.ok(full>160 && full<=inner[2]*.36,'tall, but not the whole page: '+full);assert.ok(inner[0]>inner[1]+50,'the rest scrolls');
  await shot('home-long-task');
  await page.setViewportSize({width:390,height:844});await shot('home-long-task-phone');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:1280,height:900});
  await field.press('Enter');
  await page.waitForURL('**/#outreach');
  assert.equal(calls.find(call=>call.path==='next/say').body.text,brief);
  // Straight to the review, with every word. Nothing has started.
  await page.locator('.review-mission').waitFor();
  assert.equal(await page.locator('.review-mission').textContent(),brief);
  // It opens as what it is: fifty people, drafts in Gmail.
  assert.ok(await page.getByRole('radio',{name:'Draft',exact:true}).isChecked());
  assert.equal(await page.locator('.review-mode input[type=number]').first().inputValue(),'50');
  await shot('home-long-task-review');
  assert.ok(!calls.some(call=>call.method==='POST' && /workspace\/(tasks|goals)$/.test(call.path)));
  await page.reload();await page.locator('#outreach-goal').waitFor();assert.equal(await page.locator('#outreach-goal').inputValue(),brief,'kept after a reload');
  assert.deepEqual(errors,[]);
});
test('looking for people for one application wins over an older draft and stays with it',async t=>{
  const {page,button,errors}=await start(t,{home:view({}),hash:'#applications',storage:{'orbit.web.cold-email-editor.member':JSON.stringify({goal:'An older unsent wish'})}});
  await button('Find people at Example Fund').click();
  const goal=page.locator('.native-task-part textarea');
  await goal.waitFor();assert.match(await goal.inputValue(),/Example Fund/);
  assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('orbit.web.application-handoff.member')).applicationId),FUND);
  await button('Use my earlier draft instead').click();assert.equal(await goal.inputValue(),'An older unsent wish');
  await page.reload();await goal.waitFor();assert.equal(await goal.inputValue(),'An older unsent wish','the application asks for its place only once');
  assert.deepEqual(errors,[]);
});

test('one London receipt never advances a New York role with the same name',async t=>{
  const london={...jobs[0],id:FUND,url:'https://jobs.lever.co/example/'+uuid(10),location:'London'};
  const both=structuredClone([jobs[0],london]);
  const receipt={scope:'london',title:'Summer Analyst at Example Bank',status:'submitted',from:london.url+'?utm_source=test'};
  const {page,calls,heading}=await start(t,{home:view({suggestion:LOOK}),api:{'application-tracker':{applications:both,sharing:true}},
    extension:{'orbit-apply-queue':{ready:true,questions:[],jobs:[receipt]}}});
  await heading(LOOK.title).waitFor();
  await page.waitForFunction(()=>window.sent.some(m=>m.type==='orbit-apply-queue'));
  for(let i=0;i<3;i++)await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(750);
  const writes=calls.filter(call=>call.path.startsWith('application-tracker/'));
  assert.deepEqual(writes.map(c=>[c.path,c.body.stage]),[['application-tracker/'+FUND,'applied']]);
});

test('Home preserves edits, refreshes actions and keeps both Tracker links close',async t=>{
  const {page,db,heading,button,calls,shot}=await start(t,{home:view({suggestion:LOOK,others:[REPLY],rows:[REPLY]})});
  await heading(LOOK.title).waitFor();
  const field=page.locator('.advisor-say textarea');
  await field.fill('Only NYU alumni. Do not email.');
  db.home=view({suggestion:LOOK,brief:[{text:'A new update.'}]});
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:records-changed')));
  await page.getByText('A new update.').waitFor();
  assert.equal(await field.inputValue(),'Only NYU alumni. Do not email.');
  assert.ok(await field.evaluate(node=>node===document.activeElement));
  await button(LOOK.yes).click();
  assert.ok(!calls.some(c=>c.path==='next/start'));
  await field.fill('');
  await page.getByText('Send your changes first',{exact:false}).waitFor({state:'hidden'});
  await shot('edited-home');
  await page.locator('.tracker-links a[href="#network"]').click();
  await heading('Tracker').waitFor();
  db.home=view({suggestion:LOOK,rows:[REPLY]});
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  const answer=page.getByRole('button',{name:'Answer',exact:true});
  await answer.waitFor();
  db.home=view({suggestion:LOOK,rows:[]});
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:records-changed')));
  await answer.waitFor({state:'detached'});
  await page.getByRole('link',{name:'Home',exact:true}).click();
  await page.locator('.tracker-links a[href="#applications"]').click();
  await button('Open Summer Analyst at Example Bank').waitFor();
});

test('uncertain first visit carries Consulting into a preview without starting a search',async t=>{
  const {page,button,calls,heading,shot}=await start(t,{hash:'#onboarding',home:view({lost:true,goal:null,orbit:NOBODY}),
    api:{'next/say':{go:true,suggestion:LOOK,changed:['in New York']}}});
  await button(/not sure where to start/).waitFor();
  await shot('advisor-welcome');
  await page.setViewportSize({width:390,height:844});
  await shot('advisor-welcome-phone');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:1280,height:900});
  await button(/not sure where to start/).click();
  await heading('Which of these could be you?').waitFor();
  await page.locator('.paths label').filter({hasText:'Consulting'}).click();
  await page.locator('.advisor-say textarea').fill('Only alumni in New York');
  await button('Send').click();await heading(LOOK.title).waitFor();
  const said=calls.find(c=>c.path==='next/say').body;
  assert.deepEqual([said.id,said.scope],[PATHS[1].id,PATHS[1].action.scope]);
  assert.deepEqual(calls.filter(c=>c.path==='/api/analytics/event').map(c=>c.body),[
    {category:'student_web',eventName:'student_v1_welcome'},
    {category:'student_web',eventName:'student_v1_undecided'}
  ]);
  assert.ok(!calls.some(c=>c.path==='next/start'));
});

const STAGES=(at,details=[])=>['Draft','Sent','Reply','Call','Referral'].map((label,n)=>({key:label.toLowerCase(),label,detail:details[n] ?? '',state:n<at?'done':n===at?'now':'next'}));
const person=more=>({contact:{id:ANN,name:'Ann Lee',title:'Analyst',company:'Example Partners',email:'ann@example.test',linkedin_url:'https://www.linkedin.com/in/ann-lee',task_origins:[{id:TASK,name:'Banking coffee chats',createdAt:'2026-12-20'}]},
  events:[{id:'1',kind:'discovered',source:'orbit',recorded_at:'2026-12-20T10:00:00Z',detail:'Found on LinkedIn'},{id:'2',kind:'drafted',source:'orbit',occurred_at:'2026-12-20T11:00:00Z'},{id:'3',kind:'sent',source:'gmail',occurred_at:'2026-12-21T15:00:00Z',detail:'Seen in Gmail'}],notes:[],tasks:[],readOnly:false,progress:{sent:true,drafted:true,call:'none',referral:'none'},...more});

test('One person: Orbit stays beside the conversation and moves on by itself',async t=>{
  let now={stages:STAGES(1,['Dec 20','Dec 21']),headline:'No reply from Ann yet.',detail:'Sent on Dec 21.',next:'If it stays quiet, a follow-up is ready on Dec 28.',turn:'them',suggestion:null},who=person(),asked=[];
  const replied={id:'4',kind:'reply_received',source:'gmail',occurred_at:'2026-12-23T15:00:00Z',detail:'Seen in Gmail · Open to talk'};
  const {page,errors,calls,shot,button,heading,fits}=await start(t,{home:view({}),hash:'#contact/'+ANN,api:{['next/contact/'+ANN]:()=>now,['/api/tracker/contacts/'+ANN]:()=>who,
    'next/message':{name:'Ann Lee',email:'ann@example.test',subject:'',note:'Read it once before you send it.',text:'Hi Ann,\n\nThursday at 3pm works.\n\nSam',url:'https://mail.google.com/mail/u/0/#search/ann'},
    'next/answer':body=>{asked.push(body);now={...now,suggestion:null};return {};}}});
  await heading('No reply from Ann yet.').waitFor();
  assert.match(await page.locator('.around-sees').innerText(),/^Orbit follows this conversation in your Gmail\. Last look /);
  assert.equal(await page.locator('.around[data-watching]').count(),1);
  // Nothing to fill in, and nothing to press while there is nothing to do.
  assert.equal(await page.locator('.companion :is(input,textarea,select,button)').count(),0);assert.equal(await page.getByLabel('Private note',{exact:true}).isVisible(),false);
  assert.deepEqual(await page.locator('.around-history strong').allInnerTexts(),['You sent the email','Orbit wrote the draft','Orbit found Ann']);
  assert.deepEqual(await page.locator('.around-stages li').evaluateAll(list=>list.map(item=>item.dataset.state)),['done','now','next','next','next']);
  await shot('contact-sent');assert.equal(await fits(),true);

  // Ann answers in Gmail. The page notices without a reload.
  now={stages:STAGES(2,['Dec 20','Dec 21','Dec 23']),headline:'Ann is happy to talk and offers Thursday at 3pm.',detail:'It is your turn. They wrote on Dec 23.',next:'',turn:'you',suggestion:REPLY};
  who=person({events:[...person().events,replied],progress:{sent:true,drafted:true,reply:true,call:'none',referral:'none'}});
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await heading('Ann is happy to talk and offers Thursday at 3pm.').waitFor();await shot('contact-replied');
  assert.equal(await page.locator('.around-history li').first().innerText(),'Ann wrote back\nOpen to talk\nDec 23, 2026, Seen in Gmail');
  await button('Show me the answer').click();
  assert.match(await page.getByRole('textbox',{name:'Your message to Ann Lee'}).inputValue(),/Thursday at 3pm works/);
  await button('Copy and open in Gmail').click();await page.getByText('Orbit notices by itself.',{exact:false}).waitFor();
  assert.equal(await button('I sent it').isVisible(),false);assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/Thursday at 3pm/);await shot('contact-note');
  await button('Close').click();await button('Not now').click();await button('Show me the answer').waitFor({state:'detached'});assert.deepEqual(asked,[{id:REPLY.id,answer:'later'}]);

  // The student answered. One question is left, and one tap settles it.
  now={stages:STAGES(2),headline:'You answered Ann.',detail:'Jan 8 was proposed for a call. You wrote last, on Dec 24.',next:'Orbit tells you when Ann writes again.',turn:'them',suggestion:null,confirm:{day:'2099-01-08',time:'3pm'}};
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await button('Yes, we talk on Jan 8').click();
  assert.deepEqual(calls.find(call=>call.path.endsWith('/progress'))?.body,{field:'call',value:'scheduled',on:'2099-01-08'});
  await page.setViewportSize({width:390,height:844});assert.equal(await fits(),true);await shot('contact-phone');
  assert.deepEqual(errors,[]);
});

test('One person: the answer stands there, and one press on Send answers in Gmail',async t=>{
  const states=[],replied={id:'4',kind:'reply_received',source:'gmail',occurred_at:'2026-12-23T15:00:00Z',detail:'Seen in Gmail · Open to talk'};
  let now={stages:STAGES(2,['Dec 20','Dec 21','Dec 23']),headline:'Ann asks for your résumé and your year.',detail:'It is your turn.',next:'',turn:'you',suggestion:REPLY},posts=[],reply={status:{id:'r1',state:'approved',reason:''}};
  const text='Hi Ann,\n\nThank you for getting back to me. [Attach your resume.] I am in my [your year] year.\n\nBest,\nSam';
  const {page,errors,shot,button,heading,fits}=await start(t,{home:view({}),hash:'#contact/'+ANN,extension:{'orbit-installed-ping':{installed:true,extensionId:EXTENSION,releaseId:'0.11.21',gmailWatch:1,gmailReply:1},'orbit-gmail-reply':{started:true}},api:{
    ['next/contact/'+ANN]:()=>now,['/api/tracker/contacts/'+ANN]:()=>person({events:[...person().events,replied]}),
    'next/message':{name:'Ann Lee',email:'ann@example.test',last:'2026-12-23T15:00:00.000Z',resume:'Sam.pdf',subject:'',note:'',text,url:'https://mail.google.com/mail/u/0/#search/ann'},
    'next/reply':body=>{posts.push(body);return reply.status;},'next/reply/r1':()=>states.length>1?states.shift():states[0],'next/reply/r1/not-sent':()=>({id:'r1',state:'failed',reason:'NOT_THERE'}),
    'next/answer':body=>{now={stages:STAGES(2),headline:'You answered Ann.',detail:'',next:'',turn:'them',suggestion:null};return {};}}});
  await heading('Ann asks for your résumé and your year.').waitFor();
  const box=page.getByRole('textbox',{name:'Your message to Ann Lee'});await box.waitFor();
  // Blanks are never sent.
  assert.equal(await button('Send').isDisabled(),true);await shot('answer-blanks');
  await button('Attach Sam.pdf').click();assert.match(await box.inputValue(),/I have attached my resume\./);assert.equal(await button('Send').isDisabled(),true);
  await box.fill((await box.inputValue()).replace('[your year]','third'));assert.equal(await button('Send').isDisabled(),false);
  await box.evaluate(node=>{node.value+=' [x y]';node.dispatchEvent(new Event('input'));node.focus();node.setSelectionRange(node.value.length-2,node.value.length-2);node.click();});assert.equal(await box.evaluate(node=>node.value.slice(node.selectionStart,node.selectionEnd)),'[x y]');
  await page.keyboard.press('Backspace');await box.fill('Hi Ann,\n\nI have attached my resume. I am in my third year.\n\nBest,\nSam');
  // A look at the server in between takes nothing away that was typed.
  now={...now,detail:'It is your turn. They wrote on Dec 23.'};await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.getByText('They wrote on Dec 23.',{exact:false}).waitFor();
  assert.match(await box.inputValue(),/my third year/);await shot('answer-ready');assert.equal(await fits(),true);
  // It could not be sent: said plainly, and the text is still there.
  states.push({id:'r1',state:'failed',reason:'GMAIL_SIGN_IN_REQUIRED'});await button('Send').click();
  await page.getByText('Nothing was sent. Sign in to Gmail in Orbit’s window, then press Send again.').waitFor();
  assert.deepEqual(posts,[{contactId:ANN,text:(await box.inputValue()),last:'2026-12-23T15:00:00.000Z',resume:true}]);
  // Not certain: no second Send by itself.
  states.splice(0,1,{id:'r1',state:'sending',reason:''},{id:'r1',state:'uncertain',reason:'GMAIL_SEND_UNCONFIRMED'});await button('Send').click();await page.getByText('Orbit is answering in Gmail.',{exact:false}).waitFor();await shot('answer-sending');
  await button('Look again').waitFor();assert.equal(await button('Send').isVisible(),false);await shot('answer-unsure');
  states.splice(0,1,{id:'r1',state:'sent',reason:''});await button('Look again').click();await heading('You answered Ann.').waitFor();await box.waitFor({state:'detached'});
  assert.equal(posts.length,2);assert.equal(await page.evaluate(()=>window.sent.filter(message=>message.type==='orbit-gmail-reply').length),3);assert.deepEqual(errors,[]);
});

test('One person: an answer that is on its way is shown after a reload, without a second Send',async t=>{
  let state={id:'r1',state:'sending',reason:''},now={stages:STAGES(2),headline:'Ann is happy to talk.',detail:'',next:'',turn:'you',suggestion:REPLY,sending:state};
  const {page,errors,button,heading}=await start(t,{home:view({}),hash:'#contact/'+ANN,extension:{'orbit-installed-ping':{installed:true,extensionId:EXTENSION,releaseId:'0.11.21',gmailWatch:1,gmailReply:1}},api:{['next/contact/'+ANN]:()=>now,['/api/tracker/contacts/'+ANN]:()=>person(),'next/message':{name:'Ann Lee',text:'Hi',url:'https://mail.google.com/',last:null,resume:null},'next/reply/r1':()=>state}});
  await page.getByText('Orbit is answering Ann in Gmail.').waitFor();assert.equal(await button('Send').isVisible(),false);
  state={id:'r1',state:'sent',reason:''};now={...now,headline:'You answered Ann.',suggestion:null,sending:undefined};
  await heading('You answered Ann.').waitFor();await page.locator('.send-answer').waitFor({state:'detached'});assert.deepEqual(errors,[]);
});

test('One person: says so when Orbit cannot see the conversation, and keeps corrections out of the way',async t=>{
  const now={stages:STAGES(1),headline:'Your email to Ann went out.',detail:'Sent on Dec 21.',next:'',turn:'them',suggestion:null},call={id:'9',kind:'call_scheduled',source:'gmail',occurred_at:'2099-01-08T12:00:00Z',recorded_at:'2026-12-26T10:00:00Z',detail:'Agreed by email · 3pm'};
  const {page,errors,calls,shot,button,heading}=await start(t,{home:view({}),hash:'#contact/'+ANN,extension:{'orbit-gmail':{on:false,chosen:true}},api:{['next/contact/'+ANN]:()=>now,['/api/tracker/contacts/'+ANN]:()=>person({events:[...person().events,call],progress:{sent:true,call:'scheduled',referral:'none'}})}});
  await heading('Your email to Ann went out.').waitFor();
  assert.equal(await page.locator('.around[data-watching]').count(),0);assert.match(await page.locator('.around-sees').innerText(),/^Orbit cannot see this conversation\. /);
  assert.equal(await page.locator('.around-history strong').first().innerText(),'Call on Jan 8, 3pm');
  await button('Let Orbit follow it').click();await page.waitForFunction(()=>window.sent.some(message=>message.type==='orbit-gmail' && message.action==='on'));
  await page.getByText('Notes and corrections').click();
  await page.getByLabel('Call',{exact:true}).selectOption('none');
  await page.waitForTimeout(200);assert.deepEqual(calls.find(item=>item.path.endsWith('/progress'))?.body,{field:'call',value:'none',on:null});
  await shot('contact-corrections');assert.deepEqual(errors,[]);
});
