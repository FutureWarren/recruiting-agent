import { api } from './api.js';
import { el } from './ui.js';

const PATH='/api/workspace/mail-check';
const moment=value=>new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const count=(n,one,many)=>n+' '+(n===1?one:many);

// Orbit looks in Gmail in its own Chrome window: which drafts were sent, who answered.
export function mailCheck(ctx,found){
  const text=el('span',{role:'status'}),button=el('button',{type:'button',class:'secondary',onclick:()=>void(running?stop():start())},'Check Gmail');
  const node=el('div',{class:'mail-check'},button,text);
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
  async function start(){
    button.disabled=true;text.classList.remove('is-problem');
    try{show(await api(PATH,{method:'POST',body:{},signal:ctx.signal}));}
    catch(error){if(!ctx.signal.aborted){text.textContent=error.message;text.classList.add('is-problem');}}
    finally{button.disabled=false;}
  }
  async function stop(){
    clearTimeout(timer);
    try{show(await api(PATH,{method:'DELETE',body:{},signal:ctx.signal}),true);}
    catch(error){if(!ctx.signal.aborted)text.textContent=error.message;}
  }
  ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  api(PATH,{signal:ctx.signal}).then(state=>show(state)).catch(()=>{if(!ctx.signal.aborted)node.hidden=true;});
  return node;
}
