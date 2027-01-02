import { api } from './api.js';
import { followupPlanner } from './followups.js';
import { viewWith } from './home.js';
import { gmailWatch } from './mail-check.js';
import { avatar, date, status, taskOrigins } from './network.js';
import { canSend, sendAnswer } from './send-answer.js';
import { action, area, el, field, h, input, link, muted, personLink } from './ui.js';
import { callOn, openNote } from './write-note.js';

const friendly=value=>String(value || '').replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());
const first=name=>(name || '').trim().split(/\s+/)[0] || 'them';
const short=value=>new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T12:00:00':value).toLocaleDateString('en-US',{month:'short',day:'numeric'});
const clock=value=>new Date(value).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const initials=name=>(name || '').trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase() || '·';
const svg=(tag,attrs)=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);return node;};

// The person stays in the middle. The outer ring is the way from the draft to a
// referral; Orbit circles close to them for as long as it can see the conversation.
const RADIUS=39,ANGLES=[-90,-18,54,126,198];
function ring(name){
  const length=2*Math.PI*RADIUS,done=svg('circle',{class:'around-done',cx:50,cy:50,r:RADIUS,'stroke-dasharray':'0 '+length,transform:'rotate(-90 50 50)'});
  const track=svg('svg',{viewBox:'0 0 100 100','aria-hidden':'true'});track.append(svg('circle',{class:'around-way',cx:50,cy:50,r:RADIUS}),done,svg('circle',{class:'around-near',cx:50,cy:50,r:22.5}));
  const list=el('ol',{class:'around-stages'}),node=el('figure',{class:'around','aria-label':'How far you and '+name+' are'},track,
    el('span',{class:'around-person','aria-hidden':'true'},initials(name)),el('i',{class:'around-turn','aria-hidden':'true'},el('b',{})),list);
  return {node,show(stages,watching){
    const at=stages.findIndex(stage=>stage.state==='now');
    node.toggleAttribute('data-watching',watching);node.toggleAttribute('data-far',at>0);
    done.setAttribute('stroke-dasharray',Math.max(0,at)/5*length+' '+length);
    const next=stages.map(({key,label,detail,state},index)=>{
      const turn=ANGLES[index]*Math.PI/180;
      return el('li',{'data-state':state,'data-stage':key,style:'left:'+(50+Math.cos(turn)*RADIUS).toFixed(2)+'%;top:'+(50+Math.sin(turn)*RADIUS).toFixed(2)+'%','aria-current':state==='now'?'step':null},
        el('span',{},el('strong',{},label),detail?el('small',{},detail):null));
    });
    if(next.map(node=>node.outerHTML).join()!==list.innerHTML)list.replaceChildren(...next);
  }};
}

const FROM={student:'You told Orbit',gmail:'Seen in Gmail',import:'Imported, not verified'};
/** What happened between the two, in plain words, the latest first. */
function history(contact,events,tasks){
  const name=first(contact.name),real=events.some(event=>event.source==='gmail' && event.kind==='sent'),answered=events.some(event=>event.source==='gmail' && event.kind==='reply_received');
  const said={discovered:'Orbit found '+name,drafted:'Orbit wrote the draft',sent:'You sent the email',followup_sent:'You followed up',reply_sent:'You answered',reply_received:name+' wrote back',reply_confirmed:name+' wrote back',auto_reply:'Automatic reply from '+name,
    send_unconfirmed:'Sending is not confirmed',bounce:'The email did not arrive',opt_out:'No more emails to '+name,imported:'Added from your tracker',call_completed:'You spoke to '+name,call_cancelled:'The call was called off',
    referral_requested:'You asked for a referral',referral_promised:name+' promised a referral',referral_submitted:name+' referred you'};
  return [...events.filter(event=>!(event.source==='student' && (event.kind==='sent' && real || event.kind==='reply_confirmed' && answered))).map(event=>{
    const call=event.kind==='call_scheduled',[seen,meaning]=String(event.detail || '').split(' · ');
    return {title:call?'Call'+(event.occurred_at?' on '+short(event.occurred_at):' planned')+(event.source==='gmail' && meaning?', '+meaning:''):said[event.kind] || friendly(event.kind),
      when:call?event.recorded_at:event.occurred_at || event.recorded_at,from:FROM[event.source],detail:event.source==='gmail'?call?'':meaning || (/^(?:Seen in|Agreed by)/.test(seen)?'':seen):/^(?:You told Orbit|Found on LinkedIn)$/.test(event.detail)?'':event.detail};
  }),...tasks.filter(task=>task.status==='done').map(task=>({title:task.title,when:task.updated_at || task.created_at,from:'Reminder',detail:'Done'}))].sort((a,b)=>String(b.when || '').localeCompare(String(a.when || '')));
}

