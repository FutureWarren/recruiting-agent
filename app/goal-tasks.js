import { api } from './api.js';
import { readComposer, writeComposer, clearComposer } from './composer-draft.js';
import { el, area, action, link, muted, announce } from './ui.js';
import { documentPicker } from './documents.js';

const safeUrl = raw => {try {const u=new URL(raw);return u.protocol==='https:' && !u.username && !u.password ? u.href : '';}catch{return '';}};
const pageLink = (label,url) => el('a',{href:url,target:'_blank',rel:'noopener'},label);
export const isGoalTask = task => task?.kind==='web_goal';
export function goalStatus(task) {
  if(task.status==='completed')return 'Task completed';
  if(task.status==='stopped')return 'Stopped';
  if(task.status==='failed')return 'Action needed';
  if(task.pendingBrowserAction?.status==='pending')return 'Review the next action';
  if(task.agentState?.needsAuthorization)return 'Choose a browser tab';
  return ({queued:'Getting ready',running:'Working toward your goal',paused_user:'Paused',paused_attention:'Action needed',paused_browser:'Waiting for Chrome'})[task.status] || 'Checking progress';
}
export function browserActionLabel(proposal) {
  if(proposal?.summary)return proposal.summary;
  const effects={linkedin_message:'Send a LinkedIn message',linkedin_comment:'Post a LinkedIn comment',linkedin_invitation:'Send a connection invitation',linkedin_follow:'Follow on LinkedIn',linkedin_reaction:'React to a LinkedIn post',form_submit:'Submit the form',record_change:'Update this record'};
  if(effects[proposal?.effect])return effects[proposal.effect];
  const item=proposal?.action || {}, target=proposal?.target?.name || proposal?.target?.role || 'the selected control';
  return item.kind==='fill' ? 'Enter text in “'+target+'”' : item.kind==='press' ? 'Press '+item.key+' on “'+target+'”' : 'Click “'+target+'”';
}

const outcomeLabels={research:'People researched',linkedin_message:'Messages sent',linkedin_comment:'Comments posted',linkedin_invitation:'Invitations sent',linkedin_follow:'People followed',linkedin_reaction:'Reactions added'};
export function goalOutcomeCounts(outcomes=[]) {
  const unique=[...new Map(outcomes.filter(item=>item.verification==='observed_browser_evidence').map(item=>[item.id,item])).values()];
  return Object.entries(outcomeLabels).map(([kind,label])=>({kind,label,count:kind==='research'?new Set(unique.filter(item=>item.kind===kind).map(item=>item.targetUrl)).size:unique.filter(item=>item.kind===kind).length})).filter(item=>item.count>0);
}
function goalOutcomes(state){
  const outcomes=[...new Map((state.outcomes||state.result?.outcomes||[]).filter(item=>item.verification==='observed_browser_evidence').map(item=>[item.id,item])).values()],counts=goalOutcomeCounts(outcomes);
  if(!counts.length)return null;
  return el('section',{class:'goal-outcomes-card'},el('header',{},el('h2',{},'Results so far'),el('span',{},'Observed in the browser')),
    el('div',{class:'goal-outcome-counts'},...counts.map(item=>el('div',{},el('strong',{},String(item.count)),el('span',{},item.label)))),
    el('details',{},el('summary',{},'View people and evidence'),el('div',{class:'goal-outcome-list'},...outcomes.map(item=>el('article',{},
      el('div',{},el('strong',{},item.recipientName),el('span',{},outcomeLabels[item.kind])),safeUrl(item.resourceUrl||item.targetUrl)?pageLink('View source ↗',safeUrl(item.resourceUrl||item.targetUrl)):null,
      ...(item.evidence||[]).map(proof=>el('blockquote',{},proof.quote)))))));
}

