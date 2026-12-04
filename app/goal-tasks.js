import { api } from './api.js';
import { readComposer, writeComposer, clearComposer } from './composer-draft.js';
import { el, field, area, action, link, muted, announce } from './ui.js';

export const goalPermissions = [
  ['send_authorized','Act after my review','Orbit can propose clicks and text changes. You review the exact page and action before each one.'],
  ['draft_only','Prepare for review','Orbit can research and prepare an action or message for you to review.'],
  ['research_only','Read and research','Orbit can read pages, follow approved navigation and scroll to gather information.']
];
const safeUrl = raw => {try {const u=new URL(raw);return u.protocol==='https:' && !u.username && !u.password ? u.href : '';}catch{return '';}};
const pageLink = (label,url) => el('a',{href:url,target:'_blank',rel:'noopener'},label);
export const isGoalTask = task => task?.kind==='web_goal';
export function goalStatus(task) {
  if(task.status==='completed')return 'Goal verified';
  if(task.status==='stopped')return 'Stopped';
  if(task.status==='failed')return 'Action needed';
  if(task.pendingBrowserAction?.status==='pending')return 'Review the next action';
  if(task.agentState?.needsAuthorization)return 'Choose a browser tab';
  return ({queued:'Getting ready',running:'Working toward your goal',paused_user:'Paused',paused_attention:'Action needed',paused_browser:'Waiting for Chrome'})[task.status] || 'Checking progress';
}
export function browserActionLabel(proposal) {
  const item=proposal?.action || {}, target=proposal?.target?.name || proposal?.target?.role || 'the selected control';
  return item.kind==='fill' ? 'Enter text in “'+target+'”' : item.kind==='press' ? 'Press '+item.key+' on “'+target+'”' : 'Click “'+target+'”';
}

export async function goalPage(ctx, recent=[]) {
  const key='orbit.web.goal-editor.'+ctx.owner, pendingKey='orbit.web.goal-request.'+ctx.owner;
  const saved=readComposer(key), reused=sessionStorage.getItem('orbit.web.reuse.'+ctx.owner), handoff=window.OrbitNetworkingBridge?.read()?.goal;
  const goal=area(reused || handoff || saved?.goal || '',{id:'general-goal',required:true,maxlength:8000,rows:4,
    'aria-label':'What would you like Orbit to do?',placeholder:'Find three potential customers on LinkedIn, read their profiles, and prepare personalized messages.'});
  const permission=el('select',{id:'goal-permission'},...goalPermissions.map(([value,label])=>el('option',{value},label)));
  permission.value=goalPermissions.some(([value])=>value===saved?.permission) ? saved.permission : 'send_authorized';
  const description=el('p',{id:'goal-permission-description',class:'muted'});permission.setAttribute('aria-describedby',description.id);
  const submit=el('button',{type:'submit',class:'primary'},'Start this goal');let submitting=false;
  const remember=()=>writeComposer(key,{goal:goal.value,permission:permission.value});
  const render=()=>{
    goal.readOnly=permission.disabled=submitting;submit.disabled=submitting || !goal.value.trim();
    submit.textContent=submitting ? 'Starting…' : 'Start this goal';
    description.textContent=goalPermissions.find(([value])=>value===permission.value)[2];
  };
  goal.addEventListener('input',()=>{remember();render();});permission.addEventListener('change',()=>{remember();render();});
  const form=el('form',{class:'native-task-editor'},el('div',{class:'native-task-part'},el('label',{for:goal.id},'Your goal'),goal),
    el('div',{class:'native-task-settings'},field('How Orbit may act',permission),description),
    el('div',{class:'native-task-actions'},link('Browser connection','#settings/outreach/chrome'),submit));
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(submit.disabled || !goal.reportValidity())return;
    const value=goal.value.trim();let previous;
    try {previous=JSON.parse(sessionStorage.getItem(pendingKey));}catch{}
    const body={goal:value,permission:permission.value,requestId:previous?.goal===value && previous?.permission===permission.value ? previous.requestId : crypto.randomUUID()};
    sessionStorage.setItem(pendingKey,JSON.stringify(body));submitting=true;render();
    try {
      const {task}=await api('/api/workspace/goal-tasks',{method:'POST',body,signal:ctx.signal});
      if(ctx.signal.aborted)return;
      sessionStorage.removeItem(pendingKey);clearComposer(key);location.hash='task/'+encodeURIComponent(task.id);
    } catch(error) {if(!ctx.signal.aborted)announce(error.message,true);}
    finally {submitting=false;render();}
  });
  if(reused || handoff){remember();sessionStorage.removeItem('orbit.web.reuse.'+ctx.owner);if(handoff)window.OrbitNetworkingBridge.clear();}
  const examples=[
    ['Find customers','Find three potential customers for a marketing agency on LinkedIn. Read their profiles and prepare a personalized message for each.'],
    ['Prepare a private message','Open my LinkedIn conversation with a contact, read the context, and prepare a private message asking about their current work.'],
    ['Compare opportunities','Browse the job site I authorize, compare relevant roles, and show me which ones match my background.']
  ];
  render();
  return el('div',{class:'outreach-home goal-home'},
    el('header',{class:'native-task-intro'},el('orbit-native-orb',{size:132,state:'idle','aria-hidden':'true'}),
      el('h1',{},'What would you like Orbit to do?'),el('p',{},'Describe the outcome. Orbit will inspect the page, make a plan and adapt as it works.')),
    el('div',{class:'native-examples',role:'group','aria-label':'Goal examples'},...examples.map(([label,text])=>el('button',{type:'button',onclick:()=>{
      if(submitting)return;goal.value=text;remember();render();goal.focus();
    }},label))),form,
    el('p',{class:'native-task-assurance'},'Choose the tab Orbit can use in Chrome. You can pause or stop the task at any time.'),
    el('section',{class:'native-recent','aria-label':'Recent goals'},el('header',{},el('h2',{},'Continue a goal'),link('View history ↗','#history')),
      recent.length ? el('div',{class:'native-task-list'},...recent.map(task=>link(task.goal,'#task/'+encodeURIComponent(task.id),'row task-row'))) : muted('Your goals and their progress will appear here.')));
}

