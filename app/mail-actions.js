import { api, resultKey } from './api.js';
import { action, el, input, link, muted } from './ui.js';

// A confirmed draft and a send approval are separate actions. A lost response
// is reconciled with GET; it never makes the browser repeat a provider send.
export function reviewedSend(ctx,{taskId,draftRequestId,draftId,mailbox,recipient,subject,body}) {
  const endpoint='/api/workspace/tasks/'+taskId+'/outreach/'+draftRequestId+'/send';
  const status=el('p',{role:'status',class:'muted'});
  const consent=input('',{type:'checkbox'});
  const section=el('section',{class:'review-send'},el('h4',{},'Send the reviewed email'),
    muted('From '+mailbox+' · To '+recipient),
    el('label',{class:'check'},consent,'Send this exact recipient, subject and message.'),status);
  let ready=false,blockedAfterRequest=false;
  const update=()=>{send.disabled=!ready || !consent.checked || blockedAfterRequest;};
  const show=data=>{
    ready=data?.state==='ready';
    if(data?.state==='sent'){
      status.replaceChildren('Gmail confirmed this email was sent.',data.contactId?link(' Open contact and follow-ups','#contact/'+data.contactId):'');
      consent.disabled=true;consent.checked=false;blockedAfterRequest=true;
    }else if(data?.state==='uncertain'){
      blockedAfterRequest=true;status.textContent='Sending is awaiting Gmail confirmation. Check the delivery status before taking another action.';
    }else if(ready){
      status.textContent=blockedAfterRequest?'The previous response was lost. Keep this email in review and check Gmail; Orbit will not automatically send it again.':'Your saved Gmail draft is ready for this separate sending approval.';
    }else{
      const hints={send_permission_required:'Connect Gmail with permission to send reviewed emails.',sending_disabled:'Email sending is not enabled in this workspace.',mailbox_changed:'Reconnect the mailbox used for this saved draft.'};
      status.replaceChildren(hints[data?.code] || 'This email is not ready to send.',link(' Gmail settings','#settings/'+taskId));
    }
    update();
  };
  const refresh=async()=>{
    const result=await api(endpoint,{signal:ctx.signal});
    if(!ctx.signal.aborted)show(result);
  };
  const send=action('Send this reviewed email',async()=>{
    if(!ready || !consent.checked || blockedAfterRequest)return;
    blockedAfterRequest=true;update();status.textContent='Checking and sending the approved draft…';
    try{
      const requestId=await resultKey('gmail-send',taskId,draftRequestId);
      const result=await api(endpoint,{method:'POST',body:{requestId,expectedDraftId:draftId,recipient,subject,body,consent:true},signal:ctx.signal});
      if(!ctx.signal.aborted)show(result);
    }catch(error){
      if(ctx.signal.aborted)return;
      // Refused before anything was sent, so the same email may be tried again.
      if([403,429].includes(error.status)){blockedAfterRequest=false;update();status.textContent=error.message;return;}
      status.textContent='The sending response was interrupted. Check delivery status; no automatic resend will occur.';
      try{await refresh();}catch{ /* Keep the ambiguous send blocked. */ }
    }
  });
  send.disabled=true;
  consent.addEventListener('change',update);
  section.append(el('div',{class:'actions'},send,action('Check delivery status',refresh,true)));
  void refresh().catch(error=>{if(!ctx.signal.aborted){status.textContent=error.message;ready=false;update();}});
  return section;
}
