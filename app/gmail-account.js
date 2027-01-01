import { api } from './api.js';
import { extensionMessage } from './browser-connection.js';
import { el, input, link } from './ui.js';

// Which Gmail account a task saves its drafts in. Chrome can be signed in to
// several and opens its first one by itself, so the review shows the account,
// compares it with the one Chrome really opens, and binds the task to it.
const ADDRESS='[a-z0-9._%+\'-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)+';
const named=new RegExp('(?:\\b(?:from|using|use|via)|\\bdrafts?\\s+(?:in|into|to|under)|用|从|存到|存进)\\s*(?:(?:my|the|this|我的|这个)\\s*)?(?:(?:work|school|gmail|e-?mail|mail|address|account|mailbox|inbox|邮箱|账号)\\s*){0,3}[:：]?\\s*('+ADDRESS+')','gi');
/** The account a goal names for writing from. Recipients are not taken for it. */
export function accountInGoal(goal){
  const found=new Set([...String(goal).matchAll(named)].map(match=>match[1].toLowerCase()));
  return found.size===1?[...found][0]:'';
}
const valid=value=>new RegExp('^'+ADDRESS+'$','i').test(value) && value.length<255;
const signIn='https://accounts.google.com/AccountChooser?continue='+encodeURIComponent('https://mail.google.com/mail/');

/** What Chrome shows. `able` is false for an Orbit that cannot tell; it still
 * refuses to write in another account than the one of the task. */
export async function chromeGmail(config,account='',look=true){
  let ping;
  try{ping=await extensionMessage(config.extensionId || '','orbit-installed-ping');}catch{/* not in this Chrome */}
  if(!(ping?.gmailAccount>=1))return {able:false,accounts:[]};
  return {able:true,...await extensionMessage(config.extensionId,'orbit-gmail-account',{...(account?{account}:{}),look}).catch(()=>({accounts:[],account:null,problem:'unreadable'}))};
}
export const signInToGmail=(account,onclick)=>{
  const node=link(account?'Sign in to '+account:'Sign in to Gmail',signIn);
  node.target='_blank';node.rel='noopener';
  if(onclick)node.addEventListener('click',onclick);
  return node;
};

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
  throw stop(now.account?(last?'Chrome opens '+now.account+', not '+last+'. ':'Your drafts will go to '+now.account+'. '):'Orbit could not see a Gmail account in Chrome. ',
    ...(now.account?[el('button',{type:'button',class:'advisor-use',onclick(){confirmed.set(ctx.owner,now.account);again();}},'Use '+now.account),' ']:[]),signInToGmail(last));
}

export function gmailAccountChoice(ctx,{chosen='',onChange}){
  const {config,signal}=ctx;
  let on=false,wanted='',picked=chosen,seen=null,checking=false,changing=false,away=false,others=[],turn=0;
  const address=el('strong',{class:'review-account-address'}),note=el('span',{class:'review-account-note',role:'status'});
  const button=(label,onclick)=>el('button',{type:'button',onclick},label);
  const change=button('Change',()=>{changing=true;draw();field.focus();});
  const field=input('',{type:'email',autocomplete:'email',maxlength:254,placeholder:'name@example.com','aria-label':'Gmail account for these drafts'});
  const known=el('span',{class:'review-account-known'}),editor=el('div',{class:'review-account-edit'},known,field,button('Use this account',()=>{
    const value=field.value.trim().toLowerCase();
    if(!valid(value)){field.setCustomValidity('Enter a Gmail address.');field.reportValidity();field.setCustomValidity('');return;}
    take(value);
  }),button('Cancel',()=>{changing=false;draw();}));
  field.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();editor.querySelector('button:nth-of-type(1)').click();}});
  const fixes=el('span',{class:'review-account-fix'});
  const element=el('div',{class:'review-account',role:'group','aria-label':'Gmail account',hidden:true},
    el('div',{class:'review-account-line'},el('span',{class:'review-account-label'},'Drafts go to'),address,change),el('div',{class:'review-account-state'},note,fixes),editor);
  const ready=()=>!on || !checking && !changing && valid(wanted) && Boolean(seen) && (!seen.able || seen.account===wanted);
  function take(value){picked=wanted=value;changing=false;field.value='';onChange(true);void check();}
  const again=()=>button('Check again',()=>void check());
  const signInHere=account=>signInToGmail(account,()=>{away=true;});
  function draw(){
    element.hidden=!on;
    address.textContent=wanted || (checking?'…':'not chosen yet');
    change.hidden=changing;editor.hidden=!changing;
    known.replaceChildren(...[...new Set(others)].filter(item=>item!==wanted).slice(0,3).map(item=>button(item,()=>take(item))));
    let text='',next=[];
    if(checking)text='Checking Gmail in Chrome…';
    else if(changing || !seen)text='';
    else if(!seen.able)text=wanted?'Orbit checks this account in Chrome before it writes.':'Choose the Gmail account for these drafts.';
    else if(seen.problem==='sign_in'){text='Chrome isn’t signed in to Gmail.';next=[signInHere(wanted),again()];}
    else if(!seen.account){text='Orbit couldn’t see which Gmail account is open.';next=[again()];}
    else if(seen.account===wanted)text='Chrome opens this account.';
    else{text='Chrome opens '+seen.account+' instead.';next=[signInHere(wanted),button('Use '+seen.account,()=>take(seen.account)),again()];}
    element.dataset.state=checking?'checking':ready()?'ready':'stop';
    note.textContent=text;fixes.replaceChildren(...next);
    onChange();
  }
  async function check(){
    const run=++turn;
    checking=true;draw();
    const result=await chromeGmail(config,wanted);
    if(run!==turn || signal.aborted)return;
    others=[...others,...result.accounts,...(result.account?[result.account]:[])];
    if(!wanted && result.account)wanted=result.account;
    seen=result;checking=false;draw();
  }
  window.addEventListener('focus',()=>{if(on && away && !checking){away=false;void check();}},{signal});
  return {
    element,ready,
    get account(){return on?wanted:undefined;},
    get picked(){return picked;},
    hide(){if(!on)return;on=false;turn++;checking=false;draw();},
    /** `last` is where the latest drafts went. What the goal names comes first. */
    async show({goal,last=''}){
      const first=picked || accountInGoal(goal) || last;
      others=[...new Set([...others,accountInGoal(goal),last].filter(Boolean))];
      if(on && seen && (first===wanted || !first))return;
      on=true;changing=false;
      if(!first){
        // Nothing to go by: the account the person used last in Chrome.
        checking=true;draw();
        const run=++turn,open=await chromeGmail(config,'',false);
        if(run!==turn || signal.aborted)return;
        wanted=open.accounts[0] || '';others=[...others,...open.accounts];
      }else wanted=first;
      await check();
    },
    /** Right before the start: Chrome may have changed since the review. */
    async confirm(){
      if(!on)return true;
      if(!ready())return false;
      if(seen.able)await check();
      return ready();
    }
  };
}
