import { taskDocuments } from './task-documents.js';
import { peopleFilter } from './people-filter.js';
import { extensionMessage, needsOutreachUpdate, outreachUpdateSteps, outreachDownload } from './browser-connection.js';
import { saveWorkspaceGoal } from './saved-goals.js';
import { api } from './api.js';
import { readComposer, writeComposer, clearComposer } from './composer-draft.js';
import { buildGoalEmailRequest, confirmedGoalEmailCount } from './goal-email-preview.js';
import { validTaskId } from './task-return.js';
import { action, area, el, field, input, link, muted } from './ui.js';

const endpoint='/api/workspace/goal-tasks';
export const actionEnabled=config=>(config.goalAgentEnabled===true || config.outreachDraftsEnabled===true) && config.goalEmailEnabled===true;

// A prior Web release used one editor for both workflows. Move each copy
// independently so another tab's edits and an outstanding request survive.
export function migrateActionEditor(owner){
  const old='orbit.web.cold-email-editor.'+owner;
  const key='orbit.web.action-editor.'+owner;
  for(const storage of [sessionStorage,localStorage]){
    try{
      const value=storage.getItem(old);
      if(!value || !JSON.parse(value)?.unified)continue;
      if(!storage.getItem(key))storage.setItem(key,value);
      if(storage.getItem(key)===value && storage.getItem(old)===value)storage.removeItem(old);
    }catch{ /* The previous draft remains available if migration failed. */ }
  }
  return readComposer(key);
}

