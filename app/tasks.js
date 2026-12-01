import { api, resultKey } from './api.js';
import { h, el, card, field, area, input, link, action, muted, announce, personLink } from './ui.js';

const labels = {
  queued:'Queued', running:'Searching', paused_user:'Paused by you', paused_attention:'Action needed',
  paused_browser:'Waiting for Chrome', completed:'Completed', failed:'Failed', stopped:'Stopped'
};
const taskBase = '/api/workspace/tasks';
const statusText = task => labels[task.status] || task.status;

export function taskRow(task) {
  return el('a',{class:'row task-row', href:'#task/'+encodeURIComponent(task.id)},
    el('div',{},el('strong',{},task.goal),el('small',{},new Date(task.createdAt).toLocaleString())),
    el('span',{class:'status'},statusText(task)));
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
  const form = el('form',{class:'composer'},field('What would you like Orbit to research?',goal));
  const keywords=input(saved?.query || '',{maxlength:500,placeholder:'e.g. NYU alumni climate tech New York'});
  const queryDetails=el('details',{},el('summary',{},'LinkedIn search terms'),field('Search terms',keywords));
  if(!ctx.config.plannerEnabled){queryDetails.open=true; keywords.required=true;}
  if(ctx.config.plannerEnabled)queryDetails.append(action('Suggest terms from goal',async()=>{
    if(!goal.reportValidity())return;
    const {query}=await api('/api/workspace/plan',{method:'POST',body:{goal:goal.value.trim()}});
    keywords.value=query;
  },true));
  form.append(queryDetails);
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
  form.append(el('div',{class:'composer-foot'},el('span',{},'People search · authorized LinkedIn tab'),el('div',{class:'actions'},saveGoal,submit)));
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
          const result=await api('/api/workspace/plan',{method:'POST',body:{goal:value}});
          if(!form.isConnected)return;
          query=String(result.query || '').trim();
          keywords.value=query;
        } catch (error) {
          queryDetails.open=true; keywords.focus();
          throw Error('Enter LinkedIn search terms to continue. '+error.message);
        }
      }
      if(!query)throw Error('Enter search terms for LinkedIn.');
      if (saved?.goal !== value || saved?.query !== query) saved = { goal:value, query, requestId:crypto.randomUUID() };
      sessionStorage.setItem(key,JSON.stringify(saved));
      const { task } = await api(taskBase,{method:'POST',body:saved});
      if (!form.isConnected) return;
      sessionStorage.removeItem(key);
      window.OrbitNetworkingBridge?.clear();
      location.hash='task/'+task.id;
    } catch (error) { if(form.isConnected) announce(error.message,true); }
    finally {submit.disabled=false;}
  });
  const container = el('div',{},h('What’s your next recruiting goal?', 'Tell Orbit who you want to meet and where to look.'),form);
  if (!ctx.profile?.name || !ctx.profile?.goal) {
    container.prepend(el('aside',{class:'setup'},el('strong',{},'Set up your recruiting profile'),link('Add your background →','#profile')));
  }
  container.append(el('div',{class:'section-heading'},el('h2',{},'Recent activity'),link('View history','#history')),
    tasks.length ? el('div',{class:'list'},...tasks.slice(0,3).map(taskRow)) : muted('Your first task and its results will appear here.'));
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
  return el('div',{},h('Task history'),list,next,el('h2',{},'Saved goals'),savedList);

}

function writerInput(person, profile, task) {
  return {
    recipient:{ name:person.name, title:person.title || '', company:person.company || '', profileFacts:[person.title,person.company].filter(Boolean) },
    sender:{name:profile.name,school:'',graduationYear:'',fields:[],introduction:profile.goal || '',experienceSummary:'',styleInstructions:(profile.preferences || '').slice(0,2000)},
    writingContext:{ version:1, mission:task.goal, extraInstructions:'',template:null,templateRevision:'',styleInstructions:(profile.preferences || '').slice(0,2000),
      steering:[],approvedReference:null,senderFacts:{experiences:[],affiliations:[],venture:null},recipientEvidence:[] }
  };
}

