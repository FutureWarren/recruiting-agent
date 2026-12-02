import { jobComposer, jobTask, suggestedPostings } from './jobs.js';
import { taskIntent } from './task-intent.js';
import { lookupOutcome, lookupRequestMessage, preparationEmailMessage, withheldMessage } from './email-lookup.js';
import { api, resultKey } from './api.js';
import { h, el, card, field, area, input, link, action, muted, announce, personLink } from './ui.js';

const labels = {
  queued:'Queued', running:'Searching', paused_user:'Paused by you', paused_attention:'Action needed',
  paused_browser:'Waiting for Chrome', completed:'Completed', failed:'Failed', stopped:'Stopped'
};
const taskBase = '/api/workspace/tasks';
const statusText = task => task.kind==='web_job_search'?'Postings found':task.kind==='web_application'?
  ({submitted:'Submitted',attempted:'Checking receipt',ready:'Ready to review',manual_submit:'Finish on employer site',needs_input:'Action needed',preparing:'Preparing form',approved:'Approved'})[task.stage]||labels[task.status]:labels[task.status] || task.status;
const statusMark = task => el('span',{class:'task-status', 'data-state':task.status},statusText(task));
const nativeOrb=(size,state='idle')=>el('orbit-native-orb',{size,state,class:'nt-brand-mark brand-original-orbit','aria-hidden':'true'});
const coldEmailGoal='Find NYU alumni working in venture capital in New York and draft a cold email asking for a coffee chat.';
const composerEntries={
  home:{title:'What should Orbit do?', description:'Start with an example, or describe your goal in your own words.', suffix:''},
  jobs:{title:'Which role would you like to apply to?', description:'Paste a Lever posting or describe the role and location. You review the employer form before submission.', suffix:'.apply', example:'Apply to one software engineer role'},
  'cold-email':{title:'Who would you like to email?', description:'Edit the example with the people you want to meet and what you’d like to ask.', suffix:'.cold-email', example:coldEmailGoal}
};

// The short guide and example row are the two entry states of Desktop's CampaignStart.
function taskExamples(taskCount,owner,select,jobsEnabled,preparationEnabled) {
  const key='orbit.web.new-task-guide.'+owner;
  let compact=taskCount>2 || localStorage.getItem(key)==='1';
  const container=el('div',{});
  const actions=[
    preparationEnabled
      ? ['Cold outreach','Find the right person on LinkedIn and draft a personal email.',coldEmailGoal]
      : ['Find people','Find LinkedIn profiles to review for outreach.','Find NYU alumni working in venture capital in New York.']
  ];
  if(jobsEnabled)actions.push(['Apply to roles','Find openings or start with a posting you already have.','Apply to 3 finance internships in New York']);
  const examples=[
    ['Build my network','Coffee chats with people in your field.','Find alumni from my university for coffee chats: Analysts, Associates and VPs.'],
    ['Find boutique firms','Leaders at small firms.','Find founders, partners and managing directors at boutique investment banking, private equity or venture capital firms with 1-50 employees.'],
    ['Write my own','Describe your goal.','']
  ];
  function render(){
    const more=el('details',{class:'task-more-examples'},el('summary',{},'More examples'),
      el('div',{class:'native-examples'},...examples.map(option=>choice(option,false))));
    if(compact)container.replaceChildren(el('div',{class:'native-examples',role:'group','aria-label':'Ways to start'},
      ...actions.map(option=>choice(option,false)),more));
    else container.replaceChildren(el('section',{class:'native-start-guide','aria-label':'Ways to start'},
      el('header',{},el('strong',{},taskCount?'What would you like to do next?':'Start a task'),
        el('button',{type:'button',onclick:()=>{compact=true;localStorage.setItem(key,'1');render();}},'Got it')),
      el('div',{class:'native-guide-options'},...actions.map(option=>choice(option,true))),more));
  }
  function choice([label,description,text],expanded){
    return el('button',{type:'button',onclick:()=>select(text)},
      expanded?el('strong',{},label):label,expanded?el('span',{},description):null);
  }
  render();
  return container;
}

