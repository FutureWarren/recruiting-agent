import { peopleIn } from './goal-count.js';
import { offerProfileReminder } from './profile-reminder.js';
import { confirmedGoalEmailCount, reviewedName, sameReviewedOptions, verifyReviewedTask } from './goal-email-preview.js';
import { creditPrices } from './credit-prices.js';
import { emailBudget, reviewHeading, taskCriteria, taskPreferences, reviewCount } from './task-review.js';
import { taskDocuments } from './task-documents.js';
import { peopleFilter } from './people-filter.js';
import { actionEnabled, previousGoal, goalControls, emailResults, hasReview } from './action-mode.js';
import { actionDescriptions, actionRoute, isActionTask, outcomeCounts } from './action-outcomes.js';
import { actionPanel, actionReview } from './action-panel.js';
import { connectAccounts } from './connect-accounts.js';
import { releaseAccepted } from './release-compat.js';
import { outreachConnection, connectChromeForOutreach, extensionMessage } from './browser-connection.js';
import { clearComposer, readComposer, writeComposer } from './composer-draft.js';
import { jobTask } from './jobs.js';
import { validTaskId } from './task-return.js';
import { writingNow } from './draft-writing.js';
import { draftConnection, submitted, statusText, statusDetail, outOfCredits, sendingLostGmail, waitsForLinkedIn, productName, progressText, needsRefresh, personCount, preparingOutreach, isActiveTask, runResult } from './task-status.js';
import { observeTasks, taskControls } from './task-controls.js';
import { taskFeedback } from './task-feedback.js';
import { saveWorkspaceGoal } from './saved-goals.js';
import { deferFirstRun, readFirstRun } from './first-run.js';
import { firstEmailControl, firstEmailOffered, guidesFirstEmail, outreachCard, startedEmails } from './first-email.js';
import { lookupOutcome, lookupRequestMessage, preparationEmailMessage, withheldMessage } from './email-lookup.js';
import { api, resultKey } from './api.js';
import { reviewedSend } from './mail-actions.js';
import { clearApplicationHandoff, linkApplication, readApplicationHandoff, settleApplicationHandoff } from './application-handoff.js';
import { h, el, card, field, area, input, link, action, muted, announce, personLink } from './ui.js';

const taskBase='/api/workspace/tasks';
const balanceChanged=()=>window.dispatchEvent(new Event('orbit:balance-changed'));

