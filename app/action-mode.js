import { taskDocuments } from './task-documents.js';
import { peopleFilter } from './people-filter.js';
import { extensionMessage, needsOutreachUpdate, outreachUpdateSteps, outreachDownload } from './browser-connection.js';
import { api } from './api.js';
import { readComposer, writeComposer, clearComposer } from './composer-draft.js';
import { buildGoalEmailRequest, confirmedGoalEmailCount } from './goal-email-preview.js';
import { validTaskId } from './task-return.js';
import { action, el, input, link, muted } from './ui.js';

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

// The Outreach editor owns the single prompt. Goal tasks keep their own
// receipts, documents and explicit permission. No text or URL can grant send.
export function goalControls(ctx,onChange){
  const {config,owner,signal}=ctx;
  if(!actionEnabled(config))return null;
  const key='orbit.web.action-editor.'+owner;
  const legacyKey='orbit.web.pending-task.'+owner+'.cold-email.goal';
  const saved=migrateActionEditor(owner);
  const old=readComposer('orbit.web.cold-email-editor.'+owner);
  let pending=saved?.pending;
  try{pending??=JSON.parse(sessionStorage.getItem(legacyKey));}catch{}
  if(pending && typeof pending==='object')delete pending.sendConsent;
  const draft=saved || (old?.unified?old:null);
  let text=draft?.goal ?? pending?.goal ?? '';
  let mode='draft',active=false;
  const target=input(String(draft?.targetCount ?? pending?.emailDelivery?.targetCount ?? (config.outreachDraftsEnabled?'':1)),
    {type:'number',min:1,max:25,step:1,required:true,'aria-label':'Maximum recipients'});
  const limit=el('label',{class:'recipient-limit'},'Up to',target);
  const notice=el('p',{class:'goal-cost',role:'status'});
  const warning=el('div',{class:'task-pending-note',role:'status'});
  const consent=input('',{type:'checkbox',autocomplete:'off'});
  const permission=el('label',{class:'check'},consent,'I authorize sending to the recipients Orbit selects without reviewing each email.');
  const extensionNote=el('p',{class:'goal-extension',role:'status'});
  const checkExtension=config.outreachDraftsEnabled && config.extensionId && self===top;
  let checking=Boolean(checkExtension),needsUpdate=false;
  async function refreshExtension(){
    if(!checkExtension || signal.aborted || !active)return;
    checking=true;onChange();
    let ping;
    try{ping=await extensionMessage(config.extensionId,'orbit-installed-ping');}catch{}
    if(signal.aborted)return;
    checking=false;
    needsUpdate=needsOutreachUpdate(ping);
    if(needsUpdate)extensionNote.replaceChildren(outreachDownload(config),' ',outreachUpdateSteps);
    else if(!ping)extensionNote.replaceChildren(outreachDownload(config),' or enable Orbit in this Chrome profile. Your task will wait for authorization.');
    else extensionNote.textContent='In Orbit for Chrome, choose “Authorize this page for goal tasks” on LinkedIn or a company page.';
    if(active)onChange();
  }
  const files=taskDocuments({signal,initialIds:draft?.documentIds ?? pending?.documentIds ?? [],onChange(){
    if(signal.aborted || !active)return;
    consent.checked=false;
    onChange(true);
  }});
  files.options.append(limit);
  files.element.append(notice,permission);
  if(checkExtension)files.element.append(extensionNote);
  if(pending)warning.append('A previous Action Mode request might already exist. ',link('Check task history','#history'),
    pending.emailDelivery?.mode==='send'?' Re-select sending only if you intend to retry that same request.':'');
  target.addEventListener('input',()=>{consent.checked=false;onChange(true);});
  consent.addEventListener('change',()=>onChange());
  if(checkExtension)window.addEventListener('focus',()=>{if(!checking && !target.readOnly)void refreshExtension();},{signal});

  return {
    files,warning,
    get text(){return text;},
    get hasRequest(){return Boolean(pending);},
    setText(value){text=value;consent.checked=false;},
    activate(outcome){
      const entering=!active;
      active=Boolean(outcome);
      consent.checked=false;
      mode=outcome==='gmail'?'draft':outcome;
      if(active && entering && checkExtension){
        checking=true;
        queueMicrotask(refreshExtension);
      }
    },
    persist(){
      writeComposer(key,{goal:text,delivery:mode,targetCount:target.value,documentIds:files.ids,pending});
    },
    render(busy){
      const other=mode==='research',send=mode==='send';
      target.max=send?'20':'25';
      permission.hidden=!send;consent.required=send;consent.disabled=!send || busy;
      limit.hidden=other;target.disabled=other || busy;target.readOnly=busy;
      const count=target.valueAsNumber;
      const valid=Number.isInteger(count) && count>=1 && count<=Number(target.max);
      const cost=other?'Your instructions can authorize actions on the selected tab, including LinkedIn invitations. Review the action and limits before starting.':
        (valid?'':'Choose 1 to '+target.max+' recipients. ')+
        'Each new email address costs 3 credits, even if skipped. '+(send?'5 per confirmed send. Intermediate drafts are free.':'5 per confirmed Gmail draft.');
      if(notice.textContent!==cost)notice.textContent=cost;
      return {
        label:other?'Run browser task':send?'Start and send emails':'Start draft task',
        disabled:checking || needsUpdate || (!other && !valid) || (send && !consent.checked),
        assurance:other?'Only the tab you authorize can be used.':send?'Orbit will select recipients and send emails without further review.':'Orbit saves drafts in Gmail. Nothing is sent.'
      };
    },
    async start(){
      if(!active || checking || needsUpdate || !files.ready || (mode==='research' && !config.goalAgentEnabled))return;
      const body=buildGoalEmailRequest({goal:text,documentIds:files.ids,mode,count:target.valueAsNumber,
        sendEnabled:config.goalEmailSendEnabled===true,sendConsent:consent.checked,prior:pending,newId:()=>crypto.randomUUID()});
      // Keep the exact retry identity, never the authorization.
      pending={goal:body.goal,requestId:body.requestId,emailDelivery:body.emailDelivery,documentIds:body.documentIds};
      this.persist();
      const {task}=await api(endpoint,{method:'POST',body});
      if(signal.aborted)return;
      if(!validTaskId(task?.id) || task.kind!=='web_goal')throw Error('Orbit could not confirm the task.');
      sessionStorage.removeItem(legacyKey);
      clearComposer(key);
      window.dispatchEvent(new Event('orbit:balance-changed'));
      location.hash='task/'+task.id;
    },
    resetConsent(){consent.checked=false;}
  };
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
