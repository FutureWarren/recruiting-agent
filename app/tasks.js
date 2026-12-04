import { clearComposer, readComposer, writeComposer } from './composer-draft.js';
import { platformGuide } from './platform-guide.js';
import { jobTask } from './jobs.js';
import { saveWorkspaceGoal } from './saved-goals.js';
import { deferFirstRun, readFirstRun } from './first-run.js';
import { lookupOutcome, lookupRequestMessage, preparationEmailMessage, withheldMessage } from './email-lookup.js';
import { api, resultKey } from './api.js';
import { reviewedSend } from './mail-actions.js';
import { invitationReview } from './linkedin-invitations.js';
import { taskActions, suggestedTaskAction, invitationStatus } from './task-action.js';
import { documentPicker } from './documents.js';
import { goalPage, goalTaskView, goalStatus, isGoalTask } from './goal-tasks.js';
import { clearApplicationHandoff, readApplicationHandoff } from './application-handoff.js';
import { h, el, card, field, area, input, link, action, muted, announce, personLink } from './ui.js';

const labels = {
  queued:'Queued', running:'Searching', paused_user:'Paused by you', paused_attention:'Action needed',
  paused_browser:'Waiting for Chrome', completed:'Completed', failed:'Failed', stopped:'Stopped'
};
const taskBase = '/api/workspace/tasks';
const statusText = task => isGoalTask(task) ? goalStatus(task) : task.requestedAction==='linkedin_connection_invite' && invitationStatus(task) || (task.kind==='web_job_search'?'Postings found':task.kind==='web_application'?
  ({submitted:'Submitted',attempted:'Checking receipt',ready:'Ready to review',manual_submit:'Finish on employer site',needs_input:'Action needed',preparing:'Preparing form',approved:'Approved'})[task.stage]||labels[task.status]:labels[task.status] || task.status);
const statusMark = task => el('span',{class:'task-status', 'data-state':task.status},statusText(task));
const nativeOrb=(size,state='idle')=>el('orbit-native-orb',{size,state,class:'nt-brand-mark brand-original-orbit','aria-hidden':'true'});

export function taskRow(task) {
  const date=new Date(task.createdAt);
  return el('a',{class:'row task-row feature-row', href:'#task/'+encodeURIComponent(task.id)},
    el('div',{},el('strong',{},task.goal),task.createdAt && Number.isFinite(date.valueOf())
      ? el('time',{dateTime:date.toISOString()},date.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})) : null),
    statusMark(task));
}

// The history API mixes product types and returns its newest page first.
export async function recentTasks(ctx, matches) {
  const recent=[];
  let cursor;
  do {
    const page=await api(taskBase+(cursor?'?before='+encodeURIComponent(cursor):''),{signal:ctx.signal});
    recent.push(...page.tasks.filter(matches));
    cursor=page.nextCursor;
  } while(recent.length<3 && cursor);
  return recent.slice(0,3);
}

function readEditor(key) {
  try {
    const value=JSON.parse(sessionStorage.getItem(key));
    return typeof value?.goal==='string' ? value : null;
  } catch {return null;}
}