// A goal that asks for emails opens on Draft, never on Send: sending stays an
// explicit choice. Research stays the default for every other goal.
const NO_EMAIL=/^\s*(?:please\s+)?(?:do not|don't|dont|never|no|without|avoid|not)\b|^\s*(?:不要|别|不用|无需|不必|禁止|请勿|先别)/iu;
export function goalAsksForEmail(text){
  return String(text||'').normalize('NFKC').replace(/[‘’]/g,"'").split(/[,.;!?\n，。；！？]+|\s+(?:but|instead|rather than)\s+/iu)
    .some(clause=>!NO_EMAIL.test(clause) &&
      (/\b(?:cold[- ]?e-?mails?|e-?mail (?:them|him|her|each|every|all)|draft\b[^.;!?]{0,40}\be-?mails?|send\b[^.;!?]{0,40}\be-?mails?|write\b[^.;!?]{0,40}\be-?mails?|reach out\b[^.;!?]{0,40}\b(?:by|via|over) e-?mail|(?:gmail|e-?mail) drafts?|drafts?\b[^.;!?]{0,20}\b(?:in|to|into) (?:my )?gmail)\b/iu.test(clause) ||
       /^\s*(?:please\s+)?reach out\b(?!.*\b(?:linkedin|messages?|dms?|invit\w*|connect\w*)\b)/iu.test(clause) ||
       /(?:发|写|起草|草拟|撰写|发送).{0,12}(?:邮件|冷邮件)|冷邮件|(?:存|写|保存).{0,12}草稿/u.test(clause)));
}
function taskDate(value,short=false){
  const date=new Date(value);
  if(!value || !Number.isFinite(date.valueOf()))return null;
  return el('time',{datetime:date.toISOString(),title:date.toLocaleString()},
    date.toLocaleDateString(undefined,{year:short?undefined:'numeric',month:'short',day:'numeric'}));
}

export function taskRow(task) {
  const date=taskDate(task.createdAt),progress=progressText(task);
  return el('a',{class:'row task-row feature-row',href:'#task/'+encodeURIComponent(task.id)},
    el('div',{},el('strong',{},task.name || task.goal || 'Untitled task'),
      el('small',{},productName(task),progress && progress!==productName(task)?' · '+progress:null,date?' · ':null,date)),
    el('span',{class:'task-status','data-state':task.status},statusText(task)));
}

// Keep the full prompt in the accessible name and detail view, not in a multi-line feed.
function recentRow(task) {
  const date=taskDate(task.createdAt,true);
  const name=task.name?.trim() || task.goal || 'Untitled task';
  const progress=progressText(task);
  const status=statusText(task);
  const icon=task.status==='running'?'working':task.status?.startsWith('paused_')?'paused':'document';
  return el('a',{class:'recent-work-row',href:'#task/'+encodeURIComponent(task.id),title:task.goal || name},
    el('span',{class:'recent-work-icon','data-icon':icon,'aria-hidden':'true'}),
    el('span',{},el('strong',{},name),el('small',{},status,
      progress && progress!==status && progress!==productName(task)?' · '+progress:null,date?' · ':null,date)),
    el('span',{'aria-hidden':'true'},'→'));
}

function updateList(list,tasks,empty,row=taskRow) {
  const focused=list.contains(document.activeElement)?document.activeElement.hash:null;
  list.replaceChildren(...(tasks.length?tasks.map(row):[muted(empty)]));
  if(focused)[...list.querySelectorAll('a')].find(a=>a.hash===focused)?.focus({preventScroll:true});
}

function taskListNotice(node,stale,retry) {
  node.replaceChildren();
  if(stale)node.append('Couldn’t refresh task history. ',action('Try again',retry,true));
}

// The first page also drives the navigation status. Do not block the editor on
// history or automatically walk an account's entire archive.
export function recentActivity(ctx,{title,label,empty,matches,compact=false}) {
  const list=el('div',{class:'native-task-list'});
  const status=el('div',{class:'history-status',role:'status'},'Loading recent activity…');
  const section=el('section',{class:'native-recent','aria-label':label},
    el('header',{},el('h2',{},title),link('View history ↗','#history')),status,list);
  let tasks=[],signature;
  observeTasks(ctx.signal,(page,stale,retry)=>{
    taskListNotice(status,stale,retry);
    if(!page)return;
    tasks=page.tasks.filter(matches).slice(0,3);
    const next=JSON.stringify(tasks.map(t=>[t.id,statusText(t),progressText(t),t.goal,t.name,t.createdAt]));
    if(next===signature)return;
    signature=next;
    updateList(list,tasks,page.nextCursor?'Open history to see earlier tasks.':empty,compact?recentRow:taskRow);
  });
  return {section,get tasks(){return tasks;}};
}

function readEditor(key) {
  try {
    const value=JSON.parse(sessionStorage.getItem(key));
    return typeof value?.goal==='string' ? value : null;
  } catch {return null;}
}

// Preserve the exact signed scope across drafts and receipt retries. Older
// planners returned neither field. This composer cannot authorize invitations.
function signedFields(plan,desktop=false) {
  const fields={qualificationCriteria:plan.qualificationCriteria,planSignature:plan.planSignature};
  if(!desktop && plan.requestedAction===undefined && plan.targetCount===undefined)return fields;
  if(!['people_research','email_outreach'].includes(plan.requestedAction) || !Number.isInteger(plan.targetCount) ||
      plan.targetCount<1 || plan.targetCount>(desktop?200:1))
    throw Error('This search supports people research and email outreach. Change your goal and suggest terms again.');
  return {...fields,requestedAction:plan.requestedAction,targetCount:plan.targetCount};
}

export async function outreachPage(ctx,{initialAction=false}={}) {
  const {owner,config,profile,signal}=ctx;
  const desktop=config.desktopOutreachEnabled===true;
  const signedReview=desktop && config.plannerEnabled;
  const activity=recentActivity(ctx,{label:'Recent outreach',title:'Pick up where you left off',compact:true,
    matches:task=>!task.kind || ['web_people_search','web_goal'].includes(task.kind),empty:'Your first people search will appear here.'});
  const oldKey='orbit.web.pending-task.'+owner;
  const key=oldKey+'.cold-email';
  const reuseKey='orbit.web.reuse.'+owner;
  const reusedGoal=sessionStorage.getItem(reuseKey);
  const handoff=window.OrbitNetworkingBridge?.read()?.goal;
  const savedApplication=readApplicationHandoff(owner);
  // Old bookmarks can recover an independent draft. Once open, this task
  // always keeps the same authored goal and documents, whichever mode is chosen.
  const oldGoal=actionEnabled(config)?previousGoal(owner):null;
  const fromBookmark=initialAction && actionEnabled(config) && !handoff && !reusedGoal;
  const editorKey=(fromBookmark?'orbit.web.action-editor.':'orbit.web.cold-email-editor.')+owner;
  const saved=fromBookmark?oldGoal:readComposer(editorKey);
  const editor=!fromBookmark && saved?.unified?null:saved;
  const restored=editor || (!fromBookmark && (readEditor(key) || readEditor(oldKey)));
  // Asked for from one application just now: that is what this page is about.
  const asked=savedApplication?.fresh && !reusedGoal && !handoff?savedApplication:null;
  if(asked)settleApplicationHandoff(owner);
  const initialGoal=reusedGoal || handoff || asked?.goal || restored?.goal || (!fromBookmark && savedApplication?.goal) || '';
  const sameGoal=!reusedGoal && !handoff && restored?.goal===initialGoal ? restored : null;
  let receipt=restored?.requestId?restored:restored?.searchReceipt;
  const options=sameGoal?.goalOptions ?? (fromBookmark?sameGoal:null);
  // Older composers initialized the Gmail limit to an empty string even for
  // untouched research drafts. Preserve an actual selection or pending retry.
  const emptyLegacyCount=desktop && options?.targetCount==='' && options.explicitCount===undefined &&
    !options.pending && !receipt;
  const delivery=goalControls(ctx,options,persist=>{
    if(signal.aborted)return;
    renderForm();
    if(persist)rememberEditor();
  });
  const count=reviewCount(ctx,emptyLegacyCount?null:options ?? (desktop?sameGoal:null),commit=>{
    if(signal.aborted)return;
    scopeChanged();
    if(signedReview && commit)ensurePlan();
  },()=>desktop?peopleIn(goal.value):null);
  let plan=sameGoal?.planSignature && Array.isArray(sameGoal.qualificationCriteria) && sameGoal.query
    ? {goal:initialGoal.trim(),query:sameGoal.query,campaignName:sameGoal.campaignName,qualificationCriteria:sameGoal.qualificationCriteria,planSignature:sameGoal.planSignature,requestedAction:sameGoal.requestedAction,targetCount:sameGoal.targetCount}
    : null;
  let needsPlan=Boolean(sameGoal?.needsPlan);
  if(plan){
    try{signedFields(plan,desktop);}
    catch{plan=null;needsPlan=true;}
  }
  let basePlan=plan;
  let plannedCount=!emptyLegacyCount && (sameGoal?.plannedCount ?? Boolean(plan));
  const initialQuery=sameGoal?.query || (!restored && !fromBookmark && initialGoal===savedApplication?.goal?savedApplication?.query:'') || '';
  let customQuery=sameGoal?.customQuery ?? Boolean(initialQuery && !sameGoal?.planSignature);
  const goal=area(initialGoal,{id:'outreach-goal',required:true,maxlength:delivery || signedReview?8000:500,rows:3,
    placeholder:'e.g. Find NYU alumni in investment banking for coffee chats',
    'aria-label':'Your task. Who do you want to reach?', 'aria-describedby':'outreach-audience-help'});
  let goalWas=initialGoal;
  if(desktop && !count.explicit && count.stated && !receipt)count.reset();
  const keywords=input(initialQuery,{maxlength:signedReview?200:500,required:!config.plannerEnabled,placeholder:'e.g. NYU alumni climate tech New York'});
  const planPreview=el('ul',{class:'review-chips','aria-label':'Requested profile criteria'});
  const assurance=el('p',{class:'native-task-assurance'});
  const canPrepare=Boolean(config.outreachPreparationEnabled && (config.plannerEnabled || plan));
  const initialMode=sameGoal?.outcome || (sameGoal?.prepareOutreach?'draft':fromBookmark||goalAsksForEmail(initialGoal)?emailDefault():'people');
  let outcome=initialMode==='send'?'gmail':initialMode;
  let reviewedGoal=null,editing=false,pickedGoal=sameGoal?.pickedGoal??null;
  // Desktop's Action mode is for every goal that is neither an email nor a
  // people search. The goal itself decides that; nobody has to pick it.
  const actionAvailable=Boolean(delivery) && config.goalAgentEnabled===true;
  let route=actionAvailable?actionRoute(sameGoal?.route,initialGoal.trim()):null,readGoal=null;
  const willPrepare=()=>outcome==='draft';
  const acting=()=>outcome==='action';
  const isDelivery=()=>Boolean(delivery && outcome!=='people' && !willPrepare());
  const modes=[['people','Research']];
  if(delivery || canPrepare)modes.push([delivery?'gmail':'draft','Draft']);
  if(delivery && config.goalEmailSendEnabled===true)modes.push(['send','Send']);
  if(!modes.some(([value])=>value===outcome) && !(willPrepare() && canPrepare) && !(acting() && route))outcome='people';
  function scopeChanged(){
    delivery?.resetConsent();
    preflight.replaceChildren();
    rememberEditor();renderForm();
  }
  function returnToReview(){
    if(rememberEditor())sessionStorage.setItem(editorKey+'.returnReview','true');
  }
  const heading=reviewHeading(desktop,sameGoal?.taskName,scopeChanged);
  const preferences=taskPreferences({ctx,saved:sameGoal?.outreach,canPrepare,canDeliver:Boolean(delivery),
    onDestination:choose,onChange:scopeChanged,onProfile:returnToReview});
  const gmail=connectAccounts(ctx,{chosen:sameGoal?.gmailAccount || '',onChange:save=>{
    if(signal.aborted)return;
    renderForm();
    if(save)rememberEditor();
  }});
  const emailMode=()=>['gmail','send','draft'].includes(outcome);
  const requestOptions=()=>desktop?{name:reviewedName(heading.value),...(emailMode()?preferences.reviewed():{})}:{};
  function planScope(){
    return {requestedAction:willPrepare()?'email_outreach':'people_research',targetCount:count.value};
  }
  function needsSignedPlan(){
    return signedReview && !acting();
  }
  function currentPlan(){
    if(!plan || plan.goal!==reviewedGoal || plan.query!==keywords.value.trim())return false;
    const scope=planScope();
    return !signedReview || (scope.targetCount===plan.targetCount && scope.requestedAction===plan.requestedAction);
  }
  const outcomes=el('div',{class:'outreach-outcomes',role:'group','aria-label':'Task outcome',hidden:modes.length<2});
  const radios=modes.map(([value,label])=>{
    const radio=input(value,{type:'radio',name:'outcome',autocomplete:'off',onchange:()=>{pickedGoal=goal.value.trim();choose(value);}});
    outcomes.append(el('label',{},radio,el('span',{},label)));
    return radio;
  });
  const tooLong=()=>goal.value.trim().length>500;
  const searchTooLong=()=>tooLong() && !signedReview;
  const lengthNote=el('p',{class:'task-inline-error',role:'status'});
  const savedHint=el('small',{role:'status'});
  const background=!profile?.name || !profile?.goal?link('Add your background →','#profile'):null;
  const queryHint=el('small',{'aria-hidden':'true'});
  const prompt=el('div',{class:'native-task-part'},el('div',{class:'composer-heading'},el('label',{for:goal.id},'Your task')),goal);
  const form=el('form',{class:'native-task-editor'},prompt);
  const settings=el('div',{class:'native-task-settings'});
  const queryDetails=config.plannerEnabled
    ? el('details',{class:'search-terms'},el('summary',{},'View task details',queryHint),planPreview,field('Search terms',keywords),
        muted('Orbit uses these terms to search LinkedIn.'))
    : el('div',{class:'search-terms'},field('Search terms',keywords),planPreview);
  const keywordNotice=el('p',{class:'muted',role:'status'});
  const submitLabel=document.createTextNode('');
  const submit=el('button',{class:'primary',type:'button'},submitLabel);
  // Emails go through one more page first: the accounts they are written with.
  let connecting=false,routing=false;
  const proceed=el('button',{class:'primary',type:'button',hidden:true,onclick:()=>openConnect()},'Continue');
  const reviewButton=el('button',{class:'primary',type:'submit'});
  const reviewLabel=[document.createTextNode('Review task'),el('span',{'aria-hidden':'true'},'→')];
  const readingLabel=el('span',{class:'reading-label'},el('orbit-native-orb',{size:13,state:'thinking','aria-hidden':'true'}),'Reading…');
  reviewButton.append(...reviewLabel);
  const saveGoal=action('Save as quick pick',async()=>{
    const value=goal.value.trim();
    if(!value || tooLong() || !goal.reportValidity())return;
    await saveWorkspaceGoal(ctx,value);
    if(!signal.aborted)refreshPicks();
  },true);
  let submitting=false, suggesting=false, reading=false, rereading=null, revision=0, reminderOpen=false;
  // A handoff or reused goal must never silently inherit another task’s files.
  let selected=sameGoal?.documentIds || [];
  const files=taskDocuments({signal,initialIds:selected,onChange(){
    if(signal.aborted)return;
    const changed=JSON.stringify(selected)!==JSON.stringify(files.ids);
    if(changed){
      selected=files.ids;
      delivery?.resetConsent();
      preflight.replaceChildren();
      rememberEditor();
    }
    renderForm();
  }});
  function renderForm(){
    const reviewing=reviewedGoal!==null && !reading;
    const usingGoal=isDelivery();
    const locked=submitting || reading || reminderOpen || files.busy;
    count.render(outcome,locked || editing);
    const waitingForPreferences=reviewing && preferences.render(outcome,locked || editing);
    const awaitingPlan=needsSignedPlan() && !currentPlan();
    const current=usingGoal?delivery.render(locked || editing || waitingForPreferences || suggesting || awaitingPlan || (desktop && !count.ready)):null;
    for(const radio of radios){
      radio.checked=radio.value===outcome || (radio.value==='gmail' && willPrepare());
      radio.disabled=locked || editing || (radio.value==='draft' && !config.plannerEnabled && !plan);
    }
    form.classList.toggle('action-editor',reviewing && usingGoal);
    if(reviewing){
      heading.render(reviewedGoal,acting()?null:plan,locked || editing);
      actionScope.textContent=acting()?actionDescriptions[route.permission]:'';
    }
    preferences.element.hidden=reviewMode.hidden=acting();
    actionMode.hidden=!acting();
    assurance.textContent=current?.assurance || (willPrepare()?'Review one verified match before saving a Gmail draft. Nothing is sent.':'Finds and checks people on LinkedIn. Nothing is drafted or sent.');
    if(background)background.hidden=Boolean(goal.value.trim());
    settings.hidden=usingGoal && (acting() || (!signedReview && !plan?.qualificationCriteria?.length));
    if(config.plannerEnabled){
      for(const node of queryDetails.children){
        if(node!==planPreview && node!==suggest && node.tagName!=='SUMMARY')node.hidden=usingGoal;
      }
    }
    keywords.disabled=usingGoal || !reviewing;
    if(delivery){delivery.element.hidden=!usingGoal;delivery.element.disabled=!usingGoal;}
    form.setAttribute('aria-busy',String(submitting || suggesting));
    submitLabel.textContent=submitting?'Starting task…':suggesting?'Updating plan…':current?.label || (willPrepare()?'Start with drafts':'Start research');
    queryHint.textContent=suggesting?'Checking…':needsPlan?'Review needed':customQuery?'Custom':plan?'Suggested':keywords.value.trim()?'Custom':'Automatic';
    files.setDisabled(submitting || reading || reminderOpen || editing);
    if(reviewButton.contains(readingLabel)!==reading)reviewButton.replaceChildren(...(reading?[readingLabel]:reviewLabel));
    for(const control of [useJob,...choices.querySelectorAll('button'),...picks.querySelectorAll('button')]){
      if(control)control.disabled=locked;
    }
    lengthNote.textContent=!usingGoal && searchTooLong()?'Shorten your search to 500 characters or choose Gmail drafts for longer instructions.':'';
    saveGoal.disabled=locked || !goal.value.trim() || tooLong();
    saveGoal.title=tooLong()?'Quick picks can have up to 500 characters.':'';
    reviewButton.disabled=reviewing || locked || !goal.value.trim() || !files.ready;
    adjust.disabled=locked;
    edit.disabled=locked || editing;
    editArea.readOnly=saveEdit.disabled=Boolean(rereading);
    saveEdit.disabled||=locked || !editArea.value.trim();
    saveEdit.textContent=rereading?'Reading…':'Save goal';
    submit.disabled=!reviewing || reviewedGoal!==goal.value.trim() || editing || locked || suggesting || awaitingPlan ||
      waitingForPreferences || (!acting() && !count.ready) || !files.ready || (outcome==='gmail' && routing) ||
      (usingGoal?current.disabled:searchTooLong() || !keywords.value.trim() || needsPlan);
    const step=usingGoal && !acting() && gmail.on;
    proceed.hidden=!step;submit.hidden=step && !connecting;proceed.disabled=submit.disabled;
    if(connecting){
      submit.disabled||=!gmail.ready();back.disabled=locked;
      connectSummary.textContent='Drafts only. Nothing is sent. Up to '+count.value+(Number(count.value)===1?' person.':' people.');
    }
    prompt.hidden=reviewing;goal.disabled=reviewing;goal.readOnly=reviewing || locked;
    keywords.readOnly=locked || editing || suggesting;
    if(suggest){
      // Only when there is something to read again: the plan failed or the words are the person's own.
      suggest.hidden=(usingGoal && !signedReview) || Boolean(plan) && !needsPlan && !customQuery;
      suggest.disabled=locked || suggesting || editing || searchTooLong() || !count.ready;
    }
    keywordNotice.hidden=usingGoal || !keywords.value.trim() && !needsPlan || Boolean(plan);
    keywordNotice.textContent=keywordNotice.hidden?'':signedReview?'Review your search terms and refresh the plan before starting.':
      needsPlan?'Review your search terms. Read your goal again or edit the keywords for a manual search.':
      'Custom keywords return unverified profiles. '+(config.plannerEnabled?'Use “Read my goal again” to check for matches.':'Review each profile on LinkedIn.');
    planPreview.replaceChildren(...(plan?.qualificationCriteria.length?taskCriteria(plan.qualificationCriteria):
      plan?[el('li',{},'Add a role, employer, school or location to your goal to verify a match.')]:[]));
  }
  function rememberEditor(){
    try{
      // A switch or a browser restart must not discard an unacknowledged
      // receipt. Only an identical reviewed scope can reuse it at Start.
      writeComposer(editorKey,{goal:goal.value,taskName:heading.edited,outreach:preferences.snapshot,...(gmail.picked?{gmailAccount:gmail.picked}:{}),customQuery,plannedCount,query:keywords.value,prepareOutreach:willPrepare(),documentIds:files.ids,
        outcome:outcome==='send'?'gmail':outcome,pickedGoal,...(route?.goal===goal.value.trim()?{route}:{}),goalOptions:{...count.snapshot(),...delivery?.snapshot()},searchReceipt:receipt,
        ...(plan?{campaignName:plan.campaignName,...signedFields(plan,desktop)}:needsPlan?{needsPlan:true}:{})});
      savedHint.textContent=goal.value.trim()?'Saved on this device':'';
      return true;
    }catch{
      savedHint.textContent='Couldn’t save on this device';
      return false;
    }
  }
  // Planning is read-only. No planner response, including a late one, can
  // create work, authorize email, or advance the review on the user's behalf.
  let pendingScope;
  const scopeKey=()=>JSON.stringify([reviewedGoal,planScope(),customQuery?keywords.value.trim():null]);
  function ensurePlan(){
    if(!needsSignedPlan() || currentPlan() || !count.ready || (suggesting && pendingScope===scopeKey()))return;
    invalidatePlan();
    void suggestSearch(true);
  }
  async function suggestSearch(reuse=false){
    if(!config.plannerEnabled || !reviewedGoal || (isDelivery() && !needsSignedPlan()) ||
      searchTooLong() || submitting || suggesting || editing || !count.ready)return;
    const version=++revision,value=reviewedGoal;
    const scope=needsSignedPlan()?planScope():{};
    const query=signedReview && customQuery?keywords.value.trim():'';
    const preferGoalCount=signedReview && !count.explicit && !count.stated && !plannedCount && !willPrepare();
    const previousPlan=signedReview && reuse && basePlan?.goal===value && !preferGoalCount
      ?{query:basePlan.query,campaignName:basePlan.campaignName,...signedFields(basePlan,true)}:null;
    const body={goal:value,...scope,...(query?{query}:{}),...(preferGoalCount?{preferGoalCount:true}:{}),...(previousPlan?{previousPlan}:{})};
    delivery?.resetConsent();
    pendingScope=scopeKey();
    suggesting=true;renderForm();
    try{
      const data=await api('/api/workspace/plan',{method:'POST',body,signal});
      if(version!==revision || signal.aborted)return;
      if(data.requestedAction==='unsupported')throw Error(data.unsupportedReason || 'Choose a supported search goal.');
      if(!Array.isArray(data.qualificationCriteria) || !data.planSignature || !data.query)throw Error('This workspace needs the updated search planner.');
      if(signedReview && ((!preferGoalCount && data.targetCount!==scope.targetCount) || data.requestedAction!==scope.requestedAction ||
          data.query.length>200 || (query && data.query!==query)))throw Error('The plan did not match your requested scope. Review it again before starting.');
      plan={goal:value,query:data.query,campaignName:data.campaignName,...signedFields(data,desktop)};
      basePlan=plan;
      if(preferGoalCount)count.suggest(plan.targetCount);
      if(signedReview && !willPrepare())plannedCount=true;
      needsPlan=false;
      problem.replaceChildren();preflight.replaceChildren();
      keywords.value=plan.query;
      rememberEditor();
    }catch(error){
      if(version!==revision || signal.aborted)return;
      if(signedReview){needsPlan=true;plan=null;rememberEditor();}
      queryDetails.open=true;
      problem.textContent=error.message;
    }finally{
      if(version===revision && !signal.aborted){
        suggesting=false;renderForm();
        if(problem.textContent)problem.scrollIntoView({block:'nearest'});
      }
    }
  }
  const suggest=config.plannerEnabled?action('Read my goal again',()=>{
    customQuery=false;
    return suggestSearch();
  },true):null;
  if(suggest)queryDetails.append(suggest);
  function invalidatePlan(){
    revision++;suggesting=false;plan=null;needsPlan=false;
    problem.replaceChildren();preflight.replaceChildren();delivery?.resetConsent();
  }
  function changeGoal(value){
    const before=peopleIn(goalWas),now=peopleIn(value);goalWas=value;
    if(plan || needsPlan || signedReview)keywords.value='';
    customQuery=false;
    basePlan=null;plannedCount=false;
    goal.value=value;
    // A new number in the goal counts, also after an earlier choice.
    if(desktop && (!count.explicit || now!==null && now!==before))count.reset();
    invalidatePlan();
    if(outcome==='send')outcome='gmail';
    rememberEditor();renderForm();
  }
  goal.addEventListener('input',()=>changeGoal(goal.value));
  keywords.addEventListener('input',()=>{
    invalidatePlan();
    customQuery=Boolean(keywords.value.trim());
    renderForm();rememberEditor();
  });
  keywords.addEventListener('blur',ensurePlan);
  keywords.addEventListener('keydown',event=>{
    if(event.key==='Enter' && !event.isComposing){event.preventDefault();keywords.blur();}
  });
  // Remember the draft destination the person last chose (Alan: it reset to
  // Save in Gmail on every task). Per-browser convenience only.
  function emailDefault(){
    let saved='';try{saved=localStorage.getItem('orbit.draftDestination')||'';}catch{}
    if(saved==='draft' && canPrepare)return 'draft';
    if(saved==='gmail' && delivery)return 'gmail';
    return delivery?'gmail':canPrepare?'draft':'people';
  }
  function replaceGoal(value,query='',fromJob=false){
    if(reviewedGoal!==null || submitting || files.busy || signal.aborted)return;
    invalidatePlan();
    outcome=fromJob?'people':fromBookmark||goalAsksForEmail(value)?emailDefault():'people';
    basePlan=null;plannedCount=false;goal.value=goalWas=value;count.reset();heading.reset();preferences.reset();customQuery=Boolean(query);
    keywords.value=query;
    picks.open=false;
    files.clearSelection();
    renderForm();rememberEditor();goal.focus();
  }
  const picks=el('details',{class:'saved-picks'});
  function refreshPicks(){
    const values=ctx.profile?.savedGoals || [];
    picks.hidden=!values.length;
    picks.replaceChildren(el('summary',{},'Quick picks'),...values.map(value=>
      el('button',{type:'button',disabled:submitting || suggesting || files.busy,onclick:()=>replaceGoal(value)},value)));
  }
  refreshPicks();
  files.options.append(picks,savedHint);
  if(background)files.options.append(background);
  settings.append(queryDetails,keywordNotice);
  if(needsPlan)queryDetails.open=true;

  const problem=el('div',{class:'task-inline-error',role:'alert'});
  // Say up front what Start would reject: a Save-in-Gmail task needs a sender
  // name, and Orbit for Chrome that writes drafts on Gmail's page. Workspaces
  // that connected Gmail before can go on using that connection.
  const readiness=el('div',{class:'task-inline-error',role:'status',hidden:true});
  let readinessCheck=0;
  async function checkReadiness(){
    const run=++readinessCheck;
    routing=false;
    if(outcome!=='gmail'){readiness.hidden=true;readiness.replaceChildren();gmail.hide();return;}
    routing=true;
    try{await readRoute(run);}
    finally{if(run===readinessCheck && !signal.aborted){routing=false;renderForm();}}
  }
  async function readRoute(run){
    let mailbox=null;
    // An updated extension keeps its connection, so tell the server which
    // release is installed instead of waiting for the next pairing.
    let releaseId;
    if(config.extensionId)try{releaseId=(await extensionMessage(config.extensionId,'orbit-installed-ping'))?.releaseId;}catch{}
    const route=await api('/api/workspace/draft-route',{signal,...(releaseId && {method:'POST',body:{releaseId}})}).catch(()=>null);
    if(!route?.page)try{mailbox=await api('/api/tracker/gmail/status',{signal});}catch{return;}
    if(run!==readinessCheck || signal.aborted || outcome!=='gmail')return;
    // A Gmail connection already belongs to one account. Chrome's page does not.
    if(route?.page)gmail.use({goal:reviewedGoal || goal.value,last:route.account});
    else gmail.hide();
    const missing=[];
    if(!ctx.profile?.name)missing.push(['add your name',link('Open Profile','#profile')]);
    if(!route?.page && (mailbox?.status!=='connected' || !mailbox.compose_authorized))missing.push(['connect the latest Orbit for Chrome',link('Open Chrome settings','#settings/connections')]);
    readiness.hidden=!missing.length;
    readiness.replaceChildren(...(missing.length?['To save Gmail drafts, '+missing.map(m=>m[0]).join(' and ')+'. ',...missing.flatMap(m=>[m[1],' ']),
      'Or choose Research to find people first.']:[]));
  }
  const pendingNotice=el('div',{class:'task-pending-note',role:'status'});
  const preflight=el('div',{class:'task-pending-note',role:'status'});
  const createAnyway=el('button',{type:'button',class:'secondary'},'Create task anyway');
  form.addEventListener('input',()=>preflight.replaceChildren());
  if(initialAction && !delivery)problem.textContent='Gmail drafts are unavailable. You can still search for people.';
  if(receipt || delivery?.snapshot().pending || readEditor(key) || readEditor(oldKey))pendingNotice.append(
    'A previous request may already have started. ',link('Check task history','#history'),' before trying again.');

  const mission=el('p',{class:'review-mission'});
  const edit=el('button',{class:'edit-goal',type:'button',onclick:()=>setEditing(true)},el('span',{class:'review-pencil','aria-hidden':'true'}),'Edit');
  const editArea=area('',{'aria-label':'Goal',maxlength:goal.maxLength,rows:4,oninput:()=>renderForm()});
  const saveEdit=el('button',{type:'button',class:'primary',onclick:async()=>{
    const value=editArea.value;
    if(!editing || rereading || !value.trim())return;
    problem.replaceChildren();
    // Other words can ask for something else. Read them before anything changes.
    if(actionAvailable){
      const reading=rereading=Symbol();renderForm();
      let next,failure;
      try{next=await askRoute(value.trim());}catch(error){failure=error;}
      if(signal.aborted || rereading!==reading)return;
      rereading=null;
      if(failure){problem.textContent=failure.message;renderForm();return;}
      route=next;readGoal=value.trim();
    }
    changeGoal(value);
    showReview();
  }},'Save goal');
  const editingArea=el('div',{class:'review-edit',hidden:true},editArea,el('div',{class:'review-edit-actions'},
    el('button',{type:'button',class:'secondary',onclick:()=>setEditing(false)},'Cancel'),saveEdit));
  const reviewGoal=el('section',{class:'review-goal','aria-label':'Goal'},
    el('div',{class:'review-section-head'},'Goal',edit),mission,editingArea);
  const reviewMode=el('section',{class:'review-mode','aria-label':'Task mode'},
    el('p',{class:'review-result'},el('span',{},'Action:'),' Email outreach'),
    el('div',{class:'review-section-head'},'What may Orbit do?',modes.length>1?el('small',{},'Choose one'):null),
    outcomes,assurance,lengthNote,count.element);
  const actionScope=el('p',{class:'review-mode-description'});
  const actionMode=el('section',{class:'review-mode action-mode','aria-label':'Action mode',hidden:true},
    el('span',{class:'action-mode-badge'},'Action mode'),el('h2',{},'Orbit will follow your goal.'),actionScope);
  const scroll=el('div',{class:'review-col'});
  const bar=el('div',{class:'review-bar'});
  const adjust=el('button',{type:'button',class:'secondary',onclick:()=>showPrompt(true)},'Adjust task');
  const reviewActions=el('div',{class:'native-task-actions review-actions'},adjust,proceed,submit);
  const promptActions=el('div',{class:'native-task-actions'},saveGoal,reviewButton);
  const connectSummary=el('p',{class:'connect-summary'});
  const back=el('button',{type:'button',class:'secondary',onclick:()=>closeConnect()},'Back');
  const connectCard=el('section',{class:'connect-card','aria-label':'Accounts for this task'});
  const connectScreen=el('div',{class:'connect-screen',hidden:true},connectCard);
  function openConnect(){
    if(proceed.disabled || connecting || !form.reportValidity())return;
    connecting=true;problem.replaceChildren();preflight.replaceChildren();
    connectCard.replaceChildren(gmail.title,gmail.sub,gmail.panel,problem,preflight,connectSummary,submit,back,
      el('p',{class:'connect-fine'},'Your passwords stay with LinkedIn and Google.'));
    scroll.hidden=bar.hidden=true;connectScreen.hidden=false;
    void gmail.show();renderForm();
    gmail.title.focus({preventScroll:true});
  }
  function closeConnect(){
    if(!connecting || submitting)return;
    connecting=false;gmail.close();
    form.append(problem,preflight);reviewActions.append(submit);
    scroll.hidden=bar.hidden=false;connectScreen.hidden=true;
    renderForm();proceed.focus({preventScroll:true});
  }
  function resetReview(){
    revision++;suggesting=false;editing=false;rereading=null;
    problem.replaceChildren();preflight.replaceChildren();
    delivery?.activate(null);
    if(outcome==='send')outcome='gmail';
    for(const details of files.element.querySelectorAll('details'))details.open=false;
  }
  function setEditing(value){
    editing=value;rereading=null;
    if(editing){
      revision++;suggesting=false;
      delivery?.resetConsent();editArea.value=goal.value;
      preflight.replaceChildren();
    }
    edit.hidden=editing;mission.hidden=editing;editingArea.hidden=!editing;
    renderForm();
    if(editing)editArea.focus();
    else{
      edit.focus();
      if(signedReview)ensurePlan();
      else if(!keywords.value.trim() && !needsPlan)void suggestSearch();
    }
  }
  function showPrompt(returning=false){
    if(returning){resetReview();reviewedGoal=null;rememberEditor();}
    page.classList.remove('review-screen');
    form.replaceChildren(prompt,files.element,pendingNotice,problem,promptActions);
    files.options.append(picks,savedHint);
    if(background)files.options.append(background);
    page.replaceChildren(intro,contextRow,choices,form,foot,activity.section);
    renderForm();
    if(returning){intro.scrollIntoView({block:'start'});goal.focus({preventScroll:true});}
  }
  function openGoal(){
    reviewedGoal=goal.value.trim();
    const read=route?.goal===reviewedGoal?route.mode:null;
    if(read==='action'){outcome='action';return;}
    if(acting())outcome='people';
    if(searchTooLong() && delivery)outcome='gmail';
    // Until the person picks a mode for this goal, its own words decide: an
    // email goal opens on Draft, any other on Research, whatever ran before.
    else if(['people','gmail'].includes(outcome) && pickedGoal!==reviewedGoal && !fromBookmark)
      outcome=(read?read==='email':goalAsksForEmail(reviewedGoal))?emailDefault():'people';
  }
  // Which review a goal opens. A workspace without Action mode answers 404 or
  // 503 and keeps its two reviews. Any other failure is told, never guessed.
  async function askRoute(value){
    let answer;
    try{answer=await api('/api/workspace/task-route',{method:'POST',body:{goal:value},signal});}
    catch(error){
      if([404,503].includes(error.status))return null;
      throw error;
    }
    const read=['email','people'].includes(answer.mode)?{goal:value,mode:answer.mode}:actionRoute({...answer,goal:value},value);
    if(!read)throw Error('Orbit could not read this goal just now. Please try again.');
    return read;
  }
  // Like the desktop, read the task on this screen first, so the review opens
  // with its name and count in place. Returns false when there is no plan.
  async function readTask(){
    openGoal();
    // A start whose answer never came back keeps the review it was started from.
    if(actionAvailable && readGoal!==reviewedGoal && !(route?.goal===reviewedGoal && delivery.snapshot().pending)){
      reading=true;renderForm();
      try{route=await askRoute(reviewedGoal);readGoal=reviewedGoal;}
      catch(error){if(!signal.aborted)problem.textContent=error.message;return false;}
      finally{reading=false;}
      openGoal();
    }
    // Read again each time, as the desktop does: a saved draft can hold a plan
    // and a default count from an older version. Keep what the person chose, and
    // the exact plan of a start whose answer never came back.
    if(needsSignedPlan() && !count.explicit && !customQuery && !receipt && !delivery?.snapshot().pending){
      count.reset();basePlan=null;plannedCount=false;invalidatePlan();
    }
    if(!needsSignedPlan() || currentPlan() || !count.ready)return true;
    reading=true;
    try{await suggestSearch(true);}
    finally{reading=false;}
    return currentPlan();
  }
  function showReview(){
    resetReview();
    openGoal();
    mission.textContent=reviewedGoal;
    edit.hidden=false;mission.hidden=false;editingArea.hidden=true;
    page.classList.add('review-screen');
    files.options.replaceChildren();
    if(files.ids.length)reviewGoal.append(files.element);
    else if(acting())files.element.remove();
    else preferences.controls.append(files.element);
    preferences.element.open=false;
    if(delivery)(acting()?actionMode:reviewMode).append(delivery.element);
    form.replaceChildren(prompt,reviewGoal,readiness,preferences.element,preferences.issue,reviewMode,actionMode,settings,pendingNotice,problem,preflight);
    scroll.replaceChildren(heading.element,form);
    bar.replaceChildren(reviewActions);
    page.replaceChildren(scroll,bar,connectScreen);
    choose(outcome);
    preferences.ensureLoaded();
    scroll.scrollTop=0;heading.focus();
  }
  function choose(next){
    if(!reviewedGoal || editing || submitting || files.busy || signal.aborted)return;
    outcome=next;
    if(next==='gmail' || next==='draft'){try{localStorage.setItem('orbit.draftDestination',next);}catch{}}
    void checkReadiness();
    if(isDelivery() && !needsSignedPlan()){revision++;suggesting=false;}
    delivery?.activate(isDelivery()?next:null,acting()?route:null);
    problem.replaceChildren();preflight.replaceChildren();
    if(needsPlan)queryDetails.open=true;
    rememberEditor();renderForm();
    if(signedReview)ensurePlan();
    else if(!keywords.value.trim() && !needsPlan)void suggestSearch();
  }
  // Submission and shortcuts only enter review. Starting requires a separate
  // click on the review screen, never implicit Enter in an input field.
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(reviewedGoal!==null || reviewButton.disabled || signal.aborted || !goal.value.trim())return;
    problem.replaceChildren();
    const ready=await readTask();
    if(signal.aborted)return;
    if(!ready){
      reviewedGoal=null;needsPlan=false;queryDetails.open=false;
      rememberEditor();renderForm();goal.focus({preventScroll:true});
      return;
    }
    showReview();
    if(acting())return;
    const reviewed=reviewedGoal;
    reminderOpen=true;renderForm();
    void offerProfileReminder(ctx,{mission:reviewed,
      isCurrent:()=>reviewedGoal===reviewed && !editing && !submitting,
      onProfile:()=>{
        returnToReview();
        location.hash='profile';
      }
    }).finally(()=>{reminderOpen=false;if(!signal.aborted)renderForm();});
  });
  goal.addEventListener('keydown',event=>{
    if(event.key==='Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing){
      event.preventDefault();form.requestSubmit();
    }
  });
  submit.addEventListener('click',()=>startReviewed(false));
  createAnyway.addEventListener('click',()=>startReviewed(true));
  async function startReviewed(queue){
    if(signal.aborted || !reviewedGoal || reviewedGoal!==goal.value.trim() || editing || submitting ||
      submit.disabled || (needsSignedPlan() && !currentPlan()) || (!acting() && !count.ready) || (queue && !preflight.contains(createAnyway)) || !form.reportValidity())return;
    const value=reviewedGoal;
    const recheckResume=error=>{
      if(desktop && emailMode() && error.status===409 && /r[eé]sum[eé]/i.test(error.message)){
        problem.append(' ',action('Review current résumé',()=>preferences.refresh(),true));
      }
    };
    const showFeedback=()=>{
      if(signal.aborted)return;
      const node=problem.textContent?problem:preflight;
      if(node.textContent)node.scrollIntoView({block:'nearest'});
    };
    problem.replaceChildren();preflight.replaceChildren();
    submitting=true;renderForm();
    if(isDelivery()){
      try{
        if(!await gmail.confirm()){
          if(!signal.aborted)preflight.textContent='Check the Gmail account above, then start again.';
          return;
        }
        if(signal.aborted)return;
        const task=await delivery.start(value,files.ids,count.value,{...requestOptions(),...(gmail.account?{gmailAccount:gmail.account}:{})});
        if(signal.aborted || !task)return;
        if(fromBookmark)sessionStorage.removeItem(key+'.goal');
        await linkApplication(ctx,value,task.requestId || delivery.snapshot().pending?.requestId);
        clearComposer(editorKey);balanceChanged();
        location.hash='task/'+task.id;
      }catch(error){
        if(signal.aborted)return;
        problem.append(error.message+' ',/Orbit for Chrome/.test(error.message)?link('Open Chrome settings','#settings/connections'):
          /^Confirm which Gmail account/.test(error.message)?'':/in Profile/.test(error.message)?link('Open Profile','#profile'):/Gmail/i.test(error.message)?link('Check Gmail permissions','#settings/gmail'):
          error.status===402?link('Review credits','#billing'):link('Check task history','#history'));
        if(/^Confirm which Gmail account/.test(error.message))void checkReadiness().then(()=>{if(connecting)void gmail.show();});
        recheckResume(error);
      }finally{delivery.resetConsent();submitting=false;renderForm();showFeedback();}
      return;
    }
    try {
      const query=keywords.value.trim();
      if(searchTooLong() || needsPlan || !query)return;
      const planned=plan?.goal===value && plan.query===query ? plan : null;
      if(willPrepare() && !profile?.name)throw Error('Save your profile before asking Orbit to prepare outreach.');
      if(willPrepare() && !planned?.qualificationCriteria.length){
        queryDetails.open=true;
        throw Error('Use suggested terms with a role, employer, school or location, or choose “Research” for a keyword search.');
      }
      // Reuse the same request ID if the server accepted a request but the browser missed the response.
      const reviewed=requestOptions();
      const previous=[readEditor(key),readEditor(oldKey),receipt].find(item=>item?.requestId && item.goal===value &&
        item.query===query && item.planSignature===planned?.planSignature && Boolean(item.prepareOutreach)===willPrepare() &&
        item.requestedAction===planned?.requestedAction && item.targetCount===planned?.targetCount &&
        sameReviewedOptions(item,{...reviewed,documentIds:files.ids}));
      // Retrieving a previously submitted receipt must still work offline from
      // Chrome. New searches need a fresh account and LinkedIn readiness check.
      const desktopResearch=signedReview && !willPrepare();
      if(!previous && config.extensionId && (desktopResearch || config.releaseId || config.minimumReleaseId || config.storeExtensionId)){
        submitLabel.textContent='Checking Chrome…';
        const connection=await outreachConnection(ctx,desktopResearch?'research':false);
        if(signal.aborted)return;
        const canQueue=!desktopResearch && connection.compatible && !connection.active &&
          !['unknown','expired','mismatch'].includes(connection.local);
        if(!connection.ready && !(canQueue && queue)){
          preflight.append(connection.message+' ',link('Review Chrome setup','#settings/outreach/chrome'));
          if(canQueue)preflight.append(el('div',{class:'actions'},
            el('span',{},'You can still create a task. It may wait for Chrome.'),createAnyway));
          return;
        }
        submitLabel.textContent='Starting task…';
      }
      const body={goal:value,query,...reviewed,requestId:previous?.requestId || crypto.randomUUID(),
        ...(files.ids.length?{documentIds:files.ids}:{}),...(willPrepare()?{prepareOutreach:true}:{}),...(planned?signedFields(planned,desktop):{})};
      sessionStorage.setItem(key,JSON.stringify(body));
      // The account-scoped composer already stores this text and plan. Keep
      // the same receipt with it across a browser restart until acknowledged.
      receipt=body;rememberEditor();
      const {task}=await api(taskBase,{method:'POST',body}).catch(error=>{
        // A rejected plan has no receipt. Keep ambiguous network failures and
        // other 409s retryable with their original idempotency key.
        if(!signal.aborted && planned && error.status===409 && /^The plan changed\b/i.test(error.message)){
          for(const k of [key,oldKey])if(readEditor(k)?.requestId===body.requestId)sessionStorage.removeItem(k);
          receipt=null;basePlan=null;plan=null;needsPlan=true;queryDetails.open=true;rememberEditor();
        }
        throw error;
      });
      if(signal.aborted)return;
      if(!validTaskId(task?.id))throw Error('Orbit didn’t confirm the task. Check history before retrying.');
      verifyReviewedTask(task,body);
      balanceChanged();
      if(readEditor(oldKey)?.requestId===body.requestId)sessionStorage.removeItem(oldKey);
      await linkApplication(ctx,value,body.requestId);
      sessionStorage.removeItem(key);clearComposer(editorKey);clearApplicationHandoff(owner);
      location.hash='task/'+encodeURIComponent(task.id);
    } catch(error){
      if(signal.aborted)return;
      problem.append(error.status===402?'There aren’t enough credits to start this task. ':
        !navigator.onLine?'You’re offline. Reconnect and retry this task. ':error.message+' ');
      if(error.status===402)problem.append(link('Review credits','#billing'));
      else if(!profile?.name && willPrepare())problem.append(link('Add your name','#profile'));
      else if(readEditor(key)?.requestId)problem.append(link('Check task history','#history'));
      recheckResume(error);
    }
    finally {submitting=false;renderForm();showFeedback();}
  }
  const examples=[
    ['Build my network','Find NYU alumni in investment banking and draft a cold email asking for a coffee chat.','NYU investment banking'],
    ['Find boutique firms','Find partners at boutique investment banking firms in New York and draft an email asking about their work.','partner boutique investment banking New York']
  ];
  const choices=el('div',{class:'native-examples',role:'group','aria-label':'Outreach examples'},
    el('span',{},'Try an example'),...examples.map(([label,text,terms])=>
      el('button',{type:'button',onclick:()=>replaceGoal(text,config.plannerEnabled?'':terms)},label)),
    el('button',{type:'button',class:'write-own-task',onclick:()=>{if(!submitting)goal.focus();}},'Write my own'));
  const useJob=asked?(restored?.goal?.trim() && restored.goal!==asked.goal?action('Use my earlier draft instead',()=>replaceGoal(restored.goal,restored.query || '',true),true):null):savedApplication && restored?.goal && restored.goal!==savedApplication.goal
    ?action('Use this job in my search',()=>replaceGoal(savedApplication.goal,savedApplication.query,true),true):null;
  const page=el('div',{class:'outreach-home outreach-page'});
  const intro=el('header',{class:'native-task-intro'},
    el('orbit-native-orb',{size:132,state:'idle','aria-hidden':'true'}),
    el('h1',{},'What should Orbit do?'),
    el('p',{id:'outreach-audience-help'},'Start with an example, or describe your goal in your own words.'));
  const contextRow=savedApplication?el('aside',{class:'application-context'},
    muted((savedApplication.from==='tracker'?'For your application · ':'Saved in Orbit for Chrome · ')+savedApplication.query),useJob):document.createTextNode('');
  const foot=el('div',{class:'composer-foot'},
    el('p',{class:'native-task-assurance'},'You’ll review your task before Orbit starts.'),
    el('nav',{class:'apply-setup-links','aria-label':'Outreach setup'},
      link(Number.isInteger(readFirstRun(ctx,'outreach').step)?'Continue your first alumni search':'Outreach setup','#setup/outreach')));
  showPrompt();
  if(sessionStorage.getItem(editorKey+'.returnReview')){
    sessionStorage.removeItem(editorKey+'.returnReview');
    if(sameGoal && initialGoal.trim())showReview();
  }
  files.recheck();
  if((reusedGoal || handoff) && rememberEditor()){
    sessionStorage.removeItem(reuseKey);
    if(handoff)window.OrbitNetworkingBridge.clear();
  }
  // Said on Home and sent there: it goes straight on to the review. Start stays a click of its own.
  const reviewKey='orbit.web.reuse-review.'+owner;
  if(sessionStorage.getItem(reviewKey)){
    sessionStorage.removeItem(reviewKey);
    if(reusedGoal)setTimeout(()=>{if(!signal.aborted && form.isConnected)form.requestSubmit();},0);
  }
  return page;
}

