import { draftConnection, emailIssue, foundPeople, lookingNow, roleOf } from './task-status.js';
import { draftWriting } from './draft-writing.js';
import { peopleFilter } from './people-filter.js';
import { extensionMessage, needsOutreachUpdate, outreachUpdateSteps, outreachDownload } from './browser-connection.js';
import { api } from './api.js';
import { readComposer } from './composer-draft.js';
import { buildGoalEmailRequest, confirmedGoalEmailCount, verifyReviewedTask } from './goal-email-preview.js';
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
  let mode='draft',active=false,route=null;
  const contactCost=el('p',{class:'goal-cost'},'Each LinkedIn message or invitation that goes out costs 5 credits.');
  const consent=input('',{type:'checkbox',autocomplete:'off'});
  const permission=el('label',{class:'check'},consent,'I authorize sending to the recipients Orbit selects without reviewing each email.');
  const extensionNote=el('p',{class:'goal-extension',role:'status'});
  const checkExtension=config.outreachDraftsEnabled && config.extensionId && self===top;
  let checking=Boolean(checkExtension),needsUpdate=false,installed;
  async function refreshExtension(){
    if(!checkExtension || signal.aborted || !active)return;
    checking=true;onChange();
    let ping;
    try{ping=await extensionMessage(config.extensionId,'orbit-installed-ping');}catch{}
    if(signal.aborted)return;
    checking=false;installed=ping?.releaseId;
    needsUpdate=needsOutreachUpdate(ping);
    if(needsUpdate)extensionNote.replaceChildren(outreachDownload(config),' ',outreachUpdateSteps);
    else if(!ping)extensionNote.replaceChildren(outreachDownload(config),' or enable Orbit in this Chrome profile. Your task will wait for authorization.');
    // Chrome, LinkedIn and Gmail have their own page before the start.
    else extensionNote.textContent=ping.outreachWindow>=1?mode==='action'?'Orbit for Chrome is installed. After you start, one click connects Chrome and opens LinkedIn.':'':'Orbit for Chrome is installed. After you start, connect Chrome from the task page.';
    if(active)onChange();
  }
  const element=el('fieldset',{class:'delivery-settings'},contactCost,permission,checkExtension?extensionNote:null);
  consent.addEventListener('change',()=>onChange());
  if(checkExtension)window.addEventListener('focus',()=>{if(!checking && !element.disabled)void refreshExtension();},{signal});

  return {
    element,
    snapshot(){return {pending};},
    activate(outcome,reviewed=null){
      const entering=!active;
      active=Boolean(outcome);
      route=reviewed;
      consent.checked=false;
      mode=outcome==='gmail'?'draft':outcome;
      if(active && entering && checkExtension){
        checking=true;
        queueMicrotask(refreshExtension);
      }
    },
    render(busy){
      const acting=mode==='action',send=mode==='send';
      permission.hidden=!send;consent.required=send;consent.disabled=!send || busy;
      contactCost.hidden=!acting || route?.permission!=='send_authorized';
      return {
        label:acting?'Continue in Action mode':send?'Start Orbit':'Start with drafts',
        disabled:checking || needsUpdate || (acting && !route) || (send && !consent.checked),
        assurance:acting?'':send?'Orbit selects recipients and sends emails from your Gmail without further review.':'Also writes each email and saves it to your Gmail drafts. Nothing is sent.'
      };
    },
    async start(goal,documentIds,count,options){
      const acting=mode==='action';
      if(!active || checking || needsUpdate || (acting && (!route || !config.goalAgentEnabled)))return;
      const body=buildGoalEmailRequest({goal,documentIds,mode,count,desktop:config.desktopOutreachEnabled===true,...options,
        ...(acting?{deliverable:route.deliverable}:{}),
        sendEnabled:config.goalEmailSendEnabled===true,sendConsent:consent.checked,prior:pending,newId:()=>crypto.randomUUID()});
      // Keep the exact retry identity, never the authorization.
      pending={...body};
      delete pending.sendConsent;
      onChange(true);
      // Drafts are written in this browser, which a new person has not connected yet.
      const {task}=await api(endpoint,{method:'POST',body:mode==='draft' && installed?{...body,releaseId:installed}:body});
      if(signal.aborted)return;
      if(!validTaskId(task?.id) || task.kind!=='web_goal')throw Error('Orbit could not confirm the task.');
      verifyReviewedTask(task,body,route?.permission);
      return task;
    },
    resetConsent(){consent.checked=false;}
  };
}

