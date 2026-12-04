import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { installWebWorkspace } from '../scripts/web-first-build.mjs';

const preview=process.env.ORBIT_ACTION_UI_PREVIEW||'/tmp/orbit-action-workspace-preview';
await installWebWorkspace(preview);
process.env.SITE_TEST_ROOT=preview;
const {serve}=await import('./static-server.mjs');
const taskId='11000000-0000-4000-8000-000000000001';
const documentId='22000000-0000-4000-8000-000000000001';
const document={id:documentId,name:'Agency pitch deck.pdf',mimeType:'application/pdf',sizeBytes:84254,createdAt:'2026-12-04T12:00:00Z',textStatus:'ready'};
const activity=Array.from({length:30},(_,i)=>({date:`2026-11-${String(i+1).padStart(2,'0')}`,researched:i%4===0?0:3+i%6,contacted:i%4===0?0:1+i%4,replied:i%6===0?2:i%3===0?1:0,sentMessages:3,replyMessages:0,completedGoals:0,invitationsSent:0}));
const analytics={range:'30d',timezone:'America/New_York',from:'2026-11-04T00:00:00Z',to:'2026-12-04T00:00:00Z',generatedAt:'2026-12-04T14:00:00Z',
 totals:{contacts:126,researched:94,drafts:12,contacted:38,replied:9,emailContacted:30,emailReplied:9,sentMessages:43,replyMessages:11,replyRate:.25,replyRateContacts:32,replyRateReplies:8,invitationsSent:8,completedGoals:4,unconfirmedSends:1},activity,
 channels:[{id:'email',label:'Email',contacted:30,replied:9,sentMessages:35,invitationsSent:0},{id:'linkedin',label:'LinkedIn',contacted:8,replied:0,sentMessages:8,invitationsSent:8}],
 coverage:{gmailStatus:'connected',gmailSyncedAt:'2026-12-04T14:00:00Z',desktopSyncedAt:'2026-12-04T13:58:00Z',replyTracking:'partial',drafts:'recorded',activityBucket:'day',actionHistory:'web',notes:['Replies are observed through connected accounts. LinkedIn reply tracking is not available.','Email drafts are current saved drafts recorded by Orbit; this is not a live Gmail folder count.']},definitions:{}};

async function fixture(page,base){
 const requests=[],documents=[];
 await page.addInitScript(()=>{sessionStorage.setItem('orbit.web.session.v1','x.'+btoa(JSON.stringify({sub:'fixture-owner'}))+'.x');});
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin!==base)return route.abort();
  if(!url.pathname.startsWith('/api/'))return route.continue();
  const body=request.method()==='POST'?request.postDataJSON():null;requests.push({path:url.pathname,query:url.search,method:request.method(),body});
  const fixtures={
   '/api/workspace/config':{enabled:true,goalAgentEnabled:true,plannerEnabled:true,outreachPreparationEnabled:true,browserSessionEnabled:false,capabilities:{job_search:{status:'Integrated'}}},
   '/api/auth/config':{accountsEnabled:true},'/api/me':{account:{email:'founder@example.test',onboardingCompleted:true}},
   '/api/workspace/profile':{profile:{name:'Jordan Chen',goal:'Find the right people for my agency',preferences:'',savedGoals:[]}},
   '/api/workspace/tasks':{tasks:[]},'/api/workspace/outreach-preparation/pending':{id:null},
   '/api/tracker/contacts':{contacts:[{id:'contact-1',name:'Morgan Rivera',title:'Managing Partner',company:'Northline Ventures',email:'morgan@example.test',progress:{sent:true,reply:true},task_origins:[{id:'task-1',name:'VC introductions',createdAt:'2026-11-30T12:00:00Z'}]}],nextCursor:null},
   '/api/tracker/analytics':{...analytics,range:url.searchParams.get('range')||'30d'},
   ['/api/workspace/tasks/'+taskId]:{task:{id:taskId,kind:'web_goal',goal:'Find ten potential clients and leave thoughtful comments on their LinkedIn posts.',status:'running',goalContract:{goal:'Find ten potential clients and leave thoughtful comments on their LinkedIn posts.',executionMode:'action',permission:'send_authorized',revision:1},agentState:{summary:'Finding relevant posts from the people who match your brief.',plan:[{id:'1',title:'Read your agency brief and identify relevant prospects',status:'completed'},{id:'2',title:'Read recent posts and write relevant comments',status:'in_progress'},{id:'3',title:'Post within your requested scope and check results',status:'pending'}],history:[]}}}
  };
  if(url.pathname==='/api/workspace/documents'){
   if(request.method()==='POST'){documents.push(document);return route.fulfill({json:{document}});}
   return route.fulfill({json:{documents}});
  }
  if(url.pathname==='/api/workspace/task-route')return route.fulfill({json:{mode:/cold email/i.test(body.goal)?'email':'action'}});
  if(url.pathname==='/api/workspace/goal-tasks')return route.fulfill({status:202,json:{task:{id:taskId}}});
  if(url.pathname==='/api/workspace/plan')return route.fulfill({json:{requestedAction:'email_outreach',query:'founders marketing agency',qualificationCriteria:[{value:'Founder'}],planSignature:'fixture-signature'}});
  return route.fulfill({json:fixtures[url.pathname]||{}});
 });
 return {requests,documents};
}

