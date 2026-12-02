import { api } from './api.js';
import { action, announce, el, field, input, link, muted } from './ui.js';

const endpoint = '/api/workspace/opportunities';
const applicationLabels = {saved:'Saved', applied:'Applied', interview:'Interviewing', closed:'Closed'};
const orb = (size, state='idle') => el('orbit-native-orb', {size,state,'aria-hidden':'true'});

function postingUrl(value) {
  try {
    const url = new URL(value);
    return ['https:','http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function opportunityRow(o) {
  const url = postingUrl(o.url);
  return el('a',{class:'op-row',href:'#opportunity/'+o.id},
    el('span',{class:'op-company-mark','aria-hidden':'true'},o.company.slice(0,1).toUpperCase()),
    el('span',{class:'op-row-name'},el('strong',{},o.role),el('small',{},o.company)),
    el('span',{class:'op-row-source'},url?.hostname || ''),
    el('span',{class:'op-status'},applicationLabels[o.status] || 'Saved'));
}

export async function opportunities(ctx) {
  const {opportunities:items}=await api(endpoint,{signal:ctx.signal});
  const company=input('',{required:true,maxlength:160,autocomplete:'organization',placeholder:'Company name'}),
    role=input('',{required:true,maxlength:160,placeholder:'e.g. Product Analyst'}),
    url=input('',{required:true,type:'url',maxlength:2000,placeholder:'https://',inputmode:'url'});
  const submit=el('button',{class:'primary',type:'submit'},'Save opportunity');
  const form=el('form',{class:'op-add-form'},
    el('div',{class:'op-field-pair'},field('Job title',role),field('Company',company)),
    field('Job posting URL',url),submit);
  const add=el('details',{class:'op-add',open:!items.length},el('summary',{},'Add a job link'),form);
  let pendingId, lastInput;
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(submit.disabled || ctx.signal.aborted)return;
    const values={company:company.value.trim(),role:role.value.trim(),url:url.value.trim()};
    if(!values.company || !values.role || !postingUrl(values.url)){
      announce('Enter a job title, company and the web address of the posting.',true);return;
    }
    const fingerprint=JSON.stringify(values);
    if(lastInput!==fingerprint){pendingId=crypto.randomUUID();lastInput=fingerprint;}
    submit.disabled=true;
    try {
      const {opportunity}=await api(endpoint,{method:'POST',body:{...values,id:pendingId},signal:ctx.signal});
      if(!ctx.signal.aborted)location.hash='opportunity/'+opportunity.id;
    } catch(error){if(!ctx.signal.aborted)announce(error.message,true);}
    finally{submit.disabled=false;}
  });
  return el('div',{class:'op-page'},
    el('header',{class:'op-intro'},orb(76),el('h1',{},'Your opportunities'),
      muted('Keep the job, the people you meet and your next step together.')),
    add,el('section',{class:'op-list','aria-label':'Saved opportunities'},
      el('div',{class:'op-section-head'},el('h2',{},'Saved opportunities'),el('span',{},String(items.length))),
      ...(items.length ? items.map(opportunityRow) : [muted('Save a job link to start your first opportunity.')])));
}

function progressLabel(task) {
  if(!task)return 'Not started';
  if(task.confirmedDraftCount>0)return 'Gmail draft saved';
  const prep=task.outreachPreparation?.status;
  const stages={requested:'Waiting for a match',preparing:'Preparing an email',awaiting_approval:'Ready for your review',
    no_match:'No eligible match',uncertain:'Provider confirmation needed',failed:'Preparation stopped'};
  if(task.status==='completed')return stages[prep] || 'Search complete';
  return {queued:'In queue',running:'Searching LinkedIn',paused_browser:'Waiting for Chrome',
    paused_attention:'Needs your attention',paused_user:'Paused',failed:'Search failed',stopped:'Stopped'}[task.status] || 'Checking task';
}

function outreachPanel(o,task) {
  const label=progressLabel(task);
  const contact=task?.people?.find(p=>p.profileUrl===task.outreachPreparation?.profileUrl);
  let copy='Start with this company and role. Review the search goal before Orbit looks for a contact.';
  if(task?.status==='completed'){
    copy=contact ? [contact.name,contact.title].filter(Boolean).join(' · ')
      : (task.people?.length ?? 0)+' profiles returned by the networking task.';
    if(task.outreachPreparation?.emailStatus==='guessed')copy+=' The work address is suggested and needs checking.';
  } else if(task)copy=task.status==='paused_browser'?'Open the task to connect your LinkedIn tab.':'Open the task to see its latest progress.';
  const cta=!task?'Find someone at '+o.company:task.confirmedDraftCount>0?'View draft receipt':
    task.outreachPreparation?.status==='awaiting_approval'?'Review email':'Open networking task';
  return el('div',{class:'op-card-body'},el('p',{class:'op-state'},label),muted(copy),
    link(cta,task?'#task/'+task.id:'#opportunity-network/'+o.id,'primary'));
}