// Keep filters while inspecting a task, scoped to the signed-in shell.
const historyFilters=new WeakMap();
export async function historyView(ctx) {
  const list=el('div',{class:'list'}), next=el('div',{}), savedList=el('div',{class:'list'});
  const jobsEnabled=false;
  const showSaved=()=>{
    savedList.replaceChildren(...(ctx.profile.savedGoals || []).map(value=>el('div',{class:'row'},el('strong',{},value),
      el('div',{class:'actions'},action(jobsEnabled?'Use in Outreach':'Use goal',()=>{
          sessionStorage.setItem('orbit.web.reuse.'+ctx.owner,value);
          deferFirstRun(ctx,'outreach');
          location.hash='outreach';
        },true),
        jobsEnabled?action('Use in Apply',()=>{
          sessionStorage.setItem('orbit.web.reuse-application.'+ctx.owner,value);
          deferFirstRun(ctx,'auto-apply');
          location.hash='jobs';
        },true):null,
        action('Remove',async()=>{
          const {profile}=await api('/api/workspace/profile',{method:'PUT',body:{...ctx.profile,savedGoals:ctx.profile.savedGoals.filter(x=>x!==value),expectedProfile:ctx.profile}});
          Object.assign(ctx.profile,profile);showSaved();
        },true)))));
    if(!savedList.childElementCount)savedList.append(muted('Save a recruiting goal in the workspace to reuse it here.'));
  };
  showSaved();
  const search=input('',{type:'search',placeholder:'Search tasks','aria-label':'Search tasks'});
  const filter=el('select',{'aria-label':'Filter tasks'},
    ...[['all','All tasks'],['active','In progress'],['paused','Paused'],['attention','Needs attention'],['completed','Completed'],['outreach','Outreach'],
      ['apply','Apply'],['jobs','Job searches'],['failed','Failed']].map(([value,label])=>el('option',{value},label)));
  const status=el('div',{class:'history-status',role:'status'},'Loading tasks…');
  const controls=el('div',{class:'history-controls'},search,filter);
  const previousFilters=historyFilters.get(ctx.profile);
  if(previousFilters){search.value=previousFilters.query;filter.value=previousFilters.filter;}
  const count=el('p',{class:'history-group',role:'status',hidden:true});
  const known=new Map();
  let cursor,loadedOlder=false,signature;
  const seen=new Set();
  function draw(){
    const needsAttention=task=>['paused_attention','paused_browser','failed'].includes(task.status) && !waitsForLinkedIn(task) ||
      hasReview(task) || ['needs_input','manual_submit'].includes(task.stage) ||
      (task.stage==='submitted' && !submitted(task)) || task.approvedDraftCount>task.confirmedDraftCount ||
      ['failed','uncertain','awaiting_approval'].includes(task.outreachPreparation?.status) && !task.confirmedDraftCount;
    const matches=task=>{
      switch(filter.value){
        case 'active':return ['queued','running'].includes(task.status) || preparingOutreach(task);
        case 'paused':return task.status?.startsWith('paused_');
        case 'attention':return needsAttention(task);
        case 'completed':return task.status==='completed' && !preparingOutreach(task) && !needsAttention(task);
        case 'outreach':return !task.kind || task.kind==='web_people_search' || task.kind==='web_goal';
        case 'apply':return task.kind==='web_application';
        case 'jobs':return task.kind==='web_job_search';
        case 'failed':return task.status==='failed' || task.outreachPreparation?.status==='failed';
        default:return true;
      }
    };
    const query=search.value.trim().toLowerCase();
    const tasks=[...known.values()].filter(task=>matches(task) && [task.name,task.goal,task.job?.company,productName(task),statusText(task)]
      .some(value=>value?.toLowerCase().includes(query)));
    historyFilters.set(ctx.profile,{query:search.value,filter:filter.value});
    controls.hidden=!known.size;
    count.hidden=!known.size || (!query && filter.value==='all');
    count.textContent=tasks.length+' of '+known.size+(known.size===1?' task':' tasks');
    updateList(list,tasks,!known.size?'You haven’t started a task yet.':'No tasks match.'+(older.hidden?'':' Choose Older tasks to look further back.'));
    if(!known.size)list.append(link('Start an outreach task','#outreach'),link('Set up Apply','#auto-apply'));
    if(known.size && !tasks.length)list.append(action('Clear filters',()=>{search.value='';filter.value='all';draw();search.focus();},true));
  }
  search.addEventListener('input',draw);
  filter.addEventListener('change',draw);
  const older=action('Older tasks',async()=>{
    const before=cursor;
    if(!before || seen.has(before))return;
    older.textContent='Loading…';
    try{
      const page=await api(taskBase+'?before='+encodeURIComponent(before),{signal:ctx.signal});
      if(ctx.signal.aborted)return;
      if(!Array.isArray(page.tasks))throw Error('Could not load earlier tasks. Try again.');
      loadedOlder=true;seen.add(before);
      for(const task of page.tasks)if(validTaskId(task?.id) && !known.has(task.id))known.set(task.id,task);
      cursor=page.nextCursor;
      older.hidden=!cursor || seen.has(cursor);
      draw();
    }finally{older.textContent='Older tasks';}
  },true);
  older.hidden=true;next.append(older);
  observeTasks(ctx.signal,(page,stale,retry)=>{
    taskListNotice(status,stale,retry);
    if(!page)return;
    const digest=JSON.stringify([page.nextCursor,page.tasks.map(t=>[t.id,t.name,t.goal,t.status,statusText(t),progressText(t)])]);
    if(digest===signature)return;
    signature=digest;
    const previous=loadedOlder?[...known.values()]:[];
    known.clear();
    for(const task of page.tasks)known.set(task.id,task);
    for(const task of previous)if(!known.has(task.id))known.set(task.id,task);
    if(!loadedOlder)cursor=page.nextCursor;
    older.hidden=!cursor || seen.has(cursor);
    draw();
  });
  return el('div',{class:'outreach-history'},el('div',{class:'history-top'},h('Task history','Find a task, revisit its people, or pick up saved work.'),
    link('New outreach','#outreach')),controls,count,status,list,next,el('h2',{},'Saved goals'),savedList);
}
const criterionLabels={current_role:'Current role',current_employer:'Current employer',education:'Education',location:'Location',unsupported:'Other requirement'};
// Why Orbit could not verify a requirement, as reported by the profile check.
const criterionMissing={profile_not_read:'Orbit could not read this profile in time',no_school_on_profile:'No school was found on the profile',
  no_current_job_on_profile:'No current job was found on the profile',not_on_profile:'Not shown on the profile',does_not_match:'The profile shows something different'};

