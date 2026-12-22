// Contacts > "Follow up": who is ready, and what is already sent or scheduled.
// Preparing, editing and approving stay on each contact page, one person at a time.
import { api } from './api.js';
import { action, el, link, muted } from './ui.js';

const when=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'';
const friendly=value=>String(value||'').replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());
const STAGES=[['reply','Replies to read'],['due','Ready for a follow-up'],['draft','Drafts to review'],['scheduled','Scheduled'],['held','Not ready yet']];

/** Read every server page: a first-page subtotal is never shown as the total. */
async function readQueue(signal){
  const people=new Map(),seen=new Set();
  let cursor='';
  do{
    const page=await api('/api/tracker/catch-up?'+new URLSearchParams({days:'7',...(cursor?{cursor}:{})}),{signal});
    if(!Array.isArray(page.items))throw Error('Could not read your follow-ups.');
    for(const person of page.items)people.set(person.contactId,person);
    cursor=page.nextCursor || '';
    if(cursor && seen.has(cursor))throw Error('Could not read every follow-up. Try again.');
    seen.add(cursor);
  }while(cursor);
  return [...people.values()];
}

function personRow(person,detail){
  return el('a',{class:'followup-person',href:'#contact/'+encodeURIComponent(person.contactId)},
    el('span',{},el('strong',{},person.name),el('small',{},[person.title,person.company].filter(Boolean).join(' · '))),
    el('small',{},detail),el('span',{'aria-hidden':'true'},'›'));
}

export function followupEntry(ctx){
  const automaticOnly=ctx.account?.features?.networkPremium===false;
  const copy=el('p',{},automaticOnly?'Open a contact to manage their follow-ups.':'No reply yet? Check who’s ready for a follow-up.');
  const actions=el('div',{class:'followup-entry-actions'});
  const root=el('section',{class:'network-workspace','aria-label':'Follow-up workspace'},
    el('div',{class:'followup-entry'},el('div',{},el('h2',{},'Follow up'),copy),actions));
  if(automaticOnly)return root;

  function openPanel(title,read){
    const body=el('div',{class:'followup-panel-body'});
    const dialog=el('dialog',{class:'followup-panel','aria-label':title},
      el('header',{},el('h2',{},title),el('button',{type:'button',class:'followup-close','aria-label':'Close'},'×')),body);
    const closed=new AbortController(), signal=AbortSignal.any([ctx.signal,closed.signal]);
    const close=()=>dialog.close();
    dialog.querySelector('.followup-close').addEventListener('click',close);
    dialog.addEventListener('click',event=>{if(event.target===dialog || event.target.closest('a'))close();});
    dialog.addEventListener('close',()=>{closed.abort();dialog.remove();});
    ctx.signal.addEventListener('abort',()=>{if(dialog.open)close();},{once:true,signal:closed.signal});
    async function load(){
      body.replaceChildren(el('p',{role:'status',class:'muted'},'Checking your conversations…'));
      try{
        const content=await read(signal);
        if(!signal.aborted)body.replaceChildren(...content);
      }catch(error){
        if(signal.aborted)return;
        body.replaceChildren(el('div',{role:'alert'},muted(error.status===503?'Follow-ups need a Gmail connection.':error.message)),
          el('div',{class:'actions'},error.status===503?link('Open Gmail settings','#settings/gmail','secondary'):action('Try again',load,true)));
      }
    }
    root.append(dialog);dialog.showModal();void load();
  }

  const openQueue=()=>openPanel('Follow-ups',async signal=>{
    const items=await readQueue(signal);
    if(!items.length)return [muted('No conversations need a follow-up right now. People appear here after Orbit confirms you emailed them.')];
    return [muted('Choose a person to prepare or review their email. Nothing sends without your approval.'),
      ...STAGES.flatMap(([stage,label])=>{
        const people=items.filter(item=>item.stage===stage);
        return people.length?[el('section',{},el('h3',{},label+' · '+people.length),
          ...people.map(person=>personRow(person,person.reason || when(person.scheduledAt || person.dueAt))))]:[];
      })];
  });
  const openActivity=()=>openPanel('Sent & scheduled',async signal=>{
    const {items}=await api('/api/tracker/catch-up/activity',{signal});
    if(!Array.isArray(items))throw Error('Could not read follow-up history.');
    return items.length?items.map(item=>personRow(item,[friendly(item.state),when(item.sendAt)].filter(Boolean).join(' · ')))
      :[muted('No follow-ups sent or scheduled yet.')];
  });
  actions.append(el('button',{type:'button',class:'primary',onclick:openQueue},'Open follow-ups →'),
    el('button',{type:'button',class:'followup-quiet',onclick:openActivity},'Sent & scheduled'));
  void readQueue(ctx.signal).then(items=>{
    if(ctx.signal.aborted)return;
    const ready=items.filter(item=>['due','draft'].includes(item.stage)).length, replies=items.filter(item=>item.stage==='reply').length;
    if(ready)copy.textContent=ready+(ready===1?' conversation':' conversations')+' ready. Choose people, then review their emails.';
    if(replies)actions.append(el('button',{type:'button',class:'followup-quiet',onclick:openQueue},replies+(replies===1?' reply':' replies')+' to read'));
  }).catch(()=>{/* The default copy stays true; opening the panel explains any problem. */});
  return root;
}
