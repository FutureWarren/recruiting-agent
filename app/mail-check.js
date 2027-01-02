import { extensionMessage } from './browser-connection.js';
import { el } from './ui.js';

const moment=value=>new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const count=(n,one,many)=>n+' '+(n===1?one:many);
const PROBLEMS={
  NOT_CONNECTED:'Connect Orbit for Chrome in Settings first.',OTHER_ACCOUNT:'Chrome is connected to a different Orbit account.',
  ORBIT_BUSY:'Orbit is working on a task. Check again when it is done.',ORBIT_UNAVAILABLE:'Orbit could not be reached. Check again in a moment.',
  GMAIL_SIGN_IN_REQUIRED:'Sign in to Gmail in Orbit’s window, then check again.',GMAIL_ACCOUNT_MISMATCH:'Chrome is signed in to a different Gmail account than your drafts are in.',
  GMAIL_PAGE_UNREADABLE:'Gmail did not open. Check again in a moment.'};

/** What the extension can see in Gmail right now, or null where it cannot look at all. */
export async function gmailWatch(ctx,action='status'){
  const id=ctx.config.extensionId || '';
  try{
    if((await extensionMessage(id,'orbit-installed-ping')).gmailWatch!==1)return null;
    const now=await extensionMessage(id,'orbit-gmail',{action,accountId:ctx.owner});
    return now.chosen===false && action==='status'?await extensionMessage(id,'orbit-gmail',{action:'on',accountId:ctx.owner}).catch(()=>now):now;
  }catch{return null;}
}

// The extension fills in Emailed and Replied from the person's own Gmail: it
// reads along while Gmail is open, and looks up the rest once a day. On from the
// first visit to this sheet, which says so and offers to turn it off.
export function mailCheck(ctx,found){
  const text=el('span',{role:'status'}),button=el('button',{type:'button',class:'secondary'}),off=el('button',{type:'button',class:'followup-quiet',hidden:true,onclick:()=>void act('off')},'Turn off');
  const node=el('div',{class:'mail-check',hidden:true},button,text,off);
  let state=null,asked=false,timer,seenAt;
  const ask=action=>extensionMessage(ctx.config.extensionId || '','orbit-gmail',{action,accountId:ctx.owner});
  function say(words,problem=false){if(text.textContent!==words)text.textContent=words;text.classList.toggle('is-problem',problem);}
  function show(next){
    const ended=state?.checking && !next.checking,turned=state && state.on!==next.on;state=next;
    if(turned || ended)window.dispatchEvent(new CustomEvent('orbit:gmail-watch',{detail:next}));
    button.textContent=next.checking?'Stop':next.on?'Check now':'Turn on';
    button.onclick=()=>void act(next.checking?'stop':next.on?'check':'on');
    off.hidden=!next.on || next.checking;
    if(next.needsPermission)say('One more step: click the Orbit icon in Chrome and turn on “Update from Gmail” there.');
    else if(next.checking)say('Checking Gmail'+(next.total?' · '+next.done+' of '+next.total:'')+'…');
    else if(!next.on)say('Off. Orbit can fill in Emailed and Replied from your Gmail.');
    else if(PROBLEMS[next.problem] && (asked || next.problem!=='ORBIT_BUSY'))say(PROBLEMS[next.problem],true);
    else if(asked && ended && next.problem!=='STOPPED')say(next.sent || next.replied?count(next.sent,'sent email','sent emails')+' and '+count(next.replied,'reply','replies')+' found.':'Nothing new in Gmail.');
    else say('Orbit looks in your Gmail for the people in this sheet, when you open it and once a day. It changes nothing there.'+(next.checkedAt?' Last full check '+moment(next.checkedAt)+'.':''));
    if(seenAt!==undefined && (ended || next.foundAt!==seenAt))found();
    seenAt=next.foundAt ?? null;
    clearTimeout(timer);
    if(next.checking)timer=setTimeout(()=>void refresh(),1500);
  }
  async function refresh(){
    if(ctx.signal.aborted || document.hidden)return;
    try{const next=await ask('status');if(!ctx.signal.aborted)show(next);}catch{/* the extension restarts or was removed */}
  }
  async function act(action){
    button.disabled=true;asked=true;
    try{const next=await ask(action);if(!ctx.signal.aborted)show(next);}
    catch(error){if(!ctx.signal.aborted)say(error.message,true);}
    finally{button.disabled=false;}
  }
  ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  // Coming back from Gmail is when there is something new.
  document.addEventListener('visibilitychange',()=>{if(!node.hidden)void refresh();},{signal:ctx.signal});
  void (async()=>{
    try{
      // Older versions of the extension cannot look into Gmail.
      if((await extensionMessage(ctx.config.extensionId || '','orbit-installed-ping')).gmailWatch!==1)return;
      let next=await ask('status');
      if(ctx.signal.aborted)return;
      show(next);node.hidden=false;
      // Nobody chose yet. An older extension does not say, and waits for a click.
      if(next.chosen===false){next=await ask('on').catch(()=>next);if(!ctx.signal.aborted)show(next);}
    }catch{/* no extension here: the sheet works without it */}
  })();
  // The page hides the outer part for archived contacts.
  return el('div',{},node);
}