function qualificationView(person,profileUrl) {
  const checks=person.qualification?.criteria || [],observations=person.evidence || [];
  const matched=person.qualification?.status==='matched' && checks.length>0 && checks.every(check=>
    check.status==='met' && observations[check.evidenceIndex]?.field===check.field && observations[check.evidenceIndex].sourceUrl===profileUrl);
  const section=el('section',{class:'criterion-evidence','aria-label':'Criterion evidence'},
    el('h4',{},matched?'Matches requested criteria':'Match unverified'));
  const used=new Set();
  const citation=item=>el('div',{class:'criterion-citation'},el('q',{},item.quote),
    el('a',{href:profileUrl,target:'_blank',rel:'noopener noreferrer'},'Profile source'));
  if(!checks.length)section.append(muted('No verified recruiting criteria are available for this result.'));
  for(const check of checks) {
    const item=observations[check.evidenceIndex];
    const verified=check.status==='met' && item?.field===check.field && item.sourceUrl===profileUrl;
    const entry=el('div',{class:'criterion-entry'},el('strong',{},(criterionLabels[check.field] || 'Requirement')+' · '+check.value),
      el('span',{},verified?'Verified at last check':criterionMissing[check.reason] || 'Evidence missing'));
    if(item?.quote && item.field===check.field && item.sourceUrl===profileUrl){entry.append(citation(item));used.add(item);}
    section.append(entry);
  }
  for(const item of observations)if(!used.has(item) && item.quote && item.sourceUrl===profileUrl)section.append(citation(item));
  return {section,matched};
}

