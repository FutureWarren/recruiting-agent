import { lookupOutcome, lookupRequestMessage } from './email-lookup.js';
import { api, resultKey } from './api.js';
import { h, el, card, field, area, input, link, action, muted, announce, personLink } from './ui.js';

const labels = {
  queued:'Queued', running:'Searching', paused_user:'Paused by you', paused_attention:'Action needed',
  paused_browser:'Waiting for Chrome', completed:'Completed', failed:'Failed', stopped:'Stopped'
};
const taskBase = '/api/workspace/tasks';
const statusText = task => labels[task.status] || task.status;
const statusMark = task => el('span',{class:'task-status', 'data-state':task.status},statusText(task));

export function taskRow(task) {
  const date=new Date(task.createdAt);
  return el('a',{class:'row task-row', href:'#task/'+encodeURIComponent(task.id)},
    el('div',{},el('strong',{},task.goal),Number.isFinite(date.valueOf())
      ? el('time',{dateTime:date.toISOString()},date.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})) : null),
    statusMark(task));
}

export async function home(ctx) {
  const { tasks } = await api(taskBase);
  const intent = window.OrbitNetworkingBridge?.read();
  const key = 'orbit.web.pending-task.' + ctx.owner;
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(key)); } catch {}
  const goal = area(saved?.goal || intent?.goal || '', {
    placeholder:'Find alumni working in climate tech in New York', required:true, maxlength:500, rows:3
  });
  const form = el('form',{class:'composer goal-composer'},field('What would you like Orbit to research?',goal));
  const keywords=input(saved?.query || '',{maxlength:500,placeholder:'e.g. NYU alumni climate tech New York'});
  let plan=saved?.planSignature ? {goal:saved.goal,query:saved.query,qualificationCriteria:saved.qualificationCriteria,planSignature:saved.planSignature} : null;
  const planPreview=muted('');
  const showPlan=()=>{planPreview.textContent=plan?.qualificationCriteria?.length
    ? 'Requested profile criteria · '+plan.qualificationCriteria.map(item=>item.value).join(' · ')
    : plan ? 'No specific recipient criteria were identified. Include a role, employer, school, or location to verify a match.' : '';};
  const preparePlan=async value=>{
    const data=await api('/api/workspace/plan',{method:'POST',body:{goal:value},signal:ctx.signal});
    if(!Array.isArray(data.qualificationCriteria) || !data.planSignature)throw Error('This workspace needs the updated search planner.');
    if(goal.value.trim()!==value)throw Error('Your goal changed. Prepare a new search plan.');
    plan={goal:value,query:data.query,qualificationCriteria:data.qualificationCriteria,planSignature:data.planSignature};
    keywords.value=plan.query; showPlan();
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
  form.append(queryDetails);
  const prepare=input('',{type:'checkbox',checked:Boolean(saved?.prepareOutreach && ctx.config.outreachPreparationEnabled),disabled:!ctx.config.outreachPreparationEnabled,'aria-describedby':'outreach-cost'});
  if(ctx.config.outreachPreparationEnabled)form.append(el('div',{class:'outreach-option'},
    el('label',{class:'check'},prepare,'Find an email and prepare outreach for one verified match'),
    el('p',{id:'outreach-cost'},'Orbit uses your saved profile and readable resume. A newly obtained email costs 3 credits. Approving a Gmail draft costs 5 credits.')));
  else form.append(el('p',{class:'outreach-unavailable'},'Automatic outreach is unavailable in this workspace. You can still research people.'));
  const submit = el('button',{class:'primary',type:'submit'},'Start networking task');
  const saveGoal=action('Save goal',async()=>{
    const value=goal.value.trim();
    if(!value || !goal.reportValidity())return;
    if(!ctx.profile.name)throw Error('Set up your profile before saving goals.');
    const savedGoals=[...new Set([value,...(ctx.profile.savedGoals || [])])];
    if(savedGoals.length>30)throw Error('Remove a saved goal before adding another.');
    const {profile}=await api('/api/workspace/profile',{method:'PUT',body:{...ctx.profile,savedGoals,expectedProfile:ctx.profile}});
    Object.assign(ctx.profile,profile); announce('Goal saved to Task history.');
  },true);
  form.append(el('div',{class:'composer-foot'},saveGoal,submit));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const value = goal.value.trim();
    if (!value) return goal.focus();
    submit.disabled=true;
    try {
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
      window.OrbitNetworkingBridge?.clear();
      location.hash='task/'+task.id;
    } catch (error) { if(form.isConnected) announce(error.message,true); }
    finally {submit.disabled=false;}
  });
  const activity=el('section',{class:'workbench-activity'},
    el('div',{class:'workbench-section-title'},el('h2',{},'Recent activity'),link('View history','#history')),
    tasks.length ? el('div',{class:'workbench-task-list'},...tasks.slice(0,3).map(taskRow)) : muted('Your first task and its results will appear here.'));
  const profile=el('section',{class:'workbench-profile'},
    el('h2',{},'Your recruiting profile'),
    ctx.profile?.name && ctx.profile?.goal ? el('div',{},el('strong',{},ctx.profile.name),el('p',{},ctx.profile.goal),link('Edit profile','#profile')) :
      el('div',{},el('p',{},'Set up your recruiting profile'),link('Add your background →','#profile')));
  const container = el('div',{class:'outreach-home'},
    h('What’s your next recruiting goal?', 'Tell Orbit who you want to meet and where to look.'),
    el('div',{class:'workbench-grid'},form,el('aside',{class:'workbench-context','aria-label':'Task context'},activity,profile)));
  const reuse=sessionStorage.getItem('orbit.web.reuse.'+ctx.owner);
  if(reuse){ goal.value=reuse; keywords.value=''; sessionStorage.removeItem('orbit.web.reuse.'+ctx.owner); }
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
  const criteria=el('div',{class:'match-criteria'},el('h4',{},matched?'Matches requested criteria':'Match unverified'));
  const section=el('section',{class:'match-evidence','data-matched':String(matched),'aria-label':'Profile qualification'},criteria);
  const rows=el('dl',{class:'criterion-list'});
  if(!checks.length)criteria.append(muted('No verified recruiting criteria are available for this result.'));
  for(const check of checks) {
    const item=observations[check.evidenceIndex];
    const verified=check.status==='met' && item?.field===check.field && item.sourceUrl===profileUrl;
    rows.append(el('div',{},el('dt',{},criterionLabels[check.field] || 'Requirement'),
      el('dd',{},el('span',{},check.value),el('span',{class:'criterion-state','data-verified':String(verified)},verified?'Verified':'Unverified'))));
  }
  if(rows.childElementCount)criteria.append(rows);
  const quotes=observations.filter(item=>item.quote && item.sourceUrl===profileUrl);
  if(quotes.length) {
    const source=el('a',{href:profileUrl,target:'_blank',rel:'noopener noreferrer'},'Profile source');
    section.append(el('div',{class:'observations'},el('div',{class:'observation-heading'},el('h4',{},'Profile evidence'),source),
      ...quotes.map(item=>el('blockquote',{},el('small',{},criterionLabels[item.field] || 'Profile detail'),el('p',{},item.quote)))));
  }
  return {section,matched};
}

