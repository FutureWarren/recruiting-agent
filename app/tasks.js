import { buildGoalEmailRequest, confirmedGoalEmailCount } from './goal-email-preview.js';
import { releaseAccepted } from './release-compat.js';
import { clearComposer, readComposer, writeComposer } from './composer-draft.js';
import { platformGuide } from './platform-guide.js';
import { jobTask } from './jobs.js';
import { taskControls } from './task-controls.js';
import { saveWorkspaceGoal } from './saved-goals.js';
import { deferFirstRun, readFirstRun, writeFirstRun } from './first-run.js';
import { lookupOutcome, lookupRequestMessage, preparationEmailMessage, withheldMessage } from './email-lookup.js';
import { api, resultKey } from './api.js';
import { reviewedSend } from './mail-actions.js';
import { clearApplicationHandoff, readApplicationHandoff } from './application-handoff.js';
import { h, el, card, field, area, input, link, action, muted, announce, personLink } from './ui.js';

const labels = {
  queued:'Queued', running:'Searching', paused_user:'Paused by you', paused_attention:'Action needed',
  paused_browser:'Waiting for Chrome', completed:'Completed', failed:'Failed', stopped:'Stopped'
};
const taskBase = '/api/workspace/tasks';
const statusText = task => task.kind==='web_goal'&&task.status==='running'?'Running':task.kind==='web_job_search'?'Postings found':task.kind==='web_application'?
  ({submitted:'Submitted',attempted:'Checking receipt',ready:'Ready to review',manual_submit:'Finish on employer site',needs_input:'Action needed',preparing:'Preparing form',approved:'Approved'})[task.stage]||labels[task.status]:labels[task.status] || task.status;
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

