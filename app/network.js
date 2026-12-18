import { api } from './api.js';
import { followupPlanner } from './followups.js';
import { h, el, card, field, area, input, link, action, muted, personLink } from './ui.js';

function date(value) {
  if(!value)return '';
  const day=new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T00:00:00':value);
  return Number.isFinite(day.valueOf())?day.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}):'';
}
const friendly=value=>String(value||'').replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());

function avatar(name) {
  const initials=(name || '').trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
  return el('span',{class:'ux-avatar','aria-hidden':'true'},initials || '·');
}

function status(contact) {
  const p=contact.progress || {};
  if(contact.archived_at)return 'Archived';
  if(p.suppressed)return 'Do not contact';
  if(!p.sent && (p.sendUnconfirmed || p.stage==='Send unconfirmed'))return 'Check Gmail';
  if(p.reply)return 'Replied';
  if(contact.following_up)return 'Following up';
  if(p.sent)return 'Sent';
  return p.drafted?'Draft':'Saved';
}

function taskOrigins(origins) {
  return [...new Map((origins || []).map(task=>[task.id,task])).values()]
    .sort((a,b)=>(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0));
}

function contactRow(c) {
  const origins=taskOrigins(c.task_origins), current=status(c);
  const identity=el('span',{class:'ux-person-identity'},avatar(c.name),el('span',{},
    el('strong',{},c.name),el('small',{},[c.title,c.company,c.email].filter(Boolean).join(' · ')),
    c.next_action?.title?el('small',{},'Next step · '+c.next_action.title):null));
  const origin=el('span',{class:'ux-person-origin'},origins.length?el('span',{title:origins[0].name},origins[0].name):el('span',{'aria-label':'No recorded task'},'—'),
    origins.length>1?el('b',{'aria-label':(origins.length-1)+' earlier tasks'},'+'+(origins.length-1)):null);
  return el('a',{class:'ux-person-row network-contact',href:'#contact/'+encodeURIComponent(c.id)},identity,origin,
    el('span',{class:'ux-person-status'+(current==='Replied'?' replied':'')},el('i',{'aria-hidden':'true'}),current),
    el('span',{class:'ux-person-open','aria-hidden':'true'},'›'));
}

export async function network(ctx) {
  const listing=el('div',{class:'ux-people-list'}), next=el('div',{class:'network-next'}), empty=el('div',{});
  const columns=el('div',{class:'ux-people-columns','aria-hidden':'true'},
    el('span',{},'Person'),el('span',{},'Latest task'),el('span',{},'Status'));
  const query=input('',{type:'search',maxlength:160,placeholder:'Name, company or email'});
  const form=el('form',{class:'network-search'},field('Search your network',query),el('button',{class:'secondary'},'Search'));
  const feedback=el('div',{role:'status',class:'network-feedback'});
  let pending;
  const fetchPage=async(cursor='',term=query.value.trim())=>{
    pending?.abort();
    const request=pending=new AbortController();
    const signal=AbortSignal.any([ctx.signal,request.signal]);
    listing.setAttribute('aria-busy','true');
    next.hidden=true;
    feedback.textContent=cursor?'Loading more contacts…':'Looking up contacts…';
    const params=new URLSearchParams({limit:'30',q:term});
    if(cursor)params.set('cursor',cursor);
    let reply;
    try{
      reply=await api('/api/tracker/contacts?'+params,{signal});
      if(signal.aborted)return;
      if(!Array.isArray(reply.contacts))throw Error('Could not read the contact list.');
    }catch(error){
      if(signal.aborted)return;
      feedback.replaceChildren(muted(error.message),error.status===402
        ?link('View membership','#billing','secondary')
        :action('Retry search',()=>fetchPage(cursor,term),true));
      return;
    }finally{
      if(!signal.aborted)listing.removeAttribute('aria-busy');
    }
    feedback.textContent=term?'Results for “'+term+'”':'';
    next.hidden=false;
    if(!cursor)listing.replaceChildren();
    for(const c of reply.contacts)listing.append(contactRow(c));
    empty.replaceChildren();
    const hasRows=Boolean(listing.childElementCount);
    listing.hidden=columns.hidden=!hasRows;form.hidden=!hasRows&&!term;
    if(!hasRows && term)empty.append(el('section',{class:'network-empty'},el('h2',{},'No contacts match your search'),action('Clear search',()=>{query.value='';return fetchPage();},true)));
    if(!hasRows && !term)empty.append(el('section',{class:'network-empty'},el('orbit-native-orb',{size:42,'aria-hidden':'true'}),
      el('h2',{},'Save your first contact'),muted('Start a networking task, then choose Save to My Network on a person you want to follow up with.'),
      el('div',{class:'actions'},link('Start a networking task','#outreach','primary'),link('Review existing tasks','#history','secondary'))));
    next.replaceChildren(...(reply.nextCursor?[action('Load more',()=>fetchPage(reply.nextCursor,term),true)]:[]));
  };
  form.addEventListener('submit',event=>{event.preventDefault();void fetchPage();});
  await fetchPage();
  return el('div',{class:'network-page'},link('‹ Workspace','#home','settings-back'),h('My Network','Keep track of the people you meet and what you want to do next.'),form,feedback,empty,columns,listing,next);
}