// Keep separate editors and retry receipts. Never inherit authority from a
// search, a URL, an earlier send, or a suggestion in the user's goal.
export function actionEditor(ctx){
  const {config,owner,signal}=ctx;
  if(!actionEnabled(config))return el('section',{class:'page-title'},el('h1',{},'Action Mode is unavailable'),
    muted('You can still find people and review outreach.'),link('Back to Outreach','#outreach'));
  const key='orbit.web.action-editor.'+owner;
  const legacyKey='orbit.web.pending-task.'+owner+'.cold-email.goal';
  const saved=migrateActionEditor(owner);
  const old=readComposer('orbit.web.cold-email-editor.'+owner);
  let pending=saved?.pending;
  try{pending??=JSON.parse(sessionStorage.getItem(legacyKey));}catch{}
  const draft=saved || (old?.unified?old:null);
  const goal=area(draft?.goal || pending?.goal || '',{id:'action-goal',required:true,maxlength:8000,rows:4,
    placeholder:'Find two NYU alumni working in clean energy and draft a short introduction.'});
  const delivery=el('select',{'aria-label':'Email delivery'},
    el('option',{value:'draft'},'Save Gmail drafts'),
    el('option',{value:'send',disabled:!config.goalEmailSendEnabled},config.goalEmailSendEnabled?'Send emails':'Send emails · unavailable'),
    config.goalAgentEnabled?el('option',{value:'research'},'Other browser task'):null);
  delivery.value=config.goalAgentEnabled && draft?.delivery==='research'?'research':'draft';
  const target=input(String(draft?.targetCount || pending?.emailDelivery?.targetCount || (config.outreachDraftsEnabled?'':1)),
    {type:'number',min:1,max:25,step:1,required:true,'aria-label':'Maximum recipients'});
  const targetField=field('Up to',target);
  const notice=el('p',{class:'muted',role:'status'});
  const warning=el('div',{class:'task-pending-note',role:'status'});
  const consent=input('',{type:'checkbox'});
  const permission=el('label',{class:'check'},consent,'I authorize sending to the recipients Orbit selects without reviewing each email.');
  const submit=el('button',{class:'primary',type:'submit'});
  const problem=el('div',{class:'task-inline-error',role:'alert'});
  let busy=false;
  const saveGoal=action('Save goal',()=>saveWorkspaceGoal(ctx,goal.value),true);
  const extensionNote=el('p',{class:'muted',role:'status'});
  const checkExtension=config.outreachDraftsEnabled && config.extensionId && self===top;
  let checking=Boolean(checkExtension),needsUpdate=false;
  async function refreshExtension(){
    if(!checkExtension || signal.aborted)return;
    checking=true;update();
    let ping;
    try{ping=await extensionMessage(config.extensionId,'orbit-installed-ping');}catch{}
    if(signal.aborted)return;
    checking=false;
    needsUpdate=needsOutreachUpdate(ping);
    if(needsUpdate)extensionNote.replaceChildren(outreachDownload(config),' ',outreachUpdateSteps);
    else if(!ping)extensionNote.replaceChildren(outreachDownload(config),' or enable Orbit in this Chrome profile. Without a connection, your task will wait for authorization.');
    else extensionNote.textContent='In Orbit for Chrome, choose “Authorize this page for goal tasks” on your signed-in LinkedIn tab or a company page.';
    update();
  }
  const files=taskDocuments({signal,initialIds:draft?.documentIds ?? pending?.documentIds ?? [],onChange(){
    if(signal.aborted)return;
    consent.checked=false;
    update();
    try{persist();}catch{problem.textContent='Your browser couldn’t save the file selection.';}
  }});
  const form=el('form',{class:'native-task-editor action-editor'},
    el('div',{class:'native-task-part'},el('label',{for:goal.id},'Your task'),goal),files.element,
    el('div',{class:'native-task-settings'},
      el('div',{class:'action-fields'},field('Delivery',delivery),targetField),notice,permission,
      checkExtension?extensionNote:null),
    warning,problem,el('div',{class:'native-task-actions'},link('Back to Outreach','#outreach'),saveGoal,submit));
  const persist=()=>writeComposer(key,{goal:goal.value,delivery:delivery.value,targetCount:target.value,documentIds:files.ids,pending});
  function update(){
    const other=delivery.value==='research',send=delivery.value==='send';
    target.max=send?'20':'25';
    permission.hidden=!send;consent.required=send;consent.disabled=!send || busy;
    targetField.hidden=other;target.disabled=other || busy;
    goal.readOnly=delivery.disabled=busy;
    saveGoal.disabled=busy || !goal.value.trim() || goal.value.trim().length>500;
    saveGoal.title=goal.value.trim().length>500?'Saved goals can have up to 500 characters.':'';
    const count=target.valueAsNumber;
    const valid=Number.isInteger(count) && count>=1 && count<=Number(target.max);
    notice.textContent=other?'Your instructions can authorize actions on the selected tab, including sending LinkedIn invitations. Check the action and limits before starting.':
      (send?'Orbit selects recipients and sends the emails. ':'Orbit selects recipients and saves drafts in Gmail. Nothing is sent. ')+
      (valid?'':'Choose 1 to '+target.max+' recipients. ')+
      'Each new email address costs 3 credits, even if Orbit skips that contact. A confirmed '+
      (send?'send costs 5. The intermediate draft is free.':'Gmail draft costs 5.');
    files.setDisabled(busy);
    submit.disabled=busy || !files.ready || checking || needsUpdate || !goal.value.trim() || (!other && !valid) || (send && !consent.checked);
    submit.textContent=busy?'Starting…':other?'Run browser task':send?'Start and send emails':'Start draft task';
    form.setAttribute('aria-busy',String(busy));
  }
  if(pending)warning.append('A previous Action Mode request might already exist. ',link('Check task history','#history'),
    pending.emailDelivery?.mode==='send'?' Re-select sending only if you intend to retry that same request.':'');
  form.addEventListener('input',event=>{
    if(event.target!==consent)consent.checked=false;
    update();
    try{persist();}catch{problem.textContent='Your browser couldn’t save this goal. Check your storage settings.';}
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(signal.aborted || submit.disabled || busy || !form.reportValidity())return;
    problem.replaceChildren();
    try{
      const body=buildGoalEmailRequest({goal:goal.value,documentIds:files.ids,mode:delivery.value,count:target.valueAsNumber,
        sendEnabled:config.goalEmailSendEnabled===true && consent.checked,prior:pending,newId:()=>crypto.randomUUID()});
      busy=true;update();
      pending=body;
      persist();
      const {task}=await api(endpoint,{method:'POST',body});
      if(signal.aborted)return;
      if(!validTaskId(task?.id) || task.kind!=='web_goal')throw Error('Orbit could not confirm the task.');
      sessionStorage.removeItem(legacyKey);
      clearComposer(key);
      window.dispatchEvent(new Event('orbit:balance-changed'));
      location.hash='task/'+task.id;
    }catch(error){
      if(signal.aborted)return;
      problem.append(error.message+' ',/Gmail/i.test(error.message)?link('Check Gmail permissions','#settings/gmail'):
        error.status===402?link('Review credits','#billing'):link('Check task history','#history'));
    }finally{busy=false;consent.checked=false;update();}
  });
  update();
  if(checkExtension){
    void refreshExtension();
    window.addEventListener('focus',()=>{if(!checking && !busy)void refreshExtension();},{signal});
  }
  return el('div',{class:'outreach-home outreach-page action-home'},el('header',{class:'native-task-intro'},
    el('orbit-native-orb',{size:110,state:'idle','aria-hidden':'true'}),el('h1',{},'Action Mode'),
    el('p',{},'Give Orbit a goal and choose what it can do.')),form);
}