const CALLS=[['none','No call'],['scheduled','Planned'],['completed','Took place']],REFERRALS=[['none','None'],['requested','Asked'],['promised','Promised'],['submitted','Received']];

/** One person: Orbit stays beside the conversation, says how it stands and has the next step ready. */
export async function contactView(ctx,id){
  const endpoint='/api/tracker/contacts/'+encodeURIComponent(id),content=el('div',{class:'network-page network-contact-page'});
  const recovered=el('div',{role:'status',class:'network-feedback'});
  let parts=null,watch,revision=0,timer;
  async function load(){
    const requested=++revision,[now,data]=await Promise.all([gmailWatch(ctx),api(endpoint,{signal:ctx.signal})]);
    const {contact,events,notes,tasks,readOnly}=data;
    if(ctx.signal.aborted || requested!==revision)return;
    if(contact?.id!==id || ![events,notes,tasks].every(Array.isArray))throw Error('Orbit could not verify this contact. Try again.');
    watch=now;
    const mail=now?.on && !now.problem && !now.needsPermission?{gmail:'on',...(now.checkedAt?{checked:new Date(now.checkedAt).toISOString()}:{})}:{gmail:'off'};
    // The page also works where this part is not offered: for shared, archived and older records.
    const standing=ctx.config.nextStepEnabled===true && !readOnly && !contact.archived_at?await api('/api/workspace/next/contact/'+id+'?'+new URLSearchParams(viewWith(mail)),{signal:ctx.signal}).catch(error=>{if(ctx.signal.aborted)throw error;return null;}):null;
    if(ctx.signal.aborted || requested!==revision)return;
    // Where Orbit for Chrome can answer in Gmail, the prepared text is shown at once.
    const write=standing?.suggestion?.action;
    if(write?.type==='write' && await canSend(ctx)){
      const note=await api('/api/workspace/next/message?'+new URLSearchParams({contactId:id,mode:write.mode}),{signal:ctx.signal}).catch(()=>null);
      if(note?.url)standing.note=note;
    }
    if(ctx.signal.aborted || requested!==revision)return;
    parts??=build(data);
    recovered.remove();parts.show(data,standing,mail.gmail==='on');
    if(content.isConnected)document.title=(contact.name || 'Contact')+' · Orbit';
  }
  async function refreshSaved(){
    try{await load();}
    catch(error){
      if(ctx.signal.aborted)return;
      recovered.replaceChildren(muted('Saved. The contact view could not refresh. '+error.message),action('Refresh contact',refreshSaved,true));content.prepend(recovered);
    }
  }
  const answer=async(suggestion,value)=>{await api('/api/workspace/next/answer',{method:'POST',body:{id:suggestion.id,answer:value},signal:ctx.signal});await refreshSaved();};

  function build({contact,readOnly}){
    const name=first(contact.name),around=ring(contact.name),headline=el('h2',{class:'around-line','aria-live':'polite'}),detail=el('p',{class:'around-detail'}),acts=el('div',{class:'around-acts'}),next=el('p',{class:'around-next'}),sees=el('p',{class:'around-sees'});
    const meta=el('p',{class:'around-who'}),timeline=el('ol',{class:'around-history'}),origins=el('div',{}),warning=el('div',{}),tail=el('div',{});
    const more=el('details',{class:'around-more'},el('summary',{},readOnly?'Notes':'Notes and corrections'));
    const noteList=el('div',{}),reminders=el('div',{}),edits=el('div',{class:'around-edits'});
    more.append(noteList);
    if(!readOnly)more.append(entry('notes',area('',{rows:2,maxlength:6000}),'Private note','Save note'),edits,reminders,entry('tasks',input('',{maxlength:240,placeholder:'e.g. Prepare questions for the call'}),'Remind me to','Add reminder'),tail);
    let planner,excluded,before='',box=null;
    content.replaceChildren(link('← Tracker','#network','settings-back'),
      el('div',{class:'companion'},around.node,el('div',{class:'companion-voice'},el('header',{class:'page-title'},el('h1',{},contact.name),meta),warning,headline,detail,acts,next,sees)),
      el('div',{class:'companion-below'},el('section',{},el('h2',{},'So far'),timeline,origins),more));

    const quiet=suggestion=>el('button',{type:'button',class:'around-quiet',onclick:async event=>{event.target.disabled=true;try{await answer(suggestion,'later');}finally{event.target.disabled=false;}}},'Not now');
    // The text itself stands here, with Send under it. What was typed into it stays as long as it is about the same message.
    function offerText(standing){
      const {suggestion,sending,note}=standing,key=JSON.stringify(sending?['open',sending.id]:[suggestion.id,note.text,note.last]);
      if(box?.key===key){acts.replaceChildren(box.node);return;}
      const {node,active}=sendAnswer(ctx,{contactId:id,name:contact.name,...(sending?{open:sending}:{note,extra:quiet(suggestion)}),changed:refreshSaved,
        sent:async()=>{box=null;before='';if(suggestion && !sending)await answer(suggestion,'done');else await refreshSaved();}});
      box={key,node,active};acts.replaceChildren(node);
    }
    function offer(standing,watching){
      const {suggestion,confirm}=standing || {};
      if(box?.active())return;
      if(standing?.sending || standing?.note){offerText(standing);return;}
      box=null;
      if(!suggestion && !confirm){acts.replaceChildren();return;}
      if(!suggestion){
        // They named a day and the person answered. What the answer said, only they know.
        acts.replaceChildren(action('Yes, we talk on '+short(confirm.day),async()=>{await callOn(ctx,id,confirm.day);await refreshSaved();}));return;
      }
      const {type}=suggestion.action,{fact}=suggestion;
      acts.replaceChildren(...[action(suggestion.yes,async()=>{
        if(type==='write')await openNote(ctx,content,suggestion,async(value,day)=>{if(day)await callOn(ctx,id,day);await answer(suggestion,value);},{watched:watching});
        else window.open(suggestion.action.url,'_blank','noopener');
      }),fact && !(watching && fact.value==='sent')?action(fact.label,()=>answer(suggestion,fact.value),true):null,
      type==='write'?quiet(suggestion):null].filter(Boolean));
    }
    function look(watching){
      const on=async()=>{const now=await gmailWatch(ctx,'on');if(now?.needsPermission)sees.replaceChildren('One more step: click the Orbit icon in Chrome and turn on “Update from Gmail” there.');else await refreshSaved();};
      sees.replaceChildren(...(watching?['Orbit follows this conversation in your Gmail.'+(watch.checkedAt?' Last look '+clock(watch.checkedAt)+'.':'')]
        :watch?.problem==='GMAIL_ACCOUNT_MISMATCH'?['Orbit lost sight of this conversation: Chrome is signed in to another Gmail account.']
        :watch?.problem==='GMAIL_SIGN_IN_REQUIRED'?['Orbit lost sight of this conversation: Gmail is signed out in Chrome.']
        :watch && !watch.on?['Orbit cannot see this conversation. ',action('Let Orbit follow it',on,true)]
        :watch?['Orbit could not look into Gmail just now. It tries again by itself.']:['Orbit follows this conversation in Chrome, with Orbit for Chrome installed.']));
      sees.toggleAttribute('data-on',watching);
    }
    function correct(progress,dates,replied){
      if(readOnly)return;
      const pick=(label,fieldName,options,value,on)=>{
        const select=el('select',{'aria-label':label},...options.map(([key,text])=>el('option',{value:key},text))),day=input(on?.slice(0,10) ?? '',{type:'date','aria-label':label+' date'}),problem=el('small',{role:'status'});
        select.value=value;day.hidden=value==='none';
        const save=async()=>{problem.textContent='';day.hidden=select.value==='none';try{await api(endpoint+'/progress',{method:'PUT',body:{field:fieldName,value:select.value,on:select.value==='none'?null:day.value || null},signal:ctx.signal});await refreshSaved();}catch(error){if(!ctx.signal.aborted){problem.textContent=error.message;select.value=value;}}};
        select.addEventListener('change',save);day.addEventListener('change',()=>{if(day.value)void save();});
        return el('div',{class:'around-edit'},el('span',{},label),select,day,problem);
      };
      const call=progress.call==='completed'?'completed':progress.call==='scheduled'?'scheduled':'none';
      if(edits.contains(document.activeElement))return;
      edits.replaceChildren(...[pick('Call','call',CALLS,call,dates.call),pick('Referral','referral',REFERRALS,progress.referral || 'none',dates.referral),
        replied?null:pick(name+' replied','reply',[['none','Not yet'],['replied','Yes']],progress.reply?'replied':'none',dates.replied)].filter(Boolean));
    }
    return {show({contact,events,notes,tasks,progress={}},standing,watching){
      // Nothing moves under the hand while nothing changed.
      const mark=JSON.stringify([contact,events,notes,tasks,progress,standing,watching,watch?.checkedAt,watch?.problem,Boolean(watch)]);
      if(mark===before)return;
      before=mark;
      const source=personLink(contact.linkedin_url),state=status({...contact,progress}),suppressed=Boolean(progress.suppressed);
      meta.replaceChildren(...[[contact.title,contact.company].filter(Boolean).join(', '),contact.email,source?el('a',{href:source,target:'_blank',rel:'noopener noreferrer'},'LinkedIn'):null,readOnly?'Read only':null].filter(Boolean).map(part=>el('span',{},part)));
      warning.replaceChildren(...(state==='Check Gmail'?[muted('Sending isn’t confirmed. Check the Sent folder in Gmail before contacting this person again.')]:suppressed?[muted('This contact is excluded from outreach.')]:[]));
      const at=progress.referral && progress.referral!=='none'?4:progress.call && progress.call!=='none'?3:progress.reply?2:progress.sent?1:progress.drafted?0:-1;
      around.show(standing?.stages ?? ['Draft','Sent','Reply','Call','Referral'].map((label,index)=>({key:label.toLowerCase(),label,detail:'',state:index<at?'done':index===at?'now':'next'})),watching);
      headline.textContent=standing?.headline ?? state;detail.textContent=standing?.detail ?? '';detail.hidden=!detail.textContent;next.textContent=standing?.next ?? '';next.hidden=!next.textContent;
      const held=acts.contains(document.activeElement);
      offer(standing,watching);if(held)acts.querySelector('button')?.focus({preventScroll:true});
      sees.hidden=!standing;if(standing)look(watching);
      const lines=history(contact,events,tasks);
      timeline.replaceChildren(...lines.map(item=>el('li',{class:'network-event'},el('strong',{},item.title),item.detail?el('span',{},item.detail):null,el('small',{},[date(item.when),item.from].filter(Boolean).join(', ')))));
      if(!lines.length)timeline.append(el('li',{class:'muted'},'Nothing yet. Orbit writes down here what happens.'));
      const tasksOf=taskOrigins(contact.task_origins);
      origins.replaceChildren(...(tasksOf.length?[el('p',{class:'around-origin'},'Found by '+tasksOf.map(task=>task.name).filter(Boolean).join(', '))]:[]));
      noteList.replaceChildren(...notes.map(note=>el('p',{class:'contact-note'},el('span',{},note.body),el('small',{},[note.visibility==='shared'?'Shared':'',date(note.created_at)].filter(Boolean).join(', ')))));
      correct(progress,lastDates(events),events.some(event=>event.kind==='reply_received'));
      reminders.replaceChildren(...tasks.filter(task=>task.status==='open').map(task=>el('div',{class:'around-task'},el('span',{},task.title,task.due_at?el('small',{},date(task.due_at)):null),
        readOnly?null:action('Mark done',async button=>{await api('/api/tracker/tasks/'+task.id,{method:'PATCH',body:{version:task.version,status:'done'},signal:ctx.signal});button.textContent='Done';await refreshSaved();},true))));
      if(!readOnly && (!planner || excluded!==suppressed)){
        planner=followupPlanner(ctx,contact,{suppressed});excluded=suppressed;
        tail.replaceChildren(planner,...(contact.email_tracking?[conversation()]:[]));
      }
    }};
    function conversation(){
      const box=el('div',{});
      return el('div',{},action('Read tracked conversation',async()=>{
        let messages;
        try{({messages}=await api(endpoint+'/conversation',{signal:ctx.signal}));}
        catch(error){if(!ctx.signal.aborted)box.replaceChildren(el('p',{role:'alert'},error.message+' ',link('Open Gmail settings','#settings/gmail')));return;}
        box.replaceChildren(...messages.map(message=>el('p',{class:'contact-note'},el('strong',{},friendly(message.direction)+', '+date(message.at)),el('span',{class:'event-detail'},message.body))));
        if(!messages.length)box.append(muted('No messages in this conversation.'));
      },true),box);
    }
  }
  const lastDates=events=>{const last=(...kinds)=>events.filter(event=>kinds.includes(event.kind) && event.occurred_at).map(event=>String(event.occurred_at)).sort().at(-1);
    return {call:last('call_scheduled','call_completed'),referral:last('referral_requested','referral_promised','referral_submitted'),replied:last('reply_confirmed')};};

  // A short entry that keeps what was typed until it is saved, and is saved once.
  function entry(kind,control,label,submit){
    const due=kind==='tasks'?input('',{type:'date'}):null,feedback=el('p',{class:'contact-save',role:'status'});let pending=null,busy=false;
    control.required=true;
    const button=action(submit,async()=>{
      const value=control.value.trim();
      if(busy || !value){if(!value){feedback.textContent='Enter text before saving.';control.focus();}return;}
      // A day without a time is kept at local noon, so that it stays the same day everywhere.
      const dueAt=due?.value?new Date(due.value+'T12:00:00').toISOString():null;
      if(pending?.value!==value || pending.dueAt!==dueAt)pending={value,dueAt,id:crypto.randomUUID()};
      busy=true;control.readOnly=true;feedback.textContent='Saving…';
      try{
        await api(endpoint+'/'+kind,{method:'POST',body:kind==='tasks'?{requestId:pending.id,title:value,kind:'custom',dueAt}:{requestId:pending.id,body:value,visibility:'private'},signal:ctx.signal});
        if(ctx.signal.aborted)return;
        if(control.value.trim()===value)control.value='';
        if(due)due.value='';
        feedback.textContent='Saved.';pending=null;await refreshSaved();
      }catch(error){if(!ctx.signal.aborted)feedback.textContent=error.message+' Your entry is still here.';}
      finally{busy=false;control.readOnly=false;}
    },true);
    const form=el('form',{class:'contact-entry'},field(label,control),due?field('When (optional)',due):null,button,feedback);
    form.addEventListener('submit',event=>{event.preventDefault();button.click();});
    return form;
  }
  async function open(){
    content.replaceChildren(link('← Tracker','#network','settings-back'),el('p',{role:'status'},'Opening contact…'));
    try{await load();}
    catch(error){
      if(ctx.signal.aborted)return;
      content.replaceChildren(link('← Tracker','#network','settings-back'),h('Contact unavailable',error.message),action('Retry contact',open,true));
    }
  }
  // Coming back from Gmail is when something happened. Left open, the page keeps up by itself.
  const quietly=()=>{if(!document.hidden && parts && !document.querySelector('.note-panel[open]'))void load().catch(()=>{});};
  document.addEventListener('visibilitychange',quietly,{signal:ctx.signal});
  timer=setInterval(quietly,20_000);ctx.signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
  void open();return content;
}