export async function outreachPage(ctx,options={}) {
  if(ctx.config.goalAgentEnabled===true&&!options.email){
    const stage=el('div',{class:'task-composer-stage'});
    const showGoal=async()=>stage.replaceChildren(await goalPage(ctx,await recentTasks(ctx,()=>true),{openEmail:async draft=>{
      stage.replaceChildren(await outreachPage(ctx,{email:true,...draft,onChangeGoal:showGoal}));
    }}));
    await showGoal();return stage;
  }
  const {owner,config,profile,signal}=ctx;
  const recent=await recentTasks(ctx,task=>!task.kind || task.kind==='web_people_search');
  const oldKey='orbit.web.pending-task.'+owner;
  const key=oldKey+'.cold-email';
  const editorKey='orbit.web.cold-email-editor.'+owner;
  const reuseKey='orbit.web.reuse.'+owner;
  const reusedGoal=sessionStorage.getItem(reuseKey);
  const handoff=window.OrbitNetworkingBridge?.read()?.goal;
  const savedApplication=readApplicationHandoff(owner);
  // Old #home and #cold-email submissions can each have a retry receipt.
  const legacy=readEditor(oldKey), pending=readEditor(key);
  const editor=readComposer(editorKey);
  const restored=editor || pending || legacy;
  const initialGoal=options.goal || reusedGoal || handoff || restored?.goal || savedApplication?.goal || '';
  const sameGoal=restored?.goal===initialGoal ? restored : null;
  let plan=sameGoal?.requestedAction && sameGoal?.planSignature && Array.isArray(sameGoal.qualificationCriteria) && sameGoal.query
    ? {goal:initialGoal.trim(),query:sameGoal.query,qualificationCriteria:sameGoal.qualificationCriteria,planSignature:sameGoal.planSignature,
      requestedAction:sameGoal.requestedAction,targetCount:sameGoal.targetCount}
    : null;
  const goal=area(initialGoal,{id:'outreach-goal',required:true,maxlength:500,rows:3,
    placeholder:'e.g. Find NYU alumni in investment banking for coffee chats',
    'aria-label':'Your task. Who do you want to reach?', 'aria-describedby':'outreach-audience-help'});
  const keywords=input(sameGoal?.query || (!restored?savedApplication?.query:'') || '',{maxlength:500,required:!config.plannerEnabled,placeholder:'e.g. NYU alumni climate tech New York'});
  const planPreview=el('p',{class:'muted',role:'status'});
  const prepare=input('',{type:'checkbox','aria-describedby':'outreach-cost'});
  const canPrepare=Boolean(config.outreachPreparationEnabled && (config.plannerEnabled || plan));
  prepare.checked=canPrepare && (restored ? Boolean(restored.prepareOutreach) : !savedApplication);
  const requestedAction=el('select',{id:'requested-action'},...taskActions.map(([value,label])=>el('option',{value},label)));
  const initialAction=suggestedTaskAction(initialGoal);
  requestedAction.value=['linkedin_connection_invite','email_outreach'].includes(initialAction) ? initialAction :
    taskActions.some(([value])=>value===sameGoal?.requestedAction) ? sameGoal.requestedAction :
      initialAction==='people_research'?'people_research':prepare.checked?'email_outreach':'people_research';
  const targetCount=input(String(sameGoal?.targetCount || 1),{type:'number',min:1,max:20,step:1,id:'invitation-count'});
  const countField=field('Invitations to confirm',targetCount);
  const actionNotice=el('p',{class:'muted',role:'status','aria-live':'polite'});
  const assurance=el('p',{class:'native-task-assurance'});
  const form=el('form',{class:'native-task-editor'},
    el('div',{class:'native-task-part'},el('label',{for:goal.id},'Your task'),goal));
  const settings=el('div',{class:'native-task-settings'});
  const queryDetails=el('details',{class:'search-terms'},el('summary',{},'LinkedIn search terms'),field('Search terms',keywords),
    muted(config.plannerEnabled?'Use suggested terms to verify profiles against your goal, or enter keywords to review people yourself. Searches run in your authorized LinkedIn tab.'
      :'Enter keywords to search your authorized LinkedIn tab for people to review.'),planPreview);
  if(!config.plannerEnabled)queryDetails.open=true;
  const submitLabel=document.createTextNode('');
  const submit=el('button',{class:'primary',type:'submit'},submitLabel,el('span',{'aria-hidden':'true'},'→'));
  const saveGoal=action('Save goal',async()=>{
    const value=goal.value.trim();
    if(!value || !goal.reportValidity())return;
    await saveWorkspaceGoal(ctx,value);
  },true);
  let documentIds=options.documentIds||sameGoal?.documentIds||[],uploading=false;
  const files=documentPicker(ctx,{selectedIds:documentIds,onChange:ids=>{documentIds=ids;rememberEditor();renderForm();},onBusy:value=>{uploading=value;renderForm();}});
  let submitting=false, revision=0, emailOption, countEdited=Number.isSafeInteger(sameGoal?.targetCount),actionEdited=Boolean(sameGoal?.requestedAction);
  function renderForm() {
    files?.setDisabled(submitting);
    const selected=requestedAction.value, invitation=selected==='linkedin_connection_invite';
    const unsupported=suggestedTaskAction(goal.value)==='unsupported' || plan?.requestedAction==='unsupported';
    prepare.checked=selected==='email_outreach';
    prepare.disabled=submitting || selected!=='email_outreach' || !config.outreachPreparationEnabled || (!config.plannerEnabled && !plan);
    if(!submitting && prepare.disabled)prepare.checked=false;
    submitLabel.textContent=invitation?'Find people for LinkedIn invitations':prepare.checked?'Find a match and draft an email':'Find people';
    submit.disabled=submitting || uploading || files?.ready===false || !goal.value.trim() || unsupported || (invitation && config.linkedinInvitationsEnabled!==true);
    saveGoal.disabled=submitting || !goal.value.trim();
    requestedAction.disabled=targetCount.disabled=submitting;
    countField.hidden=!invitation;
    if(emailOption)emailOption.hidden=selected!=='email_outreach';
    actionNotice.textContent=unsupported ? (plan?.unsupportedReason || 'This action is not available in this workspace. Orbit cannot execute LinkedIn messages, posts or arbitrary browser actions here.') :
      invitation && config.linkedinInvitationsEnabled!==true ? 'LinkedIn invitation execution is not enabled in this workspace. This goal will not be converted to email outreach.' :
      invitation ? 'Review one recipient and the exact invitation note before each Send. Only a verified LinkedIn receipt counts toward this goal.' : '';
    assurance.textContent=invitation?'You’ll review the exact LinkedIn recipient and note before approving Send.':prepare.checked?'You’ll review outreach before Orbit creates a Gmail draft.':'Orbit will research profiles; this task does not send outreach.';
    goal.readOnly=submitting||Boolean(options.email);keywords.readOnly=submitting;
    planPreview.textContent=plan?.requestedAction==='unsupported'?'':plan?.qualificationCriteria.length
      ? 'Requested profile criteria · '+plan.qualificationCriteria.map(item=>item.value).join(' · ')
      : plan ? 'Add a role, employer, school or location to your goal to verify a match.' : '';
  }
  function rememberEditor() {
    writeComposer(editorKey,{goal:goal.value,documentIds,query:keywords.value,prepareOutreach:prepare.checked,requestedAction:requestedAction.value,targetCount:Number(targetCount.value),
      ...(plan?{qualificationCriteria:plan.qualificationCriteria,planSignature:plan.planSignature}:{})});
  }
  async function preparePlan(value) {
    const version=++revision;
    const selected=requestedAction.value, count=selected==='linkedin_connection_invite' && countEdited?Number(targetCount.value):undefined;
    const data=await api('/api/workspace/plan',{method:'POST',body:{goal:value,requestedAction:selected,...(count?{targetCount:count}:{})},signal});
    if(version!==revision || goal.value.trim()!==value)throw Error('Your search changed. Suggest terms again.');
    if(data.requestedAction==='unsupported'){
      plan={goal:value,requestedAction:'unsupported',qualificationCriteria:[],unsupportedReason:data.unsupportedReason};
      renderForm();throw Error(data.unsupportedReason || 'This task action is not available. No task was started.');
    }
    if(!Array.isArray(data.qualificationCriteria) || !data.planSignature || !data.query)throw Error('This workspace needs the updated search planner.');
    plan={goal:value,query:data.query,qualificationCriteria:data.qualificationCriteria,planSignature:data.planSignature,
      requestedAction:data.requestedAction || selected,targetCount:data.targetCount ?? count,unsupportedReason:data.unsupportedReason};
    if(taskActions.some(([value])=>value===plan.requestedAction))requestedAction.value=plan.requestedAction;
    if(plan.targetCount)targetCount.value=String(plan.targetCount);
    keywords.value=plan.query;
    renderForm();rememberEditor();
  }
  for(const control of [goal,keywords])control.addEventListener('input',()=>{
    if(control===goal && plan)keywords.value='';
    const inferred=control===goal?suggestedTaskAction(goal.value):null;
    if((!actionEdited || inferred==='linkedin_connection_invite') && taskActions.some(([value])=>value===inferred))requestedAction.value=inferred;
    revision++;plan=null;renderForm();rememberEditor();
  });
  prepare.addEventListener('change',()=>{actionEdited=true;requestedAction.value=prepare.checked?'email_outreach':'people_research';revision++;plan=null;renderForm();rememberEditor();});
  for(const control of [requestedAction,targetCount])control.addEventListener('change',()=>{if(control===targetCount)countEdited=true;else actionEdited=true;revision++;plan=null;renderForm();rememberEditor();});
  if(config.plannerEnabled)queryDetails.append(action('Suggest terms from goal',async()=>{
    if(!submitting && goal.reportValidity())await preparePlan(goal.value.trim());
  },true));
  if(options.email){
    for(const item of [...requestedAction.options])if(item.value==='linkedin_connection_invite')item.remove();
  }
  settings.append(field(options.email?'Cold email workflow':'Task action',requestedAction),countField,actionNotice,queryDetails);
  if(canPrepare){emailOption=el('div',{class:'outreach-option'},
    el('label',{class:'check'},prepare,'Find an email and prepare outreach for one verified match'),
    el('p',{id:'outreach-cost'},'Orbit uses your saved profile and readable resume. A newly obtained email costs 3 credits. Approving a Gmail draft costs 5 credits.'));settings.append(emailOption);}
  else settings.append(muted('You can review the people found and prepare outreach from their results.'));
  if(!profile?.name || !profile?.goal)settings.append(link('Add your background →','#profile'));
  form.append(files,settings,el('div',{class:'native-task-actions'},saveGoal,submit));
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    const value=goal.value.trim();
    if(requestedAction.value==='linkedin_connection_invite' && !targetCount.reportValidity())return;
    submitting=true;renderForm();
    try {
      if(config.plannerEnabled && (!keywords.value.trim() || !plan || plan.requestedAction!==requestedAction.value)) {
        try {await preparePlan(value);}
        catch(error){if(plan?.requestedAction==='unsupported')throw error;queryDetails.open=true;keywords.focus();throw Error('Enter LinkedIn search terms to continue. '+error.message);}
      }
      if(signal.aborted)return;
      if(plan?.requestedAction==='unsupported')throw Error(plan.unsupportedReason || 'This task action is not supported. No task was started.');
      const query=keywords.value.trim();
      if(!query){queryDetails.open=true;throw Error('Enter search terms for LinkedIn.');}
      const planned=plan?.goal===value && plan.query===query && plan.requestedAction===requestedAction.value ? plan : null;
      if(requestedAction.value==='linkedin_connection_invite' && !planned?.qualificationCriteria.length)throw Error('Use a planned search with recipient criteria before preparing LinkedIn invitations.');
      if(prepare.checked && !profile?.name)throw Error('Save your profile before asking Orbit to prepare outreach.');
      if(prepare.checked && !planned?.qualificationCriteria.length){
        queryDetails.open=true;
        throw Error('Use suggested terms for a goal with a role, employer, school or location, or turn off email preparation to search with keywords.');
      }
      // Reuse the same request ID if the server accepted a request but the browser missed the response.
      const previous=[readEditor(key),readEditor(oldKey)].find(item=>item?.requestId && item.goal===value &&
        JSON.stringify(item.documentIds||[])===JSON.stringify(documentIds) &&
        item.query===query && item.planSignature===planned?.planSignature && item.requestedAction===requestedAction.value &&
        item.targetCount===(requestedAction.value==='linkedin_connection_invite'?Number(targetCount.value):undefined) && Boolean(item.prepareOutreach)===prepare.checked);
      const body={goal:value,query,documentIds,requestId:previous?.requestId || crypto.randomUUID(),
        requestedAction:requestedAction.value,...(requestedAction.value==='linkedin_connection_invite'?{targetCount:Number(targetCount.value)}:{}),
        ...(prepare.checked?{prepareOutreach:true}:{}),...(planned?{qualificationCriteria:planned.qualificationCriteria,planSignature:planned.planSignature}:{})};
      sessionStorage.setItem(key,JSON.stringify(body));
      const {task}=await api(taskBase,{method:'POST',body});
      if(signal.aborted)return;
      if(readEditor(oldKey)?.requestId===body.requestId)sessionStorage.removeItem(oldKey);
      sessionStorage.removeItem(key);clearComposer(editorKey);clearApplicationHandoff(owner);
      // The unified composer handed this same draft to the email editor.
      // Retire both copies after acceptance without erasing newer work from
      // another tab or a changed file selection in the current composer.
      const generalKey='orbit.web.goal-editor.'+owner,generalDraft=readComposer(generalKey);
      if(generalDraft?.goal?.trim()===value&&JSON.stringify(generalDraft.documentIds||[])===JSON.stringify(documentIds))clearComposer(generalKey);
      location.hash='task/'+encodeURIComponent(task.id);
    } catch(error){if(!signal.aborted)announce(error.message,true);}
    finally {submitting=false;renderForm();}
  });
  renderForm();
  if(reusedGoal || handoff) {
    rememberEditor();sessionStorage.removeItem(reuseKey);
    if(handoff)window.OrbitNetworkingBridge.clear();
  }
  const examples=[
    ['Meet alumni','Find NYU alumni in investment banking and draft a cold email asking for a coffee chat.'],
    ['Find boutique firms','Find partners at boutique investment banking firms in New York and draft an email asking about their work.'],
    ['Connect on LinkedIn','Find one venture capital analyst on LinkedIn and prepare a personalized connection invitation.']
  ];
  const choices=el('div',{class:'native-examples',role:'group','aria-label':'Outreach examples'},
    ...examples.map(([label,text])=>el('button',{type:'button',onclick:()=>{
      if(submitting)return;
      goal.value=text;
      keywords.value='';
      goal.dispatchEvent(new Event('input',{bubbles:true}));
      goal.focus();
    }},label)));
  const activity=el('section',{class:'native-recent','aria-label':'Recent outreach'},
    el('header',{},el('h2',{},'Pick up where you left off'),link('View history ↗','#history')),
    recent.length?el('div',{class:'native-task-list'},...recent.map(taskRow)):muted('Your outreach searches and drafts will appear here.'));
  return el('div',{class:'outreach-home outreach-page'},
    options.email?el('div',{class:'email-mode-heading'},el('span',{class:'action-mode-badge'},'Cold email'),action('Change goal',()=>options.onChangeGoal(),true)):null,
    el('header',{class:'native-task-intro'},nativeOrb(132),el('h1',{},'What would you like Orbit to do?'),
      el('p',{id:'outreach-audience-help'},'Describe the people you want to meet and what you’d like to ask.')),
    savedApplication?el('aside',{class:'application-context'},muted('Saved in Orbit for Chrome · '+savedApplication.query),
      restored?.goal && restored.goal!==savedApplication.goal?action('Use this job in my search',()=>{
        goal.value=savedApplication.goal;keywords.value=savedApplication.query;plan=null;requestedAction.value='people_research';prepare.checked=false;rememberEditor();renderForm();goal.focus();
      },true):null):null,
    choices,form,assurance,
    el('nav',{class:'apply-setup-links','aria-label':'Outreach setup'},
      link(Number.isInteger(readFirstRun(ctx,'outreach').step)?'Continue your first alumni search':'Outreach setup','#setup/outreach')),activity);
}

