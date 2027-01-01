// The guided start from the last question to the first task in the person's own
// words. Isolated API fixture; nothing leaves this machine.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import nodeTest from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const { serve }=await import('./static-server.mjs');
const test=(name,run)=>nodeTest(name,{timeout:45000},run);
const shots=process.env.ORBIT_SCREENSHOT_DIR;
const id='c498deab-361a-4c7b-aba2-35003cc3de52',profileUrl='https://www.linkedin.com/in/ann-lee/';
const body='Hi Ann,\n\nI’m a junior at New York University studying Economics, and I saw that you went from NYU to Example Bank as an Investment Banking Analyst.\n\nLast summer I worked at Acme Capital Partners, which made me curious about how you chose your group. Would you have 15 minutes for a call next week?\n\nBest,\nSam';
const ready={state:'ready',taskId:id,email:{recipient:'ann.lee@example.com',subject:'NYU junior curious about your path to Example Bank',body,guessed:false,url:'https://mail.google.com/mail/u/0/#drafts'},
  touches:[{text:'New York University',from:'both',label:'You both went there'},{text:'Example Bank',from:'them',label:'Where they work'},{text:'Investment Banking Analyst',from:'them',label:'What they do'},
    {text:'Economics',from:'you',label:'Your major'},{text:'Acme Capital Partners',from:'you',label:'From your résumé'}]};

