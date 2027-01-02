// UI fault injection only. These fixtures do not exercise external providers,
// the task executor or billing, and do not constitute end-to-end acceptance.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { statusDetail, statusText, needsRefresh, progressText } from '../app/task-status.js';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const base='/api/workspace/tasks';
const id='6f8ae44a-dc10-479e-a432-1ce58f68f85e';

test('application receipts and outreach preparation remain distinct from search completion',()=>{
  const job={company:'Company',url:'https://jobs.lever.co/example/'+id};
  const task={kind:'web_application',job,stage:'submitted',status:'completed'};
  assert.equal(statusText(task),'Receipt missing');
  assert.doesNotMatch(progressText(task),/people/);
  task.receipt={source:'Lever confirmation page',url:'https://jobs.lever.co/other/'+id};
  assert.equal(statusText(task),'Receipt missing');
  task.receipt.url=job.url;
  assert.equal(statusText(task),'Submitted');
  assert.equal(needsRefresh({...task,referralId:id,referralStatus:'failed'}),false);
  const search={status:'completed',kind:'web_people_search',people:[],outreachPreparation:{status:'preparing'}};
  assert.equal(statusText(search),'Preparing outreach');
  assert.equal(needsRefresh(search),true);
  search.outreachPreparation.status='failed';
  assert.equal(statusText(search),'Preparation stopped');
  assert.equal(needsRefresh(search),false);
  assert.equal(statusText({...search,approvedDraftCount:1,confirmedDraftCount:0}),'Gmail confirmation pending');
  assert.equal(statusText({...search,approvedDraftCount:1,confirmedDraftCount:1}),'Gmail draft saved');
});

async function workspace(t,handle,credits=()=>({remaining:8}),config={}){
  const server=await serve(),browser=await chromium.launch();
  const errors=[];
  t.after(async()=>{await browser.close();await server.close();assert.deepEqual(errors,[]);});
  const context=await browser.newContext({viewport:{width:360,height:820}});
  context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
  context.setDefaultTimeout(6000);
  await context.addInitScript(origin=>{
    if(location.origin!==origin)return;
    sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'detail'}))+'.test');
    for(const guide of ['task','history','outreach'])localStorage.setItem('orbit.web.feature-guide.v2.detail.'+guide,'1');
  },server.base);
  await context.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==server.base)return route.abort();
    const path=url.pathname;
    if(!path.startsWith('/api/'))return route.continue();
    const reply=(json,status=200)=>route.fulfill({json,status});
    if(path==='/api/workspace/config')return reply({enabled:true,...config});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/me')return reply({account:{email:'qa@example.test',credits:credits()}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'QA member',savedGoals:[]}});
    if(path==='/api/tracker/gmail-agent/capability')return reply({available:false});
    return handle({path,url,request,reply}) ?? reply({},404);
  });
  return async hash=>{
    const page=await context.newPage();
    await page.goto(server.base+'/app/#'+hash);
    return page;
  };
}

for(const empty of [true,false])test('first-search recovery with '+(empty?'no profiles':'unverified profiles')+' stays clear of the console and final actions',async t=>{
  const task={id,kind:'web_people_search',goal:'Meet alumni',status:'completed',
    firstResearch:{school:'New York University',industry:'Technology'},
    people:empty?[]:[{name:'Alex Example',profileUrl:'https://www.linkedin.com/in/alex-example'}]};
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
    if(path===base+'/'+id+'/outreach')return reply({drafts:[]});
  });
  const page=await open('task/'+id);
  await page.getByRole('heading',{name:'No matching alumni verified yet.'}).waitFor();
  const next=page.getByRole('link',{name:'Try another research task'});
  await next.waitFor();
  assert.equal(await next.getAttribute('href'),'#setup/outreach');
  assert.equal(await page.getByRole('link',{name:'Finish for now'}).getAttribute('href'),'#outreach');
  assert.equal(await page.getByRole('region',{name:'Search results'}).isVisible(),!empty);
  if(!empty)await page.getByRole('heading',{name:'Alex Example'}).waitFor();
  await page.getByRole('button',{name:'More options'}).click();
  await page.getByRole('menuitem',{name:'New task'}).waitFor();
  await page.getByRole('menuitem',{name:'Agent console'}).click();
  const consolePanel=page.getByRole('region',{name:'Agent console'});
  await consolePanel.waitFor();
  // The result has its own next step; a second "New task" would compete with it.
  assert.equal(await page.locator('.task-end-footer').isVisible(),false);
  for(const [width,height] of [[1280,840],[800,820],[390,844]]){
    await page.setViewportSize({width,height});
    await consolePanel.evaluate(el=>el.scrollIntoView({block:'end',behavior:'instant'}));
    const bottom=await next.evaluate(el=>el.getBoundingClientRect().bottom);
    assert.ok(bottom<=(await consolePanel.boundingBox()).y,`Recovery controls overlap the console at ${width}px`);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  assert.equal(await page.locator('.platform-guide').count(),0);
  assert.equal(await page.getByRole('button',{name:/How to use/}).getAttribute('aria-expanded'),'false');
});

test('a failed list does not block composition and a missing task ID survives tab restart with the same receipt',async t=>{
  let reads=0;
  const requests=[];
  const open=await workspace(t,({path,request,reply})=>{
    if(path!==base)return;
    if(request.method()==='GET'){reads++;return reply({},503);}
    requests.push(request.postDataJSON());
    return requests.length===1?reply({task:{}}):reply({error:'Not enough credits'},402);
  });
  let page=await open('outreach');
  await page.getByText(/Couldn’t refresh task history/).waitFor();
  assert.equal(reads,1);
  const goal='Review people in climate analytics';
  await page.locator('#outreach-goal').fill(goal);
  await page.getByRole('button',{name:'Review task',exact:true}).click();
  await page.getByLabel('Search terms',{exact:true}).fill('climate analyst');
  assert.equal(requests.length,0);
  await page.getByRole('button',{name:'Start research',exact:true}).click();
  await page.locator('.task-inline-error').getByRole('link',{name:'Check task history'}).waitFor();
  assert.equal(requests.length,1);
  await page.close();
  page=await open('outreach');
  assert.equal(await page.locator('#outreach-goal').inputValue(),goal);
  await page.getByRole('button',{name:'Review task',exact:true}).click();
  await page.getByText(/A previous request may already have started/).waitFor();
  assert.equal(await page.getByLabel('Search terms',{exact:true}).inputValue(),'climate analyst');
  assert.equal(requests.length,1);
  await page.getByRole('button',{name:'Start research',exact:true}).click();
  assert.equal(await page.getByRole('link',{name:'Review credits'}).getAttribute('href'),'#billing');
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0],requests[1]);
  assert.ok(requests[1].requestId);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
});