export const hasReview=task=>task.kind==='web_goal' && task.status==='paused_user' && task.pendingBrowserAction?.status==='pending';
const reasonText={
  not_found:'', // The status already says it.
  address_undecided:'The company’s mail server hasn’t confirmed this address yet.',
  inconclusive:'No verified email address was found.',employer_mismatch:'The email found does not belong to their current employer.',
  provider_error:'The email lookup didn’t respond this time.',provider_opt_out:'This person asked not to share their work email.',
  no_current_employer_on_profile:'Their profile doesn’t show a current employer.',
  person_limit_reached:'Skipped: other Orbit users contacted this person recently.',
  email_not_verified:'No verified email address was found.',no_verified_address:'No verified email address was found.',
  employer_domain_mismatch:'The email found does not belong to their current employer.',
  prior_contact_or_exclusion:'Skipped: you have contacted this person before or excluded them.',
  recipient_excluded:'Skipped: this person is on your exclusion list.',duplicate_recipient:'Skipped: you already have an email or draft for this person.',
  invalid_recipient_evidence:'Skipped: Orbit could not confirm who this person is.',
  email_target_reached:'Skipped: the task already reached its email count.',
  email_receipt_missing:'Gmail did not confirm this email yet.',send_receipt_pending:'Gmail did not confirm this email yet.',
  gmail_reconnect_required:'Gmail is no longer connected, so this email isn’t finished.',
  email_operation_in_progress:'Still working on this email.',recipient_operation_in_progress:'Still working on this email.',
  missing_consent:'Missing consent.'
};
function friendlyReason(reason,fallback=''){
  const code=String(reason||'').trim();
  if(!code)return '';
  const key=code.toLowerCase().replace(/[\s-]+/g,'_');
  if(Object.hasOwn(reasonText,key))return reasonText[key];
  if(fallback)return fallback;
  const words=code.replace(/[_-]+/g,' ').toLowerCase();
  return words.charAt(0).toUpperCase()+words.slice(1)+'.';
}
const activeStates=['queued','running','paused_browser','paused_user','paused_attention'];

const initials=name=>String(name||'?').trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]||'').join('').toUpperCase();
const gmailUrl=(thread,mailbox)=>'https://mail.google.com/mail/'+(mailbox?'?authuser='+encodeURIComponent(mailbox):'')+'#all/'+encodeURIComponent(thread);
// A draft written on Gmail's page has no address of its own; its recipient finds it.
const writtenOnPage=receipt=>String(receipt.messageId).startsWith('msg-a:');
const pageDraftUrl=draft=>'https://mail.google.com/mail/'+(draft?.approvedMailbox?'?authuser='+encodeURIComponent(draft.approvedMailbox):'')+
  (draft?.recipient?'#search/'+encodeURIComponent('in:drafts to:'+draft.recipient):'#drafts');

function peopleHeader(task){
  const state=['running','queued'].includes(task.status)?'Live':task.status?.startsWith('paused_')?'Paused':
    task.status==='completed'?'Complete':'Ended';
  const count=foundPeople(task).length;
  return el('header',{class:'people-header'},el('h2',{},'People found',el('small',{},' '+count)),
    el('span',{class:'people-state','data-live':String(state==='Live')},state));
}

function lookingCard(person){
  const card=el('section',{class:'looking-now','aria-label':'Looking at now'},
    el('span',{class:'person-initials','aria-hidden':'true'},person.name?initials(person.name):''),
    el('div',{},el('small',{},'Looking at now'),el('h3',{},person.name || 'A LinkedIn profile'),
      muted(roleOf(person,' · ') || 'Reading the profile…')),
    el('span',{class:'writing-badge'},'Live'));
  return card;
}

// Everyone Orbit read and did not write to, so a quiet stretch never looks stuck.
const openReviewed=new Set();
function reviewedOthers(task,path){
  const people=(task.reviewedPeople || []).filter(person=>['skip','unconfirmed'].includes(person.decision)).reverse();
  if(!people.length)return null;
  const list=el('details',{class:'reviewed-others',open:openReviewed.has(path)},el('summary',{},'Not a match · '+people.length),
    ...people.map(person=>el('div',{},el('strong',{},person.name || 'LinkedIn member'),
      muted([person.title,person.company].filter(Boolean).join(' · ')),
      muted(person.decision==='unconfirmed'?'Orbit couldn’t confirm this person from their profile.':person.reason || ''))));
  list.addEventListener('toggle',()=>{if(list.isConnected)openReviewed[list.open?'add':'delete'](path);});
  return list;
}