/** A finished search offers one email to everybody in it. Work that is already saved here keeps its own review. */
const offersEmail=(ctx,task)=>firstEmailOffered(ctx) && task.kind==='web_people_search' && ['completed','stopped','failed'].includes(task.status) && !task.outreachPreparation;

async function resultView(person, draft, task, ctx, started) {
  const profileUrl = personLink(person.profileUrl);
  if (!profileUrl) return card(el('strong',{},person.name),muted('The agent could not verify this profile link.'));
  const taskResult={taskId:task.id,profileUrl};
  const outreachPath = taskBase + '/' + task.id + '/outreach';
  const prepared=Boolean(draft && task.outreachPreparation?.requestId===draft.requestId);
  let withheld=task.withheldProfiles?.includes(profileUrl) ||
    (task.outreachPreparation?.profileUrl===profileUrl && task.outreachPreparation.emailOutcome==='provider_opt_out');
  const automated=Boolean(task.outreachPreparation && ['requested','preparing'].includes(task.outreachPreparation.status));
  // Search cards often carry the employer only in the headline ("Analyst at Evercore").
  const headlineEmployer=(person.title||'').split(/\s+(?:at|@)\s+/i).slice(1).join(' at ').split(/\s*[|·,]\s*/)[0]?.trim()||'';
  const company = input(person.company?.trim() || headlineEmployer,{maxlength:200});
  const recipient = input(draft?.recipient, {type:'email', maxlength:320, required:true,readonly:prepared});
  const subject = input(draft?.subject,{maxlength:500, required:true});
  const body = area(draft?.body,{rows:6, maxlength:6000, required:true});
  const role=[person.title,person.company].filter(Boolean).join(' · ');
  const {section,matched}=qualificationView(person,profileUrl);
  const initials=person.name.trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]).join('').toUpperCase();
  const result=el('article',{class:'result-person'},el('header',{class:'result-person-heading'},
    el('span',{class:'native-initials','aria-hidden':'true'},initials),el('div',{},el('h3',{},person.name),role?muted(role):null),
    el('span',{class:'native-result-tone','data-match':String(matched)},matched?(task.firstResearch?'School verified':'Matched'):'Unverified')));
  result.append(el('a',{class:'native-profile-link',href:profileUrl,target:'_blank',rel:'noopener noreferrer'},'View LinkedIn profile'));
  if(person.company?.trim()){
    const careers=new URL('https://www.google.com/search');
    careers.searchParams.set('q',person.company.trim()+' official careers open positions');
    result.append(el('a',{class:'native-profile-link',href:careers.href,target:'_blank',rel:'noopener noreferrer'},'Search for openings at '+person.company.trim()+' ↗'));
  }
  const offer=!draft && !withheld && offersEmail(ctx,task)?outreachCard(ctx,task,{...person,profileUrl},{started:Boolean(started?.has(profileUrl))}):null;
  if(offer)result.append(offer);
  result.append(section);
  const networkAction=el('div',{class:'person-actions'},action('Save to Contacts',async()=>{
    const requestId=await resultKey('tracker',task.id,profileUrl);
    const saved=await api('/api/tracker/contacts',{method:'POST',body:{requestId,name:person.name,company:company.value.trim(),title:person.title || '',email:withheld?'':recipient.value.trim(),linkedinUrl:profileUrl}});
    if(ctx.signal.aborted)return;
    if(!saved.id)throw Error('Could not confirm this contact. Check Contacts before retrying.');
    const open=link('View in Contacts →',validTaskId(saved.id)?'#contact/'+encodeURIComponent(saved.id):'#network');
    const focused=networkAction.contains(document.activeElement);
    networkAction.replaceChildren(open);
    if(focused)open.focus({preventScroll:true});
    announce('Saved to Contacts.');
  },true));
  const withheldNotice=()=>{
    const notice=el('div',{class:'review',tabindex:'-1'},muted(withheldMessage));
    if(draft) {
      const prior=el('details',{},el('summary',{},'View previously saved outreach'),muted('Saved recipient · '+draft.recipient),el('strong',{},draft.subject),el('p',{},draft.body));
      if(draft.approvedMailbox){
        const receipt=muted('Approved mailbox · '+draft.approvedMailbox);
        prior.append(receipt);
        prior.addEventListener('toggle',async()=>{
          if(!prior.open)return;
          try {
            const saved=await api('/api/tracker/gmail-agent/drafts/'+draft.requestId+'?expectedMailbox='+encodeURIComponent(draft.approvedMailbox),{signal:ctx.signal});
            if(saved.receipt?.draftId)receipt.textContent='Gmail confirmed your draft in '+draft.approvedMailbox+'.';
          } catch(error){if(!ctx.signal.aborted && error.status!==404)receipt.textContent='Orbit could not check the Gmail confirmation.';}
        });
      }
      notice.append(prior);
    }
    return notice;
  };
  if(withheld) {
    result.append(withheldNotice(),networkAction);
    return result;
  }
  const review = el('details',{class:'review result-review',open:Boolean(task.firstResearch && matched)});
  const charges=muted('Orbit charges 3 credits for a newly obtained usable email.');
  const address=el('div',{class:'review-address'},
    el('div',{class:'review-fields'},field('Company',company),field('Recipient email',recipient)),charges);
  const writing=el('div',{class:'review-writing'});
  review.append(el('summary',{},draft ? 'Review saved outreach' : task.firstResearch ? 'Prepare one personalized draft' : 'Prepare outreach'),
    el('div',{class:'native-message-to'},el('strong',{},'To '+person.name),person.company?' at '+person.company:''),
    address,writing);
  const lookupStatus=el('p',{class:'muted',role:'status','aria-live':'polite'});
  let lookupPending=false;
  const findEmail=async employer=>{
    if(lookupPending)return false;
    if (!employer) throw Error('Enter the company to search.');
    lookupPending=true;
    const before=recipient.value;
    lookupStatus.textContent='Looking up the work email…';
    try {
      const data=await api('/api/apollo/find-email',{method:'POST',taskResult,body:{name:person.name,company:employer,linkedinUrl:profileUrl},signal:ctx.signal});
      if(ctx.signal.aborted)return false;
      const outcome=lookupOutcome(data);
      if(outcome.email)balanceChanged();
      if(outcome.withheld){
        withheld=true;
        const wasFocused=review.contains(document.activeElement),notice=withheldNotice();
        review.replaceWith(notice);
        if(wasFocused)notice.focus();
        announce(withheldMessage);
        return false;
      }
      lookupStatus.textContent=outcome.message;
      if(!outcome.email)return false;
      if(recipient.value!==before){lookupStatus.textContent=outcome.message+' · '+outcome.email+'. Your edited recipient was kept.';return false;}
      recipient.value=outcome.email;
      return true;
    } catch(error){
      if(!ctx.signal.aborted)lookupStatus.textContent=lookupRequestMessage(error);
      return false;
    }finally{lookupPending=false;}
  };
  if(prepared) {
    const {emailStatus,resumeStatus}=task.outreachPreparation;
    address.append(muted(emailStatus==='guessed'?'The provider guessed this address. Check it before you send.':'Email discovery · '+emailStatus));
    if(resumeStatus==='on_file_unreadable')writing.append(muted('Orbit used your saved profile for this message. It could not read your uploaded résumé.'));
    else if(resumeStatus==='used')writing.append(muted('Orbit used your saved profile and résumé for this message.'));
    else if(resumeStatus==='none')writing.append(muted('Orbit used your saved profile for this message.'));
  }
  else address.append(action('Find professional email',()=>findEmail(company.value.trim()),true),lookupStatus);
  const save = async () => {
    if(withheld)throw Error(withheldMessage);
    for (const control of [recipient,subject,body]) if (!control.reportValidity()) throw Error('Complete the recipient, subject and message.');
    if(ctx.signal.aborted)throw Error('Reopen the task before saving.');
    const reply = await api(outreachPath,{method:'PUT',body:{profileUrl,recipient:recipient.value.trim(),subject:subject.value.trim(),body:body.value.trim()}});
    draft=reply.draft;
    return draft;
  };
  const generate=async()=>{
    if (!ctx.profile?.name) throw Error('Add your name in Profile before generating outreach.');
    if (!recipient.reportValidity()) return;
    const data=await api('/api/outreach/compose-draft',{method:'POST',taskResult,body:{},signal:ctx.signal});
    if (!review.isConnected) return;
    subject.value=data.draft.subject;
    body.value=data.draft.body;
    await save();
    announce(data.resumeStatus==='on_file_unreadable'?'Outreach saved using your profile. Orbit could not read the uploaded résumé.':'Outreach saved for review.');
  };
  if(matched && !prepared) {
    writing.append(action('Generate personalized message',generate,true));
    const hasEmployer=person.company && person.evidence.some(e=>e.field==='current_employer' && e.sourceUrl===profileUrl);
    if(hasEmployer && ctx.config.outreachPreparationEnabled)writing.append(action('Find email and prepare draft',async()=>{
      if(!ctx.profile?.name)throw Error('Add your name in Profile before generating outreach.');
      if(await findEmail(person.company))await generate();
    }));
  } else if(!matched) writing.append(muted('Personalized generation requires a match verified from the profile. You can still write your own message below.'));
  writing.append(field('Subject',subject),field('Message',body));
  if(task.outreach?.attachResume)writing.append(muted('Résumé selected · '+(task.outreach.resume?.filename || 'Current profile résumé')));
  if(automated)for(const control of review.querySelectorAll('button,input,textarea'))control.disabled=true;
  const receipt = muted(''), mailboxLabel=muted(''), saveButton=action('Save review',async()=>{
    await save(); announce('Review saved.');
  },true);
  const returnKey='orbit.web.gmail-review.'+ctx.owner;
  const baseline=()=>JSON.stringify([draft?.requestId,draft?.recipient,draft?.subject,draft?.body,draft?.approvedMailbox]);
  let returning=false;
  try {
    const previous=JSON.parse(sessionStorage.getItem(returnKey));
    if(previous?.expires<Date.now())sessionStorage.removeItem(returnKey);
    else if(previous?.task===task.id && previous?.profile===profileUrl){
      returning=true;sessionStorage.removeItem(returnKey);
      if(!draft?.approvedMailbox && previous.baseline===baseline()){
        if(!prepared)recipient.value=previous.recipient;
        company.value=previous.company;subject.value=previous.subject;body.value=previous.body;
      }
    }
  } catch { /* A saved server review remains available without tab-local edits. */ }
  const connectForTask=()=>{
    sessionStorage.setItem(returnKey,JSON.stringify({task:task.id,profile:profileUrl,expires:Date.now()+15*60000,
      baseline:baseline(),recipient:recipient.value,company:company.value,subject:subject.value,body:body.value}));
    location.hash='settings/'+task.id;
  };
  let expectedMailbox='', confirmed=false, loading=false;
  let sendReview;
  const lockConfirmed=(draftId,requestId=draft?.requestId)=>{
    confirmed=true;
    balanceChanged();
    if(task.outreachPreparation && !task.confirmedDraftCount)result.dispatchEvent(new Event('orbit:draft-confirmed',{bubbles:true}));
    approveButton.textContent='Approve Gmail draft';
    for(const control of review.querySelectorAll('button,input,textarea'))control.disabled=true;
    receipt.textContent='Gmail confirmed your draft in '+expectedMailbox+'.';
    if(ctx.config.gmailSendEnabled && draftId && requestId && !sendReview){
      sendReview=reviewedSend(ctx,{taskId:task.id,draftRequestId:requestId,draftId,mailbox:expectedMailbox,
        recipient:recipient.value,subject:subject.value,body:body.value});
      review.append(sendReview);
    }
  };
  const approveButton=action('Approve Gmail draft',async()=>{
    if(!expectedMailbox || confirmed) return;
    const saved=await save();
    if(ctx.signal.aborted || withheld)return;
    const created=await api('/api/tracker/gmail-agent/drafts',{method:'POST',body:{requestId:saved.requestId,expectedMailbox,
      recipient:saved.recipient,subject:saved.subject,body:saved.body}});
    if (!created.draftId) throw Error('Gmail did not return a draft receipt.');
    lockConfirmed(created.draftId,saved.requestId);
  });
  approveButton.disabled=true;
  // Without a Gmail connection the message opens on Gmail's own page, filled in.
  // Orbit does not send it and does not claim it was saved.
  const openInGmail=el('a',{class:'primary',href:'https://mail.google.com/mail/',target:'_blank',rel:'noopener noreferrer',hidden:true,onclick:event=>{
    if(withheld || ![recipient,subject,body].every(control=>control.reportValidity())){event.preventDefault();return;}
    const url=new URL('https://mail.google.com/mail/');
    for(const [key,value] of [['view','cm'],['fs','1'],['tf','1'],['to',recipient],['su',subject],['body',body]])
      url.searchParams.set(key,typeof value==='string'?value:value.value.trim());
    // Gmail refuses longer addresses, so a very long message travels by clipboard.
    const long=url.href.length>8000;
    if(long){url.searchParams.delete('body');void navigator.clipboard.writeText(body.value.trim());}
    openInGmail.href=url.href;
    void save().then(()=>announce(long?'This message is too long to fill in. It is copied, so paste it in Gmail.':'Opened in Gmail. Review saved.'))
      .catch(error=>{if(!ctx.signal.aborted)announce(error.message,true);});
  }},'Open in Gmail ↗');
  const offerGmailPage=()=>{
    if(draft?.approvedMailbox || confirmed || automated)return;
    approveButton.hidden=true;openInGmail.hidden=false;
  };
  async function checkGmail(){
    if(confirmed || loading || automated) return;
    loading=true;
    try {
      const capability=await api('/api/tracker/gmail-agent/capability',{signal:ctx.signal});
      expectedMailbox=capability.available ? capability.email : '';
      if(draft?.approvedMailbox){
        for(const control of review.querySelectorAll('button,input,textarea'))control.disabled=true;
        if(expectedMailbox!==draft.approvedMailbox) {
          mailboxLabel.replaceChildren('Reconnect '+draft.approvedMailbox+' to check this approved draft. ',action('Reconnect Gmail for this task',connectForTask,true));
          return;
        }
        approveButton.textContent='Reconcile approved Gmail draft';
        receipt.textContent='Approved for '+expectedMailbox+'. Checking Gmail confirmation…';
      }
      if(expectedMailbox){
        mailboxLabel.textContent='Gmail draft mailbox · '+expectedMailbox;
        charges.textContent=creditPrices(ctx)?creditPrices(ctx).person+' credits per finished person: 3 when Orbit finds the address, '+(creditPrices(ctx).person-3)+' once Gmail confirms the draft.':
          'Orbit charges 3 credits for a newly obtained usable email and 5 credits once Gmail confirms a new draft.';
        approveButton.hidden=false;openInGmail.hidden=true;
      }else{
        mailboxLabel.textContent='Opens in Gmail with everything filled in. Gmail keeps it as a draft until you send it.'+
          (task.outreach?.attachResume?' Add your résumé there.':'');
        offerGmailPage();
      }
      if(expectedMailbox && draft?.requestId) {
        try {
          const remote=await api('/api/tracker/gmail-agent/drafts/'+draft.requestId+'?expectedMailbox='+encodeURIComponent(expectedMailbox),{signal:ctx.signal});
          if(remote.receipt?.draftId) {
            recipient.value=remote.recipient; subject.value=remote.subject; body.value=remote.body;
            lockConfirmed(remote.receipt.draftId,draft.requestId);
          }
        } catch(error){if(error.status!==404)throw error;}
      }
      approveButton.disabled=!expectedMailbox || confirmed;
    } catch(error){
      mailboxLabel.replaceChildren('Couldn’t verify Gmail. ',action('Check again',checkGmail,true),
        ' ',action('Review Gmail connection',connectForTask,true));
      approveButton.disabled=true;
      offerGmailPage();
    }
    finally {loading=false;}
  }
  saveButton.disabled=automated;
  review.addEventListener('toggle',()=>{if(review.open)void checkGmail();});
  if(returning)review.open=true;
  receipt.setAttribute('role','status');
  review.append(el('div',{class:'review-approval'},mailboxLabel,el('div',{class:'actions'},saveButton,approveButton,openInGmail),receipt));
  if(offer){
    // Orbit does all of it. Writing by hand stays possible, out of the way.
    review.hidden=true;review.open=false;
    const byHand=el('button',{type:'button',class:'text-button',onclick:()=>{review.hidden=false;review.open=true;byHand.remove();subject.focus();}},'Write it myself');
    networkAction.append(byHand);
  }
  result.append(review,networkAction);
  return result;
}

