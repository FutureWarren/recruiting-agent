import { api } from './api.js';
import { action, area, el, field, input, link, muted } from './ui.js';

const when=value=>value?new Date(value).toLocaleString():'';
const friendly=value=>String(value || '').replaceAll('_',' ');

export function followupPlanner(ctx,contact,{suppressed=false}={}){
  const endpoint='/api/tracker/contacts/'+contact.id+'/followups';
  const root=el('section',{class:'contact-followups'},el('h3',{},'Follow-ups'));
  const history=el('div',{}),editor=el('div',{}),status=el('p',{role:'status',class:'muted'});
  let sequence=0;
  const canPrepare=Boolean(ctx.config.releaseId && !suppressed);
  async function load(){
    const revision=++sequence;
    history.setAttribute('aria-busy','true');
    let result;
    try{
      result=await api(endpoint,{signal:ctx.signal});
      if(ctx.signal.aborted || revision!==sequence)return;
      if(!Array.isArray(result.followups))throw Error('Could not read follow-up history.');
    }catch(error){
      if(ctx.signal.aborted || revision!==sequence)return;
      const message=error.status===503?'Follow-up history is unavailable. Check your Gmail connection or try again later.':error.message;
      history.replaceChildren(muted(message),el('div',{class:'actions'},
        action('Retry history',load,true),link('Open Gmail settings','#settings/gmail')));
      return;
    }finally{
      if(revision===sequence)history.removeAttribute('aria-busy');
    }
    history.replaceChildren();
    for(const job of result.followups || []){
      const controls=el('div',{class:'actions'});
      if(job.state==='draft' && canPrepare && !job.approvalRequiresReview)controls.append(action('Review follow-up',()=>openDraft(job),true));
      if(['draft','scheduled','checking','blocked'].includes(job.state))controls.append(action('Cancel follow-up',async()=>{
        if(!confirm('Cancel this follow-up?'))return;
        await api('/api/tracker/followups/'+job.id,{method:'DELETE',body:{},signal:ctx.signal});
        if(ctx.signal.aborted)return;
        editor.replaceChildren();status.textContent='Follow-up cancelled.';await load();
      },true));
      history.append(el('article',{class:'followup-row'},el('strong',{},job.subject || 'Follow-up'),
        muted([friendly(job.state),when(job.sendAt)].filter(Boolean).join(' · ')),
        job.approvalRequiresReview?muted('This earlier approval is inactive in this workspace. Cancel it and prepare a new follow-up to review here.'):null,
        ['sending','uncertain'].includes(job.state)?muted('Delivery is awaiting Gmail confirmation. Orbit will not send another copy.'):null,controls));
    }
    if(!history.childElementCount)history.append(muted('No follow-ups recorded.'));
  }
  async function openDraft(initial){
    let job=initial;
    if(!job?.id || job.state!=='draft')throw Error('This follow-up is not available for review. Refresh the history.');
    const message=area(job.body,{rows:7,required:true,maxlength:6000});
    const due=input('',{type:'datetime-local',required:true});
    const consent=input('',{type:'checkbox'});
    const feedback=el('p',{role:'status',class:'muted'});
    const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const form=el('form',{'aria-label':'Review follow-up'},
      muted('From '+job.mailbox+' · To '+job.recipient),el('h4',{},job.subject),
      field('Follow-up message',message),field('Send at · '+timezone,due),
      el('label',{class:'check'},consent,'Send this reviewed follow-up at the selected time if no reply has arrived.'),feedback);
    let permitted=false,submitting=false;
    const approve=el('button',{type:'submit',class:'primary',disabled:true},'Approve and schedule follow-up');
    const update=()=>{approve.disabled=!permitted || !consent.checked || submitting;};
    consent.addEventListener('change',update);
    for(const field of [message,due])field.addEventListener('input',()=>{
      consent.checked=false;update();
    });
    const save=action('Save follow-up draft',async()=>{
      if(!message.reportValidity())return;
      if(submitting)return;
      submitting=true;message.readOnly=true;update();
      try{
        const changed=await api('/api/tracker/followups/'+job.id+'/draft',{method:'PATCH',body:{version:job.version,body:message.value.trim()},signal:ctx.signal});
        if(ctx.signal.aborted)return;
        if(changed.id!==job.id || changed.state!=='draft')throw Error('Review the latest draft in follow-up history.');
        job=changed;feedback.textContent='Draft saved. Sending has not been scheduled.';await load();
      }finally{submitting=false;message.readOnly=false;update();}
    },true);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(!permitted || !consent.checked || submitting || !form.reportValidity())return;
      const scheduled=new Date(due.value);
      if(!Number.isFinite(scheduled.getTime()) || scheduled.getTime()<=Date.now()){
        feedback.textContent='Choose a future date and time.';due.focus();return;
      }
      submitting=true;update();save.disabled=consent.disabled=message.readOnly=due.readOnly=true;
      try{
        const result=await api('/api/tracker/followups/'+job.id+'/approve',{method:'POST',body:{version:job.version,body:message.value.trim(),sendAt:scheduled.toISOString(),consent:true},signal:ctx.signal});
        if(ctx.signal.aborted)return;
        if(result.state!=='scheduled')throw Error('Orbit did not confirm the schedule. Refresh follow-up history.');
        editor.replaceChildren();status.textContent='Follow-up scheduled for '+when(result.sendAt || scheduled.toISOString())+'. Orbit will check the conversation again before sending.';
        await load();
      }catch(error){
        if(ctx.signal.aborted)return;
        // Read back any uncertain approval. Do not repeat the approval automatically.
        consent.checked=false;permitted=false;
        feedback.textContent=error.message+' Refresh follow-up history to check the saved state.';
        await load().catch(()=>{});
      }finally{if(!ctx.signal.aborted){submitting=false;update();save.disabled=consent.disabled=message.readOnly=due.readOnly=false;}}
    });
    form.append(el('div',{class:'actions'},save,approve,action('Close review',()=>editor.replaceChildren(),true)));
    editor.replaceChildren(form);
    feedback.textContent='Checking Gmail sending permission…';
    try{
      const mailbox=await api('/api/tracker/gmail/status',{signal:ctx.signal});
      if(ctx.signal.aborted || !form.isConnected)return;
      permitted=Boolean(ctx.config.followupSchedulingEnabled && job.sendingEnabled && mailbox.status==='connected' &&
        mailbox.email===job.mailbox && mailbox.send_authorized && mailbox.read_authorized);
      feedback.replaceChildren(permitted
        ?'Review the exact message and choose when it should be sent.'
        :el('span',{},'Connect Gmail with permission to read replies and send approved follow-ups. ',link('Open Gmail settings','#settings/gmail')));
      update();
    }catch(error){if(!ctx.signal.aborted)feedback.textContent=error.message;}
  }
  if(canPrepare){
    const prepare=el('details',{},el('summary',{},'Prepare a follow-up'));
    const instruction=area('',{rows:2,maxlength:2000,placeholder:'Optional: what would you like to say?'});
    const useNotes=input('',{type:'checkbox'}),consent=input('',{type:'checkbox'});
    const requestKey='orbit.web.followup-request.'+ctx.owner+'.'+contact.id;
    const create=action('Prepare follow-up draft',async()=>{
      if(!consent.checked)throw Error('Confirm using this conversation to prepare the follow-up.');
      const body={instruction:instruction.value.trim(),useNotes:useNotes.checked,consentUseThread:true};
      const signature=JSON.stringify(body);
      let pending;
      try{pending=JSON.parse(localStorage.getItem(requestKey));}catch{}
      if(pending?.signature!==signature)pending={signature,requestId:crypto.randomUUID()};
      localStorage.setItem(requestKey,JSON.stringify(pending));
      status.textContent='Preparing a follow-up for your review…';
      let draft;
      try{
        draft=await api(endpoint,{method:'POST',body:{...body,requestId:pending.requestId},signal:ctx.signal});
      }catch(error){
        if(!ctx.signal.aborted)status.replaceChildren(el('span',{},error.message+' Check follow-up history before retrying. '),
          link('Open Gmail settings','#settings/gmail'));
        return;
      }
      if(ctx.signal.aborted)return;
      if(draft.state!=='draft' || !draft.id){status.textContent='The draft is not ready yet. Check follow-up history before retrying.';await load();return;}
      if(JSON.parse(localStorage.getItem(requestKey) || 'null')?.requestId===pending.requestId)localStorage.removeItem(requestKey);
      status.textContent='Follow-up prepared. Review and schedule it below.';
      await load();await openDraft(draft);
    },true);
    prepare.append(field('Instructions for this follow-up',instruction),
      el('label',{class:'check'},useNotes,'Include my private notes for this contact'),
      el('label',{class:'check'},consent,'Use this Gmail conversation to prepare the draft'),create);
    root.append(prepare);
  }
  root.append(action('View follow-up history',load,true),status,history,editor);
  return root;
}
