import test from 'node:test';
import assert from 'node:assert/strict';
import { goalPage, goalTaskView, goalStatus, browserActionLabel, goalOutcomeCounts } from '../app/goal-tasks.js';
import { outreachPage } from '../app/tasks.js';
import { activityGeometry, renderInsights } from '../app/contact-insights.js';
import { settings } from '../app/account.js';

// A minimal DOM boundary exercises the actual composer, event handlers and
// approval payloads without a browser binary or contacting a real account.
class Node {
  constructor(tag='text',text=''){this.tagName=tag.toUpperCase();this.children=[];this.attrs={};this.events=new Map();this._text=text;this.disabled=false;this.isConnected=true;this.value='';this.dataset={};this.classList={toggle(){},remove(){},add(){}};}
  setAttribute(key,value){this.attrs[key]=String(value);if(key==='id')this.id=String(value);}
  getAttribute(key){return this.attrs[key] ?? null;}
  removeAttribute(key){delete this.attrs[key];}
  append(...items){const nodes=items.map(value=>value instanceof Node?value:new Node('text',String(value)));for(const node of nodes)node.parentElement=this;this.children.push(...nodes);}
  get options(){return this.children.filter(node=>node.tagName==='OPTION');}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(node=>node!==this);}
  replaceChildren(...items){for(const child of this.children)child.isConnected=false;this.children=[];this.append(...items);}
  addEventListener(type,handler){this.events.set(type,[...(this.events.get(type) || []),handler]);}
  async fire(type){for(const fn of this.events.get(type) || [])await fn({preventDefault(){}});}
  get childElementCount(){return this.children.filter(node=>node.tagName!=='TEXT').length;}
  get textContent(){return this._text+this.children.map(node=>node.textContent).join('');}
  set textContent(value){this._text=String(value);this.children=[];}
  querySelectorAll(tag){return this.children.flatMap(node=>[...(node.tagName===tag.toUpperCase()?[node]:[]),...node.querySelectorAll(tag)]);}
  reportValidity(){return Boolean(this.value.trim());}
  focus(){}
}
function environment(){
  const session=new Map(),local=new Map(),writes=[],notice=new Node('div');
  const storage=map=>({getItem:key=>map.get(key) ?? null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)});
  notice.classList={toggle(){}};
  const previous={document:globalThis.document,window:globalThis.window,self:globalThis.self,top:globalThis.top,sessionStorage:globalThis.sessionStorage,localStorage:globalThis.localStorage,location:globalThis.location,fetch:globalThis.fetch};
  globalThis.document={createElement:tag=>new Node(tag),createElementNS:(_namespace,tag)=>new Node(tag),createTextNode:text=>new Node('text',text),getElementById:id=>id==='notice'?notice:null,addEventListener(){},hidden:false};
  globalThis.window={addEventListener(){}};globalThis.self=globalThis.top=globalThis.window;globalThis.sessionStorage=storage(session);globalThis.localStorage=storage(local);globalThis.location={origin:'https://orbit-fixture.example',hash:'',search:''};
  globalThis.fetch=async(path,options)=>{
    writes.push({path,method:options.method,body:options.body?JSON.parse(options.body):undefined});
    return {ok:true,status:202,json:async()=>path==='/api/workspace/documents'?{documents:[]}:path==='/api/workspace/task-route'?{mode:'action'}:{task:{id:'task-fixture'}}};
  };
  return {writes,session,notice,restore:()=>Object.assign(globalThis,previous)};
}
const context=()=>({owner:'fixture-owner',config:{goalAgentEnabled:true},signal:new AbortController().signal});
const fixtureTask=()=>({id:'task-fixture',kind:'web_goal',goal:'Read a LinkedIn conversation and reply',status:'paused_user',
  goalContract:{revision:2,permission:'send_authorized'},agentState:{plan:[{id:'1',title:'Read the conversation',status:'completed'},{id:'2',title:'Prepare the reply',status:'in_progress'}],history:[]},
  pendingBrowserAction:{actionId:'action-fixture',goalRevision:2,status:'pending',proposal:{actionId:'action-fixture',observationId:'observation-fixture',
    url:'https://www.linkedin.com/messaging/thread/fixture/',title:'Conversation with Jordan',action:{kind:'fill',ref:'c3',value:'Hi Jordan, thanks for the update.'},
    target:{role:'textbox',name:'Write a message'},pageContext:'Jordan Fixture · Northline · Conversation'}}});