export const hasReview=task=>task.kind==='web_goal' && task.status==='paused_user' && task.pendingBrowserAction?.status==='pending';
export function actionReview(task,decide){
  const {proposal,goalRevision,actionId}=task.pendingBrowserAction;
  const controls=el('div',{class:'actions'});
  const panel=el('section',{class:'action-review'},el('h2',{},'Review browser action'),
    muted([proposal?.action?.kind,proposal?.action?.key,proposal?.target?.name].filter(Boolean).join(' · ') || 'Selected control'),
    proposal?.effect?el('strong',{},proposal.effect.replaceAll('_',' ')):null,
    el('p',{},proposal?.url || ''),
    proposal?.action?.kind==='fill'?el('p',{},proposal.action.value || 'Clear this field'):null,
    proposal?.target?.href?muted('Destination · '+proposal.target.href):null,
    proposal?.pageContext?el('details',{},el('summary',{},'Page context'),el('p',{},proposal.pageContext)):null,controls);
  const choose=decision=>decide({actionId,goalRevision,decision},controls);
  if(!validTaskId(actionId) || !Number.isInteger(goalRevision) || goalRevision<1 || goalRevision!==task.goalContract?.revision){
    panel.append(muted('This review is out of date. Refresh the task before deciding.'));
    return panel;
  }
  controls.append(action('Reject',()=>choose('reject'),true));
  const op=proposal?.action;
  const known=op?.kind==='click' || (op?.kind==='press' && op.key) || (op?.kind==='fill' && typeof op.value==='string');
  if(task.goalContract?.permission==='send_authorized' && known && proposal.actionId===actionId && proposal.url && proposal.target){
    controls.append(action('Approve this action',()=>choose('approve')));
  }
  return panel;
}

export function actionResults(task,path,signal){
  const email=task.goalContract?.emailDelivery, state=task.agentState || {};
  const receipts=Array.isArray(state.emailOutcomes)?state.emailOutcomes:[];
  const panel=el('section',{class:'native-people action-results','aria-label':email?'Email receipts':'Agent progress'},
    el('h2',{},email?'Email results':'Agent progress'));
  if(email){
    const confirmed=confirmedGoalEmailCount(receipts,email.mode);
    panel.append(el('p',{class:'action-tally',role:'status'},String(confirmed)+' / '+email.targetCount+
      (email.mode==='send'?' emails sent':' Gmail drafts confirmed')));
    const people=Array.isArray(task.people)?task.people:[];
    const filter=peopleFilter({signal,key:path}),items=[];
    filter.mount(panel);
    for(const person of people){
      const matches=receipts.filter(r=>person.profileUrl && r?.profileUrl===person.profileUrl);
      const result=matches.at(-1);
      const verified=confirmedGoalEmailCount(matches,email.mode)>0;
      const status=verified?(email.mode==='send'?'Sent':'Draft saved'):
        ({not_found:'Email not found',review_required:'Review needed',blocked:'Blocked',
          uncertain:'Check Gmail for confirmation',failed:'Failed',withheld:'Withheld'})[result?.status] || 'No confirmed delivery';
      const item=el('article',{},el('h3',{},person.name || 'Recipient'),muted([person.title,person.company].filter(Boolean).join(' · ')),
        el('strong',{},status),!verified && result?.reason?muted(String(result.reason).replaceAll('_',' ')):null);
      try{
        const url=new URL(person.sourceUrl);
        if(url.protocol==='https:' && !url.username && !url.password)item.append(link('Research source',url.href));
      }catch{}
      for(const a of item.querySelectorAll('a')){a.target='_blank';a.rel='noopener noreferrer';}
      if(person.profileUrl){
        const body=el('div',{});
        const view=el('details',{},el('summary',{},'View email'),body);
        let loading=false;
        async function load(){
          if(loading)return;
          loading=true;body.textContent='Checking email…';
          try{
            const {drafts}=await api(path+'/outreach',{signal});
            const d=drafts.find(row=>row.profileUrl===person.profileUrl);
            if(d)body.replaceChildren(muted(d.recipient),el('strong',{},d.subject),el('p',{class:'email-body'},d.body));
            else body.replaceChildren(muted('Email unavailable.'),action('Check again',load,true));
          }catch{body.replaceChildren(muted('Couldn’t load this email.'),action('Retry',load,true));}
          finally{loading=false;}
        }
        view.addEventListener('toggle',()=>{if(view.open && !body.childElementCount)void load();});
        item.append(view);
      }
      const label=verified?(email.mode==='send'?'Email sent':'Gmail drafts'):
        ['blocked','uncertain','failed','review_required','not_found','withheld'].includes(result?.status)?'Needs attention':'Unconfirmed';
      items.push({node:item,person,tags:[label]});
      panel.append(item);
    }
    filter.update(items);
    if(!people.length)panel.append(muted(confirmed?'Confirmed delivery details are unavailable.':'No confirmed recipients yet.'));
  }
  if(state.plan?.length)panel.append(el('h3',{},'Current plan'),el('ol',{},...state.plan.map(step=>el('li',{},step.title+' · '+step.status))));
  if(state.history?.length)panel.append(el('h3',{},'Recent activity'),...state.history.slice(-10).map(item=>muted(item.summary)));
  if(!email && !state.plan?.length && !state.history?.length)panel.append(muted('No activity reported yet.'));
  return panel;
}