export async function goalPage(ctx, recent=[], {openEmail}={}) {
  const key='orbit.web.goal-editor.'+ctx.owner, pendingKey='orbit.web.goal-request.'+ctx.owner;
  const saved=readComposer(key), reused=sessionStorage.getItem('orbit.web.reuse.'+ctx.owner), handoff=window.OrbitNetworkingBridge?.read()?.goal;
  const incomingGoal=reused||handoff;
  let documentIds=(!incomingGoal||incomingGoal===saved?.goal)&&Array.isArray(saved?.documentIds)?saved.documentIds:[],uploading=false,submitting=false,files=null;
  const goal=area(reused || handoff || saved?.goal || '',{id:'general-goal',required:true,maxlength:8000,rows:4,
    'aria-label':'What would you like Orbit to do?',placeholder:'Find ten potential clients on LinkedIn and leave a thoughtful comment on a recent post from each.'});
  const submit=el('button',{type:'submit',class:'primary'},'Start task');
  const status=el('p',{class:'goal-route-status',role:'status','aria-live':'polite'});
  const remember=()=>writeComposer(key,{goal:goal.value,documentIds});
  const render=()=>{files?.setDisabled(submitting);goal.readOnly=submitting;submit.disabled=submitting||uploading||files?.ready===false||!goal.value.trim();submit.textContent=submitting?'Understanding your task…':uploading?'Saving file…':'Start task';};
  goal.addEventListener('input',()=>{status.textContent='';remember();render();});
  files=documentPicker(ctx,{selectedIds:documentIds,onChange:ids=>{documentIds=ids;remember();render();},onBusy:value=>{uploading=value;render();}});
  const form=el('form',{class:'native-task-editor'},el('div',{class:'native-task-part'},el('label',{for:goal.id},'Your task'),goal),files,status,
    el('div',{class:'native-task-actions'},link('Browser connection','#settings/outreach/chrome'),submit));
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(submit.disabled||!goal.reportValidity())return;
    const value=goal.value.trim(),ids=[...documentIds];let previous;
    try{previous=JSON.parse(sessionStorage.getItem(pendingKey));}catch{}
    const same=previous?.goal===value&&JSON.stringify(previous.documentIds||[])===JSON.stringify(ids);
    submitting=true;render();
    try{
      const route=same?{mode:'action'}:await api('/api/workspace/task-route',{method:'POST',body:{goal:value},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      if(route.mode==='email'){
        status.textContent='Cold email · Choose how you want to research, draft and send.';
        if(!openEmail)throw Error('The email workspace could not open. Your instructions are saved.');
        await openEmail({goal:value,documentIds:ids});return;
      }
      if(route.mode!=='action')throw Error('Orbit could not determine how to start this task. Your instructions are saved.');
      status.textContent='Action mode · Orbit will follow your instructions and adapt its plan as it works.';
      const body={goal:value,documentIds:ids,requestId:same?previous.requestId:crypto.randomUUID()};
      sessionStorage.setItem(pendingKey,JSON.stringify(body));
      const {task}=await api('/api/workspace/goal-tasks',{method:'POST',body,signal:ctx.signal});
      if(ctx.signal.aborted)return;
      sessionStorage.removeItem(pendingKey);clearComposer(key);location.hash='task/'+encodeURIComponent(task.id);
    }catch(error){if(!ctx.signal.aborted)announce(error.message,true);}
    finally{submitting=false;render();}
  });
  if(reused||handoff){remember();sessionStorage.removeItem('orbit.web.reuse.'+ctx.owner);if(handoff)window.OrbitNetworkingBridge.clear();}
  const examples=[
    ['Cold email','Find NYU alumni in investment banking and draft a personalized cold email asking for a coffee chat.'],
    ['Find clients','Find ten potential clients for my marketing agency on LinkedIn. Use my attached brief to explain why each is a good fit.'],
    ['Engage on LinkedIn','Find three venture capital analysts on LinkedIn and comment thoughtfully on a recent post from each. Use my attached brief for context.']
  ];
  render();
  return el('div',{class:'outreach-home goal-home'},
    el('header',{class:'native-task-intro'},el('orbit-native-orb',{size:132,state:'idle','aria-hidden':'true'}),
      el('h1',{},'What would you like Orbit to do?'),el('p',{},'Find people, start conversations, or give Orbit a task of your own.')),
    el('div',{class:'native-examples',role:'group','aria-label':'Task examples'},...examples.map(([label,text])=>el('button',{type:'button',onclick:()=>{
      if(submitting)return;goal.value=text;status.textContent='';remember();render();goal.focus();
    }},label))),form,
    el('p',{class:'native-task-assurance'},'Orbit chooses the right workflow for your goal. You can pause or stop at any time.'),
    el('section',{class:'native-recent','aria-label':'Recent tasks'},el('header',{},el('h2',{},'Pick up where you left off'),link('View history ↗','#history')),
      recent.length?el('div',{class:'native-task-list'},...recent.map(task=>link(task.goal,'#task/'+encodeURIComponent(task.id),'row task-row'))):muted('Your tasks and their results will appear here.')));
}

export function goalTaskView(ctx,task,refresh) {
  const state=task.agentState || {}, pending=task.pendingBrowserAction, contract=task.goalContract || {};
  const terminal=['stopped','completed','failed'].includes(task.status);
  const controls=el('div',{class:'actions'}), summary=el('section',{class:'task-progress'},
    el('orbit-native-orb',{size:118,state:task.status==='running'?'working':task.status==='completed'?'success':'waiting','aria-hidden':'true'}),
    el('span',{class:'action-mode-badge'},'Action mode'),el('h1',{},goalStatus(task)),el('h2',{class:'native-run-goal'},contract.goal || task.goal),state.summary?muted(state.summary):null);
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
  const outcomes=goalOutcomes(state);if(outcomes)details.append(outcomes);
  const steps=Array.isArray(state.plan)?state.plan:[];
  details.append(el('section',{class:'goal-plan'},el('h2',{},'Plan for your goal'),steps.length ? el('ol',{},...steps.map(step=>el('li',{'data-state':step.status || 'pending'},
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
      const buttons=el('div',{class:'actions'},action(pending.proposal.effect&&pending.proposal.effect!=='unknown'?'Confirm: '+browserActionLabel(pending.proposal):'Approve this action',decide('approve')),action('Decline and replan',decide('reject'),true));
      if(pending.reason)review.append(muted(String(pending.reason).replaceAll('_',' ').toLowerCase()));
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
