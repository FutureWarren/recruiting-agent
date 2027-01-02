import { api } from './api.js';
import { canSend, sendAnswer } from './send-answer.js';
import { action, area, el, input } from './ui.js';

export const callOn=(ctx,contactId,on,value='scheduled')=>api('/api/tracker/contacts/'+encodeURIComponent(contactId)+'/progress',{method:'PUT',body:{field:'call',value,on},signal:ctx.signal});
const today=()=>new Date().toLocaleDateString('en-CA');

/** A few sentences to start from. They go into Gmail by the person's own hand.
 *  Where Orbit reads along in Gmail (watched), nobody has to report that they went out. */
export async function openNote(ctx,host,item,done,{watched=false}={}){
  const {contactId,mode}=item.action,[note,can]=await Promise.all([api('/api/workspace/next/message?'+new URLSearchParams({contactId,mode}),{signal:ctx.signal}),canSend(ctx)]);
  if(ctx.signal.aborted)return;
  const text=area(note.text,{rows:11,maxlength:4000,'aria-label':'Your message to '+note.name}),status=el('p',{class:'advisor-problem',role:'status'});
  const dialog=el('dialog',{class:'followup-panel note-panel','aria-label':'Your message to '+note.name});
  const close=()=>dialog.close();
  if(can && note.url){
    dialog.append(head(),el('div',{class:'followup-panel-body'},sendAnswer(ctx,{contactId,name:note.name,note,sent:async()=>{await done('done','');dialog.close();}}).node));
    return open();
  }
  const go=action(note.url?'Copy and open in Gmail':'Copy the text',async()=>{
    status.textContent='';
    try{await navigator.clipboard.writeText(text.value);}catch{text.focus();text.select();status.textContent='Copy the marked text, then open Gmail.';}
    if(note.url)window.open(note.url,'_blank','noopener');
    after.hidden=watched;go.textContent=note.url?'Copy and open again':'Copy again';
    if(!status.textContent)status.textContent='Copied. Paste it into your conversation with '+note.name+(watched?' and send it. Orbit notices by itself.':'.');
  });
  const day=input('',{type:'date',min:today()});
  const after=el('div',{class:'note-after',hidden:true},action('I sent it',async()=>{await done('done',day.value);dialog.close();},true),
    mode==='reply'?el('label',{},'Did you agree on a day?',day):null);
  dialog.append(head(),
    el('div',{class:'followup-panel-body'},el('p',{class:'muted'},note.note),text,status,el('div',{class:'tracker-actions'},go,after)));
  open();
  function head(){return el('header',{},el('h2',{},'To '+note.name),el('button',{type:'button',class:'followup-close','aria-label':'Close',onclick:close},'×'));}
  function open(){
    dialog.addEventListener('close',()=>dialog.remove());
    ctx.signal.addEventListener('abort',()=>dialog.remove(),{once:true});
    host.append(dialog);dialog.showModal();
  }
}
