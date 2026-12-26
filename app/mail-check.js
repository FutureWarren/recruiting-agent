import { api } from './api.js';
import { connectChromeForOutreach, extensionMessage, outreachConnection } from './browser-connection.js';
import { el } from './ui.js';

const PATH='/api/workspace/mail-check';
const moment=value=>new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const count=(n,one,many)=>n+' '+(n===1?one:many);

// Orbit looks in Gmail in its own Chrome window: which drafts were sent, who answered.
export function mailCheck(ctx,found){
  const text=el('span',{role:'status'}),button=el('button',{type:'button',class:'secondary',onclick:()=>void(running?stop():start())},'Check Gmail');
  const node=el('div',{class:'mail-check',hidden:true},button,text);
  let running=false,timer;
  const show=(state,ran)=>{
    running=['waiting','checking'].includes(state.state);
    button.textContent=running?'Stop':'Check Gmail';
    text.classList.toggle('is-problem',state.state==='problem');
    text.textContent=state.state==='waiting'?'Starting. A running task finishes first.'
      :state.state==='checking'?'Checking Gmail'+(state.total?' · '+state.done+' of '+state.total:'')+'…'
      :state.state==='problem'?state.problem
      :state.state==='done'?(ran?(state.sent || state.replied?count(state.sent,'sent email','sent emails')+' and '+count(state.replied,'reply','replies')+' found.':'Nothing new in Gmail.'):'Checked '+moment(state.checkedAt))
      :state.checkedAt?'Checked '+moment(state.checkedAt):'See who you emailed and who replied. Orbit searches Gmail for these people only.';
    clearTimeout(timer);
    if(running)timer=setTimeout(()=>void poll(),2500);
    else if(ran)found();
  };
  async function poll(){
    try{show(await api(PATH,{signal:ctx.signal}),true);}
    catch(error){if(!ctx.signal.aborted)timer=setTimeout(()=>void poll(),5000);}
  }
  // The check needs Orbit's own window. One click opens it, as on a task page.
  async function openWindow(){
    if((await outreachConnection(ctx,true)).ready)return;
    text.textContent='Opening Orbit’s window…';
    const outcome=await connectChromeForOutreach(ctx);
    if(outcome==='sign_in')throw Error('Sign in to LinkedIn in the window Orbit opened, then check again.');
    if(outcome==='manual')throw Error('Update Orbit for Chrome, then check again.');
    for(let attempt=0;attempt<8 && !ctx.signal.aborted;attempt++){
      if((await outreachConnection(ctx,true)).ready)return;
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
    throw Error('Orbit’s window is still opening. Check again in a moment.');
  }
  async function start(){
    button.disabled=true;text.classList.remove('is-problem');
    try{await openWindow();if(ctx.signal.aborted)return;show(await api(PATH,{method:'POST',body:{},signal:ctx.signal}));}
    catch(error){if(!ctx.signal.aborted){text.textContent=error.message;text.classList.add('is-problem');}}
    finally{button.disabled=false;}
  }
  async function stop(){
    clearTimeout(timer);
    try{show(await api(PATH,{method:'DELETE',body:{},signal:ctx.signal}),true);}
    catch(error){if(!ctx.signal.aborted)text.textContent=error.message;}
  }
  ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  // Orbit's window opens no mail site unless the extension has a search made for
  // it. Without that the check cannot work, so it is not offered.
  void (async()=>{
    try{
      const ping=await extensionMessage(ctx.config.extensionId || '','orbit-installed-ping');
      if(ping.capabilities?.gmailSearch!==1)return;
      const state=await api(PATH,{signal:ctx.signal});
      if(!ctx.signal.aborted){show(state);node.hidden=false;}
    }catch{/* no extension here, or no worker: the sheet works without it */}
  })();
  // The page hides the outer part for archived contacts.
  return el('div',{},node);
}