test('general goals route automatically and submit the original intent with no permission picker',async()=>{
  const f=environment();try{
    const page=await goalPage(context()),text=page.querySelectorAll('textarea')[0];
    assert.equal(page.querySelectorAll('select').length,0);assert.ok(!page.textContent.includes('Task action'));
    text.value='Find ten clients on LinkedIn and comment thoughtfully on their recent posts.';await text.fire('input');
    await page.querySelectorAll('form')[0].fire('submit');
    const writes=f.writes.filter(item=>item.method==='POST');
    assert.equal(writes.length,2);assert.equal(writes[0].path,'/api/workspace/task-route');assert.equal(writes[1].path,'/api/workspace/goal-tasks');
    assert.equal(writes[1].body.goal,text.value);assert.equal(writes[1].body.permission,undefined);
    assert.deepEqual(writes[1].body.documentIds,[]);assert.equal(writes[1].body.requestedAction,undefined);assert.equal(writes[1].body.query,undefined);
    assert.equal(location.hash,'task/task-fixture');
  }finally{await new Promise(resolve=>setImmediate(resolve));f.restore();}
});

test('a lost create response reuses request identity without reclassifying an accepted goal',async()=>{
  const f=environment();try{
    let fail=true;
    globalThis.fetch=async(path,options)=>{const body=options.body?JSON.parse(options.body):undefined;f.writes.push({path,body});
      if(path==='/api/workspace/goal-tasks'&&fail){fail=false;throw Error('Connection lost');}
      return{ok:true,json:async()=>path==='/api/workspace/documents'?{documents:[]}:path==='/api/workspace/task-route'?{mode:'action'}:{task:{id:'task-fixture'}}};};
    const page=await goalPage(context()),text=page.querySelectorAll('textarea')[0];text.value='Compare product pages on the site I authorize.';await text.fire('input');
    await page.querySelectorAll('form')[0].fire('submit');assert.match(f.notice.textContent,/Connection lost/);
    await page.querySelectorAll('form')[0].fire('submit');
    const creates=f.writes.filter(item=>item.path==='/api/workspace/goal-tasks');assert.equal(creates.length,2);assert.ok(creates[0].body.requestId);assert.equal(creates[0].body.requestId,creates[1].body.requestId);
    assert.equal(f.writes.filter(item=>item.path==='/api/workspace/task-route').length,1);
  }finally{await new Promise(resolve=>setImmediate(resolve));f.restore();}
});

test('email routing preserves the goal and selected reference files for the existing email editor',async()=>{
  const f=environment();try{
    let email;
    localStorage.setItem('orbit.web.goal-editor.fixture-owner',JSON.stringify({goal:'Draft a cold email to a prospective client.',documentIds:['brief-1']}));
    globalThis.fetch=async(path,options)=>{f.writes.push({path,body:options.body?JSON.parse(options.body):undefined});return {ok:true,json:async()=>path==='/api/workspace/documents'?{documents:[{id:'brief-1',name:'Agency brief.txt',sizeBytes:100,textStatus:'ready'}]}:{mode:'email'}};};
    const page=await goalPage(context(),[],{openEmail:async draft=>{email=draft;}}),text=page.querySelectorAll('textarea')[0];
    await new Promise(resolve=>setImmediate(resolve));text.value='Draft a cold email to a prospective client.';await text.fire('input');await page.querySelectorAll('form')[0].fire('submit');
    assert.equal(email.goal,text.value);assert.deepEqual(email.documentIds,['brief-1']);assert.ok(!f.writes.some(item=>item.path==='/api/workspace/goal-tasks'));
  }finally{await new Promise(resolve=>setImmediate(resolve));f.restore();}
});

test('a failed route never silently turns an action request into cold email',async()=>{
  const f=environment();try{
    globalThis.fetch=async(path,options)=>{f.writes.push({path});return {ok:true,json:async()=>path==='/api/workspace/documents'?{documents:[]}:{mode:'unknown'}};};
    const page=await goalPage(context()),text=page.querySelectorAll('textarea')[0];text.value='Comment on three LinkedIn posts';await text.fire('input');await page.querySelectorAll('form')[0].fire('submit');
    assert.match(f.notice.textContent,/could not determine/);assert.ok(!f.writes.some(item=>item.path==='/api/workspace/goal-tasks'));assert.equal(text.value,'Comment on three LinkedIn posts');
  }finally{await new Promise(resolve=>setImmediate(resolve));f.restore();}
});