test('draft outage leaves task controls intact and a progress change keeps an open review editable',async t=>{
  let fault=true,draftReads=0;
  const person={name:'Example Member',profileUrl:'https://www.linkedin.com/in/test-only'};
  const task={id,kind:'web_people_search',goal:'Check task recovery',status:'running',people:[person]};
  const writes=[];
  const open=await workspace(t,({path,request,reply})=>{
    if(request.method()!=='GET')writes.push(path);
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
    if(path===base+'/'+id+'/outreach'){
      draftReads++;
      return fault?reply({},503):reply({drafts:[]});
    }
  });
  const page=await open('task/'+id);
  await page.getByRole('button',{name:'Retry saved outreach'}).waitFor();
  await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
  await page.getByRole('button',{name:'Stop',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Recipient email').count(),0);
  fault=false;
  await page.getByRole('button',{name:'Retry saved outreach'}).click();
  await page.getByText('Prepare outreach',{exact:true}).click();
  const message=page.getByLabel('Message',{exact:true});
  await message.fill('Keep this unsaved edit');
  task.status='paused_user';
  await page.getByRole('button',{name:'Refresh status'}).click();
  await page.getByRole('heading',{name:'Paused',exact:true}).waitFor();
  assert.equal(await message.inputValue(),'Keep this unsaved edit');
  assert.equal(await message.isVisible(),true);
  assert.equal(draftReads,2);
  assert.deepEqual(writes,[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
});

test('without a Gmail connection one message opens on Gmail’s own page, filled in, and the review is saved',async t=>{
  const profileUrl='https://www.linkedin.com/in/alex-example';
  const task={id,kind:'web_people_search',goal:'Meet alumni',status:'completed',outreach:{attachResume:true},
    people:[{name:'Alex Example',company:'Test Co',profileUrl}]};
  const saved=[];
  const open=await workspace(t,({path,request,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
    if(path===base+'/'+id+'/outreach'){
      if(request.method()!=='PUT')return reply({drafts:[]});
      saved.push(request.postDataJSON());return reply({draft:{requestId:'one',...saved.at(-1)}});
    }
  });
  const page=await open('task/'+id);
  await page.context().route('https://mail.google.com/**',route=>route.fulfill({contentType:'text/html',body:'Gmail'}));
  await page.getByText('Prepare outreach',{exact:true}).click();
  await page.getByText('Opens in Gmail with everything filled in. Gmail keeps it as a draft until you send it. Add your résumé there.').waitFor();
  assert.equal(await page.getByRole('button',{name:'Approve Gmail draft'}).isVisible(),false);
  assert.equal(await page.getByText(/once Gmail confirms a new draft/).count(),0);
  const gmail=page.getByRole('link',{name:'Open in Gmail ↗'});
  // Nothing opens while a field is missing.
  await gmail.click();
  assert.equal(page.context().pages().length,1);
  const write=async body=>{
    await page.getByLabel('Recipient email').fill('alex@example.test');
    await page.getByLabel('Subject',{exact:true}).fill('Hello & thanks');
    await page.getByLabel('Message',{exact:true}).fill(body);
    const [tab]=await Promise.all([page.context().waitForEvent('page'),gmail.click()]);
    await tab.waitForURL('https://mail.google.com/**');
    return Object.fromEntries(new URL(tab.url()).searchParams);
  };
  assert.deepEqual(await write('Hi Alex,\n\nCould we talk + 15 min?'),
    {view:'cm',fs:'1',tf:'1',to:'alex@example.test',su:'Hello & thanks',body:'Hi Alex,\n\nCould we talk + 15 min?'});
  await page.getByText('Opened in Gmail. Review saved.').waitFor();
  assert.deepEqual(saved,[{profileUrl,recipient:'alex@example.test',subject:'Hello & thanks',body:'Hi Alex,\n\nCould we talk + 15 min?'}]);
  // Gmail refuses very long addresses, so that message is copied instead.
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  const long='你好 '.repeat(900).trim();
  assert.equal('body' in await write(long),false);
  await page.getByText('This message is too long to fill in. It is copied, so paste it in Gmail.').waitFor();
  await page.bringToFront();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),long);
});

test('Resume keeps reconciling the open task behind LinkedIn and stops after the confirmed result',async t=>{
  const task={id,kind:'web_people_search',goal:'Find NYC alumni',status:'paused_browser',people:[]};
  let resume,releaseOldRead,reads=0;
  const pending=new Promise(resolve=>{resume=resolve;});
  const oldRead=new Promise(resolve=>{releaseOldRead=resolve;});
  const writes=[];
  const open=await workspace(t,async({path,request,reply})=>{
    if(request.method()!=='GET')writes.push(path);
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id){
      const snapshot={...task};
      if(++reads===2)await oldRead;
      return reply({task:snapshot});
    }
    if(path===base+'/'+id+'/outreach')return reply({drafts:[]});
    if(path===base+'/'+id+'/resume'){
      await pending;
      task.status='queued';
      return reply({task});
    }
    return reply({},404);
  });
  const page=await open('task/'+id);
  const heading=name=>page.getByRole('heading',{name,exact:true}).waitFor();
  await heading('Waiting for Chrome');
  await page.clock.install();
  // An already pending GET must not delay the first check after Resume.
  const previous=page.waitForRequest('**/tasks/'+id);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await previous;
  const post=page.waitForRequest('**/tasks/'+id+'/resume');
  await page.getByRole('button',{name:'Resume',exact:true}).click();
  await post;
  // Chrome hides the workspace as the authorized LinkedIn tab takes focus.
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  resume();
  await heading('Queued');
  task.status='running';
  await page.clock.runFor(1100);
  await heading('Searching');
  releaseOldRead();
  assert.equal(await page.locator('.run-live').isVisible(),false);
  task.status='completed';
  task.people=Array.from({length:10},(_,i)=>({name:'Person '+i,profileUrl:'https://www.linkedin.com/in/qa-'+i}));
  await page.clock.runFor(11000);
  await heading('Search finished');
  await page.getByRole('button',{name:'See all'}).waitFor();
  assert.equal(await page.locator('.run-figure').textContent(),'10');
  assert.equal(await page.locator('.person-disclosure').count(),10);
  const completedReads=reads;
  await page.evaluate(()=>{
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await page.clock.runFor(31000);
  assert.equal(reads,completedReads);
  assert.deepEqual(writes,[base+'/'+id+'/resume']);
});

test('a delayed read cannot keep the live indicator on indefinitely',async t=>{
  const task={id,kind:'web_people_search',goal:'Check delayed status',status:'running',people:[]};
  let release,delay=false;
  const blocked=new Promise(resolve=>{release=resolve;});
  const open=await workspace(t,async({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id){
      if(delay)await blocked;
      return reply({task});
    }
    return reply({},404);
  });
  const page=await open('task/'+id);
  const live=page.locator('.run-live');
  await live.waitFor();
  await page.clock.install();
  const stamp=page.locator('.task-context time');
  const before=await stamp.getAttribute('datetime');
  await page.getByRole('button',{name:'Refresh status'}).click();
  await page.waitForFunction(old=>document.querySelector('.task-context time').dateTime!==old,before);
  delay=true;
  const reading=page.waitForRequest('**/tasks/'+id);
  await page.clock.runFor(3000);
  await reading;
  await page.clock.runFor(12500);
  assert.equal(await live.isVisible(),false);
  release();
  await live.waitFor();
});

test('the task list is read every few seconds only while something is in progress',async t=>{
  const task={id,kind:'web_goal',goal:'Draft coffee chat emails',status:'paused_user',people:[]};
  let reads=0;
  const open=await workspace(t,({path,reply})=>{
    if(path===base){reads++;return reply({tasks:[task]});}
  });
  const page=await open('settings');
  const activity=page.getByRole('link',{name:/paused|running/});
  await activity.waitFor();
  await page.clock.install();
  // The refresh that was already waiting used the real clock. Ask for one now.
  const refresh=async()=>{const answer=page.waitForResponse(response=>new URL(response.url()).pathname===base);
    await page.evaluate(()=>window.dispatchEvent(new Event('orbit:task-progress')));await answer;await page.waitForTimeout(50);};
  await refresh();
  const paused=reads;
  await page.clock.runFor(20000);
  assert.equal(reads,paused);
  await page.clock.runFor(11000);
  await page.waitForTimeout(50);
  assert.equal(reads,paused+1);
  task.status='running';
  await refresh();
  const running=reads;
  await page.clock.runFor(5500);
  await page.waitForTimeout(50);
  assert.equal(reads,running+1);
});

test('the status check time follows successful reads, survives clock skew and never advances on an outage',async t=>{
  const task={id,kind:'web_people_search',goal:'Check freshness',status:'running',people:[],
    updatedAt:new Date(Date.now()-6*60*1000).toISOString()};
  let offline=false;
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return offline?reply({},503):reply({task});
  });
  const page=await open('task/'+id);
  const stamp=page.locator('.task-context time');
  await page.getByRole('heading',{name:'Searching'}).waitFor();
  await page.setViewportSize({width:320,height:740});
  assert.match(await page.locator('.task-context').textContent(),/Checked/);
  const before=await stamp.getAttribute('datetime');
  assert.ok(Date.parse(before)-Date.parse(task.updatedAt)>300000);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  offline=true;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.getByText(/Showing the last known status/).waitFor({timeout:2000});
  assert.equal(await stamp.getAttribute('datetime'),before);
  assert.equal(await page.locator('.run-live').isVisible(),false);
  offline=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.locator('.run-live').waitFor();
  assert.ok(Date.parse(await stamp.getAttribute('datetime'))>Date.parse(before));
});

test('a failed terminal render is retried and unavailable local storage cannot block completion',async t=>{
  const task={id,kind:'web_people_search',goal:'Recover this search',status:'running',people:[]};
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
  });
  const page=await open('task/'+id);
  await page.getByRole('heading',{name:'Searching'}).waitFor();
  await page.clock.install();
  await page.evaluate(()=>{
    const main=document.querySelector('.native-run-main');
    main.replaceChildren=function(){
      delete this.replaceChildren;
      throw new Error('Temporary render failure');
    };
  });
  task.status='completed';
  await page.getByRole('button',{name:'Refresh status'}).click();
  await page.getByText(/Orbit will retry automatically/).waitFor();
  await page.getByRole('heading',{name:'Searching'}).waitFor();
  await page.evaluate(()=>{
    const get=Storage.prototype.getItem;
    Storage.prototype.getItem=function(key){
      if(key.startsWith('orbit.web.last-task.'))throw new DOMException('Storage unavailable','SecurityError');
      return get.call(this,key);
    };
  });
  await page.clock.runFor(5500);
  await page.getByRole('heading',{name:'No profiles found'}).waitFor();
  assert.equal(await page.locator('.task-sync').textContent(),'');
  assert.equal(await page.locator('.run-live').isVisible(),false);
});

