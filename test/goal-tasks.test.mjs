import test from 'node:test';
import assert from 'node:assert/strict';
import { goalPage, goalTaskView, goalStatus, browserActionLabel } from '../app/goal-tasks.js';
import { settings } from '../app/account.js';

// A minimal DOM boundary exercises the actual composer, event handlers and
// approval payloads without a browser binary or contacting a real account.
class Node {
  constructor(tag='text',text=''){this.tagName=tag.toUpperCase();this.children=[];this.attrs={};this.events=new Map();this._text=text;this.disabled=false;this.isConnected=true;this.value='';this.dataset={};this.classList={toggle(){},remove(){},add(){}};}
  setAttribute(key,value){this.attrs[key]=String(value);if(key==='id')this.id=String(value);}
  getAttribute(key){return this.attrs[key] ?? null;}
  removeAttribute(key){delete this.attrs[key];}
  append(...items){this.children.push(...items.map(value=>value instanceof Node?value:new Node('text',String(value))));}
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
  globalThis.document={createElement:tag=>new Node(tag),getElementById:id=>id==='notice'?notice:null,addEventListener(){},hidden:false};
  globalThis.window={addEventListener(){}};globalThis.self=globalThis.top=globalThis.window;globalThis.sessionStorage=storage(session);globalThis.localStorage=storage(local);globalThis.location={origin:'https://orbit-fixture.example',hash:'',search:''};
  globalThis.fetch=async(path,options)=>{
    writes.push({path,method:options.method,body:options.body?JSON.parse(options.body):undefined});
    return {ok:true,status:202,json:async()=>({task:{id:'task-fixture'}})};
  };
  return {writes,session,notice,restore:()=>Object.assign(globalThis,previous)};
}
const context=()=>({owner:'fixture-owner',config:{goalAgentEnabled:true},signal:new AbortController().signal});
const fixtureTask=()=>({id:'task-fixture',kind:'web_goal',goal:'Read a LinkedIn conversation and reply',status:'paused_user',
  goalContract:{revision:2,permission:'send_authorized'},agentState:{plan:[{id:'1',title:'Read the conversation',status:'completed'},{id:'2',title:'Prepare the reply',status:'in_progress'}],history:[]},
  pendingBrowserAction:{actionId:'action-fixture',goalRevision:2,status:'pending',proposal:{actionId:'action-fixture',observationId:'observation-fixture',
    url:'https://www.linkedin.com/messaging/thread/fixture/',title:'Conversation with Jordan',action:{kind:'fill',ref:'c3',value:'Hi Jordan, thanks for the update.'},
    target:{role:'textbox',name:'Write a message'},pageContext:'Jordan Fixture · Northline · Conversation'}}});

test('general goals submit their original intent and permission without a business-channel selector',async()=>{
  const f=environment();try{
    const page=await goalPage(context()),text=page.querySelectorAll('textarea')[0],permission=page.querySelectorAll('select')[0];
    assert.equal(page.querySelectorAll('select').length,1);assert.equal(permission.value,'send_authorized');
    assert.ok(!page.textContent.includes('Task action'));
    text.value='Read my LinkedIn conversation with Jordan and send a private reply about the project.';await text.fire('input');
    await page.querySelectorAll('form')[0].fire('submit');
    assert.equal(f.writes.length,1);assert.equal(f.writes[0].path,'/api/workspace/goal-tasks');
    assert.equal(f.writes[0].body.goal,text.value);assert.equal(f.writes[0].body.permission,'send_authorized');
    assert.equal(f.writes[0].body.requestedAction,undefined);assert.equal(f.writes[0].body.query,undefined);
    assert.equal(location.hash,'task/task-fixture');
  }finally{f.restore();}
});

test('a lost create response reuses the request identity and preserves the goal editor',async()=>{
  const f=environment();try{
    let fail=true;
    globalThis.fetch=async(path,options)=>{f.writes.push({path,body:JSON.parse(options.body)});if(fail){fail=false;throw Error('Connection lost');}return{ok:true,json:async()=>({task:{id:'task-fixture'}})};};
    const page=await goalPage(context()),text=page.querySelectorAll('textarea')[0];text.value='Compare product pages on the site I authorize.';await text.fire('input');
    await page.querySelectorAll('form')[0].fire('submit');assert.match(f.notice.textContent,/Connection lost/);
    await page.querySelectorAll('form')[0].fire('submit');assert.equal(f.writes.length,2);assert.equal(f.writes[0].body.requestId,f.writes[1].body.requestId);
  }finally{f.restore();}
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
    assert.equal(goalStatus(task),'Working toward your goal');assert.match(view.textContent,/Browser action applied/);assert.ok(!view.textContent.includes('Goal verified'));
    assert.equal(goalStatus({...task,status:'completed'}),'Goal verified');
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