// Refresh the status independently of saved drafts. A provider outage should
// leave the controls and known profiles accessible without enabling a new write.
function searchResults(ctx,path) {
  const count=el('span',{});
  const live=el('span',{class:'run-live',hidden:true},'Live');
  const status=el('div',{class:'history-status',role:'status'});
  const rows=el('div',{class:'people-list'});
  const expand=el('button',{class:'run-expand',type:'button',hidden:true},'See all');
  const groups=()=>[...rows.querySelectorAll('.result-person:not([hidden]) > .person-disclosure')];
  const filter=peopleFilter({onChange:label});
  function label(){
    const list=groups();
    expand.hidden=list.length<2;
    expand.textContent=list.every(group=>group.open)?'Collapse all':'See all';
  }
  expand.addEventListener('click',()=>{
    const list=groups(), open=!list.every(group=>group.open);
    for(const group of list)group.open=open;
    label();
  });
  rows.addEventListener('toggle',event=>{
    if(event.target.classList.contains('person-disclosure'))label();
  },true);
  const panel=el('section',{class:'native-people','aria-label':'Search results'},
    el('header',{class:'native-people-title'},el('h2',{},'People found'),count,expand,live),filter.element,status,rows);
  let current,signature,sequence=0,entries=new Map();
  function update(task,force=false){
    const people=task.people || [];
    current=task;
    const offering=offersEmail(ctx,task);
    const digest=JSON.stringify([offering,people,task.outreachPreparation,task.withheldProfiles || [],!people.length && task.status]);
    if(!force && digest===signature)return;
    signature=digest;
    const revision=++sequence;
    count.textContent=String(people.length);
    expand.hidden=true;
    status.replaceChildren();
    if(!people.length){
      rows.inert=false;rows.removeAttribute('aria-busy');
      entries.clear();filter.update([]);
      rows.replaceChildren(muted(task.status==='completed'?'No matching profiles were returned.':
        ['stopped','failed'].includes(task.status)?'No profiles were saved.':'Profiles will appear here as Orbit finds them.'));
      return;
    }
    // Fail closed until the server returns the reviews for this version.
    const focus=rows.contains(document.activeElement)?document.activeElement:null;
    rows.inert=true;
    rows.setAttribute('aria-busy','true');
    status.textContent='Checking saved outreach…';
    void load();
    async function load(){
      try{
        const {drafts}=await api(path+'/outreach',{signal:ctx.signal});
        if(ctx.signal.aborted || sequence!==revision)return;
        if(!Array.isArray(drafts))throw Error();
        const started=offering?await startedEmails(ctx,task):null;
        if(ctx.signal.aborted || sequence!==revision)return;
        const next=new Map(),items=[];
        for(const [index,person] of people.entries()){
          const draft=drafts.find(d=>d.profileUrl===person.profileUrl);
          const key=JSON.stringify([offering,person,draft,task.outreachPreparation,task.withheldProfiles?.includes(person.profileUrl)===true,index]);
          const node=entries.get(key) || await resultView(person,draft,task,ctx,started);
          if(task.firstResearch && !verifiedProfile(person,task.firstResearch)){
            const badge=node.querySelector('.native-result-tone');
            if(badge){badge.textContent='School unverified';badge.dataset.match='false';}
            const heading=node.querySelector('.criterion-evidence h4');
            if(heading)heading.textContent='School match unverified';
          }
          const header=node.querySelector(':scope > .result-person-heading');
          if(people.length>1 && header){
            const title=el('summary',{class:'result-person-heading'},...header.childNodes);
            header.remove();
            const group=el('details',{class:'person-disclosure',open:!!draft},title,...node.childNodes);
            // The offer stays in sight when the details are folded.
            const offer=group.querySelector(':scope > .reach-out');
            node.replaceChildren(group,...(offer?[offer]:[]));
          }
          const tags=[];
          const verified=node.querySelector('.native-result-tone')?.dataset.match;
          if(verified)tags.push(verified==='true'?'Matched':'Unverified');
          if(draft)tags.push('Saved outreach');
          items.push({person,node,tags,recipient:draft?.recipient});
          next.set(key,node);
        }
        if(ctx.signal.aborted || sequence!==revision)return;
        entries=next;
        rows.replaceChildren(...entries.values());
        filter.update(items);
        status.replaceChildren();
      }catch{
        if(ctx.signal.aborted || sequence!==revision)return;
        rows.replaceChildren(...people.map(person=>{
          const url=personLink(person.profileUrl);
          return el('article',{class:'result-person'},el('h3',{},person.name),muted([person.title,person.company].filter(Boolean).join(' · ')),
            url?el('a',{href:url,target:'_blank',rel:'noopener noreferrer'},'View LinkedIn profile'):null);
        }));
        filter.update(people.map((person,index)=>({person,node:rows.children[index]})));
        status.replaceChildren('Saved outreach is unavailable. ',action('Retry saved outreach',()=>update(current,true),true));
      }finally{
        if(revision===sequence){
          rows.inert=false;rows.removeAttribute('aria-busy');
          if(focus?.isConnected && document.activeElement===document.body)focus.focus({preventScroll:true});
        }
      }
    }
  }
  return {panel,update,live};
}

// A returned profile alone is not evidence of attendance. Check the same
// citations as the individual review and the specific school requested.
function verifiedProfile(person,research){
  const url=personLink(person.profileUrl);
  if(!url || !qualificationView(person,url).matched)return false;
  return !research || Boolean(research.school && person.qualification.criteria.some(c=>c.field==='education' && c.value===research.school));
}

function runCounts(task,matches){
  const people=task.people || [];
  const prep=task.outreachPreparation;
  const confirmed=Number.isSafeInteger(task.confirmedDraftCount) && task.confirmedDraftCount>=0;
  // An outreach limit is a draft goal. Search targetCount can instead refer
  // to an action, so do not use it as an inferred number of profiles.
  const drafts=confirmed && prep?.limit>0;
  const first=Boolean(task.firstResearch);
  const research=task.desktopResearch && task.researchProgress;
  const value=drafts?task.confirmedDraftCount:first?matches:research?research.matched:people.length;
  const target=drafts?prep.limit:first?1:research?research.targetCount:null;
  const label=drafts?'Gmail drafts confirmed':task.goalContract?.firstResearch?'school and industry matches verified':first?'school matches verified':research?'matches':'profiles found';
  const facts=[];
  if(research){
    facts.push('Page '+research.page,research.examined+(research.examined===1?' profile examined':' profiles examined'));
  }else if(task.goalContract?.firstResearch && task.agentState?.research){
    const {pages,profiles}=task.agentState.research;
    facts.push(pages+(pages===1?' results page':' results pages'), profiles+(profiles===1?' profile read':' profiles read'));
  }else if(first || drafts)facts.push(people.length+' '+(people.length===1?'profile':'profiles')+' found');
  if(!first && !research && (task.qualificationCriteria?.length || matches))facts.push(matches+' verified');
  if(!drafts && confirmed)facts.push(task.confirmedDraftCount+' Gmail drafts confirmed');
  return progressCounts(value,target,label,facts);
}

// Finished runs trade the progress bar for the desktop's row of results. The
// first figure always shows; the others only when there is something to show.
function resultMetrics(figures){
  return el('div',{class:'result-metrics'},...figures.filter(([n],i)=>i===0 || n>0).map(([n,label])=>
    el('div',{class:'result-metric'},el('strong',{},String(n)),el('span',{},label))));
}

function progressCounts(value,target,label,facts){
  return el('div',{class:'run-counts'},
    el('div',{class:'run-figure'},String(value),target?el('small',{},' / '+target):null),
    target?el('progress',{max:target,value:Math.min(target,value),'aria-label':label}):null,
    el('div',{class:'run-unit'},label),
    facts.length?el('div',{class:'run-facts'},facts.join(' · ')):null);
}

// Tasks whose Chrome connection was already attempted automatically, since this page loaded or their last Resume.
const autoChromeTried=new Set(), seenRunning=new Set();