test('reusing another saved goal does not carry over the unfinished goal’s reference files',async()=>{
 const f=environment();try{
  localStorage.setItem('orbit.web.goal-editor.fixture-owner',JSON.stringify({goal:'Research clients for agency A.',documentIds:['private-brief-a']}));
  sessionStorage.setItem('orbit.web.reuse.fixture-owner','Research clients for agency B.');
  const page=await goalPage(context());await new Promise(resolve=>setImmediate(resolve));
  await page.querySelectorAll('form')[0].fire('submit');
  const request=f.writes.find(item=>item.path==='/api/workspace/goal-tasks');
  assert.equal(request.body.goal,'Research clients for agency B.');assert.deepEqual(request.body.documentIds,[]);
 }finally{await new Promise(resolve=>setImmediate(resolve));f.restore();}
});

test('action review shows exact page, target and content and approves only the current revision',async()=>{
  const f=environment();try{
    const task=fixtureTask(),root=new Node('div');let refreshed=0;
    root.append(...goalTaskView(context(),task,async()=>{refreshed++;}));
    assert.match(root.textContent,/Conversation with Jordan/);assert.match(root.textContent,/Hi Jordan, thanks for the update\./);assert.match(root.textContent,/Write a message/);
    const approve=root.querySelectorAll('button').find(node=>node.textContent==='Approve this action');assert.ok(approve);await approve.fire('click');
    assert.equal(refreshed,1);assert.deepEqual(f.writes[0],{path:'/api/workspace/goal-tasks/task-fixture/approve',method:'POST',body:{actionId:'action-fixture',goalRevision:2,decision:'approve'}});
    assert.equal('reviewToken' in f.writes[0].body,false);
  }finally{f.restore();}
});

test('declining a proposal replans while terminal, stale, draft-only and approved views cannot approve again',async()=>{
  const f=environment();try{
    const task=fixtureTask(),root=new Node('div');root.append(...goalTaskView(context(),task,async()=>{}));
    await root.querySelectorAll('button').find(node=>node.textContent==='Decline and replan').fire('click');assert.equal(f.writes[0].body.decision,'reject');
    for(const mode of ['stopped','completed','failed','stale','draft_only','approved']){
      const value=fixtureTask();if(['stopped','completed','failed'].includes(mode))value.status=mode;
      else if(mode==='stale')value.pendingBrowserAction.goalRevision=1;
      else if(mode==='draft_only')value.goalContract.permission='draft_only';else value.pendingBrowserAction.status='approved';
      const view=new Node('div');view.append(...goalTaskView(context(),value,async()=>{}));
      assert.ok(!view.querySelectorAll('button').some(node=>node.textContent==='Approve this action'),mode);
    }
  }finally{f.restore();}
});

test('action application stays distinct from verified goal completion',()=>{
  const f=environment();try{
    const task=fixtureTask();task.status='running';delete task.pendingBrowserAction;
    task.agentState.history=[{id:'1',summary:'Clicked Send. Checking the conversation for evidence.',status:'executed'}];
    const view=new Node('div');view.append(...goalTaskView(context(),task,async()=>{}));
    assert.equal(goalStatus(task),'Working toward your goal');assert.match(view.textContent,/Browser action applied/);assert.ok(!view.textContent.includes('Task completed'));
    assert.equal(goalStatus({...task,status:'completed'}),'Task completed');
    assert.equal(browserActionLabel({action:{kind:'press',key:'Enter'},target:{name:'Search'}}),'Press Enter on “Search”');
  }finally{f.restore();}
});