test('history filters loaded pages and retains a single row on overlapping cursors',async t=>{
  const history={id,kind:'web_people_search',goal:'Research internships',status:'paused_browser',people:[]};
  const older={id:'7e07a305-4233-43f2-89a4-6041a04c25a1',kind:'web_application',goal:'Apply to internship',stage:'submitted',status:'completed'};
  const calls=[];
  const open=await workspace(t,({path,url,reply})=>{
    if(path!==base)return;
    const before=url.searchParams.get('before');
    calls.push(before);
    return before?reply({tasks:[history,older],nextCursor:id}):reply({tasks:[history],nextCursor:id});
  });
  const page=await open('history');
  await page.getByRole('button',{name:'Older tasks'}).click();
  await page.getByText('Receipt missing',{exact:true}).waitFor();
  assert.equal(await page.locator('.task-row').count(),2);
  assert.equal(await page.getByRole('button',{name:'Older tasks'}).count(),0);
  await page.getByLabel('Filter tasks').selectOption('paused');
  assert.equal(await page.locator('.task-row').count(),1);
  await page.getByLabel('Search tasks').fill('nonexistent');
  await page.getByRole('button',{name:'Clear filters'}).click();
  assert.equal(await page.locator('.task-row').count(),2);
  assert.deepEqual(calls,[null,id]);
});