async function resultView(person, draft, task, ctx) {
  const profileUrl = personLink(person.profileUrl);
  if (!profileUrl) return card(el('strong',{},person.name),muted('The agent could not verify this profile link.'));
  const taskResult={taskId:task.id,profileUrl};
  const outreachPath = taskBase + '/' + task.id + '/outreach';
  const company = input(person.company,{maxlength:200});
  const recipient = input(draft?.recipient, {type:'email', maxlength:320, required:true});
  const subject = input(draft?.subject,{maxlength:500, required:true});
  const body = area(draft?.body,{rows:6, maxlength:6000, required:true});
  const result = el('article',{class:'person'},el('h3',{},person.name),
    muted([person.title,person.company].filter(Boolean).join(' · ')),el('a',{href:profileUrl,target:'_blank',rel:'noopener noreferrer'},'View LinkedIn profile'));
  const review = el('details',{class:'review'});
  review.append(el('summary',{},draft ? 'Review saved outreach' : 'Prepare outreach'),
    field('Company',company), field('Recipient email',recipient),
    muted('Orbit charges 3 credits for a newly obtained usable email and 5 credits once Gmail confirms a new draft.'));
  const lookupStatus = muted('');
  review.append(action('Find professional email',async () => {
    if (!company.value.trim()) throw Error('Enter the company to search.');
    const data = await api('/api/apollo/find-email',{method:'POST',taskResult,body:{name:person.name,company:company.value.trim(),linkedinUrl:profileUrl}});
    if (!data.email) { lookupStatus.textContent='No address was found. You can enter a known address.'; return; }
    recipient.value=data.email;
    lookupStatus.textContent='Provider result · '+String(data.status || 'unverified');
  },true),lookupStatus);
  const save = async () => {
    for (const control of [recipient,subject,body]) if (!control.reportValidity()) throw Error('Complete the recipient, subject and message.');
    if(ctx.signal.aborted)throw Error('Reopen the task before saving.');
    const reply = await api(outreachPath,{method:'PUT',body:{profileUrl,recipient:recipient.value.trim(),subject:subject.value.trim(),body:body.value.trim()}});
    draft=reply.draft;
    return draft;
  };
  review.append(action('Generate personalized message',async()=>{
    if (!ctx.profile?.name) throw Error('Add your name in Profile before generating outreach.');
    if (!recipient.reportValidity()) return;
    const data=await api('/api/outreach/compose-draft',{method:'POST',taskResult,body:writerInput({...person,company:company.value.trim()},ctx.profile,task)});
    if (!review.isConnected) return;
    subject.value=data.draft.subject;
    body.value=data.draft.body;
    await save();
    announce('Outreach saved for review.');
  },true),field('Subject',subject),field('Message',body));
  const receipt = muted(''), mailboxLabel=muted(''), saveButton=action('Save review',async()=>{
    await save(); announce('Review saved.');
  },true);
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
    if(confirmed || loading) return;
    loading=true;
    try {
      const capability=await api('/api/tracker/gmail-agent/capability',{signal:ctx.signal});
      expectedMailbox=capability.available ? capability.email : '';
      if(draft?.approvedMailbox){
        for(const control of review.querySelectorAll('button,input,textarea'))control.disabled=true;
        if(expectedMailbox!==draft.approvedMailbox) {
          mailboxLabel.textContent='Reconnect '+draft.approvedMailbox+' to check this approved draft.';
          return;
        }
        approveButton.textContent='Reconcile approved Gmail draft';
        receipt.textContent='Approved for '+expectedMailbox+'. Checking Gmail confirmation…';
      }
      mailboxLabel.textContent=expectedMailbox ? 'Gmail draft mailbox · '+expectedMailbox : 'Connect Gmail in Settings to approve a draft.';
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
  review.addEventListener('toggle',()=>{if(review.open)void checkGmail();});
  review.append(mailboxLabel,el('div',{class:'actions'},saveButton,approveButton),receipt);
  result.append(review,action('Save to My Network',async()=>{
    const requestId=await resultKey('tracker',task.id,profileUrl);
    await api('/api/tracker/contacts',{method:'POST',body:{requestId,name:person.name,company:company.value.trim(),title:person.title || '',email:recipient.value.trim(),linkedinUrl:profileUrl}});
    announce('Saved to My Network.');
  },true));
  return result;
}

export async function taskView(ctx, id) {
  const path = taskBase + '/' + id;
  const container = el('div',{});
  const render = async task => {
    const heading = h(task.goal);
    const info = card(el('strong',{class:'status'},statusText(task)), muted([task.stage,task.errorCode].filter(Boolean).join(' · ').replaceAll('_',' ')));
    const controls=el('div',{class:'actions'});
    for (const [verb,label,states] of [
      ['pause','Pause',['queued','running','paused_browser']],['resume','Resume',['paused_user','paused_attention','paused_browser']],
      ['stop','Stop',['queued','running','paused_user','paused_browser','paused_attention']]
    ]) if(states.includes(task.status)) controls.append(action(label,async()=>{const { task:updated }=await api(path+'/'+verb,{method:'POST',body:{}}); await render(updated);},true));
    if(['paused_browser','paused_attention'].includes(task.status)) info.append(link('Review your browser connection','#settings'));
    info.append(controls);
    let people=[];
    if(task.people?.length) {
      const { drafts }=await api(path+'/outreach');
      people=await Promise.all(task.people.map(person=>resultView(person,drafts.find(d=>d.profileUrl===person.profileUrl),task,ctx)));
    }
    container.replaceChildren(link('← Task history','#history'),heading,info,el('h2',{},'Search results'),
      ...(people.length ? people : [muted(task.status==='completed' ? 'No matching profiles were returned.' : 'Confirmed profiles will appear here.')]));
    currentVersion=task.updatedAt; currentStatus=task.status;
  };
  let currentVersion, currentStatus;
  await render((await api(path)).task);
  // Re-render only changed task state; completed outreach forms retain user edits.
  const poll=async()=>{
    if(!container.isConnected || ctx.signal.aborted || ['completed','stopped','failed'].includes(currentStatus)) return;
    if (!document.hidden) {
      try {
        const { task }=await api(path,{signal:ctx.signal});
        if (!ctx.signal.aborted && task.updatedAt!==currentVersion && !container.querySelector('details[open]')) await render(task);
      } catch(error) { if (!ctx.signal.aborted) announce('Progress refresh failed. Retrying when connected.',true); }
    }
    if (!ctx.signal.aborted) setTimeout(poll,2500);
  };
  setTimeout(poll,2500);
  return container;
}