test('goal-task Chrome setup accepts an authorized non-LinkedIn tab and uses neutral page instructions',async()=>{
  const f=environment(),controller=new AbortController();try{
    const extensionId='a'.repeat(32),ctx={...context(),signal:controller.signal,config:{goalAgentEnabled:true,extensionId}};
    window.chrome={runtime:{sendMessage:(id,message,send)=>send({installed:true,extensionId:id,releaseId:'fixture',capabilities:{unifiedWorkspace:0}})}};
    globalThis.fetch=async path=>({ok:true,json:async()=>path.includes('/tasks/')?{task:{...fixtureTask(),status:'paused_browser',agentState:{needsAuthorization:{requiredOrigin:'https://careers-fixture.example'}}}}:
      {status:'Connected',goalBrowserReady:true,browserReady:true,authorizedTabs:{browser:1,linkedin:0},agentReady:true}});
    const view=await settings(ctx,'task-fixture','chrome',null);
    for(let i=0;i<8 && !view.textContent.includes('Ready · Goal tab authorized');i++)await new Promise(resolve=>setImmediate(resolve));
    assert.match(view.textContent,/Ready · Goal tab authorized/);
    const resume=view.querySelectorAll('button').find(button=>button.textContent==='Continue this goal');assert.ok(resume);assert.equal(resume.hidden,false);
    assert.ok(!view.textContent.includes('Use this LinkedIn tab'));assert.ok(!view.textContent.includes('signed-in LinkedIn tab'));
  }finally{controller.abort();f.restore();}
});


test('missing selected references block task creation until removed',async()=>{
 const f=environment();try{
  localStorage.setItem('orbit.web.goal-editor.fixture-owner',JSON.stringify({goal:'Comment on three posts',documentIds:['missing-file']}));
  const page=await goalPage(context());await new Promise(resolve=>setImmediate(resolve));
  const submit=page.querySelectorAll('button').find(node=>node.textContent==='Start task');assert.equal(submit.disabled,true);assert.match(page.textContent,/File no longer available/);
  const remove=page.querySelectorAll('button').find(node=>node.getAttribute('aria-label')?.startsWith('Remove '));await remove.fire('click');assert.equal(submit.disabled,false);
  await page.querySelectorAll('form')[0].fire('submit');assert.deepEqual(f.writes.find(item=>item.path==='/api/workspace/goal-tasks').body.documentIds,[]);
 }finally{await new Promise(resolve=>setImmediate(resolve));f.restore();}
});

test('action result counts use observed contact outcomes, never browser click counts',()=>{
 const make=(id,kind,targetUrl='https://www.linkedin.com/in/jordan/')=>({id,kind,targetUrl,recipientName:'Jordan',verification:'observed_browser_evidence',evidence:[{quote:'Observed result'}]});
 const counts=goalOutcomeCounts([make('1','research'),make('2','research'),make('3','linkedin_comment'),make('3','linkedin_comment'),{...make('4','linkedin_message'),verification:'unconfirmed'}]);
 assert.deepEqual(counts,[{kind:'research',label:'People researched',count:1},{kind:'linkedin_comment',label:'Comments posted',count:1}]);
 const f=environment();try{const task=fixtureTask();task.pendingBrowserAction=null;task.agentState.outcomes=[make('3','linkedin_comment')];const root=new Node('div');root.append(...goalTaskView(context(),task,async()=>{}));assert.match(root.textContent,/Comments posted/);assert.match(root.textContent,/Observed in the browser/);assert.match(root.textContent,/Jordan/);assert.match(root.textContent,/Observed result/);}finally{f.restore();}
});


test('changing selected reference files after a failed email create starts a new request identity',async()=>{
 const f=environment();try{
  const creates=[];let fail=true;
  globalThis.fetch=async(path,options)=>{
   if(path==='/api/workspace/tasks'&&options.method==='POST'){const body=JSON.parse(options.body);creates.push(body);if(fail){fail=false;throw Error('Connection lost');}return {ok:true,json:async()=>({task:{id:'email-fixture'}})};}
   return {ok:true,json:async()=>path==='/api/workspace/documents'?{documents:[{id:'brief-1',name:'Brief one.txt',sizeBytes:100,textStatus:'ready'},{id:'brief-2',name:'Brief two.txt',sizeBytes:100,textStatus:'ready'}]}:path==='/api/workspace/plan'?{requestedAction:'email_outreach',query:'founder',qualificationCriteria:[{value:'Founder'}],planSignature:'fixture-signature'}:{tasks:[]}};
  };
  const ctx={...context(),profile:{name:'Jordan',goal:'Agency sales'},config:{goalAgentEnabled:true,plannerEnabled:true,outreachPreparationEnabled:true}};
  const page=await outreachPage(ctx,{email:true,goal:'Draft a cold email to a founder',documentIds:['brief-1'],onChangeGoal:async()=>{}});
  await new Promise(resolve=>setImmediate(resolve));await page.querySelectorAll('form')[0].fire('submit');assert.equal(creates.length,1);
  const first=page.querySelectorAll('input').find(node=>node.getAttribute('aria-label')==='Use Brief one.txt');first.checked=false;await first.fire('change');
  const second=page.querySelectorAll('input').find(node=>node.getAttribute('aria-label')==='Use Brief two.txt');second.checked=true;await second.fire('change');
  await page.querySelectorAll('form')[0].fire('submit');assert.equal(creates.length,2);assert.notEqual(creates[0].requestId,creates[1].requestId);assert.deepEqual(creates[0].documentIds,['brief-1']);assert.deepEqual(creates[1].documentIds,['brief-2']);
 }finally{await new Promise(resolve=>setImmediate(resolve));f.restore();}
});