test('background changes refresh account credits once per snapshot, including after a list outage and navigation',async t=>{
  const search={id,kind:'web_people_search',goal:'Background research',status:'running'};
  const job={id:'7e07a305-4233-43f2-89a4-6041a04c25a1',kind:'web_application',goal:'Review application',
    status:'completed',stage:'submitted',job:{url:'https://jobs.lever.co/example/'+id}};
  const tasks=[search,job];
  let failed=false,remaining=8,reads=0;
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return failed?reply({},503):reply({tasks});
  },()=>{reads++;return {remaining};});
  const page=await open('history');
  const refresh=()=>page.evaluate(()=>window.dispatchEvent(new Event('orbit:task-progress')));
  const balance=()=>page.locator('[data-credits]').filter({hasText:remaining+' credits'}).waitFor({state:'attached'});
  await page.getByText('Receipt missing',{exact:true}).waitFor();
  tasks.reverse();
  search.updatedAt='2026-12-01T18:00:00Z';
  search.goal='Renamed research';
  await refresh();
  await page.getByText(search.goal,{exact:true}).waitFor();
  failed=true;
  await refresh();
  await page.getByText(/Couldn’t refresh task history/).waitFor();
  assert.equal(reads,1);
  failed=false;
  remaining=6;
  search.status='completed';
  search.outreachPreparation={status:'preparing'};
  job.receipt={source:'Lever confirmation page',url:job.job.url};
  await page.getByRole('button',{name:'Try again'}).click();
  await balance();
  assert.equal(reads,2);
  search.outreachPreparation.status='awaiting_approval';
  remaining=5;
  await page.evaluate(()=>{location.hash='outreach';});
  await balance();
  assert.equal(reads,3);
  search.confirmedDraftCount=1;
  remaining=4;
  await refresh();
  await balance();
  assert.equal(reads,4);
});

test('a second receipt while the balance is loading triggers a fresh account read',async t=>{
  const task={id,kind:'web_people_search',goal:'One review',status:'completed',approvedDraftCount:1,confirmedDraftCount:0};
  const open=await workspace(t,({path,reply})=>path===base?reply({tasks:[task]}):undefined);
  const page=await open('history');
  await page.getByText('Gmail confirmation pending',{exact:true}).waitFor();
  let release,reads=0;
  const hold=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/me',async route=>{
    const remaining=++reads===1?7:6;
    if(reads===1)await hold;
    await route.fulfill({json:{account:{credits:{remaining}}}});
  });
  const refresh=()=>page.evaluate(()=>window.dispatchEvent(new Event('orbit:task-progress')));
  const request=page.waitForRequest('**/api/me');
  task.confirmedDraftCount=1;
  await refresh();
  await request;
  try{
    await page.getByText('Gmail draft saved',{exact:true}).waitFor();
    task.approvedDraftCount=2;
    await refresh();
    await page.getByText('Gmail confirmation pending',{exact:true}).waitFor();
  }finally{release();}
  await page.locator('[data-credits]').filter({hasText:'6 credits'}).waitFor({state:'attached'});
  assert.equal(reads,2);
});

test('a multi-person search can expand and collapse without claiming alumni verification or Gmail delivery',async t=>{
  const people=Array.from({length:10},(_,index)=>({
    name:'Member '+index,profileUrl:'https://www.linkedin.com/in/test-only-'+index,
    company:'An employer with an unusually long name',title:'Software Engineer'
  }));
  const task={id,kind:'web_people_search',status:'completed',goal:'Review profiles',people};
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
    if(path===base+'/'+id+'/outreach')return reply({drafts:[]});
  });
  const page=await open('task/'+id);
  const panel=page.getByRole('region',{name:'Search results'});
  const all=panel.getByRole('button',{name:'See all'});
  await all.waitFor();
  assert.equal(await panel.locator('.person-disclosure').count(),10);
  assert.equal(await panel.getByText('Live',{exact:true}).isVisible(),false);
  assert.equal(await panel.getByText('Unverified',{exact:true}).count(),10);
  assert.equal(await page.getByText('Gmail draft saved',{exact:true}).count(),0);
  assert.equal(await page.getByText('School verified',{exact:true}).count(),0);
  for(const width of [320,1180]){
    await page.setViewportSize({width,height:800});
    await all.click();
    const links=panel.getByRole('link',{name:'View LinkedIn profile'});
    assert.equal(await links.count(),10);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await panel.getByRole('button',{name:'Collapse all'}).click();
    await all.waitFor();
    assert.equal(await links.count(),0);
    await panel.locator('.person-disclosure summary').first().click();
    assert.equal(await links.count(),1);
    await panel.locator('.person-disclosure summary').first().click();
  }
});