// Per task: people and statuses already shown, so only real changes animate.
const shownRows=new Map();
export function emailResults(task,path,signal){
  const email=task.goalContract?.emailDelivery, state=task.agentState || {};
  const receipts=Array.isArray(state.emailOutcomes)?state.emailOutcomes:[];
  const panel=el('section',{class:'native-people action-results','aria-label':'Email receipts'},peopleHeader(task));
  const confirmed=confirmedGoalEmailCount(receipts,email.mode);
  const connection=draftConnection(task);
  const active=activeStates.includes(task.status);
  panel.append(el('p',{class:'action-tally',role:'status'},String(confirmed)+(Number(email.targetCount)>0?' / '+email.targetCount:'')+
    (email.mode==='send'?' emails sent':' Gmail drafts confirmed')+(task.gmailAccount?' in '+task.gmailAccount:'')));
  const writing=draftWriting(task,path,signal);
  if(writing)panel.append(writing);
  const looking=lookingNow(task);
  if(looking && !looking.decided && !(writing && writing.dataset.stage!=='saved'))panel.append(lookingCard(looking));
  // A finished task short of its count says why and what to do next.
  if(!active && confirmed<email.targetCount){
    const counts={};
    for(const r of receipts)if(r?.status && !['draft_saved','sent'].includes(r.status))counts[r.status]=(counts[r.status]||0)+1;
    const plural=(n,one,many)=>n+(n===1?' person '+one:' people '+many);
    const parts=[[counts.not_found,'had no verified email','had no verified email'],
      [(counts.blocked||0)+(counts.withheld||0),'was skipped','were skipped'],
      [(counts.uncertain||0)+(counts.failed||0),'needs a check in Gmail','need a check in Gmail'],
      [counts.review_required,'needs your review','need your review']]
      .filter(([n])=>n>0).map(([n,one,many])=>plural(n,one,many));
    const why=task.status==='stopped'?'You stopped this task.':task.status==='failed'?'The task stopped because of an error.':
      'Orbit could not find enough people it could verify.';
    panel.append(el('p',{class:'action-summary'},why+(parts.length?' '+parts.join(', ')+'.':'')+
      ' You can start a new task with a broader goal to reach more people.'));
  }
  const people=foundPeople(task),started=new Set((task.people || []).map(person=>person.profileUrl));
  const filter=peopleFilter({signal,key:path}),items=[],gmailLinks=[],pageLinks=[];
  filter.mount(panel);
  const nextRows=new Map();
  for(const person of people){
    const matches=receipts.filter(r=>person.profileUrl && r?.profileUrl===person.profileUrl);
    const result=matches.at(-1);
    const verified=confirmedGoalEmailCount(matches,email.mode)>0;
    const why=verified?'':emailIssue(result?.reason,task.gmailAccount);
    const issue=why?({CREDITS_REQUIRED:'Out of credits',GMAIL_DRAFT_NEEDS_CHECK:'Check Gmail'})[result.reason] || 'Needs attention':
      connection && (!result || result.status==='uncertain') &&
      ({reconnect:'Waiting for Gmail reconnection',confirm:'Waiting for account confirmation',locked:'Gmail confirmation needed'})[connection.status];
    // Orbit asks the mail server again between two people.
    const asking=active && result?.askAgainAt>0;
    const status=verified?(email.mode==='send'?'Sent':'Draft saved'):issue || asking && 'Checking again soon' ||
      ({not_found:'Email not found',review_required:'Review needed',blocked:'Skipped',
        uncertain:'Check Gmail',failed:'Failed',withheld:'Withheld',
        draft_saved:confirmedGoalEmailCount(matches,'draft')?'Draft saved, not sent':'Draft confirmation missing',
        sent:confirmedGoalEmailCount(matches,'send')?'Sent, not counted as a draft':'Send confirmation missing'})[result?.status] ||
        (active?(result?'Working on it':started.has(person.profileUrl)?'Not started yet':'Email next'):'Not reached');
    const tone=verified?'done':asking?'progress':issue || ['not_found','blocked','uncertain','failed','review_required','withheld','draft_saved','sent'].includes(result?.status)?'attention':
      active && result?'progress':'muted';
    const note=why || (!verified && !issue && result?.reason?friendlyReason(result.reason,'Review this recipient before continuing.'):'');
    const seen=shownRows.get(path),key=person.profileUrl || person.name || '';
    nextRows.set(key,status);
    const item=el('article',{class:'person-row'+(seen && !seen.has(key)?' row-new':''),'data-tone':tone},
      el('span',{class:'person-initials','aria-hidden':'true'},initials(person.name)),
      el('h3',{},person.name || 'Recipient'),muted([person.title,person.company].filter(Boolean).join(' · ')),
      el('strong',{class:'person-status'},status),note?muted(note):null,
      // The address was worked out from the company's format, not confirmed.
      result?.status==='draft_saved' && result.emailStatus==='guessed'?muted('Email address not verified. Check it before you send.'):null);
    try{
      const url=new URL(person.sourceUrl);
      if(url.protocol==='https:' && !url.username && !url.password)item.append(link('Research source',url.href));
    }catch{}
    for(const a of item.querySelectorAll('a')){a.target='_blank';a.rel='noopener noreferrer';}
    // Gmail confirmed this message, so it can be opened directly.
    const receipt=matches.find(r=>confirmedGoalEmailCount([r],email.mode)>0);
    if(receipt){
      const onPage=writtenOnPage(receipt);
      const open=link('Open in Gmail ↗',onPage?pageDraftUrl():gmailUrl(receipt.threadId));
      open.className='person-gmail';open.target='_blank';open.rel='noopener noreferrer';
      if(onPage)pageLinks.push([open,person.profileUrl]);else gmailLinks.push([open,receipt.threadId]);
      item.append(open);
    }
    // Only offer the email when one may have been written for this person.
    if(person.profileUrl && (verified || ['uncertain','review_required','failed'].includes(result?.status))){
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
      !asking && ['blocked','uncertain','failed','review_required','not_found','withheld'].includes(result?.status)?'Needs attention':'Unconfirmed';
    if(seen?.has(key) && seen.get(key)!==status)item.querySelector('.person-status')?.classList.add('status-changed');
    items.push({node:item,person,tags:[label],rank:verified?0:tone==='progress'?1:tone==='attention'?2:3});
  }
  // Finished drafts come first; the rest keep the order Orbit found them.
  items.sort((a,b)=>a.rank-b.rank);
  for(const {node} of items)panel.append(node);
  if(!shownRows.has(path) && people.length)panel.classList.add('rows-arrive');
  shownRows.set(path,nextRows);
  filter.update(items);
  // Point the Gmail links at the connected mailbox when several are signed in.
  if(gmailLinks.length)void api('/api/tracker/gmail-agent/capability',{signal}).then(capability=>{
    if(capability?.email)for(const [open,thread] of gmailLinks)open.href=gmailUrl(thread,capability.email);
  }).catch(()=>{});
  if(pageLinks.length)void api(path+'/outreach',{signal}).then(({drafts})=>{
    for(const [open,profile] of pageLinks)open.href=pageDraftUrl(drafts.find(row=>row.profileUrl===profile));
  }).catch(()=>{});
  // Read, but not decided yet. They are not counted as found.
  const reviewing=task.status==='running'?(task.reviewedPeople || []).filter(person=>!person.decision && !started.has(person.profileUrl) &&
    person.profileUrl!==(looking && !looking.decided?looking.profileUrl:null)).reverse():[];
  for(const person of reviewing)panel.append(el('article',{class:'person-row','data-tone':'muted'},
    el('span',{class:'person-initials','aria-hidden':'true'},initials(person.name)),el('h3',{},person.name || 'LinkedIn member'),
    muted(roleOf(person,' · ')),el('strong',{class:'person-status'},'Reviewing')));
  const others=reviewedOthers(task,path);
  if(others)panel.append(others);
  if(!people.length && !others && !looking && !reviewing.length)panel.append(muted(confirmed?'Confirmed delivery details are unavailable.':
    active?'People will appear here as Orbit finds them.':'No people were saved for this task.'));
  // Browser plans and model summaries are instructions, never email receipts.
  return panel;
}