async function start(t,{advisor=false,answers=[{state:'working',stage:'lookup'},{state:'working',stage:'writing'},ready],linkedin,company='Example Bank',viewport={width:1280,height:900},guided=true,chrome=false,old=false,plain=false,more=[],route=null}={}){
  const server=await serve(),browser=await chromium.launch();
  t.after(async()=>{await browser.close();await server.close();});
  const context=await browser.newContext({viewport});
  context.setDefaultTimeout(6000);
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'member'})).toString('base64url')+'.test';
  // Installed, but this account is not connected in it.
  if(chrome)await context.addInitScript(old=>{
    window.sent=[];let on=false;
    window.chrome={runtime:{sendMessage(_id,message,reply){
      window.sent.push(message.type);if(message.type==='orbit-connect')on=true;
      const answer={'orbit-gmail-account':{accounts:['sam@work.test'],account:'sam@work.test'},'orbit-installed-ping':{gmailAccount:old?0:1,installed:true,extensionId:'a'.repeat(32),releaseId:'0.10.1',orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}},'orbit-apply-readiness':on?{checked:true,ready:true}:{error:'Connect this Chrome profile to Orbit before continuing.'},'orbit-connect':{connected:true},'orbit-outreach-window':{authorized:true}}[message.type];
      setTimeout(()=>reply(answer),0);
    }}};
  },old);
  await context.addInitScript(({token,guided,id})=>{
    sessionStorage.setItem('orbit.web.session.v1',token);
    if(sessionStorage.getItem('fixture'))return;
    sessionStorage.setItem('fixture','1');
    localStorage.setItem('orbit.web.first-run.member.unified-onboarding',JSON.stringify({choice:'outreach'}));
    localStorage.setItem('orbit.web.first-run.member.outreach.deferred','1');
    localStorage.setItem('orbit.web.feature-guide.v2.member.task','1');
    if(guided)localStorage.setItem('orbit.web.first-run.member.first-email',JSON.stringify({taskId:id}));
  },{token,guided,id});
  const errors=[],posts=[],bodies=[],db={details:{accountId:'member',version:1,profileSyncEnabled:false,profile:{firstName:'Sam',lastName:'Example',school:'New York University'}},resume:null,email:{state:'none'}};
  const task={id,kind:'web_people_search',status:'completed',stage:'results',goal:'Find one alum',firstResearch:{school:'New York University',industry:'Investment Banking'},
    people:[{name:'Ann Lee',title:'Investment Banking Analyst',company,profileUrl,evidence:[{field:'education',quote:'New York University',sourceUrl:profileUrl}],
      qualification:{status:'matched',criteria:[{field:'education',value:'New York University',status:'met',evidenceIndex:0}]}}]};
  if(plain){
    delete task.firstResearch;Object.assign(task.people[0],{qualification:{status:'unverified',criteria:[]},evidence:[]});
    for(const name of more)task.people.push({...task.people[0],name,profileUrl:'https://www.linkedin.com/in/'+name.toLowerCase().replace(' ','-')+'/'});
  }
  await context.route('**/*',handled=>{
    const req=handled.request(),url=new URL(req.url()),path=url.pathname,read=req.method()==='GET',reply=(json,status=200)=>handled.fulfill({json,status});
    if(url.origin!==server.base)return handled.abort();
    if(!path.startsWith('/api/'))return handled.continue();
    if(path==='/api/workspace/config')return reply({enabled:true,plannerEnabled:true,releaseId:'0.10.1',extensionId:'a'.repeat(32),applicationProfileEnabled:true,
      desktopOutreachEnabled:true,nextStepEnabled:advisor,desktopFirstResearch:true,goalEmailEnabled:true,ownProfileEnabled:true,firstEmailEnabled:true});
    if(path==='/api/auth/config')return reply({accountsEnabled:true,creditSystem:{unified:{person:10,opened:5,application:5,freeOnce:200}}});
    if(path==='/api/me')return reply({account:{email:'sam@example.test',plan:'free',credits:{remaining:200},onboardingCompleted:true}});
    if(path==='/api/workspace/next')return reply({you:{name:'Sam'},brief:[{text:'Review your draft in Gmail.'}],working:[],directions:[],others:[],rows:[],orbit:{bodies:[],counts:{found:0,reached:0,talking:0},people:0,roles:0}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'Sam Example',goal:'Investment Banking',preferences:'',savedGoals:[]},firstRunEligible:false,firstRunEligibleByProduct:{outreach:false,'auto-apply':true}});
    if(path==='/api/workspace/application-profile'){
      if(!read){const sent=req.postDataJSON();if(sent.expectedVersion!==db.details.version)return reply({error:'Changed'},409);db.details={...db.details,version:db.details.version+1,profile:sent.profile};}
      return reply(db.details);
    }
    if(path==='/api/extension-beta/offers')return reply({code:'fixture'});
    if(path==='/api/workspace/own-profile')return reply({id,state:'working'},201);
    if(path.startsWith('/api/workspace/own-profile/'))return reply(linkedin || {state:'ready',fields:{degree:'Bachelor of Science',major:'Economics',graduationYear:'2027',city:'New York City'}});
    if(path==='/api/profile/resume')return reply({resume:db.resume});
    if(path==='/api/workspace/outreach-defaults')return reply({outreach:{emailTemplate:null,attachResume:false},resume:null});
    if(path==='/api/workspace/plan')return reply({goal:'Find one alum',query:'q',qualificationCriteria:[{field:'education',value:'New York University'}],planSignature:'a'.repeat(64)});
    if(path==='/api/workspace/tasks' && !read){db.again=[...(db.again || []),req.postDataJSON()];return reply({task:{...task,id:NEXT_ID}},201);}
    if(path==='/api/workspace/tasks')return reply({tasks:[task]});
    if(path==='/api/workspace/tasks/'+NEXT_ID)return reply({task:{...task,id:NEXT_ID,people:[{...task.people[0],name:'Ben Cho'}]}});
    if(path.startsWith('/api/workspace/tasks/'+NEXT_ID))return reply(path.endsWith('/first-email')?{state:'none'}:{drafts:[]});
    if(path==='/api/workspace/tasks/'+id)return reply({task});
    if(path==='/api/workspace/tasks/'+id+'/outreach')return reply({drafts:[]});
    if(path==='/api/workspace/draft-route')return route?reply(route):reply({},404);
    if(path==='/api/workspace/tasks/'+id+'/first-email'){
      if(url.searchParams.get('all'))return reply({people:db.started || []});
      if(!read){bodies.push(req.postDataJSON());posts.push({...db.details.profile});if(answers[0].status)return reply(...[answers[0].body,answers.shift().status]);}
      else if(!posts.length)return reply(db.email);
      return reply(answers.length>1?answers.shift():answers[0]);
    }
    return reply({},404);
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.base+'/app/#task/'+id);
  const shot=async name=>{if(shots){await mkdir(shots,{recursive:true});await page.waitForTimeout(350);await page.screenshot({path:join(shots,name+'.png')});}};
  return {page,posts,bodies,errors,db,shot,button:name=>page.getByRole('button',{name})};
}
const NEXT_ID='99999999-9999-4999-8999-999999999999';
const fits=page=>page.evaluate(()=>{const d=document.querySelector('dialog[open]');return document.documentElement.scrollWidth<=innerWidth && (!d || d.scrollWidth<=d.clientWidth+1);});