export async function historyView(ctx) {
  const list=el('div',{class:'list'}), next=el('div',{}), savedList=el('div',{class:'list'});
  const jobsEnabled=ctx.config.capabilities?.job_search?.status==='Integrated';
  const showSaved=()=>{
    savedList.replaceChildren(...(ctx.profile.savedGoals || []).map(value=>el('div',{class:'row'},el('strong',{},value),
      el('div',{class:'actions'},action(jobsEnabled?'Use in Outreach':'Use goal',()=>{
          sessionStorage.setItem('orbit.web.reuse.'+ctx.owner,value);
          deferFirstRun(ctx,'outreach');
          location.hash='outreach';
        },true),
        jobsEnabled?action('Use in Auto Apply',()=>{
          sessionStorage.setItem('orbit.web.reuse-application.'+ctx.owner,value);
          deferFirstRun(ctx,'auto-apply');
          location.hash='auto-apply';
        },true):null,
        action('Remove',async()=>{
          const {profile}=await api('/api/workspace/profile',{method:'PUT',body:{...ctx.profile,savedGoals:ctx.profile.savedGoals.filter(x=>x!==value),expectedProfile:ctx.profile}});
          Object.assign(ctx.profile,profile);showSaved();
        },true)))));
    if(!savedList.childElementCount)savedList.append(muted('Save a recruiting goal in the workspace to reuse it here.'));
  };
  showSaved();
  const page=async cursor=>{
    const { tasks,nextCursor }=await api(taskBase+(cursor?'?before='+encodeURIComponent(cursor):''));
    list.append(...tasks.map(taskRow));
    if(!list.childElementCount)list.append(muted('You haven’t started a task yet.'));
    next.replaceChildren(...(nextCursor?[action('Older tasks',()=>page(nextCursor),true)]:[]));
  };
  await page();
  return el('div',{class:'outreach-history'},h('Task history'),list,next,el('h2',{},'Saved goals'),savedList);

}