async function resultView(person, draft, task, ctx) {
  const profileUrl = personLink(person.profileUrl);
  if (!profileUrl) return card(el('strong',{},person.name),muted('The agent could not verify this profile link.'));
  const taskResult={taskId:task.id,profileUrl};
  const outreachPath = taskBase + '/' + task.id + '/outreach';
  const prepared=Boolean(draft && task.outreachPreparation?.requestId===draft.requestId);
  const automated=Boolean(task.outreachPreparation && ['requested','preparing'].includes(task.outreachPreparation.status));
  const company = input(person.company,{maxlength:200});
  const recipient = input(draft?.recipient, {type:'email', maxlength:320, required:true,readonly:prepared});
  const subject = input(draft?.subject,{maxlength:500, required:true});
  const body = area(draft?.body,{rows:6, maxlength:6000, required:true});
  const role=[person.title,person.company].filter(Boolean).join(' · ');
  const result = el('article',{class:'person result-person'},el('header',{class:'result-person-heading'},
    el('div',{},el('h3',{},person.name),role ? muted(role) : null),
    el('a',{href:profileUrl,target:'_blank',rel:'noopener noreferrer'},'View LinkedIn profile')));
  const {section,matched}=qualificationView(person,profileUrl);
  result.append(section);
  const review = el('details',{class:'review result-review'});
  const address=el('div',{class:'review-address'},
    el('div',{class:'review-fields'},field('Company',company),field('Recipient email',recipient)),
    muted('Orbit charges 3 credits for a newly obtained usable email and 5 credits once Gmail confirms a new draft.'));
  const writing=el('div',{class:'review-writing'});
  review.append(el('summary',{},draft ? 'Review saved outreach' : 'Prepare outreach'),address,writing);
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
  if(prepared)address.append(muted('Email discovery · '+task.outreachPreparation.emailStatus));
  else address.append(action('Find professional email',()=>findEmail(company.value.trim()),true),lookupStatus);
  const save = async () => {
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
    if(ctx.signal.aborted)return;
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
  result.append(review,el('div',{class:'person-actions'},action('Save to My Network',async()=>{
    const requestId=await resultKey('tracker',task.id,profileUrl);
    await api('/api/tracker/contacts',{method:'POST',body:{requestId,name:person.name,company:company.value.trim(),title:person.title || '',email:recipient.value.trim(),linkedinUrl:profileUrl}});
    announce('Saved to My Network.');
  },true)));
  return result;
}

export async function taskView(ctx, id) {
  const path = taskBase + '/' + id;
  const container = el('div',{class:'outreach-task'});
  const render = async task => {
    const heading = h(task.goal);
    const stage=[task.stage,task.errorCode].filter(Boolean).join(' · ').replaceAll('_',' ');
    const info=el('section',{class:'task-progress','aria-label':'Task progress'},
      el('div',{class:'task-status-line'},statusMark(task),stage ? el('span',{class:'task-stage'},stage) : null));
    const controls=el('div',{class:'actions'});
    const preparation=task.outreachPreparation;
    if(preparation){
      const text={requested:'Outreach queued for one verified match.',preparing:'Finding a professional email and preparing outreach…',
        awaiting_approval:'Outreach is ready for your review.',uncertain:'Provider confirmation needed.',failed:'Outreach preparation stopped.',no_match:'No eligible match for outreach.'};
      if(!ctx.config.outreachPreparationEnabled && ['requested','preparing'].includes(preparation.status))info.append(muted('Automatic outreach is waiting for email discovery and writing to be available. Orbit has kept your request.'));
      else info.append(muted(text[preparation.status] || 'Checking outreach progress.'));
      const emailFailure=['failed','uncertain'].includes(preparation.status) && /^((The )?email lookup|Email discovery)/i.test(preparation.reason||'');
      if(emailFailure)info.append(muted(preparation.status==='uncertain'?'The email lookup is awaiting provider confirmation. You can enter a known work email in the review.':'The saved lookup did not confirm a usable work email. You can enter a known address in the review.'));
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
    if(['paused_browser','paused_attention'].includes(task.status)) info.append(link('Review your browser connection','#settings'));
    if(controls.childElementCount)info.append(controls);
    let people=[];
    if(task.people?.length) {
      const { drafts }=await api(path+'/outreach');
      people=await Promise.all(task.people.map(person=>resultView(person,drafts.find(d=>d.profileUrl===person.profileUrl),task,ctx)));
    }
    const resultsHeading=el('div',{class:'workbench-section-title'},el('h2',{},'Search results'),
      people.length ? el('span',{class:'profile-count'},people.length+(people.length===1?' profile':' profiles')) : null);
    container.replaceChildren(link('← Task history','#history','task-history-link'),heading,info,resultsHeading,
      ...(people.length ? people : [el('div',{class:'task-empty'},muted(task.status==='completed' ? 'No matching profiles were returned.' : 'Confirmed profiles will appear here.'))]));
    currentVersion=task.updatedAt; currentStatus=task.status;
    preparing=task.status==='completed' && ['requested','preparing'].includes(preparation?.status);
    if(task.status==='completed' && preparation?.status==='requested')window.dispatchEvent(new Event('orbit:outreach-pending'));
  };
  let currentVersion, currentStatus, preparing;
  await render((await api(path)).task);
  // Re-render only changed task state; completed outreach forms retain user edits.
  const poll=async()=>{
    if(!container.isConnected || ctx.signal.aborted || (!preparing && ['completed','stopped','failed'].includes(currentStatus))) return;
    if (!document.hidden) {
      try {
        const { task }=await api(path,{signal:ctx.signal});
        if (!ctx.signal.aborted && task.updatedAt!==currentVersion && (preparing || !container.querySelector('details[open]'))) await render(task);
      } catch(error) { if (!ctx.signal.aborted) announce('Progress refresh failed. Retrying when connected.',true); }
    }
    if (!ctx.signal.aborted) setTimeout(poll,2500);
  };
  setTimeout(poll,2500);
  return container;
}