export async function taskView(ctx, id, verifiedTask=null) {
  const path=taskBase+'/'+id;
  const container=el('div',{class:'outreach-task'});
  const chrome=taskControls(ctx,id,render);
  const feedback=taskFeedback(ctx,id);
  const sync=el('div',{class:'task-sync',role:'status'});
  const problem=el('div',{class:'task-control-error',role:'alert'});
  const main=el('div',{class:'native-run-main'});
  const results=searchResults(ctx,path);
  const orb=el('orbit-native-orb',{size:112,state:'waiting','aria-hidden':'true'});
  // A task reopened after leaving Orbit starts with its context visible.
  const goal=el('details',{class:'run-goal',open:Boolean(verifiedTask)});
  const title=el('span',{class:'task-context'});
  const refresh=action('Refresh status',()=>poll(true),true);
  chrome.toolbar.prepend(title,refresh);
  const firstEmail=firstEmailControl(ctx,container);
  const browserStatus=el('p',{class:'task-browser-status',role:'status'});
  const budget=emailBudget(ctx);
  let current,version,timer,readController,changing=false,failures=0,chromeButton;
  // What the progress block last showed, so a real change animates once.
  let shownCount=null,shownHeading=null;
  // A grant conflict invalidates the proposal, independently of subsequent
  // status reads. Only a fresh proposal may be approved. Store no page content.
  const blockedKey='orbit.web.blocked-review.'+ctx.owner+'.'+id;
  let blocked;
  try{blocked=sessionStorage.getItem(blockedKey);}catch{}
  const reviewKey=review=>JSON.stringify([review.actionId,review.goalRevision]);
  function markBlocked(value){
    blocked=value;
    try{if(value)sessionStorage.setItem(blockedKey,value);else sessionStorage.removeItem(blockedKey);}catch{}
  }
  function requestFreshReview(controls){
    for(const btn of controls.querySelectorAll('button'))btn.disabled=true;
    problem.replaceChildren('Browser authorization changed. ',
      action('Prepare fresh review',()=>change('resume',controls),true),
      link('Review your browser connection','#settings/'+id+'/chrome'));
  }
  let checkingBrowser=false,checkAgain=false,lastBrowserCheck=0;
  const windowGoalOf=task=>task.kind==='web_goal' && ctx.config.outreachDraftsEnabled===true;
  const windowGoal=()=>windowGoalOf(current);
  const needsOutreachGrant=(task=current)=>Boolean(task) && ctx.config.extensionId && (
    (task.desktopResearch && task.status?.startsWith('paused_')) ||
    ((task.kind==='web_people_search' || windowGoalOf(task)) && task.status==='paused_browser' &&
      (ctx.config.releaseId || ctx.config.minimumReleaseId || ctx.config.storeExtensionId)));
  const grantMode=()=>current.desktopResearch?'research':Boolean(windowGoal() || current.goalContract?.firstResearch);
  async function checkBrowser(){
    if(ctx.signal.aborted || document.hidden || !browserStatus.isConnected || !ctx.config.extensionId)return;
    if(checkingBrowser){checkAgain=true;return;}
    const outreach=needsOutreachGrant();
    function showConnection(message,ready=false){
      if(ctx.signal.aborted || !browserStatus.isConnected || checkAgain)return;
      browserStatus.textContent=message;
      if(!outreach || current.status!=='paused_browser')return;
      // Paused is still the server state. This cue never submits a resume.
      const heading=main.querySelector('.task-progress > h1');
      const label=ready && !draftConnection(current)?'Ready to resume':statusText(current);
      const resume=main.querySelector('[data-resume]');
      const settings=main.querySelector('.task-reconnect');
      if(resume)resume.className=ready?'primary':'secondary';
      settings?.classList.toggle('primary',!ready);
      if(heading && heading.textContent!==label){
        heading.textContent=label;
        document.title=label+' · Orbit';
      }
    }
    checkingBrowser=true;lastBrowserCheck=Date.now();
    try{
      if(outreach){
        const connection=await outreachConnection(ctx,grantMode());
        showConnection(connection.message+(connection.ready?' Choose Resume to continue.':''),connection.ready);
        return;
      }
      const data=await api('/api/extension-beta/state',{signal:ctx.signal});
      if(ctx.signal.aborted || !browserStatus.isConnected)return;
      const apply=container.dataset.product==='auto-apply';
      if(data.status==='Reconnecting'){
        browserStatus.textContent='Chrome is reconnecting. Wait for a connection before resuming.';return;
      }
      if(data.status!=='Connected'){
        browserStatus.textContent='Connect Chrome to continue with '+(apply?'this employer form.':'this task.');return;
      }
      if(data.updateRequired || !releaseAccepted(ctx.config,data.releaseId)){
        browserStatus.textContent='Update Orbit and reconnect Chrome to continue this saved task.';return;
      }
      browserStatus.textContent=apply?'Chrome connected. Select this employer form in the extension, then check the authorized form here.':
        current.kind==='web_goal' || current.desktopResearch?(data.goalBrowserReady===true && data.authorizedTabs?.browser>0 && data.agentReady!==false
          ?'A browser tab is authorized for this account. Check the selected tab before resuming.'
          :current.desktopResearch?'On https://www.linkedin.com, open Orbit for Chrome and choose “Authorize this page for goal tasks”.':
          'This account has no authorized Outreach tab. In Chrome, open the Orbit extension and choose “Authorize this page for goal tasks”. A LinkedIn search grant alone is insufficient.'):
        data.agentReady===false?'Chrome is connected to your account. The browser agent isn’t ready yet. Check the connection before resuming.':
        data.browserReady===true && data.authorizedTabs?.linkedin>0?'LinkedIn authorized for this account. Choose Resume to continue.':
        'Chrome is connected to your account. Open Orbit on your signed-in LinkedIn tab and choose “Use this LinkedIn tab”.';
    }catch{showConnection('Chrome status is unavailable. Review your connection to check again.');}
    finally{
      checkingBrowser=false;
      if(checkAgain){checkAgain=false;void checkBrowser();}
    }
  }

  // Receipt counts can change without updating the task's own timestamp.
  const versionOf=task=>JSON.stringify([task.updatedAt,task.status,task.stage,task.errorCode,task.receipt,
    task.name,task.targetCount,task.researchProgress,task.outreach,task.draftConnection,
    task.outreachPreparation,task.referralId,task.referralStatus,task.referralPreparationStatus,task.approvedDraftCount,
    task.confirmedDraftCount,personCount(task),task.people,task.withheldProfiles,task.goalContract,task.pendingBrowserAction,task.agentState,task.emailWriting,task.lookingAt,task.reviewedPeople]);
  const checked=el('time',{});
  const freshnessMs=15000;
  let lastCheck=0,freshnessTimer,revision=0,manualRefreshPending=false;
  let browserConflictRevision;
  function markChecked(){
    // The service clock can differ from this device. Show when this tab read
    // the status and keep the service's own event timestamp in the console.
    const now=new Date();
    lastCheck=now.getTime();
    // Expire the live indicator even if the next network read hangs.
    clearTimeout(freshnessTimer);
    freshnessTimer=setTimeout(indicateActivity,freshnessMs);
    checked.dateTime=now.toISOString();
    checked.textContent=now.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'});
    failures=0;
    sync.replaceChildren();
  }
  function indicateActivity(){
    const age=Date.now()-lastCheck;
    const fresh=!ctx.signal.aborted && !document.hidden && navigator.onLine && !failures && age>=0 && age<freshnessMs;
    const running=fresh && current.status==='running';
    results.live.hidden=!running;
    const state=running?'working':current.status==='failed'?'error':
      fresh && (current.status==='queued' || preparingOutreach(current))?'thinking':
      // The desktop closes its ring in green once the target is reached.
      runResult(current)?(runResult(current).reached?'success':'idle'):
      current.confirmedDraftCount>0?'success':'waiting';
    if(orb.getAttribute('state')!==state)orb.setAttribute('state',state);
  }
  function schedule(soon=false){
    clearTimeout(timer);
    indicateActivity();
    if(ctx.signal.aborted || !navigator.onLine || readController || changing)return;
    if(manualRefreshPending){
      manualRefreshPending=false;
      void poll(true);
      return;
    }
    if(!needsRefresh(current))return;
    // Chrome can put the workspace behind the LinkedIn tab during Resume.
    // Keep a slower read of the open task while the worker can make progress.
    if(document.hidden && current.status?.startsWith('paused_'))return;
    const interval=document.hidden?10000:
      current.referralPreparationStatus==='awaiting_approval' && !current.approvedDraftCount?5000:2500;
    timer=setTimeout(()=>poll(),soon?500:Math.min(30000,interval*2**Math.min(failures,4)));
  }
  async function poll(force=false){
    if(ctx.signal.aborted || (!force && !needsRefresh(current)))return;
    if(!navigator.onLine){
      sync.textContent='Offline · Showing the last known status.';
      indicateActivity();
      return;
    }
    if(readController || changing){
      if(force)manualRefreshPending=true;
      return;
    }
    if(!container.isConnected){schedule();return;}
    clearTimeout(timer);
    readController=new AbortController();
    indicateActivity();
    const start=revision;
    if(Date.now()-lastBrowserCheck>9000 || force)void checkBrowser();
    try{
      const payload=await api(path,{signal:AbortSignal.any([ctx.signal,readController.signal])});
      if(ctx.signal.aborted || chrome.isInteracting() || changing || start!==revision)return;
      if(payload.task?.id!==id)throw Error();
      const changed=payload.task.status!==current.status || preparingOutreach(payload.task)!==preparingOutreach(current);
      if(versionOf(payload.task)!==version || force)render(payload.task,payload);
      else markChecked();
      if(changed)window.dispatchEvent(new Event('orbit:task-progress'));
    }catch{
      if(ctx.signal.aborted || start!==revision)return;
      failures++;
      sync.textContent=needsRefresh(current)?'Showing the last known status. Orbit will retry automatically.':'Couldn’t refresh this task. Check your connection and retry.';
    }finally{readController=null;schedule();}
  }
  function reconcile(){
    if(!navigator.onLine && needsRefresh(current))sync.textContent='Offline · Showing the last known status.';
    if(document.hidden || !navigator.onLine)schedule();
    else if(needsRefresh(current))void poll();
  }

  // Pair this Chrome profile, open LinkedIn, authorize it and resume, in one click.
  function oneClickChrome(controls){
    let auto=false;
    const button=action('Connect Chrome and continue',async()=>{
      problem.textContent='';
      try{
        const outcome=await connectChromeForOutreach(ctx);
        if(ctx.signal.aborted)return;
        if(outcome==='sign_in'){
          browserStatus.textContent='Sign in to LinkedIn in the window Orbit opened, then choose Continue.';
          button.textContent='Continue';
          return;
        }
        if(outcome==='manual'){
          browserStatus.textContent='Chrome is connected. Open linkedin.com, click the Orbit icon in the Chrome toolbar and choose “Authorize this page for goal tasks”, then choose Resume. Updating Orbit for Chrome makes this one click.';
          return;
        }
        browserStatus.textContent='LinkedIn is ready. Resuming…';
        for(let attempt=0;attempt<8 && !ctx.signal.aborted;attempt++){
          const connection=await outreachConnection(ctx,grantMode());
          if(connection.ready){await change('resume',controls);return;}
          await new Promise(resolve=>setTimeout(resolve,1500));
        }
        if(!ctx.signal.aborted)browserStatus.textContent='LinkedIn is open and authorized. Choose Resume to continue.';
      }catch(error){
        // An automatic attempt without the extension stays quiet; the button remains.
        if(!ctx.signal.aborted && !(auto && error.install))problem.textContent=error.message;
      }finally{auto=false;}
    });
    button.className='primary task-connect-chrome';
    button.autoClick=()=>{auto=true;button.click();};
    return button;
  }
  async function change(verb,controls,decision){
    if(changing || chrome.isInteracting() || (decision && blocked===reviewKey(decision)))return;
    revision++;
    // A prior status read cannot confirm this action. Don't let it hold
    // the next check behind its entire timeout.
    readController?.abort();
    clearTimeout(timer);
    browserConflictRevision=undefined;
    changing=true;controls.inert=true;chrome.toolbar.inert=true;
    controls.setAttribute('aria-busy','true');
    try{
      // The server accepts a paired device even when no LinkedIn tab has
      // been selected. Avoid queueing a run the relay would immediately refuse.
      if(verb==='resume' && needsOutreachGrant()){
        const connection=await outreachConnection(ctx,grantMode());
        if(ctx.signal.aborted)return;
        if(!connection.ready){
          browserStatus.textContent=connection.message;
          void checkBrowser();
          return;
        }
      }
      const connection=verb==='resume' && draftConnection(current);
      if(connection && connection.status!=='confirm')return;
      const payload=decision
        ? await api('/api/workspace/goal-tasks/'+encodeURIComponent(id)+'/approve',{method:'POST',body:decision})
        : await api(path+'/'+verb,{method:'POST',body:connection?{confirmDraftConnection:connection.revision}:{}});
      if(ctx.signal.aborted)return;
      if(payload.task?.id!==id)throw Error('Orbit couldn’t confirm the change. Refresh the task status before trying again.');
      if(decision)manualRefreshPending=true;
      render(payload.task,payload);
      window.dispatchEvent(new Event('orbit:task-progress'));
    }catch(error){
      if(!ctx.signal.aborted){
        problem.textContent=error.message+' ';
        if(decision){
          if(error.status===409 && /^Browser authorization changed\b/i.test(error.message)){
            markBlocked(reviewKey(decision));
            requestFreshReview(controls);
            return;
          }else problem.append(action('Check latest review',()=>poll(true),true));
          for(const b of controls.querySelectorAll('button'))b.disabled=true;
        }
        if(verb==='resume' && error.status===409){
          // A valid Gmail confirmation can still be blocked by an expired Chrome grant.
          // Keep that recovery link until another action or a different confirmation.
          if(/browser/i.test(error.message))browserConflictRevision=draftConnection(current)?.revision;
          else if(draftConnection(current) || /gmail|mailbox/i.test(error.message)){
            manualRefreshPending=true;
            return;
          }
        }
        if(error.status===409 && /reconnect|browser/i.test(error.message) && !main.querySelector('.task-reconnect')){
          const reconnect=link('Review your browser connection','#settings/'+id+'/chrome','secondary');
          problem.append(reconnect);
          if(!decision)reconnect.focus({preventScroll:true});
        }
      }
    }finally{
      changing=false;controls.inert=false;chrome.toolbar.inert=false;controls.removeAttribute('aria-busy');
      schedule(verb==='resume');
    }
  }

  function animateProgress(info){
    const h1=info.querySelector(':scope > h1'),stage=info.querySelector(':scope > .task-stage');
    const text=h1?.textContent || '';
    if(shownHeading!==null && text!==shownHeading){h1?.classList.add('heading-swap');stage?.classList.add('heading-swap');}
    shownHeading=text;
    const figure=info.querySelector('.run-figure');
    const number=figure?.firstChild,target=Number(number?.nodeValue);
    if(!figure || !Number.isFinite(target)){shownCount=null;return;}
    const from=shownCount;shownCount=target;
    if(from===null || from>=target || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    // The figure always shows the confirmed value; only the change is marked.
    figure.classList.add('count-bump');
  }
  function render(task,payload=null){
    if(ctx.signal.aborted)return;
    if(task?.id!==id)throw Error('Orbit couldn’t verify this task. Reopen it from Task history.');
    if(['queued','running'].includes(task.status))seenRunning.add(id);
    const nextVersion=versionOf(task);
    const charged=row=>JSON.stringify(row.agentState?.emailOutcomes ?? outcomeCounts(row));
    const refreshBalance=current && (charged(current)!==charged(task) || current.status!==task.status || current.outreachPreparation?.status!==task.outreachPreparation?.status ||
      current.approvedDraftCount!==task.approvedDraftCount || current.confirmedDraftCount!==task.confirmedDraftCount);
    const application=task.kind==='web_application' || task.kind==='web_job_search';
    if(application){
      const view=jobTask(ctx,task,async()=>{
        const response=await api(path,{signal:ctx.signal});render(response.task,response);
      });
      chrome.update(task,payload,view.querySelector('.job-card,.native-people'));
      container.replaceChildren(chrome.toolbar,sync,view,chrome.consolePanel,chrome.footer);
      if(task.stage==='needs_input' && ctx.config.extensionId)view.querySelector('.job-card')?.prepend(browserStatus);
    }else{
      if(!container.contains(main))container.append(chrome.toolbar,sync,main,results.panel,chrome.consolePanel,chrome.footer,feedback.element);
      feedback.update(task);
      // Email outreach and desktop research use the desktop dashboard layout:
      // progress on the left, people on the right, during and after a run.
      const emailGoal=task.kind==='web_goal' && Boolean(task.goalContract?.emailDelivery);
      container.classList.toggle('email-goal',emailGoal || Boolean(task.desktopResearch));
      // Action mode has no list of people beside it: like the desktop, one
      // column holds the goal, any decision, the results and the plan.
      const actionTask=isActionTask(task);
      container.classList.toggle('action-goal',actionTask);
      const firstResult=Boolean(task.firstResearch && task.status==='completed');
      const emptyFirstSearch=firstResult && !task.people?.length;
      container.classList.toggle('empty-first-search',emptyFirstSearch);
      const result=runResult(task);
      const archived=!emailGoal && !actionTask && !firstResult && !result && ['completed','failed','stopped'].includes(task.status) && !preparingOutreach(task) && !hasReview(task);
      if(archived && !container.classList.contains('saved-work'))goal.open=true;
      // Like the desktop, the goal stays folded, unless a finished email task
      // attached a résumé: which file went out should be visible at a glance.
      if(emailGoal && task.status==='completed' && task.outreach?.attachResume && !goal.dataset.shown){
        goal.open=true;goal.dataset.shown='true';
      }
      container.classList.toggle('saved-work',archived);
      const matches=(task.people || []).filter(p=>verifiedProfile(p,task.firstResearch)).length;
      const heading=firstResult?(matches?'You found your first connection.':'No matching alumni verified yet.'):result?.heading || statusText(task);
      const writing=writingNow(task);
      const detail=hasReview(task)?'Orbit is waiting for your decision.':
        writing && writing.stage!=='saved'?'Now working on the email to '+(writing.person.name || 'this person')+'.':
        statusDetail(task) || (task.status==='running'?'Orbit is working on your task…':result?.detail || '');
      orb.setAttribute('size',hasReview(task)?64:result || (actionTask && !isActiveTask(task))?92:112);
      const focused=document.activeElement===goal.firstChild;
      goal.replaceChildren(el('summary',{},'Goal'),el('p',{class:'native-run-goal'},task.goal));
      if(task.outreach){
        const {emailTemplate,attachResume,resume}=task.outreach;
        const brief=el('dl',{class:'task-search-brief'},
          el('dt',{},'Résumé'),el('dd',{},attachResume?'Selected · '+(resume?.filename || 'Profile résumé'):'No attachment'));
        if(emailTemplate)brief.append(el('dt',{},'Subject'),el('dd',{},emailTemplate.subject || 'Orbit writes the subject'),
          el('dt',{},'Email body'),el('dd',{},emailTemplate.body || 'Orbit writes the body'));
        goal.append(brief);
      }
      const info=el('section',{class:'task-progress','aria-label':'Task progress','data-state':task.status},
        archived?el('div',{class:'saved-work-meta'},productName(task),task.createdAt?' · ':null,taskDate(task.createdAt)):orb,
        task.name?el('p',{class:'run-name'},task.name):null,
        el('h1',{'aria-live':'polite'},heading),
        detail?el('p',{class:'task-stage'},detail):null,emptyFirstSearch?null:goal);
      if(task.kind==='web_goal'){
        const email=task.goalContract?.emailDelivery;
        if(email){
          const count=confirmedGoalEmailCount(task.agentState?.emailOutcomes,email.mode);
          const found=personCount(task);
          const reviewed=task.reviewedPeople?.length || 0;
          const facts=[reviewed && reviewed+(reviewed===1?' profile read':' profiles read'),found!==null && found+(found===1?' person found':' people found')].filter(Boolean);
          info.append(result?resultMetrics([[count,email.mode==='send'?'Emails sent':'Gmail drafts'],[found,'People found']]):
            progressCounts(count,email.targetCount,email.mode==='send'?'Emails sent':'Gmail drafts confirmed',facts));
          if(task.status.startsWith('paused_')){
            budget.render(email.mode,email.targetCount-count);
            info.append(budget.element);
          }
        }else{
          info.append(el('span',{class:'action-mode-badge'},'Action mode'));
          if(task.agentState?.summary && !task.agentState.result)info.append(muted(task.agentState.summary));
        }
      }else if(result)info.append(resultMetrics([[result.count,'People found'],[task.researchProgress.examined,'People reviewed']]));
      else if(!emptyFirstSearch)info.append(runCounts(task,matches));
      const controls=el('div',{class:'actions'});
      if(task.kind==='web_people_search' && task.status==='paused_attention' && task.errorCode?.startsWith('RESEARCH_')){
        const revise=link('Edit search criteria',task.firstResearch?'#setup/outreach':'#outreach','secondary');
        if(task.desktopResearch && task.goal)revise.addEventListener('click',()=>{
          sessionStorage.setItem('orbit.web.reuse.'+ctx.owner,task.goal);
          deferFirstRun(ctx,'outreach');
        });
        controls.append(revise);
      }
      if(firstResult) {
        if(matches)info.append(muted(task.goalContract?.firstResearch?
          'Verified education at '+task.firstResearch.school+' and current work in '+task.firstResearch.industry+'. Review the evidence below.':'LinkedIn education lists '+task.firstResearch.school+' for the verified match. Review the profile before drafting an email.'));
        else {
          if(emptyFirstSearch)info.append(muted('No LinkedIn profiles matched your search for alumni of '+task.firstResearch.school+'. Try a different school name or field.'),goal);
          else info.append(muted('Orbit could not verify attendance at '+task.firstResearch.school+' from the available LinkedIn education details. Try another school name or search.'));
          controls.append(link('Try another research task','#setup/outreach','primary'));
        }
        const person=matches && firstEmailOffered(ctx)?task.people.find(p=>verifiedProfile(p,task.firstResearch)):null;
        if(person && guidesFirstEmail(ctx,task.id)){controls.append(firstEmail.button(task,person));firstEmail.offer(task,person);}
        controls.append(link('Finish for now',ctx.config.nextStepEnabled===true?'#home':'#outreach','secondary'));
      }
      if(!task.firstResearch && ctx.config.nextStepEnabled===true && offersEmail(ctx,task))controls.append(link('Back to Home','#home','secondary'));
      const preparation=task.outreachPreparation;
      if(preparation && !(['stopped','failed'].includes(task.status) && ['requested','preparing'].includes(preparation.status))){
        const text={requested:'Outreach queued for one verified match.',preparing:'Finding a professional email and preparing outreach…',
          awaiting_approval:'Outreach is ready for your review.',uncertain:'Provider confirmation needed.',failed:'Outreach preparation stopped.',no_match:'No eligible match for outreach.'};
        if(task.approvedDraftCount>task.confirmedDraftCount)info.append(muted('Email approved · Gmail confirmation pending'));
        else if(task.confirmedDraftCount>0)info.append(muted('Gmail confirmed the saved draft.'));
        else if(!ctx.config.outreachPreparationEnabled && ['requested','preparing'].includes(preparation.status))info.append(muted('Automatic outreach is waiting for email discovery and writing to be available. Orbit has kept your request.'));
        else info.append(muted(text[preparation.status] || 'Checking outreach progress.'));
        const emailFailure=preparationEmailMessage(preparation);
        if(emailFailure)info.append(muted(emailFailure));
        else if(preparation.reason)info.append(muted(preparation.reason));
        if(preparation.status==='awaiting_approval'){
          if(preparation.emailStatus)info.append(muted('Discovered email · '+preparation.emailStatus));
          if(preparation.resumeStatus==='on_file_unreadable')info.append(muted('Orbit used your saved profile. It could not read the uploaded résumé.'));
        }
        if(ctx.config.outreachPreparationEnabled && !emailFailure && ['failed','uncertain'].includes(preparation.status))controls.append(action(preparation.status==='uncertain'?'Check provider receipt':'Retry preparation',async()=>{
          await api(path+'/prepare-outreach',{method:'POST',body:{retry:true}});
          if(!ctx.signal.aborted)await poll(true);
        },true));
      }
      if(task.kind==='web_people_search' && task.query && task.query!==task.goal){
        const criteria=(task.qualificationCriteria || []).map(item=>item.value).filter(Boolean);
        const summary=el('dl',{class:'task-search-brief'},el('dt',{},'Search terms'),el('dd',{},task.query));
        if(criteria.length)summary.append(el('dt',{},'Criteria'),el('dd',{},criteria.join(' · ')));
        goal.append(summary);
      }
      if(task.kind==='web_people_search' && task.status==='completed' && task.people?.length &&
          Array.isArray(task.qualificationCriteria) && !task.qualificationCriteria.length && !task.firstResearch){
        info.append(muted('No criteria were set. Review these profiles on LinkedIn before using them.'));
        if(ctx.config.plannerEnabled && task.goal)controls.append(action('Review search goal',()=>{
          sessionStorage.setItem('orbit.web.reuse.'+ctx.owner,task.goal);
          deferFirstRun(ctx,'outreach');
          location.hash='outreach';
        },true));
      }
      const connection=draftConnection(task),unpaid=outOfCredits(task),lostGmail=sendingLostGmail(task),resting=waitsForLinkedIn(task);
      if(unpaid)controls.append(link('Review credits','#billing','primary'));
      if(lostGmail)controls.append(link('Reconnect Gmail','#settings/gmail','primary'));
      if(connection?.status==='reconnect')controls.append(link('Reconnect Gmail','#settings/'+encodeURIComponent(task.id)+'/gmail','primary'));
      for(const [verb,label,states] of [
        // While waiting for Chrome, Resume and Stop are the useful choices;
        // offering Pause beside Resume reads as two opposite states at once.
        ['pause','Pause',['queued','running']],['resume','Resume',['paused_user','paused_attention','paused_browser']]
      ])if(states.includes(task.status) && !(verb==='resume' && (hasReview(task) || task.errorCode==='RESEARCH_LIMIT_REACHED'))){
        if(verb==='resume' && connection && connection.status!=='confirm')continue;
        const text=verb==='resume' && connection?'Resume drafts with '+connection.email:verb==='resume' && resting?'Continue anyway':label;
        const button=action(text,()=>{
          // Whoever resumes wants Orbit's window back too, if that is what's missing.
          if(verb==='resume')autoChromeTried.delete(task.id);
          return change(verb,controls);
        },verb!=='resume' || task.status==='paused_browser' || unpaid || lostGmail || resting);
        if(verb==='resume')button.dataset.resume='';
        controls.append(button);
      }
      controls.append(chrome.stopButton);
      const showChrome=!unpaid && !lostGmail && !resting && (!connection || connection.status==='confirm' && task.status==='paused_browser');
      if(showChrome && ctx.config.extensionId && (task.status==='paused_browser' || (task.desktopResearch && task.status?.startsWith('paused_'))))info.append(browserStatus);
      if(showChrome && task.status==='paused_browser' && needsOutreachGrant(task)){
        const connectButton=oneClickChrome(controls);
        info.append(connectButton,
          link('Connection settings','#settings/'+encodeURIComponent(task.id)+'/chrome','task-settings-link'));
        // Don't wait for a click: with the extension installed, connect and open LinkedIn right away.
        // After a short break Chrome renews its own connection and the task goes on;
        // a second connection from here would cut that one off, so give it time first.
        chromeButton=connectButton;
        if(!autoChromeTried.has(task.id)){
          autoChromeTried.add(task.id);
          const renewing=seenRunning.has(task.id) && ['BROWSER_DISCONNECTED','browser_grant_rotated'].includes(task.errorCode);
          setTimeout(()=>{if(!ctx.signal.aborted && current.id===task.id && current.status==='paused_browser' && chromeButton?.isConnected)chromeButton.autoClick();},renewing?15000:0);
        }
      }else if(showChrome && (['paused_browser','paused_attention'].includes(task.status) || task.errorCode==='AUTH_REVOKED'))
        info.append(link('Review your browser connection','#settings/'+encodeURIComponent(task.id)+'/chrome',
          task.status==='paused_browser'?'task-reconnect primary':'task-reconnect'));
      const panel=actionTask?actionPanel(task,hasReview(task)?actionReview(task,(body,row)=>change('decide',row,body),problem):null):null;
      if(panel)info.append(panel);
      if(!panel?.contains(problem))info.append(problem);
      if(isActiveTask(task) || controls.childElementCount>1)info.append(controls);
      const back=task.sourceApplicationId?link('Back to application','#task/'+task.sourceApplicationId,'task-history-link'):link('← Task history','#history','task-history-link');
      main.replaceChildren(back,info);
      animateProgress(info);
      if(focused)goal.firstChild.focus({preventScroll:true});
      if(emailGoal){
        const previous=container.querySelector('.action-results') || results.panel;
        const next=emailResults(task,path,ctx.signal);
        previous.replaceWith(next);
        chrome.update(task,payload,next);
      }else if(actionTask){
        results.panel.hidden=true;
        chrome.update(task,payload,panel || main);
      }else{
        results.panel.hidden=emptyFirstSearch;
        chrome.update(task,payload,emptyFirstSearch?main:results.panel);
        if(firstResult)chrome.footer.hidden=true;
        results.update(task);
      }
      if(task.status==='completed' && preparation?.status==='requested')window.dispatchEvent(new Event('orbit:outreach-pending'));
    }
    if(container.isConnected)document.title=container.querySelector('h1').textContent+' · Orbit';
    container.dataset.product=application?'auto-apply':'outreach';
    container.dataset.orbitState=statusText(task);
    title.replaceChildren(productName(task),' · Checked ',checked);
    markChecked();
    if(!browserConflictRevision || browserConflictRevision!==draftConnection(task)?.revision || current?.status!==task.status){
      browserConflictRevision=undefined;
      problem.replaceChildren();
    }
    if(blocked){
      if(hasReview(task) && blocked===reviewKey(task.pendingBrowserAction)){
        requestFreshReview(main.querySelector('.action-review .actions'));
      }else if(hasReview(task) || !isActiveTask(task))markBlocked(null);
    }
    // Only commit a terminal snapshot once the UI accepted it. Otherwise a
    // render error would stop polling while the old status is still visible.
    current=task;version=nextVersion;revision++;
    try{ctx.rememberTask?.(task);}catch{
      // Local storage is optional. The task is still available in history.
    }
    if(refreshBalance)balanceChanged();
    schedule();
    requestAnimationFrame(checkBrowser);
  }
  const payload=verifiedTask?{task:verifiedTask}:await api(path,{signal:ctx.signal});
  render(payload.task,payload);
  results.panel.addEventListener('orbit:draft-confirmed',()=>poll(true),{signal:ctx.signal});
  window.addEventListener('focus',checkBrowser,{signal:ctx.signal});
  window.addEventListener('focus',reconcile,{signal:ctx.signal});
  window.addEventListener('pageshow',reconcile,{signal:ctx.signal});
  window.addEventListener('online',reconcile,{signal:ctx.signal});
  window.addEventListener('offline',reconcile,{signal:ctx.signal});
  document.addEventListener('visibilitychange',reconcile,{signal:ctx.signal});
  ctx.signal.addEventListener('abort',()=>{clearTimeout(timer);clearTimeout(freshnessTimer);},{once:true});
  return container;
}