test('the first person, the details, the draft and the first own task are one way through',async t=>{
  const {page,posts,errors,db,shot,button}=await start(t);
  await page.getByRole('heading',{name:'Write Ann an email?'}).waitFor();
  await page.getByText('A finished draft costs 10 credits.',{exact:false}).waitFor();
  await shot('1-ask');
  await button('Yes, write it').click();
  await page.getByRole('heading',{name:'What should Ann know about you?'}).waitFor();
  assert.equal(await button('Write the email').isDisabled(),true,'something about the person comes first');
  await shot('2-about');
  await button('Read my profile').click();
  await page.getByText('4 details filled in below.').waitFor();
  assert.equal(await page.getByLabel('Major').inputValue(),'Economics');
  assert.equal(await page.locator('[name=school]').inputValue(),'New York University');
  assert.equal(db.details.version,1,'nothing is saved before the person has seen it');
  await page.getByLabel('Graduation year').fill('2028');
  await shot('3-about-filled');
  assert.ok(await fits(page));
  await button('Write the email').click();
  await page.getByRole('heading',{name:'Writing to Ann'}).waitFor();
  await shot('4-writing');
  await page.getByRole('heading',{name:'Your email to Ann'}).waitFor();
  assert.deepEqual([posts.length,posts[0].major,posts[0].graduationYear,posts[0].city],[1,'Economics','2028','New York City']);
  assert.equal((await page.locator('.first-email-body').innerText()).trim(),body);
  assert.deepEqual(await page.locator('.first-email-body mark').allInnerTexts(),['New York University','Economics','Example Bank','Investment Banking Analyst','Acme Capital Partners']);
  await page.getByText('Nothing was sent.',{exact:false}).waitFor();
  await shot('5-ready');
  await button('Start your own first task').click();
  await page.waitForURL('**/#outreach');
  const panel=page.locator('.workspace-feature-panel');
  await panel.getByRole('heading',{name:'Now it’s your turn'}).waitFor();
  await shot('6-own-task');
  assert.equal(await panel.getByRole('button',{name:'Skip'}).isVisible(),false);
  await panel.getByRole('button',{name:'Use this example'}).click();
  assert.equal(await page.locator('.native-task-part textarea').inputValue(),'Reach out by email to one alum of New York University who works in Investment Banking.');
  await panel.getByRole('heading',{name:'Then click here'}).waitFor();
  await shot('7-review');
  assert.equal(await panel.getByRole('button',{name:/Next|Done/}).count(),0);
  // It is offered once.
  await page.keyboard.press('Escape');
  await page.reload();
  await page.locator('.native-task-part textarea').waitFor();
  await page.waitForTimeout(400);
  assert.equal(await panel.isVisible(),false);
  assert.deepEqual(errors,[]);
});

test('a missing sign-in, a missing address and a missing LinkedIn never end the way',async t=>{
  const gmail={state:'stopped',title:'Sign in to Gmail',text:'Your email is written. Sign in to Gmail in this Chrome, then continue.',retry:'Continue',link:{label:'Open Gmail',url:'https://mail.google.com/mail/u/0/'}};
  const one=await start(t,{answers:[gmail,ready],linkedin:{state:'stopped',error:'Sign in to LinkedIn in Chrome, then try again.'}});
  await one.button('Yes, write it').click();
  await one.button('Read my profile').click();
  await one.page.getByText('Sign in to LinkedIn in Chrome, then try again. You can also type your details below.').waitFor();
  await one.page.getByLabel('Major').fill('Economics');
  await one.button('Write the email').click();
  await one.page.getByRole('heading',{name:'Sign in to Gmail'}).waitFor();
  assert.equal(await one.page.getByRole('link',{name:'Open Gmail'}).getAttribute('target'),'_blank');
  await one.shot('8-sign-in');
  await one.button('Continue').click();
  await one.page.getByRole('heading',{name:'Your email to Ann'}).waitFor();
  assert.deepEqual(one.errors,[]);

  const two=await start(t,{answers:[{state:'stopped',title:'No work email for Ann Lee',text:'Orbit found no address it can trust, so it wrote nothing.'}],viewport:{width:390,height:844}});
  await two.button('Yes, write it').click();
  await two.button('Type it in instead').click();
  assert.ok(await fits(two.page));
  await two.shot('9-phone-about');
  await two.button('Write the email').click();
  await two.page.getByRole('heading',{name:'No work email for Ann Lee'}).waitFor();
  await two.button('Find someone else').click();
  await two.page.getByRole('heading',{name:'Write Ben an email?'}).waitFor();
  assert.ok(await fits(two.page));
  await two.shot('10-phone-next-person');
  assert.deepEqual(two.errors,[]);
});

