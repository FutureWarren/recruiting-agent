import { api, session } from './api.js';
import { contactInsights } from './contact-insights.js';
import { followupEntry } from './contact-followups.js';
import { followupPlanner } from './followups.js';
import { announce, h, el, card, field, area, input, link, action, muted, personLink } from './ui.js';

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
  if(p.actionContacted)return 'LinkedIn outreach';
  return p.drafted?'Draft':'Saved';
}

function taskOrigins(origins) {
  return [...new Map((origins || []).map(task=>[task.id,task])).values()]
    .sort((a,b)=>(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0));
}

// Views, order and wording follow Desktop's Contacts screen.
const VIEWS=[['engaged','Conversations'],['replied','Replied'],['drafts','Drafts'],['following_up','Following up'],['unconfirmed','Check Gmail']];
const MORE_VIEWS=[['all','All found people'],['uncontacted','Not contacted'],['contacted','Contacted'],['following_up','Following up'],
  ['due','Follow-up reminders due'],['suppressed','Do not contact'],['chatted','Had a chat'],['referrals','Referrals submitted']];
const SORTS=[['recent','Latest interaction'],['oldest','Oldest interaction'],['name','Name A–Z'],['company','Company A–Z']];
const EMPTY={term:'',filter:'engaged',taskId:'',company:'',sort:'recent',layout:'list',advanced:false,archived:false};

function originBits(contact){
  const origins=taskOrigins(contact.task_origins);
  return origins.length?[el('span',{title:origins[0].name},origins[0].name),
    origins.length>1?el('b',{'aria-label':(origins.length-1)+' earlier tasks'},'+'+(origins.length-1)):null]:null;
}

function contactRow(c,cards) {
  const current=status(c),origin=originBits(c),href='#contact/'+encodeURIComponent(c.id),company=c.company || 'Company not recorded';
  const state=el('span',{class:'ux-person-status'+(current==='Replied'?' replied':''),'data-value':current},el('i',{'aria-hidden':'true'}),current);
  if(cards)return el('a',{class:'network-person-card network-contact',href},el('span',{class:'network-card-top'},el('strong',{},c.name),state),
    el('small',{title:company},company),origin?el('span',{class:'ux-person-origin'},...origin):null);
  return el('a',{class:'ux-person-row network-contact',href},
    el('span',{class:'ux-person-identity'},avatar(c.name),el('span',{},el('strong',{},c.name),el('small',{},[c.title,company].filter(Boolean).join(' · ')))),
    el('span',{class:'ux-person-origin'},...(origin || [el('span',{'aria-label':'No recorded task'},'—')])),state,
    el('span',{class:'ux-person-open','aria-hidden':'true'},glyph(ARROW)));
}

function sorted(contacts,sort){
  const at=c=>Date.parse(c.progress?.lastInteraction??'')||0, names=(a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id);
  return [...contacts].sort((a,b)=>sort==='name'?names(a,b):sort==='company'?(a.company||'').localeCompare(b.company||'')||names(a,b)
    :sort==='oldest'?(at(a)||Infinity)-(at(b)||Infinity)||names(a,b):at(b)-at(a)||names(a,b));
}

function options(select,items,value){
  select.replaceChildren(...items.map(([key,label])=>el('option',{value:key},label)));
  select.value=value;
}

const LIST='M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',GRID='M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',ARROW='M5 12h14M13 6l6 6-6 6';
function glyph(d){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:16,height:16,fill:'none',stroke:'currentColor','stroke-width':1.7,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
  path.setAttribute('d',d);
  svg.append(path);
  return svg;
}