export function taskRow(task) {
  const date=new Date(task.createdAt);
  return el('a',{class:'row task-row', href:'#task/'+encodeURIComponent(task.id)},
    el('div',{},el('strong',{},task.goal),Number.isFinite(date.valueOf())
      ? el('time',{dateTime:date.toISOString()},date.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})) : null),
    statusMark(task));
}

export async function home(ctx,entry='home') {
  const { tasks } = await api(taskBase,{signal:ctx.signal});
  const coldEmail=entry==='cold-email', entrySettings=composerEntries[entry];
  const jobsEnabled=ctx.config.capabilities?.job_search?.status==='Integrated';
  const jobs=jobComposer();
  const defaultGoal=entrySettings.example ?? window.OrbitNetworkingBridge?.read()?.goal;
  const key = 'orbit.web.pending-task.' + ctx.owner + entrySettings.suffix;
  const editorKey='orbit.web.cold-email-editor.'+ctx.owner;
  let saved, editor;
  try { saved = JSON.parse(sessionStorage.getItem(key)); } catch {}
  if(coldEmail)try { editor=JSON.parse(sessionStorage.getItem(editorKey)); } catch {}
  const restored=editor || saved;
  const goal = area(restored?.goal ?? defaultGoal ?? '', {
    id:'task-brief','aria-label':'Your task. What would you like Orbit to research?',
    placeholder:'e.g. Find NYU alumni in investment banking for coffee chats',required:true,maxlength:500,rows:3
  });
  const form=el('form',{class:'native-task-editor'},
    el('div',{class:'native-task-part'},el('label',{for:'task-brief'},'Your task'),goal));
  const settings=el('div',{class:'native-task-settings'});
  const keywords=input(restored?.query || '',{maxlength:500,placeholder:'e.g. NYU alumni climate tech New York'});
  let plan=restored?.planSignature ? {goal:restored.goal.trim(),query:restored.query,qualificationCriteria:restored.qualificationCriteria,planSignature:restored.planSignature} : null;
  const planPreview=muted('');
  const showPlan=()=>{planPreview.textContent=plan?.qualificationCriteria?.length
    ? 'Requested profile criteria · '+plan.qualificationCriteria.map(item=>item.value).join(' · ')
    : plan ? 'No specific recipient criteria were identified. Include a role, employer, school, or location to verify a match.' : '';};
  const preparePlan=async value=>{
    const data=await api('/api/workspace/plan',{method:'POST',body:{goal:value},signal:ctx.signal});
    if(!Array.isArray(data.qualificationCriteria) || !data.planSignature)throw Error('This workspace needs the updated search planner.');
    if(goal.value.trim()!==value)throw Error('Your goal changed. Prepare a new search plan.');
    plan={goal:value,query:data.query,qualificationCriteria:data.qualificationCriteria,planSignature:data.planSignature};
    keywords.value=plan.query; showPlan();rememberEditor();
  };
  for(const control of [goal,keywords])control.addEventListener('input',()=>{if(control===goal && plan)keywords.value='';plan=null;showPlan();});
  showPlan();
  const queryDetails=el('details',{class:'search-terms'},el('summary',{},'LinkedIn search terms'),field('Search terms',keywords),planPreview,
    muted('Search runs in your authorized LinkedIn tab. Manually entered keywords return people to review. Start from your recruiting goal for criteria-checked matches.'));
  if(!ctx.config.plannerEnabled){queryDetails.open=true; keywords.required=true;}
  if(ctx.config.plannerEnabled)queryDetails.append(action('Suggest terms from goal',async()=>{
    if(!goal.reportValidity())return;
    await preparePlan(goal.value.trim());
  },true));
  settings.append(queryDetails);
  const prepare=input('',{type:'checkbox',checked:Boolean(restored?.prepareOutreach && ctx.config.outreachPreparationEnabled),disabled:!ctx.config.outreachPreparationEnabled,'aria-describedby':'outreach-cost'});
  if(ctx.config.outreachPreparationEnabled)settings.append(el('div',{class:'outreach-option'},
    el('label',{class:'check'},prepare,'Find an email and prepare outreach for one verified match'),
    el('p',{id:'outreach-cost'},'Orbit uses your saved profile and readable resume. A newly obtained email costs 3 credits. Approving a Gmail draft costs 5 credits.')));
  else settings.append(el('p',{class:'outreach-unavailable'},'Automatic outreach is unavailable in this workspace. You can still research people.'));
  if(!ctx.profile?.name || !ctx.profile?.goal)settings.append(link('Add your background →','#profile'));
  const submit = el('button',{class:'primary',type:'submit'},'Start networking task',el('span',{'aria-hidden':'true'},'→'));
  const saveGoal=action('Save goal',async()=>{
    const value=goal.value.trim();
    if(!value || !goal.reportValidity())return;
    if(!ctx.profile.name)throw Error('Set up your profile before saving goals.');
    const savedGoals=[...new Set([value,...(ctx.profile.savedGoals || [])])];
    if(savedGoals.length>30)throw Error('Remove a saved goal before adding another.');
    const {profile}=await api('/api/workspace/profile',{method:'PUT',body:{...ctx.profile,savedGoals,expectedProfile:ctx.profile}});
    Object.assign(ctx.profile,profile); announce('Goal saved to Task history.');
  },true);
  let submitting=false;
  const intentForGoal=()=>taskIntent(goal.value.trim());
  let previousKind=restored?.goal?.trim()===goal.value.trim()?intentForGoal().kind:null;
  const suggestions=jobsEnabled && !coldEmail?suggestedPostings(ctx):null;
  const suggestionArea=el('div',{},suggestions);
  const title=el('h1',{},entrySettings.title), instructions=el('p',{},entrySettings.description);
  const syncEditor=()=>{const empty=!goal.value.trim(),{kind,posting:intent}=intentForGoal();
    if(kind!==previousKind){
      if(kind==='outreach' || previousKind==='outreach' || kind==='jobs')prepare.checked=kind==='outreach' && ctx.config.outreachPreparationEnabled;
      previousKind=kind;
    }
    if(coldEmail){
      const details=kind==='jobs'?composerEntries.jobs:entrySettings;
      title.textContent=details.title; instructions.textContent=details.description;
    }
    suggestionArea.hidden=!empty && kind!=='jobs';
    settings.hidden=empty||Boolean(intent);
    keywords.required=!intent && !ctx.config.plannerEnabled;
    submit.firstChild.textContent=intent?(intent.apply?'Prepare matching applications':'Find matching jobs'):(kind==='outreach' && prepare.checked?'Find a match and draft an email':'Start networking task');
    jobs.update(intent,goal.value.trim());submit.disabled=empty || submitting;saveGoal.disabled=empty || submitting;};
  goal.addEventListener('input',syncEditor);
  prepare.addEventListener('change',syncEditor);
  function rememberEditor() {
    if(!coldEmail || ctx.signal.aborted)return;
    sessionStorage.setItem(editorKey,JSON.stringify({goal:goal.value,query:keywords.value,prepareOutreach:prepare.checked,
      ...(plan?{planSignature:plan.planSignature,qualificationCriteria:plan.qualificationCriteria}:{})}));
  }
  if(coldEmail)form.addEventListener('input',rememberEditor);
  form.append(settings,jobs.panel,el('div',{class:'native-task-actions'},saveGoal,submit));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const value = goal.value.trim();
    if (!value) return goal.focus();
    submitting=true;syncEditor();
    try {
      const {posting:intent}=intentForGoal();
      if(intent){
        if(!jobsEnabled)throw Error('Job applications are unavailable in this workspace.');
        await jobs.start(value,intent,ctx);
        if(coldEmail)sessionStorage.removeItem(editorKey);
        return;
      }
      let query=keywords.value.trim();
      if(!query && ctx.config.plannerEnabled) {
        try {
          await preparePlan(value);
          if(!form.isConnected)return;
          query=plan.query;
        } catch (error) {
          queryDetails.open=true; keywords.focus();
          throw Error('Enter LinkedIn search terms to continue. '+error.message);
        }
      }
      if(!query)throw Error('Enter search terms for LinkedIn.');
      const planned=plan?.goal===value && plan.query===query ? plan : null;
      if(prepare.checked && !ctx.profile?.name)throw Error('Save your profile before asking Orbit to prepare outreach.');
      if(prepare.checked && !planned?.qualificationCriteria.length)throw Error('Include a role, employer, school or location in your goal and use its suggested plan.');
      if (saved?.goal!==value || saved?.query!==query || saved?.planSignature!==planned?.planSignature || Boolean(saved?.prepareOutreach)!==prepare.checked) {
        saved={goal:value,query,requestId:crypto.randomUUID(),...(prepare.checked?{prepareOutreach:true}:{}),...(planned?{qualificationCriteria:planned.qualificationCriteria,planSignature:planned.planSignature}:{})};
      }
      sessionStorage.setItem(key,JSON.stringify(saved));
      const { task } = await api(taskBase,{method:'POST',body:saved});
      if (!form.isConnected) return;
      sessionStorage.removeItem(key);
      if(coldEmail)sessionStorage.removeItem(editorKey);
      else window.OrbitNetworkingBridge?.clear();
      location.hash='task/'+task.id;
    } catch (error) { if(form.isConnected) announce(error.message,true); }
    finally {submitting=false;syncEditor();}
  });
  const activity=el('section',{class:'native-recent','aria-label':'Recent tasks'},
    el('header',{},el('h2',{},'Pick up where you left off'),link('View history ↗','#history')),
    tasks.length ? el('div',{class:'native-task-list'},...tasks.slice(0,3).map(taskRow)) : muted('Your first task will live here, with its people and results.'));
  const container = el('div',{class:'outreach-home'},
    el('header',{class:'native-task-intro'},nativeOrb(132),title,instructions),
    taskExamples(tasks.length,ctx.owner,text=>{
      if(submitting)return;
      previousKind=null;goal.value=text;keywords.value='';prepare.checked=false;goal.dispatchEvent(new Event('input',{bubbles:true}));goal.focus();
    },jobsEnabled,ctx.config.outreachPreparationEnabled),form,
    el('p',{class:'native-task-assurance'},'You’ll review outreach before Orbit creates a Gmail draft.'),activity,suggestionArea);
  const reuse=entry==='home' && sessionStorage.getItem('orbit.web.reuse.'+ctx.owner);
  if(reuse){ goal.value=reuse; keywords.value=''; sessionStorage.removeItem('orbit.web.reuse.'+ctx.owner); }
  syncEditor();
  return container;
}