export async function contactView(ctx,id) {
  const endpoint='/api/tracker/contacts/'+encodeURIComponent(id), content=el('div',{class:'network-page network-contact-page'});
  const edits={tasks:'',notes:''}, pending=new Map();
  let revision=0;
  const recovered=el('div',{role:'status',class:'network-feedback'});
  async function refreshSaved(){
    try{await refresh();}
    catch(error){
      if(ctx.signal.aborted)return;
      recovered.replaceChildren(muted('Saved. The contact view could not refresh. '+error.message),
        action('Refresh contact',refreshSaved,true));
      content.prepend(recovered);
    }
  }
  const refresh=async()=>{
    const requested=++revision;
    const {contact,events,notes,tasks,readOnly,progress}=await api(endpoint,{signal:ctx.signal});
    if(ctx.signal.aborted || requested!==revision)return;
    const meta=[contact.title,contact.company,contact.email].filter(Boolean).join(' · ');
    const details=el('header',{class:'page-title'},link('← My Network','#network','settings-back'),
      el('div',{class:'contact-heading'},avatar(contact.name),el('div',{},el('h1',{},contact.name),meta?muted(meta):null)));
    const source=personLink(contact.linkedin_url);
    if(source)details.append(el('a',{href:source,target:'_blank',rel:'noopener noreferrer'},'View LinkedIn profile'));
    const steps=card(el('h2',{},'Next steps'));
    const open=tasks.filter(task=>task.status==='open');
    if(!open.length)steps.append(muted('No open next steps.'));
    for(const task of open)steps.append(el('div',{class:'row'},el('div',{},el('strong',{},task.title),el('small',{},date(task.due_at))),
      readOnly?null:action('Mark done',async button=>{await api('/api/tracker/tasks/'+task.id,{method:'PATCH',body:{version:task.version,status:'done'},signal:ctx.signal});button.disabled=true;button.textContent='Done';await refreshSaved();},true)));
    const noteBox=card(el('h2',{},'Notes'));
    for(const note of notes)noteBox.append(el('p',{class:'contact-note'},note.body),el('small',{},[friendly(note.visibility),date(note.created_at)].filter(Boolean).join(' · ')));
    if(!readOnly){
      const makeForm=(section,control,label,submit,kind)=>{
        control.value=edits[kind];
        control.addEventListener('input',()=>{edits[kind]=control.value;});
        const button=action(submit,async()=>{
          const value=control.value.trim();if(!value){control.focus();return;}
          if(pending.get(kind)?.value!==value)pending.set(kind,{value,id:crypto.randomUUID()});
          const requestId=pending.get(kind).id;
          const body=kind==='tasks'?{requestId,title:value,kind:'custom',dueAt:null}:{requestId,body:value,visibility:'private'};
          control.disabled=true;
          try{
            await api(endpoint+'/'+kind,{method:'POST',body,signal:ctx.signal});
            if(edits[kind].trim()===value)control.value=edits[kind]='';
            pending.delete(kind);await refreshSaved();
          }
          finally{control.disabled=false;}
        },true);
        section.append(field(label,control),button);
      };
      makeForm(steps,input('',{maxlength:240,placeholder:'e.g. Prepare questions for your call'}),'New next step','Add next step','tasks');
      makeForm(noteBox,area('',{rows:3,maxlength:6000}),'Private note','Save note','notes');
    }
    const timeline=card(el('h2',{},'Contact history'));
    const provenance={student:'You confirmed',gmail:'Gmail observed',orbit:'Orbit recorded',import:'Imported, not verified'};
    const labels={discovered:'Contact saved',drafted:'Outreach prepared',sent:'Outreach sent',send_unconfirmed:'Send not confirmed',reply_received:'Reply received',bounce:'Delivery failed',opt_out:'No further outreach',imported:'Added from your tracker'};
    const history=[...events.map(e=>({title:labels[e.kind] || friendly(e.kind),when:e.occurred_at||e.recorded_at,source:provenance[e.source] || 'Source unverified',detail:e.detail})),
      ...tasks.filter(t=>t.status!=='open').map(t=>({title:t.title,when:t.updated_at||t.created_at,source:!t.updated_at&&t.created_at?'Task created':null,detail:friendly(t.status)}))].sort((a,b)=>String(b.when||'').localeCompare(String(a.when||'')));
    for(const item of history)timeline.append(el('article',{class:'network-event'},el('strong',{},item.title),
      el('small',{},[date(item.when),item.source].filter(Boolean).join(' · ')),item.detail?el('p',{class:'event-detail'},item.detail):null));
    if(!history.length)timeline.append(muted('Recorded replies and completed next steps will appear here.'));
    const origins=taskOrigins(contact.task_origins);
    if(origins.length)timeline.append(el('h3',{},'Source tasks'),el('ul',{class:'contact-origins'},...origins.map(t=>el('li',{},[t.name,date(t.createdAt)].filter(Boolean).join(' · ')))));
    if(progress?.suppressed)details.append(muted('This contact is excluded from outreach.'));
    if(!readOnly){
      timeline.append(followupPlanner(ctx,contact,{suppressed:progress?.suppressed}));
      if(contact.email_tracking){
        const conversation=el('div',{});
        timeline.append(action('Read tracked conversation',async()=>{
          const {messages}=await api(endpoint+'/conversation',{signal:ctx.signal});
          if(ctx.signal.aborted)return;
          conversation.replaceChildren(...messages.map(message=>el('p',{class:'contact-note'},el('strong',{},friendly(message.direction)+' · '+date(message.at)),el('span',{class:'event-detail'},message.body))));
          if(!messages.length)conversation.append(muted('No messages in this conversation.'));
        },true),conversation);
      }
    }
    content.replaceChildren(details,steps,timeline,noteBox);
  };
  await refresh();return content;
}