test('accepted email creation retires its general draft and files while preserving newer work',async()=>{
 for(const newer of ['none','another-tab','changed-files']){
  const f=environment();try{
   const key='orbit.web.goal-editor.fixture-owner',goal='Draft a cold email to a founder';
   const original=JSON.stringify({goal,documentIds:['brief-1']}),next=JSON.stringify({goal:newer==='another-tab'?'Research clients for another agency':goal,documentIds:['brief-2']});
   sessionStorage.setItem(key,original);localStorage.setItem(key,original);
   globalThis.fetch=async(path,options)=>{
    if(path==='/api/workspace/tasks'&&options.method==='POST'){
     if(newer!=='none')localStorage.setItem(key,next);
     if(newer==='changed-files')sessionStorage.setItem(key,next);
     return {ok:true,json:async()=>({task:{id:'email-fixture'}})};
    }
    return {ok:true,json:async()=>path==='/api/workspace/documents'?{documents:[{id:'brief-1',name:'Brief one.txt',sizeBytes:100,textStatus:'ready'}]}:path==='/api/workspace/plan'?{requestedAction:'email_outreach',query:'founder',qualificationCriteria:[{value:'Founder'}],planSignature:'fixture-signature'}:{tasks:[]}};
   };
   const ctx={...context(),profile:{name:'Jordan',goal:'Agency sales'},config:{goalAgentEnabled:true,plannerEnabled:true,outreachPreparationEnabled:true}};
   const page=await outreachPage(ctx,{email:true,goal,documentIds:['brief-1'],onChangeGoal:async()=>{}});
   await new Promise(resolve=>setImmediate(resolve));await page.querySelectorAll('form')[0].fire('submit');
   assert.equal(location.hash,'task/email-fixture');
   assert.equal(localStorage.getItem(key),newer==='none'?null:next);
   assert.equal(sessionStorage.getItem(key),newer==='changed-files'?next:null);
  }finally{await new Promise(resolve=>setImmediate(resolve));f.restore();}
 }
});

test('activity charts preserve monthly buckets and never manufacture activity for an empty period',()=>{
 const monthly=activityGeometry([{date:'2026-10',researched:4,contacted:2,replied:1},{date:'2026-11',researched:8,contacted:3,replied:2}]);
 assert.equal(monthly.points.length,2);assert.ok(monthly.paths.every(item=>!item.path.includes('NaN')));assert.equal(monthly.ceiling,8);
 assert.deepEqual(activityGeometry([]).points,[]);assert.ok(activityGeometry([]).paths.every(item=>item.path===''));
});

test('social-only outreach appears in the reached series with monthly labels and partial draft coverage',()=>{
 const f=environment();try{
  const data={timezone:'America/New_York',totals:{contacts:5,researched:0,drafts:2,peopleReached:5,contacted:0,replied:0,replyRate:null},
   activity:[{date:'2026-12',researched:0,contacted:0,peopleReached:5,replied:0}],channels:[],coverage:{activityBucket:'month',drafts:'partial',replyTracking:'partial',notes:[]}};
  const node=renderInsights(data),svg=node.querySelectorAll('svg')[0];
  assert.ok(svg);assert.equal(svg.getAttribute('aria-label'),'Monthly people researched, people reached, and recorded replies');
  assert.equal(node.querySelectorAll('caption')[0].textContent,'Monthly recorded activity');
  assert.ok(node.textContent.includes('Recorded drafts · sync incomplete'));
  assert.deepEqual(activityGeometry(data.activity).points.map(point=>point.peopleReached),[5]);
  assert.deepEqual(activityGeometry([{date:'2026-12-03',contacted:2}]).points.map(point=>point.peopleReached),[2]);
 }finally{f.restore();}
});