const criterionLabels={current_role:'Current role',current_employer:'Current employer',education:'Education',location:'Location',unsupported:'Other requirement'};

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
      el('span',{},verified?'Verified at last check':'Evidence missing'));
    if(item?.quote && item.field===check.field && item.sourceUrl===profileUrl){entry.append(citation(item));used.add(item);}
    section.append(entry);
  }
  for(const item of observations)if(!used.has(item) && item.quote && item.sourceUrl===profileUrl)section.append(citation(item));
  return {section,matched};
}

async function resultView(person, draft, task, ctx) {
  const profileUrl = personLink(person.profileUrl);
  if (!profileUrl) return card(el('strong',{},person.name),muted('The agent could not verify this profile link.'));
  const taskResult={taskId:task.id,profileUrl};
  const outreachPath = taskBase + '/' + task.id + '/outreach';
  const prepared=Boolean(draft && task.outreachPreparation?.requestId===draft.requestId);
  let withheld=task.withheldProfiles?.includes(profileUrl) ||
    (task.outreachPreparation?.profileUrl===profileUrl && task.outreachPreparation.emailOutcome==='provider_opt_out');
  const automated=Boolean(task.outreachPreparation && ['requested','preparing'].includes(task.outreachPreparation.status));
  const company = input(person.company,{maxlength:200});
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
  result.append(section);
  const networkAction=el('div',{class:'person-actions'},action('Save to My Network',async()=>{
    const requestId=await resultKey('tracker',task.id,profileUrl);
    await api('/api/tracker/contacts',{method:'POST',body:{requestId,name:person.name,company:company.value.trim(),title:person.title || '',email:withheld?'':recipient.value.trim(),linkedinUrl:profileUrl}});
    announce('Saved to My Network.');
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
  const review = el('details',{class:'review result-review'});
  const address=el('div',{class:'review-address'},
    el('div',{class:'review-fields'},field('Company',company),field('Recipient email',recipient)),
    muted('Orbit charges 3 credits for a newly obtained usable email and 5 credits once Gmail confirms a new draft.'));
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
    address.append(muted(emailStatus==='guessed'?'The provider guessed this address. Verify it before approving a Gmail draft.':'Email discovery · '+emailStatus));
    if(resumeStatus==='on_file_unreadable')writing.append(muted('Orbit used your saved profile for this message. It could not read your uploaded resume.'));
    else if(resumeStatus==='used')writing.append(muted('Orbit used your saved profile and resume for this message.'));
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
    announce(data.resumeStatus==='on_file_unreadable'?'Outreach saved using your profile. Orbit could not read the uploaded resume.':'Outreach saved for review.');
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
      if(expectedMailbox)mailboxLabel.textContent='Gmail draft mailbox · '+expectedMailbox;
      else mailboxLabel.replaceChildren(action('Connect Gmail for this task',connectForTask,true));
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
    } catch(error){mailboxLabel.textContent=error.message;approveButton.disabled=true;}
    finally {loading=false;}
  }
  saveButton.disabled=automated;
  review.addEventListener('toggle',()=>{if(review.open)void checkGmail();});
  if(returning)review.open=true;
  receipt.setAttribute('role','status');
  review.append(el('div',{class:'review-approval'},mailboxLabel,el('div',{class:'actions'},saveButton,approveButton),receipt));
  result.append(review,networkAction);
  return result;
}

export async function taskView(ctx, id, verifiedTask=null) {
  const path = taskBase + '/' + id;
  const container = el('div',{class:'outreach-task'});
  let timer,refreshing=false,currentVersion,currentStatus,preparing;
  const browserStatus=el('p',{class:'task-browser-status',role:'status'});
  let checkingBrowser=false, lastBrowserCheck=0;
  async function checkBrowser(){
    if(checkingBrowser || document.hidden || !browserStatus.isConnected || !ctx.config.extensionId)return;
    checkingBrowser=true;lastBrowserCheck=Date.now();
    try {
      const data=await api('/api/extension-beta/state',{signal:ctx.signal});
      if(ctx.signal.aborted || !browserStatus.isConnected)return;
      const apply=container.dataset.product==='auto-apply';
      const connected=data.status==='Connected';
      if(ctx.config.releaseId && connected && data.releaseId!==ctx.config.releaseId){
        browserStatus.textContent='Update Orbit and reconnect Chrome to continue this saved task.';
        return;
      }
      const ready=connected && data.browserReady===true && data.authorizedTabs?.linkedin>0 && data.agentReady!==false;
      browserStatus.textContent=apply && connected
        ? 'Chrome connected. Select this employer form in the extension, then check the authorized form here.'
        : !apply && ready ? 'LinkedIn is ready. Choose Resume to continue this search.'
        : connected ? 'Open Orbit Apply on your signed-in LinkedIn tab and choose “Use this LinkedIn tab” to continue this search.'
        : 'Connect Chrome to continue with '+(apply?'this employer form.':'this LinkedIn search.');
    } catch { if(!ctx.signal.aborted)browserStatus.textContent='Chrome status is unavailable. Open the connection to check again.'; }
    finally { checkingBrowser=false; }
  }
  window.addEventListener('focus',checkBrowser,{signal:ctx.signal});
  document.addEventListener('visibilitychange',checkBrowser,{signal:ctx.signal});
  function schedulePoll(){
    if(!ctx.signal.aborted && !timer && !refreshing && (preparing || !['completed','stopped','failed'].includes(currentStatus)))
      timer=setTimeout(poll,2500);
  }
  const render = async task => {
    if(ctx.signal.aborted)return;
    ctx.rememberTask?.(task);
    if(isGoalTask(task)){
      container.dataset.product='outreach';container.dataset.orbitState=goalStatus(task);container.classList.add('general-goal-task');
      container.replaceChildren(...goalTaskView(ctx,task,async()=>render((await api(path,{signal:ctx.signal})).task)));
      currentVersion=versionOf(task);currentStatus=task.status;preparing=false;schedulePoll();return;
    }
    container.classList.remove('general-goal-task');
    const applicationTask=['web_job_search','web_application'].includes(task.kind);
    container.dataset.product=applicationTask?'auto-apply':'outreach';
    if(applicationTask){
      currentVersion=versionOf(task);currentStatus=task.status;preparing=Boolean(task.referralId) && !task.confirmedDraftCount;
      container.dataset.orbitState=task.kind==='web_application' && ['ready','attempted','needs_input','manual_submit'].includes(task.stage)?'Action needed':statusText(task);
      container.replaceChildren(jobTask(ctx,task,async()=>render((await api(path,{signal:ctx.signal})).task)));
      if(task.kind==='web_application' && task.stage==='needs_input' && ctx.config.extensionId)
        container.querySelector('.job-card')?.prepend(browserStatus);
      schedulePoll();
      return;
    }
    container.dataset.orbitState=statusText(task);
    const stage=[task.stage,task.errorCode].filter(Boolean).join(' · ').replaceAll('_',' ');
    const orbState=({running:'working',queued:'thinking',completed:'success',failed:'error'})[task.status] ||
      (String(task.status).startsWith('paused_')?'waiting':'idle');
    const firstResult=Boolean(task.firstResearch && task.status==='completed');
    const invitationTask=task.requestedAction==='linkedin_connection_invite';
    const heading=firstResult ? (task.people?.length?'You found your first connection.':'No matching alumni verified yet.') : statusText(task);
    const info=el('section',{class:'task-progress','aria-label':'Task progress'},
      nativeOrb(118,orbState),el('h1',{},heading),el('h2',{class:'native-run-goal'},task.goal),
      stage && task.status!=='completed'?el('p',{class:'task-stage'},stage):null);
    const controls=el('div',{class:'actions'});
    if(invitationTask){
      const confirmed=(task.invitationOutcomes || []).filter(item=>item.status==='confirmed').length;
      info.append(muted(confirmed+' / '+(task.targetCount || 1)+' new LinkedIn invitations confirmed'));
      if(!task.invitation)info.append(muted('Finding a person does not complete this goal. Choose a verified profile and review its invitation note.'));
    }
    if(firstResult) {
      if(task.people?.length)info.append(muted('Their education lists '+task.firstResearch.school+'. Review their current role to check your interest in '+task.firstResearch.industry+'.'));
      else controls.append(link('Try another research task','#setup/outreach','primary'));
      controls.append(link('Finish for now','#outreach','secondary'));
    }
    const preparation=invitationTask?null:task.outreachPreparation;
    if(preparation){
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
        info.append(muted('Discovered email · '+preparation.emailStatus));
        if(preparation.resumeStatus==='on_file_unreadable')info.append(muted('Orbit used your saved profile. It could not read the uploaded resume.'));
      }
      if(ctx.config.outreachPreparationEnabled && !emailFailure && ['failed','uncertain'].includes(preparation.status))controls.append(action(preparation.status==='uncertain'?'Check provider receipt':'Retry preparation',async()=>{
        await api(path+'/prepare-outreach',{method:'POST',body:{retry:true}});
        if(!ctx.signal.aborted)await render((await api(path,{signal:ctx.signal})).task);
      },true));
    }
    for (const [verb,label,states] of [
      ['pause','Pause',['queued','running','paused_browser']],['resume','Resume',['paused_user','paused_attention','paused_browser']],
      ['stop','Stop',['queued','running','paused_user','paused_browser','paused_attention']]
    ]) if(states.includes(task.status) && !(invitationTask && verb==='resume' && task.status==='paused_user')) controls.append(action(label,async()=>{const { task:updated }=await api(path+'/'+verb,{method:'POST',body:{}}); await render(updated);},true));
    if(['paused_browser','paused_attention'].includes(task.status)) info.append(link('Review your browser connection','#settings/'+encodeURIComponent(task.id)+'/chrome'));
    if(task.status==='paused_browser' && ctx.config.extensionId)info.append(browserStatus);
    if(controls.childElementCount)info.append(controls);
    let people=[];
    if(task.people?.length && !invitationTask) {
      const { drafts }=await api(path+'/outreach');
      people=await Promise.all(task.people.map(person=>resultView(person,drafts.find(d=>d.profileUrl===person.profileUrl),task,ctx)));
    }
    const results=invitationTask ? invitationReview(task,ctx,async()=>render((await api(path,{signal:ctx.signal})).task)) : el('section',{class:'native-people','aria-label':'Search results'},
      el('header',{class:'native-people-title'},el('h2',{},'People found'),el('span',{},String(people.length))),
      ...(people.length ? people : [muted(task.status==='completed' ? 'No matching profiles were returned.' : 'Confirmed profiles will appear here.')]));
    const back=task.sourceApplicationId ? link('Back to application','#task/'+task.sourceApplicationId,'task-history-link') : link('← Task history','#history','task-history-link');
    container.replaceChildren(el('div',{class:'native-run-main'},back,info),results,platformGuide(task.id,'outreach',2));
    currentVersion=versionOf(task); currentStatus=task.status;
    preparing=task.status==='completed' && ['requested','preparing'].includes(preparation?.status);
    if(task.status==='completed' && preparation?.status==='requested')window.dispatchEvent(new Event('orbit:outreach-pending'));
    schedulePoll();
  };
  // A linked email can progress after the employer has confirmed the application.
  const versionOf=task=>isGoalTask(task) ? JSON.stringify([task.updatedAt,task.status,task.goalContract,task.agentState,task.pendingBrowserAction]) : task.kind==='web_application' ? JSON.stringify([task.updatedAt,task.referralId,task.referralStatus,task.referralPreparationStatus,task.approvedDraftCount,task.confirmedDraftCount]) :
    task.requestedAction==='linkedin_connection_invite' ? JSON.stringify([task.updatedAt,task.status,task.invitation,task.invitationRecords,task.invitationOutcomes,task.invitationReadbackOnly]) : task.updatedAt;
  async function poll(){
    timer=undefined;
    if(ctx.signal.aborted || !container.isConnected)return;
    refreshing=true;
    if(Date.now()-lastBrowserCheck>9000)void checkBrowser();
    try {
      if(!document.hidden){
        const {task}=await api(path,{signal:ctx.signal});
        if(!ctx.signal.aborted && versionOf(task)!==currentVersion && (isGoalTask(task) || preparing || !container.querySelector('details[open]')))await render(task);
      }
    }catch(error){if(!ctx.signal.aborted)announce('Progress refresh failed. Retrying when connected.',true);}
    finally{refreshing=false;schedulePoll();}
  }
  ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  await render(verifiedTask || (await api(path,{signal:ctx.signal})).task);
  requestAnimationFrame(checkBrowser);
  return container;
}