test('People search filters only loaded evidence and keeps the current query while results arrive',async t=>{
  const person=(name,slug,company)=>({name,profileUrl:'https://www.linkedin.com/in/'+slug,company,title:'Analyst'});
  const first=person('Zoë Sun','first','Delta Energy');
  first.qualification={status:'matched',criteria:[{field:'title',value:'Analyst',status:'met',evidenceIndex:0}]};
  first.evidence=[{field:'title',quote:'Analyst',sourceUrl:first.profileUrl}];
  const task={id,kind:'web_people_search',goal:'Find analysts',status:'running',people:[first]};
  let loads=0;const writes=[];
  const open=await workspace(t,({path,request,reply})=>{
    if(request.method()!=='GET')writes.push(path);
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
    if(path===base+'/'+id+'/outreach'){loads++;return reply({drafts:[]});}
  });
  const page=await open('task/'+id);
  const panel=page.getByRole('region',{name:'Search results'});
  const input=panel.getByRole('searchbox',{name:'Search people'});
  const rows=panel.getByRole('article');
  await panel.getByRole('heading',{name:first.name}).waitFor();
  assert.equal(await input.count(),0);
  task.people.push(person('Lynn Ray','second','Delta Energy'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await input.waitFor();
  await panel.getByRole('button',{name:'Matched',exact:true}).click();
  assert.equal(await rows.count(),1);
  await input.fill('Ray');
  await panel.getByText('No people match these filters.').waitFor();
  await panel.getByRole('button',{name:'Clear filters'}).click();
  await input.fill('zoe ENERGY');
  assert.equal(await rows.count(),1);
  await panel.getByRole('heading',{name:first.name}).waitFor();
  assert.equal(loads,2,'Searching and changing filters do not query saved outreach');
  task.people.push(person('Zoë Kim','third','Energy Partners'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await panel.getByText('2 of 3 people',{exact:true}).waitFor();
  assert.equal(await input.inputValue(),'zoe ENERGY');
  assert.ok(await input.evaluate(node=>node===document.activeElement));
  await panel.getByRole('button',{name:'See all'}).click();
  assert.equal(await panel.getByRole('link',{name:'View LinkedIn profile'}).count(),2);
  await panel.getByRole('button',{name:'Clear filters'}).click();
  assert.equal(await rows.count(),3);
  assert.equal(await panel.locator('details.person-disclosure[open]').count(),2);
  assert.equal(await panel.locator('.native-people-title>span').first().textContent(),'3');
  assert.deepEqual(writes,[]);
});

test('LinkedIn recovery uses the current code, not a guess or an old email issue',()=>{
  const task={kind:'web_goal',status:'paused_attention',goalContract:{emailDelivery:{mode:'draft',targetCount:25}},
    agentState:{emailOutcomes:[{reason:'EMAIL_LOOKUP_UNCONFIRMED'}]}};
  for(const [errorCode,match] of Object.entries({
    LINKEDIN_ATTENTION:/search results didn’t load after two tries/,
    LINKEDIN_PAGE_CHANGED:/Return to the page/,
    LINKEDIN_PAGE_NOT_READY:/Wait for it to finish loading/,
    LINKEDIN_VERIFICATION_REQUIRED:/sign in or complete verification/,
    LINKEDIN_DAILY_LIMIT:/100 LinkedIn profiles in 24 hours.*continues by itself/,
    LINKEDIN_PAGE_UNCONFIRMED:/reload it/
  })){
    const detail=statusDetail({...task,errorCode});
    assert.match(detail,match);
    if(errorCode!=='LINKEDIN_VERIFICATION_REQUIRED')assert.doesNotMatch(detail,/sign in|verification/i);
  }
  const waiting={...task,status:'paused_browser',agentState:{emailOutcomes:[{status:'uncertain',reason:'GMAIL_PAGE_UNSUPPORTED'}]}};
  assert.equal(statusDetail({...waiting,errorCode:'GOAL_BROWSER_AUTHORIZATION_REQUIRED'}),'Orbit needs its LinkedIn window in Chrome to continue.');
  assert.doesNotMatch(statusDetail({...waiting,errorCode:'BROWSER_DISCONNECTED'}),/Update Orbit/);
});

test('The daily LinkedIn limit reads as a rest, not as something to fix',async t=>{
  const task={id,kind:'web_goal',name:'Alumni outreach',goal:'Draft coffee chat emails',stage:'profile_read',people:[],status:'paused_attention',errorCode:'LINKEDIN_DAILY_LIMIT',
    goalContract:{desktopOutreach:true,emailDelivery:{mode:'draft',targetCount:60}},agentState:{plan:[],history:[],emailOutcomes:[]}};
  let resumed=0;
  const open=await workspace(t,({path,reply})=>{
    if(path===base+'/'+id+'/resume'){resumed++;Object.assign(task,{status:'queued',errorCode:null});return reply({task});}
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
  });
  const page=await open('task/'+id);
  await page.getByRole('heading',{name:'Paused until tomorrow'}).waitFor();
  await page.getByText('Orbit opened 100 LinkedIn profiles in 24 hours',{exact:false}).waitFor();
  assert.equal(await page.getByText('Action needed').count(),0);
  assert.equal(await page.getByRole('link',{name:'Review your browser connection'}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Stop'}).count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.LIMIT_SHOT){await page.setViewportSize({width:1304,height:828});await page.waitForTimeout(400);await page.screenshot({path:process.env.LIMIT_SHOT});}
  await page.getByRole('button',{name:'Continue anyway'}).click();
  await page.getByRole('button',{name:'Continue anyway'}).waitFor({state:'detached'});
  assert.equal(resumed,1);
});

test('A sending task that Gmail holds back says so and offers to resume later',()=>{
  const task={kind:'web_goal',status:'paused_attention',errorCode:'GOAL_UNCONFIRMED',goalContract:{emailDelivery:{mode:'send',targetCount:25}},
    agentState:{emailOutcomes:[{status:'uncertain',reason:'GMAIL_LIMIT_REACHED'}]}};
  assert.match(statusDetail(task),/^Gmail isn’t accepting more from your account right now.*Resume later to try again\.$/);
});

for(const [kind,contract] of Object.entries({
  'An email task':{desktopOutreach:true,emailDelivery:{mode:'draft',targetCount:2}},
  'An Action mode task':{desktopAction:true,executionMode:'action',permission:'send_authorized',revision:1,targetCount:2}
}))test(kind+' stopped in Chrome stays stopped, and one Resume opens Orbit’s window and goes on',async t=>{
  const extensionId='e'.repeat(32),releaseId='0.10.1',noWindow={status:'paused_browser',errorCode:'GOAL_BROWSER_AUTHORIZATION_REQUIRED'};
  const task={id,kind:'web_goal',name:'Alumni outreach',goal:'Draft coffee chat emails',stage:'relay',people:[],...noWindow,
    goalContract:contract,agentState:{plan:[],history:[],...(contract.emailDelivery?{emailOutcomes:[]}:{outcomes:[]})}};
  let windowOpen=false,opened=0,resumed=0;
  const open=await workspace(t,({path,reply,request})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
    if(path===base+'/'+id+'/resume'){
      resumed++;
      // The run asks for the window before it does anything else.
      Object.assign(task,windowOpen?{status:'running',errorCode:null}:noWindow);
      return reply({task:{...task,status:'queued',errorCode:null}});
    }
    if(path==='/api/extension-beta/state')return reply({status:'Connected',releaseId,agentReady:true,browserReady:windowOpen,goalBrowserReady:windowOpen,
      authorizedTabs:{linkedin:0,browser:windowOpen?1:0}});
    if(path==='/api/workspace/application-profile')return reply({accountId:'detail',version:1,profile:{},profileSyncEnabled:true});
  },undefined,{extensionId,storeExtensionId:extensionId,releaseId,outreachDraftsEnabled:true});
  const page=await open('');
  await page.exposeFunction('extensionBridge',message=>{
    if(message.type==='orbit-installed-ping')return {installed:true,extensionId,releaseId,orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,
      capabilities:{unifiedWorkspace:1,nativeProfileSync:1}};
    if(message.type==='orbit-outreach-window'){windowOpen=true;opened++;return {authorized:true};}
    return {checked:true,ready:true};
  });
  await page.evaluate(()=>{
    window.chrome??={};
    Object.defineProperty(chrome,'runtime',{configurable:true,value:{lastError:undefined,sendMessage(_id,message,done){window.extensionBridge(message).then(done);}}});
  });
  await page.evaluate(id=>{location.hash='task/'+id;},id);
  const heading=name=>page.getByRole('heading',{name,exact:true}).waitFor({timeout:12000});
  const refresh=()=>page.getByRole('button',{name:'Refresh status'}).click();
  // A new task opens the window by itself.
  await heading('Working');
  assert.deepEqual([opened,resumed],[1,1]);
  // Stop in Orbit's window: the task waits, and nothing comes back by itself.
  windowOpen=false;Object.assign(task,{status:'paused_user',errorCode:'USER_PAUSED'});
  await refresh();
  await heading('Paused');
  await page.getByText('Resume when you’re ready to continue.').waitFor();
  await page.waitForTimeout(1500);
  assert.deepEqual([opened,resumed],[1,1]);
  // One click is enough to go on.
  await page.getByRole('button',{name:'Resume',exact:true}).click();
  await heading('Working');
  assert.deepEqual([opened,resumed],[2,3]);
  // Lost again without a click: it is offered, not forced open over and over.
  windowOpen=false;Object.assign(task,noWindow);
  await refresh();
  await heading('Waiting for Chrome');
  await page.waitForTimeout(1500);
  assert.deepEqual([opened,resumed],[2,3]);
  await page.getByRole('button',{name:'Connect Chrome and continue'}).click();
  await heading('Working');
  assert.deepEqual([opened,resumed],[3,4]);
});

test('A running task that loses Chrome for a moment is left to go on by itself, without a second connection',async t=>{
  const extensionId='e'.repeat(32),releaseId='0.10.1';
  const task={id,kind:'web_goal',name:'Alumni outreach',goal:'Draft coffee chat emails',stage:'relay',people:[],status:'running',errorCode:null,
    goalContract:{desktopOutreach:true,emailDelivery:{mode:'draft',targetCount:2}},agentState:{plan:[],history:[],emailOutcomes:[]}};
  let offers=0;
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
    if(path==='/api/extension-beta/offers'){offers++;return reply({code:'c'.repeat(43)});}
    if(path==='/api/extension-beta/state')return reply({status:'Reconnecting',releaseId,agentReady:false,browserReady:false,goalBrowserReady:false,authorizedTabs:{linkedin:0,browser:0}});
    if(path==='/api/workspace/application-profile')return reply({accountId:'detail',version:1,profile:{},profileSyncEnabled:true});
  },undefined,{extensionId,storeExtensionId:extensionId,releaseId,outreachDraftsEnabled:true});
  const page=await open('');
  await page.exposeFunction('extensionBridge',message=>message.type==='orbit-installed-ping'?{installed:true,extensionId,releaseId,orbitApplyPanel:true,outreachTabVersion:1,outreachWindow:1,
    capabilities:{unifiedWorkspace:1,nativeProfileSync:1}}:{error:'Connect this Chrome profile to Orbit first.'});
  await page.evaluate(()=>{
    window.chrome??={};
    Object.defineProperty(chrome,'runtime',{configurable:true,value:{lastError:undefined,sendMessage(_id,message,done){window.extensionBridge(message).then(done);}}});
  });
  await page.evaluate(id=>{location.hash='task/'+id;},id);
  const heading=name=>page.getByRole('heading',{name,exact:true}).waitFor({timeout:12000});
  await heading('Working');
  Object.assign(task,{status:'paused_browser',errorCode:'BROWSER_DISCONNECTED'});
  await page.getByRole('button',{name:'Refresh status'}).click();
  await page.getByRole('button',{name:'Connect Chrome and continue'}).waitFor();
  await page.waitForTimeout(2500);
  Object.assign(task,{status:'running',errorCode:null});
  await page.getByRole('button',{name:'Refresh status'}).click();
  await heading('Working');
  assert.equal(offers,0);
});

test('Paused outreach shows Gmail progress and remaining costs without exposing agent instructions',async t=>{
  const raw='orbit_cold_email';
  const task={id,kind:'web_goal',name:'Alumni outreach',goal:'Draft coffee chat emails',status:'paused_attention',
    stage:'relay',errorCode:'LINKEDIN_ATTENTION',people:[],goalContract:{emailDelivery:{mode:'draft',targetCount:25}},
    agentState:{summary:raw,plan:[{title:raw,status:'planned'}],history:['observed','planned','observed','planned']
      .map(status=>({status,summary:raw})),emailOutcomes:[]}};
  const writes=[];
  let remaining=81;
  const open=await workspace(t,({path,reply,request})=>{
    if(request.method()!=='GET')writes.push(path);
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task,latestResult:raw,events:[{message:raw}]});
  },()=>({remaining}));
  const page=await open('task/'+id);
  const progress=page.getByRole('region',{name:'Task progress'});
  const bar=progress.getByRole('progressbar',{name:'Gmail drafts confirmed'});
  await progress.getByText(/search results didn’t load after two tries/).waitFor();
  assert.equal(await bar.getAttribute('max'),'25');
  assert.equal(await bar.getAttribute('value'),'0');
  await progress.getByText('0 people found').waitFor();
  const budget=progress.locator('.goal-budget');
  assert.match(await budget.textContent(),/125 credits, or 200.*81 credits available.*16 with saved addresses or 10 with new addresses/);
  assert.ok(await progress.getByRole('button',{name:'Resume'}).isEnabled());
  const mobile=page.viewportSize();
  for(const [width,height] of [[1287,806],[1280,768]]){
    await page.setViewportSize({width,height});
    const rect=await progress.getByRole('button',{name:'Resume'}).boundingBox();
    assert.ok(rect.y>0 && rect.y+rect.height<=height-8,'Resume is visible without scrolling at '+height+'px, bottom '+(rect.y+rect.height));
  }
  await page.setViewportSize(mobile);
  assert.equal(await progress.getByRole('link',{name:'Review your browser connection'}).getAttribute('href'),'#settings/'+id+'/chrome');
  await page.getByRole('button',{name:'More options'}).click();
  await page.getByRole('menuitem',{name:'Agent console'}).click();
  const consolePanel=page.getByRole('region',{name:'Agent console'});
  await consolePanel.getByText('0 / 25 drafts confirmed').waitFor();
  assert.doesNotMatch(await page.locator('.outreach-task').textContent(),/Current plan|Recent activity|orbit_cold_email|observed|planned|LINKEDIN_ATTENTION/);
  const saved={status:'draft_saved',messageId:'1',threadId:'2',draftId:'3'};
  task.agentState.emailOutcomes.push(saved,{...saved},{...saved,draftId:'4',threadId:''},{status:'sent',messageId:'5',threadId:'6'});
  task.agentState.history.push({status:'blocked',summary:raw},{status:'blocked',summary:raw});
  await page.getByRole('button',{name:'Refresh status'}).click();
  await consolePanel.getByText('Step blocked (×2)').waitFor();
  assert.equal(await bar.getAttribute('value'),'1');
  assert.match(await budget.textContent(),/24 confirmed drafts cost at least 120 credits, or 192/);
  remaining=200;
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:balance-changed')));
  await progress.locator('.goal-cost-warning').waitFor({state:'hidden'});
  assert.doesNotMatch(await budget.textContent(),/81 credits/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(writes,[]);
});

test('An outreach task that ran out of credits offers credits first and keeps each status short',async t=>{
  const person=n=>({name:'Person '+n,title:'Analyst',company:'Fixture Bank',profileUrl:'https://www.linkedin.com/in/person-'+n,goalEmailCandidate:true});
  const outcome=(n,extra)=>({name:'Person '+n,company:'Fixture Bank',profileUrl:person(n).profileUrl,...extra});
  const task={id,kind:'web_goal',name:'Alumni outreach',goal:'Draft coffee chat emails',status:'paused_attention',stage:'profile_read',errorCode:'GOAL_UNCONFIRMED',
    people:[person(1),person(2)],goalContract:{desktopOutreach:true,emailDelivery:{mode:'draft',targetCount:10}},
    agentState:{plan:[],history:[],emailOutcomes:[outcome(1,{status:'draft_saved',messageId:'1',threadId:'2',draftId:'3'}),
      outcome(2,{status:'uncertain',reason:'CREDITS_REQUIRED'})]}};
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
  },()=>({remaining:0}));
  const page=await open('task/'+id);
  const progress=page.getByRole('region',{name:'Task progress'});
  await progress.getByRole('heading',{name:'Out of credits'}).waitFor();
  const credits=progress.getByRole('link',{name:'Review credits'}),resume=progress.getByRole('button',{name:'Resume'});
  assert.equal(await credits.getAttribute('href'),'#billing');
  assert.match(await credits.getAttribute('class'),/primary/);
  assert.doesNotMatch(await resume.getAttribute('class') || '',/primary/);
  assert.equal(await progress.getByRole('link',{name:'Review your browser connection'}).count(),0);
  // The chip names the problem; the sentence below it says what to do.
  const row=page.locator('.person-row[data-tone="attention"]');
  await row.getByText(/^You’re out of Orbit credits, so this email isn’t finished/).waitFor();
  assert.equal(await row.locator('.person-status').textContent(),'Out of credits');
});