export async function opportunityView(ctx,id) {
  const path=endpoint+'/'+id;
  let {opportunity:o,task}=await api(path,{signal:ctx.signal});
  const dest=postingUrl(o.url);
  const select=el('select',{},...Object.entries(applicationLabels).map(([value,label])=>el('option',{value},label)));
  select.value=o.status;
  const current=el('strong',{class:'op-state'},applicationLabels[o.status] || 'Saved');
  const edit=el('details',{class:'op-edit'},el('summary',{},'Record application status'));
  const live=el('span',{class:'op-sync',role:'status'},'Updates while open');
  const outreach=el('div',{},outreachPanel(o,task));
  const next=el('p',{class:'op-next'});
  const setNext=()=>{
    next.textContent=o.status==='closed'?'This opportunity is closed. You can still review its records.':
      task?.confirmedDraftCount>0?'Your draft is in Gmail. When you hear back, update the application status here.':
      task?.outreachPreparation?.status==='awaiting_approval'?'Check the recipient and review the email.':
      o.status==='interview'?'Revisit your contact and prepare for the conversation.':
      o.status==='applied'&&!task?'Find someone on the team to ask about this role.':
      !task?'Open the application or find someone on the team.':'Follow the networking task below.';
  };
  setNext();
  let editingVersion=o.version,dirty=false,saving=false,reading=false,timer,revision=0;
  select.addEventListener('change',()=>{if(!dirty)editingVersion=o.version;dirty=true;});
  const updateRecord=latest=>{
    o=latest; current.textContent=applicationLabels[o.status] || 'Saved';
    if(!dirty){select.value=o.status;editingVersion=o.version;}
    setNext();
  };
  const save=action('Save status',async()=>{
    if(saving)return;
    saving=true;revision++;
    select.disabled=true;
    try{
      const {opportunity}=await api(path,{method:'PATCH',body:{status:select.value,expectedVersion:editingVersion},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      dirty=false;updateRecord(opportunity);edit.open=false;announce('Application status saved.');
    }catch(error){
      if(!ctx.signal.aborted && error.status===409){
        const {opportunity}=await api(path,{signal:ctx.signal});
        if(ctx.signal.aborted)return;
        updateRecord(opportunity);editingVersion=o.version;
        announce('The status changed to '+applicationLabels[o.status]+'. Review your selection and save again.',true);
      }else if(!ctx.signal.aborted)throw error;
    }finally{select.disabled=false;saving=false;}
  },true);
  edit.append(field('Application status',select),save);
  const refresh=async()=>{
    clearTimeout(timer);
    if(ctx.signal.aborted || document.hidden || reading)return;
    reading=true;
    const turn=revision;
    try {
      if(!saving){
        const latest=await api(path,{signal:ctx.signal});
        if(ctx.signal.aborted || saving || revision!==turn)return;
        const changed=JSON.stringify(task)!==JSON.stringify(latest.task);
        task=latest.task;updateRecord(latest.opportunity);
        if(changed)outreach.replaceChildren(outreachPanel(o,task));
        live.textContent='Updates while open';
      }
    } catch {if(!ctx.signal.aborted)live.textContent='Connection interrupted · retrying';}
    finally {
      reading=false;
      if(!ctx.signal.aborted && !document.hidden)timer=setTimeout(refresh,3500);
    }
  };
  timer=setTimeout(refresh,3500);
  document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden)void refresh();},{signal:ctx.signal});
  ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  return el('div',{class:'op-page'},
    link('All opportunities','#opportunities','op-back'),
    el('header',{class:'op-detail-head'},el('div',{},el('p',{class:'op-company'},o.company),el('h1',{},o.role),
      dest?el('a',{href:dest.href,rel:'noopener noreferrer',target:'_blank',class:'op-source'},dest.hostname):null),orb(72)),
    el('div',{class:'op-next-strip'},next,live),
    el('div',{class:'op-columns'},
      el('section',{class:'op-card'},el('h2',{},'Application'),
        current,muted('Review the employer’s form and submit it there. Record the outcome here.'),
        dest?el('a',{class:'secondary',href:dest.href,rel:'noopener noreferrer',target:'_blank'},'Open application'):null,edit),
      el('section',{class:'op-card'},el('h2',{},'Cold email'),outreach)));
}

export async function opportunityForNetworking(ctx,id) {
  const {opportunity}=await api(endpoint+'/'+id,{signal:ctx.signal});
  return opportunity;
}
