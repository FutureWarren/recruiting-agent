import { api } from './api.js';
import { h, el, card, field, area, input, link, action, muted, announce, personLink } from './ui.js';

const date=value=>value?new Date(value).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}):'';
const friendly=value=>String(value||'').replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());

export async function network(ctx) {
  const listing=el('div',{class:'list'}), next=el('div',{}), empty=el('div',{});
  const query=input('',{type:'search',maxlength:160,placeholder:'Name, company or email'});
  const form=el('form',{class:'network-search'},field('Search your network',query),el('button',{class:'secondary'},'Search'));
  let sequence=0;
  const fetchPage=async(cursor='')=>{
    const revision=++sequence, term=query.value.trim();
    const params=new URLSearchParams({limit:'30',q:term});
    if(cursor)params.set('cursor',cursor);
    const reply=await api('/api/tracker/contacts?'+params,{signal:ctx.signal});
    if(sequence!==revision || ctx.signal.aborted)return;
    if(!cursor)listing.replaceChildren();
    for(const c of reply.contacts) {
      const info=el('div',{},el('strong',{},c.name),el('small',{},[c.title,c.company,c.email].filter(Boolean).join(' · ')));
      const nextStep=c.next_action?.title || c.progress?.stage || 'View contact';
      listing.append(el('a',{class:'row task-row network-contact',href:'#contact/'+encodeURIComponent(c.id)},info,el('span',{},nextStep+' ›')));
    }
    empty.replaceChildren();
    const hasRows=Boolean(listing.childElementCount);
    listing.hidden=!hasRows;form.hidden=!hasRows&&!term;
    if(!hasRows && term)empty.append(card(el('h2',{},'No contacts match your search'),action('Clear search',()=>{query.value='';return fetchPage();},true)));
    if(!hasRows && !term)empty.append(card(el('h2',{},'Save your first contact'),muted('Start a networking task, then choose Save to My Network on a person you want to follow up with.'),
      el('div',{class:'actions'},link('Start a networking task','#home','primary'),link('Review existing tasks','#history','secondary'))));
    next.replaceChildren(...(reply.nextCursor?[action('Load more',()=>fetchPage(reply.nextCursor),true)]:[]));
  };
  form.addEventListener('submit',event=>{event.preventDefault();fetchPage().catch(e=>{if(!ctx.signal.aborted)announce(e.message,true);});});
  try{await fetchPage();}catch(error){
    if(error.status!==402)throw error;
    return el('div',{},h('My Network'),card(muted(error.message),link('View membership','#billing','secondary')));
  }
  return el('div',{},h('My Network','Keep track of the people you meet and what you want to do next.'),form,empty,listing,next);
}

export async function contactView(ctx,id) {
  const endpoint='/api/tracker/contacts/'+encodeURIComponent(id), content=el('div',{});
  const edits={tasks:'',notes:''}, pending=new Map();
  let revision=0;
  const refresh=async()=>{
    const requested=++revision;
    const {contact,events,notes,tasks,readOnly,progress}=await api(endpoint,{signal:ctx.signal});
    if(ctx.signal.aborted || requested!==revision)return;
    const meta=[contact.title,contact.company,contact.email].filter(Boolean).join(' · ');
    const details=el('header',{class:'page-title'},link('← My Network','#network'),el('h1',{},contact.name),meta?muted(meta):null);
    const source=personLink(contact.linkedin_url);
    if(source)details.append(el('a',{href:source,target:'_blank',rel:'noopener noreferrer'},'View LinkedIn profile'));
    const steps=card(el('h2',{},'Next steps'));
    const open=tasks.filter(task=>task.status==='open');
    if(!open.length)steps.append(muted('No open next steps.'));
    for(const task of open)steps.append(el('div',{class:'row'},el('div',{},el('strong',{},task.title),el('small',{},date(task.due_at))),
      readOnly?null:action('Mark done',async()=>{await api('/api/tracker/tasks/'+task.id,{method:'PATCH',body:{version:task.version,status:'done'},signal:ctx.signal});await refresh();},true)));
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
            if(edits[kind].trim()===value)edits[kind]='';
            pending.delete(kind);await refresh();
          }
          finally{control.disabled=false;}
        },true);
        section.append(field(label,control),button);
      };
      makeForm(steps,input('',{maxlength:240,placeholder:'e.g. Prepare questions for your call'}),'New next step','Add next step','tasks');
      makeForm(noteBox,area('',{rows:3,maxlength:6000}),'Private note','Save note','notes');
    }
    const timeline=card(el('h2',{},'Contact history'));
    const history=[...events.map(e=>({title:friendly(e.kind),when:e.occurred_at||e.recorded_at,detail:e.detail})),
      ...tasks.filter(t=>t.status!=='open').map(t=>({title:t.title,when:t.created_at,detail:friendly(t.status)}))].sort((a,b)=>String(b.when||'').localeCompare(String(a.when||'')));
    for(const item of history)timeline.append(el('p',{},el('strong',{},item.title),' · '+date(item.when),item.detail?el('small',{class:'event-detail'},item.detail):null));
    if(!history.length)timeline.append(muted('Recorded replies and completed next steps will appear here.'));
    if(progress?.suppressed)details.append(muted('This contact is excluded from outreach.'));
    if(!readOnly){
      const followups=el('div',{});
      const loadFollowups=async()=>{
        const result=await api(endpoint+'/followups',{signal:ctx.signal});
        if(ctx.signal.aborted)return;
        followups.replaceChildren(...result.followups.map(job=>el('div',{class:'row'},el('div',{},el('strong',{},job.subject||'Follow-up'),el('small',{},[friendly(job.state),date(job.sendAt)].filter(Boolean).join(' · '))),
          ['scheduled','draft'].includes(job.state)?action('Cancel follow-up',async()=>{
            if(!confirm('Cancel this follow-up?'))return;
            await api('/api/tracker/followups/'+job.id,{method:'DELETE',body:{},signal:ctx.signal});await loadFollowups();
          },true):null)));
        if(!result.followups.length)followups.append(muted('No follow-ups recorded.'));
      };
      timeline.append(action('View follow-up history',loadFollowups,true),followups);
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
