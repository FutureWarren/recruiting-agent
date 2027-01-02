import { api } from './api.js';
import { extensionMessage } from './browser-connection.js';
import { action, area, el } from './ui.js';

// The answer Orbit has ready: read it, change it, press Send. Orbit for Chrome
// then answers in the conversation in Gmail. Only that press sends, and only the
// text that stands here.
const NEXT='/api/workspace/next',BLANK=/\[[^\]]+\]/,RESUME=/\[Attach[^\]]*(?:resume|résumé|cv)[^\]]*\]/i;
const WHY={
  GMAIL_SIGN_IN_REQUIRED:'Sign in to Gmail in Orbit’s window, then press Send again.',
  GMAIL_ACCOUNT_MISMATCH:'Chrome is signed in to another Gmail account than the one this conversation is in.',
  GMAIL_CONVERSATION_CHANGED:'There is a new message in this conversation. Read it first.',
  GMAIL_CONVERSATION_NOT_FOUND:'Orbit did not find this conversation in Gmail.',
  GMAIL_OTHERS_IN_CONVERSATION:'More people are in this conversation, so answer all of them in Gmail.',
  GMAIL_ANSWER_BEGUN:'You already began an answer in Gmail. Finish it there, or delete it and press Send again.',
  GMAIL_RECIPIENT_REJECTED:'Gmail would have sent it to a different address.',
  GMAIL_ATTACHMENT_FAILED:'The résumé could not be attached.',GMAIL_STOPPED:'You stopped Orbit.',GMAIL_TAB_CLOSED:'Orbit’s Gmail page was closed.',
  NOT_STARTED:'Orbit for Chrome did not start. Is it connected?'};
const wait=(ms,signal)=>new Promise(resolve=>{const timer=setTimeout(resolve,ms);signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});});

/** Whether the installed extension can answer in a conversation. Older ones cannot. */
export async function canSend(ctx){
  try{return (await extensionMessage(ctx.config.extensionId || '','orbit-installed-ping')).gmailReply===1;}catch{return false;}
}

/** `note` is the prepared text, `open` an answer that is already on its way. `sent` runs once it is out. */
export function sendAnswer(ctx,{contactId,name,note=null,open=null,extra=null,sent,changed=()=>{}}){
  const first=(name || '').trim().split(/\s+/)[0] || 'them',status=el('p',{class:'send-said',role:'status'}),acts=el('div',{class:'send-acts'}),file=el('p',{class:'send-file',hidden:true}),hint=el('p',{class:'send-hint'});
  const text=note?area(note.text,{rows:Math.min(14,Math.max(7,note.text.split('\n').length+1)),maxlength:4000,'aria-label':'Your message to '+name}):null;
  let attached=false,running=false;
  const send=action('Send',()=>go()),check=action('Look again',()=>run(reply.id)),lost=action('It is not there',async()=>{await api(NEXT+'/reply/'+reply.id+'/not-sent',{method:'POST',body:{},signal:ctx.signal});say('');reply=null;draw();if(!text)await changed();},true);
  const attach=action('',()=>{attached=true;text.value=text.value.replace(RESUME,'I have attached my resume.');draw();},true);
  const mail=note?.url?el('a',{class:'send-mail',href:note.url,target:'_blank',rel:'noopener'},'Open in Gmail'):null;
  const node=el('div',{class:'send-answer'},text,hint,file,el('div',{class:'send-row'},send,check,lost,acts,mail,extra),status);
  let reply=open;
  function say(words,problem=false){status.textContent=words;status.hidden=!words;status.toggleAttribute('data-problem',problem);}
  function draw(){
    const unsure=reply?.state==='uncertain',blank=text && BLANK.test(text.value),wants=text && RESUME.test(text.value);
    send.hidden=!text || unsure;send.disabled=running || Boolean(blank) || !text?.value.trim();
    send.textContent=running?'Sending…':'Send';
    check.hidden=lost.hidden=!unsure || running;
    if(text)text.readOnly=running || unsure;
    if(extra)extra.hidden=running || unsure;
    hint.textContent=!text || running || unsure?'':wants && !note.resume?'They ask for your résumé. Add one in Settings, or take this sentence out.':blank?'Fill in what stands in brackets. Only you know that.':'Orbit sends this in your Gmail conversation with '+first+'.';
    hint.hidden=!hint.textContent;
    attach.textContent='Attach '+(note?.resume || '');attach.hidden=!wants || !note.resume || running;
    file.hidden=!attached;
    if(attached)file.replaceChildren(note.resume+' will be attached. ',el('button',{type:'button',disabled:running,onclick:()=>{attached=false;draw();}},'Take it off'));
  }
  if(text){
    acts.append(attach);text.addEventListener('input',()=>{say('');draw();});
    // A click into a blank marks all of it, so that typing replaces it.
    text.addEventListener('click',()=>{const at=text.selectionStart;if(at!==text.selectionEnd)return;for(const found of text.value.matchAll(/\[[^\]]+\]/g))if(at>found.index && at<found.index+found[0].length)text.setSelectionRange(found.index,found.index+found[0].length);});
  }
  async function go(){
    if(running || reply || BLANK.test(text.value) || !text.value.trim())return;
    say('');running=true;draw();
    let approved;
    try{approved=await api(NEXT+'/reply',{method:'POST',body:{contactId,text:text.value,last:note.last ?? null,resume:attached},signal:ctx.signal});}
    catch(error){running=false;draw();if(!ctx.signal.aborted)say(error.message,true);return;}
    await run(approved.id);
  }
  async function run(id){
    running=true;reply={id,state:'sending'};say('Orbit is answering in Gmail. You can go on here.');draw();
    try{
      await extensionMessage(ctx.config.extensionId || '','orbit-gmail-reply',{action:'send',id});
      await follow(id);
    }catch(error){if(!ctx.signal.aborted){reply=null;running=false;draw();say(error.message+' Nothing was sent.',true);}}
  }
  // The server knows how it went, also when this page was closed in between.
  async function follow(id){
    for(let missed=0,begun=Date.now();;){
      await wait(1200,ctx.signal);
      if(ctx.signal.aborted)return;
      let now;
      try{now=await api(NEXT+'/reply/'+id,{signal:ctx.signal});missed=0;}
      catch{if(ctx.signal.aborted)return;if(++missed>20){running=false;reply={id,state:'uncertain'};draw();say('Orbit could not be reached. Look in Gmail before you send it again.',true);return;}continue;}
      if(now.state==='approved' || now.state==='sending' || now.state==='uncertain' && !now.reason && Date.now()-begun<5000)continue;
      reply=now;running=false;
      if(now.state==='sent'){say('Sent.');send.disabled=true;if(text)text.readOnly=true;await sent();return;}
      if(now.state==='uncertain'){draw();say(unsureText,true);return;}
      reply=null;draw();say('Nothing was sent. '+(WHY[now.reason] || 'Gmail did not open as it should. Try again.'),true);
      if(now.reason==='GMAIL_CONVERSATION_CHANGED')void changed();
      return;
    }
  }
  const unsureText='Gmail did not confirm that it went out. Orbit does not send it a second time by itself.';
  if(open){
    if(open.state==='uncertain')say(unsureText,true);
    else{running=true;say('Orbit is answering '+first+' in Gmail.');void follow(open.id);}
  }else say('');
  draw();
  // While it goes out, and while it is not certain that it did, this stays in view.
  return {node,draw,focus:()=>text?.focus(),active:()=>running || reply?.state==='uncertain'};
}