test('An address its mail server has not confirmed yet reads as work in progress until the task ends',async t=>{
  const person={name:'Person 1',title:'Analyst',company:'Fixture Bank',profileUrl:'https://www.linkedin.com/in/person-1',goalEmailCandidate:true};
  const task={id,kind:'web_goal',name:'Alumni outreach',goal:'Draft coffee chat emails',status:'running',stage:'profile_read',
    people:[person],goalContract:{desktopOutreach:true,emailDelivery:{mode:'draft',targetCount:2}},
    agentState:{plan:[],history:[],emailOutcomes:[{name:'Person 1',company:'Fixture Bank',profileUrl:person.profileUrl,
      status:'not_found',reason:'address_undecided',asked:1,askAgainAt:Date.now()+60_000}]}};
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
  });
  for(const [status,tone,text] of [['running','progress','Checking again soon'],['stopped','attention','Email not found']]){
    task.status=status;
    const page=await open('task/'+id);
    const row=page.locator('.person-row[data-tone="'+tone+'"]');
    await row.getByText('The company’s mail server hasn’t confirmed this address yet.',{exact:true}).waitFor();
    assert.equal(await row.locator('.person-status').textContent(),text);
  }
});

test('A sending task that lost its Gmail connection offers to reconnect and says what comes next',async t=>{
  const person={name:'Person 1',title:'Analyst',company:'Fixture Bank',profileUrl:'https://www.linkedin.com/in/person-1',goalEmailCandidate:true};
  const task={id,kind:'web_goal',name:'Alumni outreach',goal:'Send coffee chat emails',status:'paused_attention',stage:'profile_read',errorCode:'GOAL_UNCONFIRMED',
    people:[person],goalContract:{desktopOutreach:true,emailDelivery:{mode:'send',targetCount:10}},
    agentState:{plan:[],history:[],emailOutcomes:[{name:'Person 1',company:'Fixture Bank',profileUrl:person.profileUrl,status:'uncertain',reason:'GMAIL_RECONNECT_REQUIRED'}]}};
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
  });
  const page=await open('task/'+id);
  const progress=page.getByRole('region',{name:'Task progress'});
  await progress.getByRole('heading',{name:'Reconnect Gmail'}).waitFor();
  const reconnect=progress.getByRole('link',{name:'Reconnect Gmail'});
  assert.equal(await reconnect.getAttribute('href'),'#settings/gmail');
  assert.match(await reconnect.getAttribute('class'),/primary/);
  assert.doesNotMatch(await progress.getByRole('button',{name:'Resume'}).getAttribute('class') || '',/primary/);
  assert.equal(await progress.getByRole('link',{name:'Review your browser connection'}).count(),0);
  await progress.getByText('Reconnect Gmail, then start a new task for the rest.').waitFor();
  await page.locator('.person-row').getByText('Gmail is no longer connected, so this email isn’t finished.').waitFor();
});