async function exportContacts(ctx){
  const token=session();
  const response=await fetch('/api/tracker/export.xlsx',{signal:ctx.signal,credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:token?{Authorization:'Bearer '+token}:{}});
  if(!response.ok)throw Error(response.status===402?'Excel export is included with paid plans.':'Could not export contacts. Try again.');
  const file=await response.blob();
  if(session()!==token)throw Error('Your account has changed.');
  const url=URL.createObjectURL(file),download=el('a',{href:url,download:'Orbit Contacts.xlsx'});
  document.body.append(download);download.click();download.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

// Keep the last search for a trip into a contact and back, without writing
// names or email addresses into the URL or persistent browser storage.
const searches=new WeakMap();
export async function network(ctx) {
  const premium=ctx.account?.features?.networkPremium!==false;
  const state={...EMPTY,...(ctx.account && searches.get(ctx.account))};
  const remember=()=>{if(ctx.account)searches.set(ctx.account,{...state});};
  const rows=new Map();
  let summary=null,cursor='',pending,typing;

  const listing=el('div',{class:'ux-people-list'}),next=el('div',{class:'network-next'}),empty=el('div',{}),feedback=el('div',{role:'status',class:'network-feedback'});
  const columns=el('div',{class:'ux-people-columns','aria-hidden':'true',hidden:true},el('span',{},'Person'),el('span',{},'Latest task'),el('span',{},'Status'));
  const query=input(state.term,{type:'search',class:'network-search-input',maxlength:160,placeholder:'Search people or companies','aria-label':'Search your network'});
  const task=el('select',{'aria-label':'Filter by task'}),company=el('select',{'aria-label':'Filter by company'});
  const sort=el('select',{'aria-label':'Sort contacts'}),more=el('select',{'aria-label':'More contact views'});
  const pills=el('div',{class:'network-filters',role:'group','aria-label':'Filter people'});
  const found=el('button',{type:'button',class:'network-browse-found',hidden:true,onclick:()=>choose('all')});
  const active=el('div',{class:'ux-active-filters',hidden:true});
  const layouts=[false,true].map(cards=>el('button',{type:'button','aria-label':cards?'Card view':'List view',onclick:()=>{state.layout=cards?'cards':'list';remember();render();}},glyph(cards?GRID:LIST)));
  const archived=el('button',{type:'button',class:'followup-quiet',onclick:()=>{state.archived=!state.archived;void fetchPage();}});
  const advanced=el('div',{class:'network-filter-controls'},el('label',{},'Company',company),el('label',{},'Sort',sort),el('label',{},'More views',more),archived);
  const controls=el('div',{class:'network-contact-controls'},pills,task,query,
    el('div',{class:'ux-view-toggle',role:'group','aria-label':'Contact layout'},...layouts),found);
  const toolbar=el('div',{class:'network-people-toolbar'},controls,active,advanced);
  const exportButton=premium?action('Export',async button=>{
    button.textContent='Preparing Excel…';
    try{await exportContacts(ctx);button.textContent='Export ✓';}
    catch(error){button.textContent='Export';if(!ctx.signal.aborted)announce(error.message,true);}
  },true):null;
  const advancedButton=el('button',{type:'button',class:'followup-quiet',onclick:()=>{
    state.advanced=!state.advanced;
    if(!state.advanced && state.archived){state.archived=false;void fetchPage();}
    remember();render();
  }});
  const insights=el('div',{},contactInsights(ctx)),workspace=el('div',{},followupEntry(ctx));

  const filtered=()=>Boolean(state.term || state.taskId || state.company || state.filter!=='engaged');
  function choose(filter){state.filter=filter;void fetchPage();}
  function clear(){
    clearTimeout(typing);query.value='';
    Object.assign(state,{term:'',taskId:'',company:'',filter:'engaged'});
    query.focus();void fetchPage();
  }

  function render(){
    const counts=summary?.viewCounts || {},total=counts.all??summary?.contacts??0,cards=state.layout==='cards';
    const focused=pills.contains(document.activeElement)?document.activeElement.dataset.view:null;
    pills.replaceChildren(...VIEWS.filter(([id])=>!['following_up','unconfirmed'].includes(id) || counts[id]>0 || state.filter===id).map(([id,label])=>
      el('button',{type:'button','data-view':id,'aria-pressed':String(state.filter===id),onclick:()=>choose(id)},label+' ',el('span',{},counts[id]===undefined?'—':counts[id].toLocaleString()))));
    if(focused)pills.querySelector('[data-view="'+focused+'"]')?.focus();
    found.hidden=state.filter==='all' || !total;
    found.replaceChildren('All found ',el('span',{},total.toLocaleString()+' ↗'));
    layouts[0].setAttribute('aria-pressed',String(!cards));layouts[1].setAttribute('aria-pressed',String(cards));
    active.hidden=!filtered();
    active.replaceChildren(el('span',{},'Filtered view'+(state.term?' · “'+state.term+'”':'')+(state.taskId?' · '+(task.selectedOptions[0]?.textContent || 'Task'):'')),
      el('button',{type:'button',onclick:clear},'Clear filters ×'));
    options(more,[['','Choose a view'],...MORE_VIEWS.map(([id,label])=>[id,label+(counts[id]===undefined?'':' ('+counts[id].toLocaleString()+')')])],
      MORE_VIEWS.some(([id])=>id===state.filter)?state.filter:'');
    const companies=[...new Set([...(state.company?[state.company]:[]),...[...rows.values()].map(c=>(c.company||'').trim()).filter(Boolean)])].sort((a,b)=>a.localeCompare(b));
    options(company,[['','All companies'],...companies.map(value=>[value,value])],state.company);
    advanced.hidden=!state.advanced;
    advancedButton.textContent=state.advanced?'Hide advanced':'Advanced';advancedButton.setAttribute('aria-expanded',String(state.advanced));
    archived.textContent=state.archived?'← Back to active people':'Archived contacts';
    controls.hidden=state.archived;if(state.archived)active.hidden=true;
    listing.className=cards?'network-people-grid':'ux-people-list';
    listing.replaceChildren(...sorted(rows.values(),state.sort).map(c=>contactRow(c,cards)));
    listing.hidden=!rows.size;columns.hidden=!rows.size || cards;
  }

  function fresh(){return summary?.contacts===0 && !filtered() && !state.archived && !rows.size;}
  function renderEmpty(){
    empty.replaceChildren();
    // Before the first contact, one clear next step replaces a page of zeroes.
    const first=fresh();
    for(const node of [toolbar,insights,workspace,advancedButton,...(exportButton?[exportButton]:[])])node.hidden=first;
    if(rows.size)return;
    const orb=()=>el('orbit-native-orb',{size:first?56:42,'aria-hidden':'true'});
    if(first)return empty.append(el('section',{class:'network-empty'},orb(),el('h2',{},'Save your first contact'),
      muted('Start a networking task, then choose Save to Contacts on a person you want to follow up with.'),
      el('div',{class:'actions'},link('Start a networking task','#outreach','primary'),link('Review existing tasks','#history','secondary'))));
    const people=summary?.viewCounts?.all??summary?.contacts??0,plain=!state.term && !state.taskId && !state.company;
    empty.append(el('section',{class:'network-empty'},orb(),
      el('h2',{},state.archived?'No archived contacts.':state.filter==='engaged' && plain?'No conversations yet.':'No people match this view.'),
      // A saved person who has not been written to is outside Conversations.
      state.archived?null:el('div',{class:'actions'},people && state.filter!=='all'?action('See all '+people.toLocaleString()+' people found',()=>choose('all'),true):null,
        filtered()?action('Clear filters',clear,true):null)));
  }

  const scope=()=>({...(state.term?{q:state.term}:{}),...(state.taskId?{taskId:state.taskId}:{}),...(state.company?{company:state.company}:{})});
  async function fetchPage(from=''){
    pending?.abort();
    const request=pending=new AbortController(),signal=AbortSignal.any([ctx.signal,request.signal]);
    listing.setAttribute('aria-busy','true');next.hidden=true;feedback.textContent=from?'Loading more contacts…':'Updating contacts…';
    remember();
    if(!from){rows.clear();empty.replaceChildren();render();}
    const params=new URLSearchParams({limit:'30',...(state.archived?{archived:'true'}:{...scope(),...(state.filter==='all'?{}:{view:state.filter})}),...(from?{cursor:from}:{})});
    try{
      const [reply,totals]=await Promise.all([api('/api/tracker/contacts?'+params,{signal}),
        from || state.archived?summary:api('/api/tracker/summary?'+new URLSearchParams(scope()),{signal})]);
      if(signal.aborted)return;
      if(!Array.isArray(reply.contacts))throw Error('Could not read the contact list.');
      summary=totals;cursor=reply.nextCursor && reply.nextCursor!==from?reply.nextCursor:'';
      for(const c of reply.contacts)rows.set(c.id,c);
      if(Array.isArray(reply.taskOrigins))options(task,[['','All tasks'],...reply.taskOrigins.map(origin=>[origin.id,origin.name+' · '+(date(origin.createdAt)||'Date not recorded')]),
        ['unassigned','Task not recorded']],state.taskId);
    }catch(error){
      if(signal.aborted)return;
      feedback.replaceChildren(muted(error.message),error.status===402?link('View membership','#billing','secondary'):action('Retry search',()=>fetchPage(from),true));
      return;
    }finally{
      if(!signal.aborted)listing.removeAttribute('aria-busy');
    }
    feedback.textContent='';
    const known=new Set([...listing.querySelectorAll('a')].map(node=>node.hash));
    render();renderEmpty();
    next.hidden=!cursor;
    const count=state.archived?undefined:summary?.viewCounts?.[state.filter];
    next.replaceChildren(...(cursor?[muted('Showing '+rows.size+(count===undefined?'':' of '+count.toLocaleString())),action('Load more',()=>fetchPage(cursor),true)]:[]));
    if(from && document.activeElement===document.body)[...listing.querySelectorAll('a')].find(node=>!known.has(node.hash))?.focus();
  }

  options(task,[['','All tasks'],...(state.taskId?[[state.taskId,'Selected task']]:[])],state.taskId);
  options(sort,SORTS,state.sort);
  task.addEventListener('change',()=>{state.taskId=task.value;void fetchPage();});
  company.addEventListener('change',()=>{state.company=company.value;void fetchPage();});
  more.addEventListener('change',()=>{if(more.value)choose(more.value);});
  sort.addEventListener('change',()=>{state.sort=sort.value;remember();render();});
  const search=()=>{
    clearTimeout(typing);
    const term=query.value.trim();
    if(ctx.signal.aborted || term===state.term)return;
    state.term=term;void fetchPage();
  };
  query.addEventListener('input',()=>{clearTimeout(typing);typing=setTimeout(search,250);});
  query.addEventListener('keydown',event=>{if(event.key==='Enter' && !event.isComposing)search();});
  void fetchPage();
  return el('div',{class:'network-page contacts-list'},link('‹ Home','#home','settings-back'),
    el('header',{class:'network-page-top'},el('div',{class:'page-title'},el('h1',{},'Contacts'),el('p',{},'Your people, conversations and the progress Orbit makes for you.')),
      el('div',{class:'network-top-actions'},exportButton,advancedButton)),
    insights,workspace,el('section',{'aria-label':'Contacts'},toolbar,feedback,empty,columns,listing,next));
}

export async function contactView(ctx,id) {
  const endpoint='/api/tracker/contacts/'+encodeURIComponent(id), content=el('div',{class:'network-page network-contact-page'});
  const edits={tasks:'',notes:'',due:''}, pending=new Map();
  let revision=0,planner,excluded;
  const busy=new Set();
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
    if(contact?.id!==id || ![events,notes,tasks].every(Array.isArray))throw Error('Orbit could not verify this contact. Try again.');
    const meta=[contact.title,contact.company,contact.email].filter(Boolean).join(' · ');
    const details=el('header',{class:'page-title'},link('← Contacts','#network','settings-back'),
      el('div',{class:'contact-heading'},avatar(contact.name),el('div',{},el('h1',{},contact.name),meta?muted(meta):null)));
    const source=personLink(contact.linkedin_url);
    const state=status({...contact,progress:progress || contact.progress});
    details.append(el('div',{class:'contact-meta'},el('span',{'data-value':state},state),
      source?el('a',{href:source,target:'_blank',rel:'noopener noreferrer'},'View LinkedIn profile'):null,
      readOnly?el('span',{},'Read only'):null));
    if(state==='Check Gmail')details.append(muted('Sending isn’t confirmed. Check the Sent folder in Gmail before contacting this person again.'));
    const steps=card(el('h2',{},'Next steps'));
    const open=tasks.filter(task=>task.status==='open');
    if(!open.length)steps.append(muted('No open next steps.'));
    for(const task of open)steps.append(el('div',{class:'row'},el('div',{},el('strong',{},task.title),el('small',{},date(task.due_at))),
      readOnly?null:action('Mark done',async button=>{
        if(busy.has(task.id))return;
        busy.add(task.id);
        try{
          await api('/api/tracker/tasks/'+task.id,{method:'PATCH',body:{version:task.version,status:'done'},signal:ctx.signal});
          button.disabled=true;button.textContent='Done';await refreshSaved();
        }catch(error){
          if(!ctx.signal.aborted){
            recovered.replaceChildren(muted(error.message),action('Refresh contact',refresh,true));
            content.prepend(recovered);
          }
        }finally{busy.delete(task.id);}
      },true)));
    const noteBox=card(el('h2',{},'Notes'));
    for(const note of notes)noteBox.append(el('p',{class:'contact-note'},note.body),el('small',{},[friendly(note.visibility),date(note.created_at)].filter(Boolean).join(' · ')));
    if(!readOnly){
      const makeForm=(section,control,label,submit,kind)=>{
        const due=kind==='tasks'?input(edits.due,{type:'date'}):null;
        due?.addEventListener('input',()=>{edits.due=due.value;});
        const form=el('form',{class:'contact-entry'},field(label,control));
        if(due)form.append(field('Due date (optional)',due));
        const feedback=el('p',{class:'contact-save',role:'status'});
        control.required=true;
        control.value=edits[kind];
        control.addEventListener('input',()=>{edits[kind]=control.value;});
        const button=action(submit,async()=>{
          if(busy.has(kind) || !form.reportValidity())return;
          const value=control.value.trim();if(!value){feedback.textContent='Enter text before saving.';control.focus();return;}
          // Represent a date-only reminder at local noon to avoid a UTC
          // midnight conversion showing the previous day in the Americas.
          const dueAt=due?.value?new Date(due.value+'T12:00:00').toISOString():null;
          if(pending.get(kind)?.value!==value || pending.get(kind)?.dueAt!==dueAt)pending.set(kind,{value,dueAt,id:crypto.randomUUID()});
          const requestId=pending.get(kind).id;
          const body=kind==='tasks'?{requestId,title:value,kind:'custom',dueAt}:{requestId,body:value,visibility:'private'};
          busy.add(kind);control.readOnly=true;if(due)due.readOnly=true;
          feedback.textContent='Saving…';
          try{
            await api(endpoint+'/'+kind,{method:'POST',body,signal:ctx.signal});
            if(ctx.signal.aborted)return;
            if(edits[kind].trim()===value)control.value=edits[kind]='';
            if(due)due.value=edits.due='';
            feedback.textContent='Saved.';
            pending.delete(kind);await refreshSaved();
          }catch(error){
            if(!ctx.signal.aborted)feedback.textContent=error.message+' Your entry is still here.';
          }
          finally{busy.delete(kind);control.readOnly=false;if(due)due.readOnly=false;}
        },true);
        form.addEventListener('submit',event=>{event.preventDefault();button.click();});
        form.append(button,feedback);section.append(form);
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
    const suppressed=Boolean(progress?.suppressed || contact.progress?.suppressed);
    if(suppressed)details.append(muted('This contact is excluded from outreach.'));
    const active=document.activeElement;
    const editing=content.contains(active)?active.closest('.contact-entry'):null;
    const returnTo=editing?.querySelector('textarea')?noteBox:editing?steps:null;
    const work=el('div',{class:'contact-work'},steps);
    if(!readOnly){
      // Saving a note or completing a reminder must not erase an in-progress
      // review. Recheck suppression and read-only access on every refresh.
      if(!planner || excluded!==suppressed)planner=followupPlanner(ctx,contact,{suppressed});
      excluded=suppressed;
      work.append(planner);
      if(contact.email_tracking){
        const conversation=el('div',{});
        timeline.append(action('Read tracked conversation',async()=>{
          let messages;
          try{({messages}=await api(endpoint+'/conversation',{signal:ctx.signal}));}
          catch(error){
            if(!ctx.signal.aborted)conversation.replaceChildren(el('p',{role:'alert'},error.message+' ',link('Open Gmail settings','#settings/gmail')));
            return;
          }
          conversation.replaceChildren(...messages.map(message=>el('p',{class:'contact-note'},el('strong',{},friendly(message.direction)+' · '+date(message.at)),el('span',{class:'event-detail'},message.body))));
          if(!messages.length)conversation.append(muted('No messages in this conversation.'));
        },true),conversation);
      }
    }else planner=null;
    content.replaceChildren(details,el('div',{class:'contact-layout'},work,el('div',{class:'contact-record'},noteBox,timeline)));
    if(content.isConnected)document.title=(contact.name || 'Contact')+' · Orbit';
    if(active?.isConnected && planner?.contains(active))active.focus({preventScroll:true});
    else returnTo?.querySelector('input,textarea')?.focus({preventScroll:true});
  };
  async function open(){
    content.replaceChildren(link('← Contacts','#network','settings-back'),el('p',{role:'status'},'Opening contact…'));
    try{await refresh();}
    catch(error){
      if(ctx.signal.aborted)return;
      content.replaceChildren(link('← Contacts','#network','settings-back'),h('Contact unavailable',error.message),action('Retry contact',open,true));
    }
  }
  void open();return content;
}
