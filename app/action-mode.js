import { peopleFilter } from './people-filter.js';
import { extensionMessage, needsOutreachUpdate, outreachUpdateSteps, outreachDownload } from './browser-connection.js';
import { api } from './api.js';
import { readComposer } from './composer-draft.js';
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

// A bookmark may restore a separate pre-migration draft. Choosing a result in
// review must never swap out the author's words or attach another task's files.
export function previousGoal(owner){
  const saved=migrateActionEditor(owner);
  const legacyKey='orbit.web.pending-task.'+owner+'.cold-email.goal';
  let pending=saved?.pending;
  try{pending??=JSON.parse(sessionStorage.getItem(legacyKey));}catch{}
  if(!saved && !pending)return null;
  return {...saved,goal:saved?.goal ?? pending?.goal,documentIds:saved?.documentIds ?? pending?.documentIds,pending};
}

export function goalControls(ctx,draft,onChange){
  const {config,signal}=ctx;
  if(!actionEnabled(config))return null;
  let pending=draft?.pending;
  if(pending && typeof pending==='object')delete pending.sendConsent;
  let mode='draft',active=false;
  const initialCount=config.outreachDraftsEnabled?'':'1';
  const target=input(String(draft?.targetCount ?? pending?.emailDelivery?.targetCount ?? initialCount),
    {type:'number',min:1,max:25,step:1,required:true,autocomplete:'off','aria-label':'Maximum recipients'});
  const resultLabel=document.createTextNode('');
  const result=el('p',{class:'review-result'},el('span',{},'Result:'),' ',resultLabel);
  const preset=el('select',{class:'review-count-select','aria-label':'How many people',autocomplete:'off'});
  const range=el('small',{});
  const custom=el('span',{class:'review-count-custom'},target,range);
  const limit=el('div',{class:'review-count-row'},el('span',{class:'review-count-label'},'How many people'),preset,custom);
  let customCount=draft?.customCount===true || !['10','25'].includes(target.value);
  const quantity=el('span',{'aria-live':'polite'});
  const balance=el('span',{'aria-live':'polite'});
  const notice=el('span',{class:'goal-cost'});
  const limits=el('div',{class:'task-limits',role:'group','aria-label':'Task limits'},quantity,balance,notice);
  const browserNote=el('p',{class:'goal-cost'},'Your instructions can authorize actions on the selected tab, including LinkedIn invitations. Review the action and limits before starting.');
  function showBalance(){
    const {remaining,reserved}=ctx.account?.credits ?? {};
    if(!navigator.onLine || ctx.balanceUnavailable?.() || !Number.isFinite(remaining)){
      balance.replaceChildren(link('Check credit balance','#billing'));
      return;
    }
    balance.replaceChildren(el('strong',{},remaining.toLocaleString()),' credits available',
      Number.isFinite(reserved) && reserved>0?' · '+reserved.toLocaleString()+' reserved':'');
  }
  for(const event of ['orbit:balance-updated','offline','online'])window.addEventListener(event,showBalance,{signal});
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
  const element=el('fieldset',{class:'delivery-settings'},result,limit,limits,browserNote,permission,checkExtension?extensionNote:null);
  preset.addEventListener('change',()=>{
    consent.checked=false;
    customCount=preset.value==='custom';
    if(!customCount)target.value=preset.value;
    onChange(true);
    if(customCount)target.focus();
  });
  target.addEventListener('input',()=>{consent.checked=false;onChange(true);});
  consent.addEventListener('change',()=>onChange());
  if(checkExtension)window.addEventListener('focus',()=>{if(!checking && !target.readOnly)void refreshExtension();},{signal});

  return {
    element,
    snapshot(){return {targetCount:target.value,customCount,pending};},
    activate(outcome){
      const entering=!active;
      active=Boolean(outcome);
      consent.checked=false;
      mode=outcome==='gmail'?'draft':outcome;
      if(active && mode!=='research'){
        const maximum=mode==='send'?'20':'25';
        target.max=maximum;
        range.textContent='1–'+maximum+' people';
        preset.replaceChildren(...['10',maximum].map(value=>el('option',{value},value+' people')),
          el('option',{value:'custom'},'Custom number'));
        // Never silently change a reviewed limit when switching from draft to send.
        if(!['10',maximum].includes(target.value))customCount=true;
        showBalance();
      }
      if(active && entering && checkExtension){
        checking=true;
        queueMicrotask(refreshExtension);
      }
    },
    render(busy){
      const other=mode==='research',send=mode==='send';
      permission.hidden=!send;consent.required=send;consent.disabled=!send || busy;
      result.hidden=limit.hidden=limits.hidden=other;
      browserNote.hidden=!other;
      resultLabel.nodeValue=send?'Emails sent':'Gmail drafts';
      preset.disabled=other || busy;
      preset.value=customCount?'custom':target.value;
      custom.hidden=!customCount;
      target.disabled=other || busy || !customCount;target.readOnly=busy;
      const count=target.valueAsNumber;
      const valid=Number.isInteger(count) && count>=1 && count<=Number(target.max);
      target.setAttribute('aria-invalid',String(!valid && target.value!==''));
      const unit=send?'email':'draft';
      const summary=valid?'Up to '+count+' '+unit+(count===1?'':'s'):'Choose 1 to '+target.max+' recipients.';
      if(quantity.textContent!==summary){
        if(valid)quantity.replaceChildren('Up to ',el('strong',{},count),' '+unit+(count===1?'':'s'));
        else quantity.textContent=summary;
      }
      const cost='Each new email address costs 3 credits, even if skipped. '+(send?'5 per confirmed send. Intermediate drafts are free.':'5 per confirmed Gmail draft.');
      if(notice.textContent!==cost)notice.textContent=cost;
      return {
        label:other?'Start task':send?'Start Orbit':'Start with drafts',
        disabled:checking || needsUpdate || (!other && !valid) || (send && !consent.checked),
        assurance:other?'Only the tab you authorize can be used.':send?'Orbit selects recipients and sends emails from your Gmail without further review.':'Also writes each email and saves it to your Gmail drafts. Nothing is sent.'
      };
    },
    async start(goal,documentIds){
      if(!active || checking || needsUpdate || (mode==='research' && !config.goalAgentEnabled))return;
      const body=buildGoalEmailRequest({goal,documentIds,mode,count:target.valueAsNumber,
        sendEnabled:config.goalEmailSendEnabled===true,sendConsent:consent.checked,prior:pending,newId:()=>crypto.randomUUID()});
      // Keep the exact retry identity, never the authorization.
      pending={goal:body.goal,requestId:body.requestId,emailDelivery:body.emailDelivery,documentIds:body.documentIds};
      onChange(true);
      const {task}=await api(endpoint,{method:'POST',body});
      if(signal.aborted)return;
      if(!validTaskId(task?.id) || task.kind!=='web_goal')throw Error('Orbit could not confirm the task.');
      return task;
    },
    resetCount(){target.value=initialCount;customCount=true;consent.checked=false;},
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