test('a finished search offers the email in the open: one click looks up, writes and saves it',async t=>{
  const {page,db,posts,bodies,errors,button,shot}=await start(t,{guided:false});
  await page.getByRole('heading',{name:'Write to Ann?'}).waitFor();
  assert.equal(await page.locator('dialog[open]').count(),0);
  // Nothing to fill in, and the old form is out of sight.
  for(const label of ['Company','Recipient email','Subject','Message'])assert.ok(!await page.getByLabel(label,{exact:true}).first().isVisible().catch(()=>false),label);
  await page.getByText('10 credits once the draft is saved. Nothing is sent.').waitFor();
  await shot('card-ask');
  await button('Draft the email').click();
  await page.getByRole('heading',{name:'Writing to Ann…'}).waitFor();await shot('card-working');
  await page.getByRole('heading',{name:'Your draft to Ann is in Gmail'}).waitFor({timeout:12000});await shot('card-ready');
  assert.deepEqual([posts.length,bodies[0].profileUrl],[1,profileUrl]);
  assert.equal(await page.getByRole('link',{name:'Open in Gmail',exact:true}).getAttribute('href'),ready.email.url);
  // After a reload the same draft is there, and nothing is written again.
  db.email=ready;db.started=[profileUrl];
  await page.setViewportSize({width:390,height:844});await page.reload();
  await page.getByRole('heading',{name:'Your draft to Ann is in Gmail'}).waitFor();await shot('card-ready-phone');
  assert.ok(await fits(page));assert.equal(posts.length,1);
  assert.deepEqual(errors,[]);
});
test('an unverified person can be written to, and only a missing employer is asked for',async t=>{
  const none={status:409,body:{error:'Their profile names no employer.',code:'no_company'}};
  const {page,bodies,errors,button,shot}=await start(t,{guided:false,company:'',plain:true,answers:[none,ready]});
  await page.getByText('Unverified',{exact:true}).first().waitFor();
  await button('Draft the email').click();
  await page.getByLabel('Where Ann works').fill('Example Rep');await shot('card-employer');
  await button('Draft the email').click();
  await page.getByRole('heading',{name:'Your draft to Ann is in Gmail'}).waitFor();
  assert.deepEqual(bodies.map(body=>body.company),[undefined,'Example Rep']);
  assert.deepEqual(errors,[]);
});
test('several people each keep their own offer, and writing by hand stays possible',async t=>{
  const {page,bodies,button,shot}=await start(t,{guided:false,plain:true,more:['Ben Cho','Cleo Diaz'],answers:[ready]});
  await page.getByRole('button',{name:'Draft the email'}).nth(2).waitFor();
  assert.equal(await page.locator('.person-disclosure[open]').count(),0);await shot('card-list');
  await page.locator('.result-person').nth(1).getByRole('button',{name:'Draft the email'}).click();
  await page.getByRole('heading',{name:'Your draft to Ben is in Gmail'}).waitFor();await shot('card-list-ready');
  assert.match(bodies[0].profileUrl,/ben-cho/);assert.equal(await button('Draft the email').count(),2);
  await page.locator('.result-person').first().locator('summary').first().click();
  await button('Write it myself').first().click();
  assert.ok(await page.getByLabel('Subject').first().isVisible());
});
test('the first draft asks once which Gmail account it goes to',async t=>{
  const {page,posts,bodies,button,shot}=await start(t,{guided:false,chrome:true,route:{page:true},answers:[ready]});
  await button('Draft the email').click();
  await page.getByText('Your drafts will go to sam@work.test.').waitFor();await shot('card-gmail');
  assert.equal(posts.length,0,'nothing starts before the account is clear');
  await button('Use sam@work.test').click();
  await page.getByRole('heading',{name:'Your draft to Ann is in Gmail'}).waitFor();
  assert.equal(bodies[0].gmailAccount,'sam@work.test');
});
test('an older Orbit for Chrome asks for the account right there, once',async t=>{
  const {page,posts,bodies,button,shot}=await start(t,{guided:false,chrome:true,old:true,route:{page:true},answers:[ready]});
  await button('Draft the email').click();
  const field=page.getByLabel('Gmail account for your drafts');await field.waitFor();await shot('card-gmail-old');
  assert.equal(await field.inputValue(),'sam@example.test');assert.equal(posts.length,0);
  await button('Use this account').click();
  await page.getByRole('heading',{name:'Your draft to Ann is in Gmail'}).waitFor();
  assert.equal(bodies[0].gmailAccount,'sam@example.test');
});
test('in the guided start no employer means no promise',async t=>{
  const two=await start(t,{company:''});
  await two.page.getByRole('heading',{name:'Orbit found Ann'}).waitFor();
  assert.equal(await two.button('Yes, write it').count(),0);
});