export function goalTaskView(ctx,task,refresh) {
  const state=task.agentState || {}, pending=task.pendingBrowserAction, contract=task.goalContract || {};
  const terminal=['stopped','completed','failed'].includes(task.status);
  const controls=el('div',{class:'actions'}), summary=el('section',{class:'task-progress'},
    el('orbit-native-orb',{size:118,state:task.status==='running'?'working':task.status==='completed'?'success':'waiting','aria-hidden':'true'}),
    el('h1',{},goalStatus(task)),el('h2',{class:'native-run-goal'},contract.goal || task.goal),state.summary?muted(state.summary):null);
  for(const [verb,label,states] of [
    ['pause','Pause',['queued','running','paused_browser']],
    ['resume',pending?.status==='pending'?'Refresh page and replan':'Resume',['paused_user','paused_browser','paused_attention']],
    ['stop','Stop',['queued','running','paused_user','paused_browser','paused_attention']]
  ])if(states.includes(task.status))controls.append(action(label,async()=>{await api('/api/workspace/tasks/'+encodeURIComponent(task.id)+'/'+verb,{method:'POST',body:{},signal:ctx.signal});if(!ctx.signal.aborted)await refresh();},true));
  if(controls.childElementCount)summary.append(controls);
  const authorization=state.needsAuthorization;
  if(authorization || task.status==='paused_browser'){
    const origin=safeUrl(authorization?.requiredOrigin);
    summary.append(el('section',{class:'goal-authorization'},el('h2',{},'Choose the page Orbit can use'),
      muted(typeof authorization==='string'?authorization:authorization?.reason || 'Open the relevant page in Chrome. In the Orbit extension, choose “Authorize this page for goal tasks”, then return and resume.'),
      origin?pageLink('Open '+new URL(origin).hostname,origin):null,link('Review browser connection','#settings/'+encodeURIComponent(task.id)+'/chrome')));
  }
  const details=el('section',{class:'goal-detail','aria-label':'Goal progress'});
  const steps=Array.isArray(state.plan)?state.plan:[];
  details.append(el('section',{class:'goal-plan'},el('h2',{},'Current plan'),steps.length ? el('ol',{},...steps.map(step=>el('li',{'data-state':step.status || 'pending'},
    el('span',{},typeof step==='string'?step:step.title),step.status?el('span',{class:'goal-step-status'},String(step.status).replaceAll('_',' ')):null))) : muted('Orbit will inspect the authorized page and build a plan for your goal.')));
  if(pending?.proposal){
    const proposal=pending.proposal, url=safeUrl(proposal.url), review=el('section',{class:'goal-action-review','aria-label':'Proposed browser action'},
      el('h2',{},pending.status==='approved'?'Action approved':pending.status==='rejected'?'Action declined':'Review the next action'),
      el('h3',{},browserActionLabel(proposal)),url?pageLink(proposal.title || url,url):null,
      url?muted(url):null,proposal.target?.href?muted('Destination · '+proposal.target.href):null,
      proposal.action?.kind==='fill'?el('div',{},el('p',{},'Exact text'),el('pre',{class:'goal-exact-text'},proposal.action.value)):null,
      proposal.pageContext?el('details',{},el('summary',{},'Page context at review'),el('p',{class:'goal-page-context'},proposal.pageContext)):null);
    if(pending.status==='pending' && !terminal && pending.goalRevision===contract.revision && contract.permission==='send_authorized'){
      let deciding=false,invalidated=false;
      const decide=decision=>async()=>{
        if(deciding)return;deciding=true;for(const button of buttons.querySelectorAll('button'))button.disabled=true;
        try {
          await api('/api/workspace/goal-tasks/'+encodeURIComponent(task.id)+'/approve',{method:'POST',body:{actionId:pending.actionId,goalRevision:pending.goalRevision,decision},signal:ctx.signal});
          if(!ctx.signal.aborted)await refresh();
        } catch(error) {
          // Never leave a stale enabled button after a grant/revision conflict.
          if(!ctx.signal.aborted){if([409,410].includes(error.status)){invalidated=true;await refresh();}throw error;}
        } finally {deciding=false;if(!invalidated && buttons.isConnected)for(const button of buttons.querySelectorAll('button'))button.disabled=false;}
      };
      const buttons=el('div',{class:'actions'},action('Approve this action',decide('approve')),action('Decline and replan',decide('reject'),true));
      review.append(muted('Approval applies to this exact action on this observed page. Orbit will check the resulting page before continuing.'),buttons);
    } else if(pending.status==='pending' && !terminal) review.append(muted(contract.permission==='send_authorized'?'This review is out of date. Refresh the page and replan.':'Your current permission allows preparation. This action has not been applied.'));
    else if(terminal)review.append(muted('This task is closed. Its earlier review cannot authorize another action.'));
    details.append(review);
  }
  if(state.result){
    const result=state.result;
    details.append(el('section',{class:'goal-result'},el('h2',{},'Observed result'),
      el('p',{},typeof result==='string'?result:result.summary || state.summary || 'Review the observed evidence below.'),
      Array.isArray(result.evidence)?el('ul',{},...result.evidence.filter(item=>item?.quote).map(item=>el('li',{},
        el('q',{},item.quote),safeUrl(item.url || item.sourceUrl)?pageLink('Source',safeUrl(item.url || item.sourceUrl)):null))):null));
  }
  const history=Array.isArray(state.history)?state.history:[];
  details.append(el('section',{class:'goal-history'},el('h2',{},'Activity'),history.length ? el('ol',{},...history.map(item=>el('li',{},
    el('p',{},item.summary || ''),el('span',{class:'goal-step-status'},item.status==='executed'?'Browser action applied':String(item.status || '').replaceAll('_',' '))))) : muted('Page observations and actions will appear as Orbit works.')));
  return [el('div',{class:'native-run-main'},link('← Task history','#history','task-history-link'),summary),details];
}