export async function outreachPage(ctx) {
  const {owner,config,profile,signal}=ctx;
  const recent=await recentTasks(ctx,task=>!task.kind || ['web_people_search','web_goal'].includes(task.kind));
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
  const initialGoal=reusedGoal || handoff || restored?.goal || savedApplication?.goal || '';
  const sameGoal=restored?.goal===initialGoal ? restored : null;
  let plan=sameGoal?.planSignature && Array.isArray(sameGoal.qualificationCriteria) && sameGoal.query
    ? {goal:initialGoal.trim(),query:sameGoal.query,qualificationCriteria:sameGoal.qualificationCriteria,planSignature:sameGoal.planSignature}
    : null;
  const goal=area(initialGoal,{id:'outreach-goal',required:true,maxlength:config.goalEmailEnabled?8000:500,rows:3,
    placeholder:'e.g. Find NYU alumni in investment banking for coffee chats',
    'aria-label':'Your task. Who do you want to reach?', 'aria-describedby':'outreach-audience-help'});
  const keywords=input(sameGoal?.query || (!restored?savedApplication?.query:'') || '',{maxlength:500,required:!config.plannerEnabled,placeholder:'e.g. NYU alumni climate tech New York'});
  const planPreview=el('p',{class:'muted',role:'status'});
  const prepare=input('',{type:'checkbox','aria-describedby':'outreach-cost'});
  const canPrepare=Boolean(config.outreachPreparationEnabled && (config.plannerEnabled || plan));
  prepare.checked=canPrepare && (restored ? Boolean(restored.prepareOutreach) : !savedApplication);
  const form=el('form',{class:'native-task-editor'},
    el('div',{class:'native-task-part'},el('label',{for:goal.id},'Your task'),goal));
  const settings=el('div',{class:'native-task-settings'});
  // The preview is a separate opt-in. Existing searches and saved tasks retain
  // their stable route and review behavior when the server flag is off.
  const unified=el('input',{type:'checkbox',checked:Boolean(sameGoal?.unified)});
  const delivery=el('select',{'aria-label':'Email delivery'},
    el('option',{value:'draft'},'Save Gmail drafts'),
    el('option',{value:'send',disabled:!config.goalEmailSendEnabled},'Send emails'),
    config.goalAgentEnabled?el('option',{value:'research'},'Research / other browser action'):null);
  if(sameGoal?.delivery==='research'&&config.goalAgentEnabled)delivery.value='research';
  const target=input(String(sameGoal?.targetCount || ''),{type:'number',required:true,min:1,max:25,step:1,'aria-label':'Number of recipients'});
  const targetField=field('Number of recipients',target);
  const previewFields=el('div',{class:'outreach-option'},field('Email delivery',delivery),targetField,
    el('p',{},'Open LinkedIn or a company page in Chrome and select “Authorize this page for goal tasks” in Orbit. If the button is missing, ',el('a',{href:'/app/assets/orbit-apply-preview.zip',download:'Orbit.zip'},'download the updated extension'),', reload it and reconnect.'),
    muted('Orbit independently searches and selects people. Only verified Gmail receipts count as completed; draft mode never sends. ' + (config.goalEmailSendEnabled ? 'For send tasks, the intermediate draft is free; 5 outreach credits are charged only after a confirmed send.' : 'Automatic sending is off for Action Mode.') + ' A newly obtained email costs 3 credits; a confirmed draft-only delivery costs 5 credits.'));
  if(config.goalEmailEnabled)settings.append(el('div',{class:'outreach-option'},
    el('label',{class:'check'},unified,'Use Action Mode for personalized outreach'),previewFields));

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
  let submitting=false, revision=0, reminderOpen=false;
  const reminderKey='outreach-profile-reminder';
  async function offerProfileReminder(){
    const state=readFirstRun(ctx,reminderKey);
    if(state.dismissed || !(state.firstDraft || recent.some(task=>task.confirmedDraftCount>0)))return true;
    if(reminderOpen)return false;
    reminderOpen=true;
    try{
      const [account,resume]=await Promise.all([api('/api/workspace/application-profile',{signal}),api('/api/profile/resume',{signal})]);
      if(signal.aborted)return false;
      const p=account.profile || {};
      const fields=[['Name',Boolean(p.firstName && p.lastName || profile.name)],['Contact',Boolean(p.email && p.phone)],['School and education',Boolean(p.school && p.degree)],['Recruiting direction',Boolean(profile.goal)],['Résumé',Boolean(resume.resume?.filename)],['LinkedIn',Boolean(p.linkedin)]];
      const percent=Math.round(100*fields.filter(([,done])=>done).length/fields.length);
      if(percent===100)return true;
      const never=el('input',{type:'checkbox'});
      const dialog=el('dialog',{class:'orbit-setup-modal','aria-label':'Complete your Outreach profile'});
      return await new Promise(resolve=>{
        let settled=false;
        const finish=proceed=>{if(settled)return;settled=true;if(never.checked)writeFirstRun(ctx,reminderKey,{...readFirstRun(ctx,reminderKey),dismissed:true,firstDraft:true});dialog.close();dialog.remove();resolve(proceed);};
        dialog.append(el('header',{class:'setup-modal-header'},el('h2',{},'Make Orbit more you'),muted('Your Outreach profile is '+percent+'% complete. Add details for better personalization, or keep going.')),el('ul',{},...fields.filter(([,done])=>!done).map(([label])=>el('li',{},label))),el('label',{class:'check'},never,'Don’t show this again'),el('div',{class:'setup-modal-footer'},el('button',{type:'button',class:'secondary',onclick:()=>finish(true)},'Continue with task'),el('button',{type:'button',class:'primary',onclick:()=>{rememberEditor();finish(false);location.hash='profile';}},'Complete my profile')));
        dialog.addEventListener('cancel',event=>{event.preventDefault();finish(true);});
        signal.addEventListener('abort',()=>finish(false),{once:true});
        document.body.append(dialog);dialog.showModal();
      });
    }catch{return !signal.aborted;}
    finally{reminderOpen=false;}
  }
  function renderForm() {
    const preview=config.goalEmailEnabled&&unified.checked;
    previewFields.hidden=!preview;
    delivery.disabled=target.disabled=submitting||!preview;
    target.max=delivery.value==='draft'?'25':'20';
    target.disabled=target.disabled||delivery.value==='research';
    targetField.hidden=delivery.value==='research';
    goal.maxLength=preview?8000:500;
    queryDetails.hidden=preview;legacyOption.hidden=preview;
    keywords.required=!preview&&!config.plannerEnabled;
    if(preview) {
      prepare.disabled=true;submitLabel.textContent='Run Action Mode';
      submit.disabled=saveGoal.disabled=submitting||!goal.value.trim();
      goal.readOnly=keywords.readOnly=submitting;unified.disabled=submitting;
      return;
    }
    unified.disabled=submitting;
    prepare.disabled=submitting || !config.outreachPreparationEnabled || (!config.plannerEnabled && !plan);
    if(!submitting && prepare.disabled)prepare.checked=false;
    submitLabel.textContent=prepare.checked?'Find a match and draft an email':'Find people';
    submit.disabled=saveGoal.disabled=submitting || !goal.value.trim();
    goal.readOnly=keywords.readOnly=submitting;
    planPreview.textContent=plan?.qualificationCriteria.length
      ? 'Requested profile criteria · '+plan.qualificationCriteria.map(item=>item.value).join(' · ')
      : plan ? 'Add a role, employer, school or location to your goal to verify a match.' : '';
  }
  function rememberEditor() {
    writeComposer(editorKey,{goal:goal.value,query:keywords.value,prepareOutreach:prepare.checked,unified:unified.checked,delivery:delivery.value,targetCount:Number(target.value),
      ...(plan?{qualificationCriteria:plan.qualificationCriteria,planSignature:plan.planSignature}:{})});
  }
  async function preparePlan(value) {
    const version=++revision;
    const data=await api('/api/workspace/plan',{method:'POST',body:{goal:value},signal});
    if(!Array.isArray(data.qualificationCriteria) || !data.planSignature || !data.query)throw Error('This workspace needs the updated search planner.');
    if(version!==revision || goal.value.trim()!==value)throw Error('Your search changed. Suggest terms again.');
    plan={goal:value,query:data.query,qualificationCriteria:data.qualificationCriteria,planSignature:data.planSignature};
    keywords.value=plan.query;
    renderForm();rememberEditor();
  }
  for(const control of [goal,keywords])control.addEventListener('input',()=>{
    if(control===goal && plan)keywords.value='';
    revision++;plan=null;renderForm();rememberEditor();
  });
  prepare.addEventListener('change',()=>{renderForm();rememberEditor();});
  for(const control of [unified,delivery,target])control.addEventListener('change',()=>{renderForm();rememberEditor();});
  if(config.plannerEnabled)queryDetails.append(action('Suggest terms from goal',async()=>{
    if(!submitting && goal.reportValidity())await preparePlan(goal.value.trim());
  },true));
  settings.append(queryDetails);
  const legacyOption=canPrepare?el('div',{class:'outreach-option'},
    el('label',{class:'check'},prepare,'Find an email and prepare outreach for one verified match'),
    el('p',{id:'outreach-cost'},'Orbit uses your saved profile and readable resume. A newly obtained email costs 3 credits. Approving a Gmail draft costs 5 credits.')):muted('You can review the people found and prepare outreach from their results.');
  settings.append(legacyOption);
  if(!profile?.name || !profile?.goal)settings.append(link('Add your background →','#profile'));
  form.append(settings,el('div',{class:'native-task-actions'},saveGoal,submit));
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(submit.disabled || reminderOpen)return;
    if(!(config.goalEmailEnabled&&unified.checked)&&!await offerProfileReminder())return;
    if(signal.aborted || submit.disabled)return;
    const value=goal.value.trim();
    submitting=true;renderForm();
    try {
      if(config.goalEmailEnabled&&unified.checked){
        const previewKey=key+'.goal';
        const body=buildGoalEmailRequest({goal:value,mode:delivery.value,count:Number(target.value),
          sendEnabled:Boolean(config.goalEmailSendEnabled),prior:readEditor(previewKey),newId:()=>crypto.randomUUID()});
        sessionStorage.setItem(previewKey,JSON.stringify(body));
        const {task}=await api('/api/workspace/goal-tasks',{method:'POST',body});
        if(signal.aborted)return;
        sessionStorage.removeItem(previewKey);clearComposer(editorKey);clearApplicationHandoff(owner);
        location.hash='task/'+encodeURIComponent(task.id);
        return;
      }
      if(!keywords.value.trim() && config.plannerEnabled) {
        try {await preparePlan(value);}
        catch(error){queryDetails.open=true;keywords.focus();throw Error('Enter LinkedIn search terms to continue. '+error.message);}
      }
      if(signal.aborted)return;
      const query=keywords.value.trim();
      if(!query){queryDetails.open=true;throw Error('Enter search terms for LinkedIn.');}
      const planned=plan?.goal===value && plan.query===query ? plan : null;
      if(prepare.checked && !profile?.name)throw Error('Save your profile before asking Orbit to prepare outreach.');
      if(prepare.checked && !planned?.qualificationCriteria.length){
        queryDetails.open=true;
        throw Error('Use suggested terms for a goal with a role, employer, school or location, or turn off email preparation to search with keywords.');
      }
      // Reuse the same request ID if the server accepted a request but the browser missed the response.
      const previous=[readEditor(key),readEditor(oldKey)].find(item=>item?.requestId && item.goal===value &&
        item.query===query && item.planSignature===planned?.planSignature && Boolean(item.prepareOutreach)===prepare.checked);
      const body={goal:value,query,requestId:previous?.requestId || crypto.randomUUID(),
        ...(prepare.checked?{prepareOutreach:true}:{}),...(planned?{qualificationCriteria:planned.qualificationCriteria,planSignature:planned.planSignature}:{})};
      sessionStorage.setItem(key,JSON.stringify(body));
      const {task}=await api(taskBase,{method:'POST',body});
      if(signal.aborted)return;
      if(readEditor(oldKey)?.requestId===body.requestId)sessionStorage.removeItem(oldKey);
      sessionStorage.removeItem(key);clearComposer(editorKey);clearApplicationHandoff(owner);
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
    ['Build my network','Find NYU alumni in investment banking and draft a cold email asking for a coffee chat.'],
    ['Find boutique firms','Find partners at boutique investment banking firms in New York and draft an email asking about their work.']
  ];
  const choices=el('div',{class:'native-examples',role:'group','aria-label':'Outreach examples'},
    el('span',{},'Try an example'),...examples.map(([label,text])=>el('button',{type:'button',onclick:()=>{
      if(submitting)return;
      goal.value=text;
      keywords.value='';
      goal.dispatchEvent(new Event('input',{bubbles:true}));
      goal.focus();
    }},label)),el('button',{type:'button',onclick:()=>{if(!submitting)goal.focus();}},'Write my own ↗'));
  const activity=el('section',{class:'native-recent','aria-label':'Recent outreach'},
    el('header',{},el('h2',{},'Pick up where you left off'),link('View history ↗','#history')),
    recent.length?el('div',{class:'native-task-list'},...recent.map(taskRow)):muted('Your outreach searches and drafts will appear here.'));
  return el('div',{class:'outreach-home outreach-page'},
    el('header',{class:'native-task-intro'},nativeOrb(132),el('h1',{},'What should Orbit do?'),
      el('p',{id:'outreach-audience-help'},'Start with an example, or describe your goal in your own words.')),
    savedApplication?el('aside',{class:'application-context'},muted('Saved in Orbit for Chrome · '+savedApplication.query),
      restored?.goal && restored.goal!==savedApplication.goal?action('Use this job in my search',()=>{
        goal.value=savedApplication.goal;keywords.value=savedApplication.query;plan=null;prepare.checked=false;rememberEditor();renderForm();goal.focus();
      },true):null):null,
    choices,form,el('p',{class:'native-task-assurance'},config.goalEmailEnabled?'Standard Outreach requests review. Action Mode uses the delivery and count you select.':'You’ll review outreach before Orbit creates a Gmail draft.'),
    el('nav',{class:'apply-setup-links','aria-label':'Outreach setup'},
      link(Number.isInteger(readFirstRun(ctx,'outreach').step)?'Continue your first alumni search':'Outreach setup','#setup/outreach')),activity);
}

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
        jobsEnabled?action('Use in Auto Apply',()=>{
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
  const page=async cursor=>{
    const { tasks,nextCursor }=await api(taskBase+(cursor?'?before='+encodeURIComponent(cursor):''));
    list.append(...tasks.filter(task=>task.kind!=='web_job_search').map(taskRow));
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
  const review = el('details',{class:'review result-review',open:Boolean(task.firstResearch && matched)});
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
    writeFirstRun(ctx,'outreach-profile-reminder',{...readFirstRun(ctx,'outreach-profile-reminder'),firstDraft:true});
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
  const chrome=taskControls(ctx,id,(...args)=>render(...args));
  let timer,refreshing=false,currentVersion,currentStatus,preparing,goalTask=false,renderGeneration=0;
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
      if(ctx.config.releaseId && connected && !releaseAccepted(ctx.config,data.releaseId)){
        browserStatus.textContent='Update Orbit and reconnect Chrome to continue this saved task.';
        return;
      }
      if(goalTask){
        browserStatus.textContent=!connected?'Connect Chrome to continue this task.':
          data.goalBrowserReady&&data.agentReady!==false?'Chrome has an authorized goal tab. Choose Resume to continue.':
          'In the Orbit extension, authorize the page for goal tasks.';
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
  function appendControls(task,controls){
    for (const [verb,label,states] of [
      ['pause','Pause',['queued','running','paused_browser']],['resume','Resume',['paused_user','paused_attention','paused_browser']]
    ]) if(states.includes(task.status)) controls.append(action(label,async()=>{const { task:updated }=await api(path+'/'+verb,{method:'POST',body:{},signal:ctx.signal}); await render(updated);},true));
    controls.append(chrome.stopButton);
  }
  const render = async (task,payload=null) => {
    const generation=++renderGeneration;
    goalTask=task.kind==='web_goal';
    if(ctx.signal.aborted)return;
    ctx.rememberTask?.(task);
    if(task.kind==='web_job_search'){
      history.replaceState(null,'',location.pathname+location.search+'#auto-apply');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      return;
    }
    const applicationTask=task.kind==='web_application';
    container.dataset.product=applicationTask?'auto-apply':'outreach';
    if(applicationTask){
      currentVersion=versionOf(task);currentStatus=task.status;preparing=Boolean(task.referralId) && !task.confirmedDraftCount;
      container.dataset.orbitState=task.kind==='web_application' && ['ready','attempted','needs_input','manual_submit'].includes(task.stage)?'Action needed':statusText(task);
      const application=jobTask(ctx,task,async()=>{const response=await api(path,{signal:ctx.signal});await render(response.task,response);});
      chrome.update(task,payload,application.querySelector('.job-card'));
      container.replaceChildren(chrome.toolbar,application,chrome.consolePanel,chrome.footer);
      if(task.kind==='web_application' && task.stage==='needs_input' && ctx.config.extensionId)
        container.querySelector('.job-card')?.prepend(browserStatus);
      schedulePoll();
      return;
    }
    if(task.kind==='web_goal'){
      currentVersion=versionOf(task);currentStatus=task.status;preparing=false;
      container.dataset.orbitState=statusText(task);
      const state=task.agentState||{},email=task.goalContract?.emailDelivery,receipts=state.emailOutcomes||[];
      const confirmed=confirmedGoalEmailCount(receipts,email?.mode);
      const pending=task.pendingBrowserAction;
      const progress=el('section',{class:'task-progress','aria-label':'Action Mode progress'},
        nativeOrb(118,task.status==='running'?'working':task.status==='completed'?'success':'waiting'),
        el('h1',{},statusText(task)),el('h2',{class:'native-run-goal'},task.goal),
        email?el('p',{role:'status'},confirmed+' / '+email.targetCount+' '+(email.mode==='send'?'emails sent':'Gmail drafts confirmed')):null,
        state.summary?muted(state.summary):null,task.errorCode?muted(task.errorCode.replaceAll('_',' ')):null);
      if(pending?.status==='pending'){
        const proposal=pending.proposal;
        const decide=async decision=>{
          await api('/api/workspace/goal-tasks/'+encodeURIComponent(id)+'/approve',{method:'POST',body:{actionId:pending.actionId,goalRevision:pending.goalRevision,decision}});
          await render((await api(path,{signal:ctx.signal})).task);
        };
        progress.append(el('section',{class:'card'},el('h3',{},'Browser action needs review'),
          muted((proposal?.action?.kind||'Action')+' · '+(proposal?.target?.name||'Selected control')),
          el('p',{},proposal?.url||''),proposal?.action?.value?el('p',{},proposal.action.value):null,
          el('div',{class:'actions'},action('Reject',()=>decide('reject'),true),task.goalContract?.permission==='send_authorized'?action('Approve',()=>decide('approve')):null)));
      }
      const controls=el('div',{class:'actions'});
      progress.append(controls);
      if(task.status==='paused_browser'){
        progress.append(link('Review your browser connection','#settings/'+encodeURIComponent(task.id)+'/chrome'));
        const site=state.needsAuthorization?.requiredOrigin;
        progress.append(el('p',{},'Open '+(site||'the page you want Orbit to use')+' in Chrome. In the Orbit extension, choose “Authorize this page for goal tasks”, then resume here.'),browserStatus);
      }
      const list=el('section',{class:'native-people','aria-label':email?'Email receipts':'Agent progress'},el('h2',{},email?'Email results':'Agent progress'));
      if(email){
        const {drafts=[]}=await api(path+'/outreach',{signal:ctx.signal}).catch(()=>({drafts:[]}));
        for(const person of task.people||[]){
          const result=receipts.find(r=>r.profileUrl===person.profileUrl);
          const draft=drafts.find(d=>d.profileUrl===person.profileUrl);
          const item=el('article',{class:'card'},el('strong',{},person.name),muted([person.title,person.company].filter(Boolean).join(' · ')),
            el('p',{},(result?.status||'processing').replaceAll('_',' ')),result?.reason?muted(result.reason.replaceAll('_',' ')):null);
          if(person.sourceUrl)item.append(el('a',{href:person.sourceUrl,target:'_blank',rel:'noopener noreferrer'},'Research source'));
          if(draft)item.append(el('details',{},el('summary',{},'View email'),el('p',{},draft.recipient),el('strong',{},draft.subject),el('p',{class:'email-body'},draft.body)));
          list.append(item);
        }
        if(!list.querySelector('article'))list.append(muted('Results will appear when Orbit verifies a recipient.'));
      }
      if(state.plan?.length)list.append(el('section',{class:'card'},el('h3',{},'Current plan'),
        el('ol',{},...state.plan.map(step=>el('li',{},step.title+' · '+step.status)))));
      if(state.history?.length)list.append(el('section',{class:'card'},el('h3',{},'Recent activity'),
        ...state.history.slice(-10).map(item=>muted(item.summary))));
      if(ctx.signal.aborted||generation!==renderGeneration)return;
      appendControls(task,controls);
      chrome.update(task,payload,list);
      container.replaceChildren(chrome.toolbar,progress,list,chrome.consolePanel,chrome.footer,platformGuide(task.id,'outreach',2));
      schedulePoll();return;
    }
    container.dataset.orbitState=statusText(task);
    const stage=[task.stage,task.errorCode].filter(Boolean).join(' · ').replaceAll('_',' ');
    const orbState=({running:'working',queued:'thinking',completed:'success',failed:'error'})[task.status] ||
      (String(task.status).startsWith('paused_')?'waiting':'idle');
    const firstResult=Boolean(task.firstResearch && task.status==='completed');
    const heading=firstResult ? (task.people?.length?'You found your first connection.':'No matching alumni verified yet.') : statusText(task);
    const info=el('section',{class:'task-progress','aria-label':'Task progress'},
      nativeOrb(118,orbState),el('h1',{},heading),el('h2',{class:'native-run-goal'},task.goal),
      stage && task.status!=='completed'?el('p',{class:'task-stage'},stage):null);
    const controls=el('div',{class:'actions'});
    if(firstResult) {
      if(task.people?.length)info.append(muted('Their education lists '+task.firstResearch.school+'. Review their current role, then prepare a personalized email if they match your interest in '+task.firstResearch.industry+'.'));
      else controls.append(link('Try another research task','#setup/outreach','primary'));
      controls.append(link('Finish for now','#outreach','secondary'));
    }
    const preparation=task.outreachPreparation;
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
    appendControls(task,controls);
    if(['paused_browser','paused_attention'].includes(task.status)) info.append(link('Review your browser connection','#settings/'+encodeURIComponent(task.id)+'/chrome'));
    if(task.status==='paused_browser' && ctx.config.extensionId)info.append(browserStatus);
    if(controls.childElementCount)info.append(controls);
    let people=[];
    if(task.people?.length) {
      const { drafts }=await api(path+'/outreach');
      people=await Promise.all(task.people.map(person=>resultView(person,drafts.find(d=>d.profileUrl===person.profileUrl),task,ctx)));
    }
    const results=el('section',{class:'native-people','aria-label':'Search results'},
      el('header',{class:'native-people-title'},el('h2',{},'People found'),el('span',{},String(people.length))),
      ...(people.length ? people : [muted(task.status==='completed' ? 'No matching profiles were returned.' : 'Confirmed profiles will appear here.')]));
    const back=task.sourceApplicationId ? link('Back to application','#task/'+task.sourceApplicationId,'task-history-link') : link('← Task history','#history','task-history-link');
    if(ctx.signal.aborted)return;
    chrome.update(task,payload,results);
    container.replaceChildren(chrome.toolbar,el('div',{class:'native-run-main'},back,info),results,chrome.consolePanel,chrome.footer,platformGuide(task.id,'outreach',2));
    currentVersion=versionOf(task); currentStatus=task.status;
    preparing=task.status==='completed' && ['requested','preparing'].includes(preparation?.status);
    if(task.status==='completed' && preparation?.status==='requested')window.dispatchEvent(new Event('orbit:outreach-pending'));
    schedulePoll();
  };
  // A linked email can progress after the employer has confirmed the application.
  const versionOf=task=>task.kind==='web_application' ? JSON.stringify([task.updatedAt,task.referralId,task.referralStatus,task.referralPreparationStatus,task.approvedDraftCount,task.confirmedDraftCount]) : task.updatedAt;
  async function poll(){
    timer=undefined;
    if(ctx.signal.aborted || !container.isConnected)return;
    refreshing=true;
    const versionAtStart=currentVersion;
    if(Date.now()-lastBrowserCheck>9000)void checkBrowser();
    try {
      if(!document.hidden){
        const payload=await api(path,{signal:ctx.signal}),task=payload.task;
        if(!ctx.signal.aborted && !chrome.isInteracting() && currentVersion===versionAtStart && versionOf(task)!==currentVersion && (preparing || !container.querySelector('details[open]')))await render(task,payload);
      }
    }catch(error){if(!ctx.signal.aborted)announce('Progress refresh failed. Retrying when connected.',true);}
    finally{refreshing=false;schedulePoll();}
  }
  ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  const payload=verifiedTask?{task:verifiedTask}:await api(path,{signal:ctx.signal});
  await render(payload.task,payload);
  requestAnimationFrame(checkBrowser);
  return container;
}