const snapshots=resolve('docs/action-workspace-20261204');
await mkdir(snapshots,{recursive:true});
test('Action mode, reusable references, preserved email workflow and contact insights work in Chromium',async t=>{
 const server=await serve();t.after(()=>server.close());const browser=await chromium.launch({executablePath:process.env.ORBIT_CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1400,height:1000},deviceScaleFactor:1});t.after(()=>page.close());const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const f=await fixture(page,server.base);await page.goto(server.base+'/app/#outreach');
 await page.getByRole('heading',{name:'What would you like Orbit to do?',exact:true}).waitFor();
 assert.equal(await page.locator('#goal-permission').count(),0);assert.equal(await page.getByRole('combobox').count(),0);
 const goal=page.getByRole('textbox',{name:'What would you like Orbit to do?'});
 await goal.fill('Find ten potential clients and leave thoughtful comments on their LinkedIn posts. Use the attached pitch deck for context.');
 await page.locator('input[type=file]').setInputFiles({name:'Agency pitch deck.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF fixture reference')});
 await page.getByText('Saved and added to this task.',{exact:true}).waitFor();
 assert.equal(await page.locator('.document-chip').innerText(),'Agency pitch deck.pdf\n×');
 await page.screenshot({path:resolve(snapshots,'goal-desktop.png'),fullPage:true});
 await page.getByRole('button',{name:'Start task',exact:true}).click();await page.getByText('Action mode',{exact:true}).waitFor();
 const create=f.requests.find(item=>item.path==='/api/workspace/goal-tasks');assert.ok(create);assert.deepEqual(create.body.documentIds,[documentId]);assert.equal(create.body.permission,undefined);assert.ok(!f.requests.some(item=>item.path==='/api/workspace/plan'));
 await page.screenshot({path:resolve(snapshots,'action-progress-desktop.png'),fullPage:true});
 await page.goto(server.base+'/app/#outreach');await goal.waitFor();await page.getByText('Saved files',{exact:true}).click();await page.getByRole('checkbox',{name:'Use Agency pitch deck.pdf'}).check();
 await goal.fill('Draft a cold email to five startup founders offering our marketing agency services.');await page.getByRole('button',{name:'Start task',exact:true}).click();
 await page.getByText('Cold email',{exact:true}).waitFor();assert.equal(await page.locator('#requested-action').count(),1);assert.equal(await page.locator('#requested-action option[value=linkedin_connection_invite]').count(),0);assert.ok((await page.locator('.document-chip').innerText()).includes('Agency pitch deck.pdf'));
 await page.screenshot({path:resolve(snapshots,'email-desktop.png'),fullPage:true});
 await page.getByRole('button',{name:'Change goal',exact:true}).click();await goal.waitFor();assert.match(await goal.inputValue(),/cold email/);assert.ok((await page.locator('.document-chip').innerText()).includes('Agency pitch deck.pdf'));
 await page.goto(server.base+'/app/#network');await page.getByRole('heading',{name:'See the work adding up.',exact:true}).waitFor();await page.locator('.insight-metric strong').first().waitFor();
 assert.deepEqual(await page.locator('.insight-metric strong').allTextContents(),['94','12','38','9']);assert.match(await page.locator('.insight-response').innerText(),/25%/);assert.match(await page.locator('.insight-response').innerText(),/8 of 32/);
 await page.getByText('View data table',{exact:true}).click();assert.equal(await page.locator('.insight-data-table tbody tr').count(),30);await page.getByText('View data table',{exact:true}).click();
 await Promise.all([page.waitForResponse(response=>response.url().includes('analytics?range=7d')),page.getByRole('button',{name:'7 days',exact:true}).click()]);await page.locator('.insight-metric strong').first().waitFor();
 assert.ok(f.requests.some(item=>item.path==='/api/tracker/analytics'&&item.query.includes('range=7d')));await page.screenshot({path:resolve(snapshots,'contacts-desktop.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:resolve(snapshots,'contacts-mobile.png'),fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Contacts do not overflow on mobile');
 await page.goto(server.base+'/app/#outreach');await goal.waitFor();await page.screenshot({path:resolve(snapshots,'goal-mobile.png'),fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Goal composer does not overflow on mobile');
 assert.deepEqual(errors,[]);
});
