import { api } from './api.js';
import { extensionMessage } from './browser-connection.js';
import { el, input } from './ui.js';

// Which Gmail account a task saves its drafts in. Chrome can be signed in to
// several and opens its first one by itself, so the page before the start
// (connect-accounts.js) compares the account with the one Chrome really opens.
const ADDRESS='[a-z0-9._%+\'-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)+';
const named=new RegExp('(?:\\b(?:from|using|use|via)|\\bdrafts?\\s+(?:in|into|to|under)|用|从|存到|存进)\\s*(?:(?:my|the|this|我的|这个)\\s*)?(?:(?:work|school|gmail|e-?mail|mail|address|account|mailbox|inbox|邮箱|账号)\\s*){0,3}[:：]?\\s*('+ADDRESS+')','gi');
/** The account a goal names for writing from. Recipients are not taken for it. */
export function accountInGoal(goal){
  const found=new Set([...String(goal).matchAll(named)].map(match=>match[1].toLowerCase()));
  return found.size===1?[...found][0]:'';
}
export const valid=value=>new RegExp('^'+ADDRESS+'$','i').test(value) && value.length<255;

/** What Chrome shows. `able` is false for an Orbit that cannot tell; it still
 * refuses to write in another account than the one of the task. */
export async function chromeGmail(config,account='',look=true){
  let ping;
  try{ping=await extensionMessage(config.extensionId || '','orbit-installed-ping');}catch{/* not in this Chrome */}
  if(!(ping?.gmailAccount>=1))return {able:false,accounts:[]};
  return {able:true,...await extensionMessage(config.extensionId,'orbit-gmail-account',{...(account?{account}:{}),look}).catch(()=>({accounts:[],account:null,problem:'unreadable'}))};
}
/** Google's own list of accounts opens in Orbit's window; the one the person
 * presses there comes back. Null when they close it. Nothing is typed. */
export async function pickGmail(config,signal){
  const ask=action=>extensionMessage(config.extensionId,'orbit-gmail-account',{action});
  await ask('choose');
  for(;;){
    await new Promise(resolve=>setTimeout(resolve,700));
    if(signal.aborted){void ask('cancel').catch(()=>{});return null;}
    const now=await ask('choice');
    if(now.state==='chosen' && valid(now.account))return now.account;
    if(now.state!=='waiting')return null;
  }
}

// For a draft started with one click: the same account as last time, if Chrome
// still opens it. Otherwise the error carries what the person can press.
const confirmed=new Map();
export async function draftAccount(ctx,again){
  const {signal}=ctx;
  let releaseId;try{({releaseId}=await extensionMessage(ctx.config.extensionId || '','orbit-installed-ping'));}catch{/* whoever starts the draft asks for Chrome */}
  const route=await api('/api/workspace/draft-route',{signal,...(releaseId && {method:'POST',body:{releaseId}})});
  if(!route.page)return {account:'',releaseId};
  const last=confirmed.get(ctx.owner) || route.account || '',now=await chromeGmail(ctx.config,last);
  signal.throwIfAborted();
  if(last && (!now.able || now.account===last))return {account:last,releaseId};
  const stop=(text,...nodes)=>Object.assign(Error(text),{code:'gmail',nodes:[text,...nodes]});
  // No Orbit in this Chrome yet: setting it up comes first, and the start says so.
  if(!now.able && !releaseId)return {account:'',releaseId};
  if(!now.able){
    // An older Orbit cannot tell which account is open. It is asked once, here.
    const field=input(ctx.account?.email || '',{type:'email',required:true,maxlength:254,autocomplete:'email',placeholder:'name@example.com','aria-label':'Gmail account for your drafts'});
    throw stop('Your drafts will go to ',el('form',{class:'gmail-once',onsubmit(event){
      event.preventDefault();const account=field.value.trim().toLowerCase();
      if(valid(account)){confirmed.set(ctx.owner,account);again();}
    }},field,el('button',{type:'submit',class:'advisor-use'},'Use this account')));
  }
  const choose=el('button',{type:'button',class:'advisor-use',async onclick(){
    choose.disabled=true;
    try{const account=await pickGmail(ctx.config,signal);if(account){confirmed.set(ctx.owner,account);again();}}
    catch{/* The button stays for another try. */}finally{choose.disabled=false;}
  }},now.account?'Use another account':'Choose your Gmail account');
  throw stop(now.account?(last?'Chrome opens '+now.account+', not '+last+'. ':'Your drafts will go to '+now.account+'. '):'Orbit could not see a Gmail account in Chrome. ',
    ...(now.account?[el('button',{type:'button',class:'advisor-use',onclick(){confirmed.set(ctx.owner,now.account);again();}},'Use '+now.account),' ']:[]),choose);
}