export async function historyView(ctx) {
  const list=el('div',{class:'list'}), next=el('div',{}), savedList=el('div',{class:'list'});
  const showSaved=()=>{
    savedList.replaceChildren(...(ctx.profile.savedGoals || []).map(value=>el('div',{class:'row'},el('strong',{},value),
      el('div',{class:'actions'},action('Use goal',()=>{sessionStorage.setItem('orbit.web.reuse.'+ctx.owner,value);location.hash='home';},true),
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
    el('span',{class:'native-result-tone','data-match':String(matched)},matched?'Matched':'Unverified')));
  result.append(el('a',{class:'native-profile-link',href:profileUrl,target:'_blank',rel:'noopener noreferrer'},'View LinkedIn profile'));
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
  review.append(el('summary',{},draft ? 'Review saved outreach' : 'Prepare outreach'),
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
  const lockConfirmed=()=>{
    confirmed=true;
    approveButton.textContent='Approve Gmail draft';
    for(const control of review.querySelectorAll('button,input,textarea'))control.disabled=true;
    receipt.textContent='Gmail confirmed your draft in '+expectedMailbox+'. Nothing was sent.';
  };
  const approveButton=action('Approve Gmail draft',async()=>{
    if(!expectedMailbox || confirmed) return;
    const saved=await save();
    if(ctx.signal.aborted || withheld)return;
    const created=await api('/api/tracker/gmail-agent/drafts',{method:'POST',body:{requestId:saved.requestId,expectedMailbox,
      recipient:saved.recipient,subject:saved.subject,body:saved.body}});
    if (!created.draftId) throw Error('Gmail did not return a draft receipt.');
    lockConfirmed();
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
            lockConfirmed();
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

export async function taskView(ctx, id) {
  const path = taskBase + '/' + id;
  const container = el('div',{class:'outreach-task'});
  let timer,refreshing=false,currentVersion,currentStatus,preparing;
  function schedulePoll(){
    if(!ctx.signal.aborted && !timer && !refreshing && (preparing || !['completed','stopped','failed'].includes(currentStatus)))
      timer=setTimeout(poll,2500);
  }
  const render = async task => {
    if(ctx.signal.aborted)return;
    if(['web_job_search','web_application'].includes(task.kind)){
      currentVersion=versionOf(task);currentStatus=task.status;preparing=Boolean(task.referralId) && !task.confirmedDraftCount;
      container.dataset.orbitState=task.kind==='web_application' && ['ready','attempted','needs_input','manual_submit'].includes(task.stage)?'Action needed':statusText(task);
      container.replaceChildren(jobTask(ctx,task,async()=>render((await api(path,{signal:ctx.signal})).task)));
      schedulePoll();
      return;
    }
    container.dataset.orbitState=statusText(task);
    const stage=[task.stage,task.errorCode].filter(Boolean).join(' · ').replaceAll('_',' ');
    const orbState=({running:'working',queued:'thinking',completed:'success',failed:'error'})[task.status] ||
      (String(task.status).startsWith('paused_')?'waiting':'idle');
    const info=el('section',{class:'task-progress','aria-label':'Task progress'},
      nativeOrb(118,orbState),el('h1',{},statusText(task)),el('h2',{class:'native-run-goal'},task.goal),
      stage && task.status!=='completed'?el('p',{class:'task-stage'},stage):null);
    const controls=el('div',{class:'actions'});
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
    for (const [verb,label,states] of [
      ['pause','Pause',['queued','running','paused_browser']],['resume','Resume',['paused_user','paused_attention','paused_browser']],
      ['stop','Stop',['queued','running','paused_user','paused_browser','paused_attention']]
    ]) if(states.includes(task.status)) controls.append(action(label,async()=>{const { task:updated }=await api(path+'/'+verb,{method:'POST',body:{}}); await render(updated);},true));
    if(['paused_browser','paused_attention'].includes(task.status)) info.append(link('Review your browser connection','#settings/'+encodeURIComponent(task.id)+'/chrome'));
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
    container.replaceChildren(el('div',{class:'native-run-main'},back,info),results);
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
    try {
      if(!document.hidden){
        const {task}=await api(path,{signal:ctx.signal});
        if(!ctx.signal.aborted && versionOf(task)!==currentVersion && (preparing || !container.querySelector('details[open]')))await render(task);
      }
    }catch(error){if(!ctx.signal.aborted)announce('Progress refresh failed. Retrying when connected.',true);}
    finally{refreshing=false;schedulePoll();}
  }
  ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  await render((await api(path,{signal:ctx.signal})).task);
  return container;
}