test('somebody else is a new search with the same answers, not an empty page',async t=>{
  const {page,db,errors,posts,button}=await start(t);
  let go;const held=new Promise(resolve=>{go=resolve;});
  await page.route('**/api/workspace/plan',async route=>{await held;await route.fallback();});
  await button('No, find someone else').click();
  await button('One moment…').waitFor();
  assert.equal(await button('One moment…').isDisabled(),true,'it can be seen to work, and is not clicked twice');
  go();
  await page.waitForURL('**/#task/'+NEXT_ID);
  await page.getByRole('heading',{name:'Write Ben an email?'}).waitFor();
  assert.equal(db.again.length,1);
  assert.deepEqual(db.again[0].firstResearch,{school:'New York University',industry:'Investment Banking'});
  assert.match(db.again[0].requestId,/^[\da-f-]{36}$/);
  assert.equal(posts.length,0,'nobody is written to');
  assert.deepEqual(errors,[]);
});

test('the yes connects this Chrome by itself and goes on with the same email',async t=>{
  const no={status:409,body:{error:'This Chrome is not connected to Orbit at the moment.',code:'chrome'}};
  const {page,posts,errors,db,button}=await start(t,{guided:false,chrome:true,answers:[no,no,ready]});
  await button('Draft the email').click();
  await page.getByRole('heading',{name:'Your draft to Ann is in Gmail'}).waitFor({timeout:12000});
  assert.deepEqual([posts.length,await page.evaluate(()=>window.sent.filter(type=>type==='orbit-connect').length)],[3,1]);assert.deepEqual(errors,[]);
});
test('without the extension it says what is missing and leads there',async t=>{
  const no={status:409,body:{error:'This Chrome is not connected to Orbit at the moment.',code:'chrome'}};
  const {page,button}=await start(t,{guided:false,answers:[no]});
  await button('Draft the email').click();
  await page.getByRole('link',{name:'Set up Chrome'}).click();
  await page.waitForURL(url=>url.hash==='#settings/outreach/chrome');
});

test('a saved first draft can lead straight to the next recommendation',async t=>{
  const {page,button,posts,errors,shot}=await start(t,{advisor:true,answers:[ready]});
  await button('Yes, write it').click();
  await button('Read my profile').click();
  await page.getByText('4 details filled in below.').waitFor();
  await button('Write the email').click();
  await button('See my next step').waitFor();await shot('first-next');
  await button('See my next step').click();
  await page.getByText('Review your draft in Gmail.').waitFor();
  assert.equal(new URL(page.url()).hash,'#home');
  assert.equal(posts.length,1);assert.deepEqual(errors,[]);
});