test('Action results keep the search caret and selected receipt filter when the task refreshes',async t=>{
  const people=['Alex','Lee','Taylor'].map(name=>({name,company:'Delta',profileUrl:'https://www.linkedin.com/in/'+name.toLowerCase()}));
  const receipts=[{profileUrl:people[0].profileUrl,status:'draft_saved',emailStatus:'guessed',messageId:'msg',threadId:'thread',draftId:'draft'},
    {profileUrl:people[1].profileUrl,status:'draft_saved',messageId:'incomplete',draftId:'draft2'},
    {profileUrl:people[2].profileUrl,status:'uncertain'}];
  const task={id,kind:'web_goal',goal:'Prepare outreach',status:'running',people,
    goalContract:{emailDelivery:{mode:'draft',targetCount:3}},agentState:{emailOutcomes:receipts}};
  const activity=[];
  const open=await workspace(t,({path,request,reply})=>{
    if(path===base+'/'+id+'/outreach' || request.method()!=='GET')activity.push(path);
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
  });
  const page=await open('task/'+id);
  const panel=page.getByRole('region',{name:'Email receipts'});
  const input=panel.getByRole('searchbox',{name:'Search people'});
  const drafts=panel.getByRole('button',{name:'Gmail drafts',exact:true});
  await drafts.click();
  assert.equal(await panel.getByRole('article').count(),1,'Incomplete receipts stay out of confirmed drafts');
  await panel.getByText('1 / 3 Gmail drafts confirmed',{exact:true}).waitFor();
  await panel.getByText('Email address not verified. Check it before you send.',{exact:true}).waitFor();
  await input.fill('Delta');
  await input.evaluate(node=>node.setSelectionRange(1,3));
  receipts[1].threadId='thread2';
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await panel.getByText('2 / 3 Gmail drafts confirmed',{exact:true}).waitFor();
  assert.equal(await input.inputValue(),'Delta');
  assert.deepEqual(await input.evaluate(node=>[node===document.activeElement,node.selectionStart,node.selectionEnd]),[true,1,3]);
  assert.equal(await drafts.getAttribute('aria-pressed'),'true');
  assert.equal(await panel.getByRole('article').count(),2);
  await panel.getByRole('button',{name:'Needs attention'}).click();
  assert.equal(await panel.getByRole('article').count(),1);
  await panel.getByRole('heading',{name:'Taylor'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(activity,[]);
});

test('Gmail reconnection needs an explicit fresh confirmation for the same paused draft task',async t=>{
  const email='sender@example.test',profileUrl='https://www.linkedin.com/in/example';
  const task={id,kind:'web_goal',goal:'Prepare outreach',status:'paused_attention',errorCode:'GOAL_UNCONFIRMED',
    people:[{name:'Casey Example',profileUrl}],goalContract:{emailDelivery:{mode:'draft',targetCount:1}},
    agentState:{emailOutcomes:[{profileUrl,status:'uncertain',reason:'EMAIL_OPERATION_UNCONFIRMED'}]},
    draftConnection:{status:'reconnect',email}};
  const writes=[];
  const open=await workspace(t,({path,request,reply})=>{
    if(request.method()!=='GET')writes.push({path,body:request.postDataJSON()});
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
    if(path===base+'/'+id+'/resume'){
      if(writes.length===1){
        task.draftConnection={status:'locked',email};
        return reply({error:'Gmail authorization changed.'},409);
      }
      delete task.draftConnection;
      task.status='queued';task.errorCode=null;
      return reply({task});
    }
  });
  const page=await open('task/'+id);
  const resume=page.getByRole('button',{name:/^Resume/});
  const confirm=page.getByRole('button',{name:'Resume drafts with '+email,exact:true});
  const stop=page.getByRole('button',{name:'Stop',exact:true});
  const refresh=()=>page.getByRole('button',{name:'Refresh status'}).click();
  const link=page.getByRole('link',{name:'Reconnect Gmail',exact:true});
  await link.waitFor();
  assert.equal(await link.getAttribute('href'),'#settings/'+id+'/gmail');
  assert.match(await page.locator('.task-stage').innerText(),/sender@example\.test/);
  assert.doesNotMatch(await page.locator('main').innerText(),/Check Gmail/);
  assert.equal(await resume.count(),0);
  await stop.waitFor();
  task.draftConnection={status:'confirm',email,revision:'first'};
  await refresh();
  await confirm.waitFor();
  assert.deepEqual(writes,[]);
  await confirm.click();
  await page.getByRole('heading',{name:'Check Gmail',exact:true}).waitFor();
  assert.equal(await resume.count(),0);
  assert.equal(await link.count(),0);
  await stop.waitFor();
  task.draftConnection={status:'confirm',email,revision:'second'};
  await refresh();
  await confirm.click();
  await page.getByRole('heading',{name:'Queued',exact:true}).waitFor();
  assert.deepEqual(writes,['first','second'].map(confirmDraftConnection=>({path:base+'/'+id+'/resume',body:{confirmDraftConnection}})));
});

test('a Chrome grant conflict during Gmail confirmation keeps the task-specific recovery link',async t=>{
  const email='sender@example.test';
  const task={id,kind:'web_goal',goal:'Prepare outreach',status:'paused_attention',people:[],
    goalContract:{emailDelivery:{mode:'draft',targetCount:1}},draftConnection:{status:'confirm',email,revision:'first'}};
  const writes=[];
  const open=await workspace(t,({path,request,reply})=>{
    if(request.method()!=='GET')writes.push({path,body:request.postDataJSON()});
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
    if(path===base+'/'+id+'/resume')return reply({error:'Reconnect your authorized browser.'},409);
  });
  const page=await open('task/'+id);
  const recovery=page.getByRole('link',{name:'Review your browser connection'});
  await page.getByRole('button',{name:'Resume drafts with '+email}).click();
  await recovery.waitFor();
  assert.equal(await recovery.getAttribute('href'),'#settings/'+id+'/chrome');
  task.name='Refreshed draft task';
  await page.getByRole('button',{name:'Refresh status'}).click();
  await page.getByText(task.name,{exact:true}).waitFor();
  assert.match(await page.locator('.task-control-error').innerText(),/Reconnect your authorized browser/);
  assert.equal(await recovery.count(),1);
  task.draftConnection={status:'reconnect',email};
  await page.getByRole('button',{name:'Refresh status'}).click();
  await page.getByRole('link',{name:'Reconnect Gmail'}).waitFor();
  assert.equal(await recovery.count(),0);
  assert.deepEqual(writes,[{path:base+'/'+id+'/resume',body:{confirmDraftConnection:'first'}}]);
});

test('pre-dispatch errors identify the failed step without asking users to check Gmail',async t=>{
  const profileUrl='https://www.linkedin.com/in/example';
  const task={id,kind:'web_goal',goal:'Prepare outreach',status:'paused_attention',errorCode:'GOAL_UNCONFIRMED',
    people:[{name:'Casey Example',profileUrl}],goalContract:{emailDelivery:{mode:'draft',targetCount:1}},
    agentState:{emailOutcomes:[]}};
  const open=await workspace(t,({path,reply})=>{
    if(path===base)return reply({tasks:[task]});
    if(path===base+'/'+id)return reply({task});
  });
  const page=await open('task/'+id);
  for(const [reason,pattern] of [['EMAIL_LOOKUP_UNCONFIRMED',/email address/],
    ['DRAFT_WRITING_UNCONFIRMED',/email text/],['DRAFT_RECORD_UNCONFIRMED',/saved in Orbit/]]){
    task.agentState.emailOutcomes=[{profileUrl,status:'uncertain',reason}];
    await page.getByRole('button',{name:'Refresh status'}).click();
    await page.locator('.task-stage').filter({hasText:pattern}).waitFor();
    await page.getByRole('article').filter({hasText:pattern}).waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(),/Check Gmail/);
  }
});
