import { connectChromeForOutreach, outreachConnection } from './browser-connection.js';
import { accountInGoal, chromeGmail, pickGmail, valid } from './gmail-account.js';
import { el, input, link } from './ui.js';

// The page between the review and the start, as in Orbit for Desktop: which
// LinkedIn and which Gmail this task works with. Nobody types an address; the
// person presses an account on Google's own page.
const button=(label,onclick,kind='connect-button')=>el('button',{type:'button',class:kind,onclick},label);
function row(mark,name){
  const icon=el('span',{class:'connect-icon','aria-hidden':'true'},mark),detail=el('small',{role:'status'}),state=el('span',{class:'connect-state'}),buttons=el('span',{class:'connect-buttons'});
  const element=el('div',{class:'connect-row',role:'group','aria-label':name},icon,el('div',{class:'connect-copy'},el('strong',{},name),detail),el('div',{class:'connect-status'},state,buttons));
  return {element,show({text,status='',done=false,stop=false,actions=[]}){
    icon.classList.toggle('connected',done);element.dataset.state=done?'ready':stop?'stop':'wait';
    // A screen reader hears a change once, not every redraw.
    if(detail.textContent!==text)detail.textContent=text;
    state.textContent=status;buttons.replaceChildren(...actions);
  }};
}

export function connectAccounts(ctx,{chosen='',onChange}){
  const {config,signal}=ctx;
  let on=false,open=false,wanted='',picked=chosen,last='',goal='',seen=null,others=[],turn=0;
  let gmailBusy='',linkedIn='',linkedInNote='';   // '' | 'checking' | 'ready' | 'sign_in' | 'later' | 'off'
  const gmail=row('M','Gmail'),work=row('in','LinkedIn');
  const field=input('',{type:'email',autocomplete:'email',maxlength:254,placeholder:'name@example.com','aria-label':'Gmail account for these drafts'});
  const typed=el('form',{class:'connect-typed',hidden:true,onsubmit(event){
    event.preventDefault();const value=field.value.trim().toLowerCase();
    if(valid(value)){field.value='';take(value,{able:false,accounts:[]});}
  }},field,el('button',{type:'submit',class:'connect-button'},'Use this account'));
  const title=el('h1',{tabindex:'-1'}),sub=el('p',{class:'connect-sub'});
  const panel=el('div',{class:'connect-panel'},work.element,gmail.element,typed);
  const gmailReady=()=>!gmailBusy && valid(wanted) && Boolean(seen) && (!seen.able || seen.account===wanted);
  const ready=()=>!on || open && gmailReady() && ['ready','later'].includes(linkedIn);
  function take(value,now){picked=wanted=value;seen=now;others=[...others,value];onChange(true);draw();}

  function draw(){
    if(!on)return;
    const ok=ready();
    title.textContent=ok?'Ready to go':'Connect your accounts';
    sub.textContent=ok?'Orbit works in its own Chrome window. You can keep using your computer.':'Sign in once. Orbit remembers it in this Chrome.';
    const retry=label=>button(label,()=>void openLinkedIn());
    work.show(linkedIn==='ready'?{text:'Finds and checks the right people',status:'Connected',done:true}:
      linkedIn==='sign_in'?{text:'Sign in to LinkedIn in the window Orbit opened.',stop:true,actions:[retry('Check again')]}:
      linkedIn==='off'?{text:linkedInNote,stop:true,actions:[...(/^(?:Install|Update) Orbit/.test(linkedInNote)?[link('Set up Chrome','#settings/outreach/chrome','connect-button')]:[]),retry('Try again')]}:
      linkedIn==='later'?{text:'Orbit opens LinkedIn when the task starts.',done:true}:
      {text:'Opening LinkedIn in Orbit’s window…',status:'Checking…'});
    const choose=label=>button(label,()=>void choosing());
    gmail.show(gmailBusy==='choosing'?{text:'Choose an account in the window Orbit opened.',actions:[button('Cancel',()=>{turn++;gmailBusy='';stopChoosing?.abort();draw();})]}:
      gmailBusy || !seen?{text:wanted || 'Looking at Gmail in Chrome…',status:'Checking…'}:
      !seen.able?{text:wanted || 'Which Gmail account should the drafts go to?',done:Boolean(wanted),stop:!wanted,actions:[
        ...[...new Set(others)].filter(item=>item!==wanted).slice(0,2).map(item=>button('Use '+item,()=>take(item,seen))),
        ...(typed.hidden?[button(wanted?'Change':'Another account',()=>{typed.hidden=false;field.focus();})]:[])]}:
      seen.account && seen.account===wanted?{text:wanted,status:'Connected',done:true,actions:[choose('Change')]}:
      seen.account?{text:wanted+' isn’t signed in to this Chrome.',stop:true,actions:[button('Use '+seen.account,()=>take(seen.account,seen)),choose('Choose account')]}:
      {text:seen.problem==='sign_in'?'Save drafts in your mailbox. Nothing is sent.':'Orbit couldn’t see which Gmail account is open.',stop:true,actions:[choose('Connect')]});
    onChange();
  }
  async function checkGmail(){
    const run=++turn;gmailBusy='checking';draw();
    const now=await chromeGmail(config,wanted);
    if(run!==turn || signal.aborted)return;
    if(!wanted && now.account)wanted=now.account;
    seen=now;gmailBusy='';draw();
  }
  let stopChoosing;
  async function choosing(){
    const run=++turn;gmailBusy='choosing';stopChoosing=new AbortController();draw();
    let account=null,failed=false;
    try{account=await pickGmail(config,AbortSignal.any([signal,stopChoosing.signal]));}catch{failed=true;}
    if(run!==turn || signal.aborted)return;
    gmailBusy='';typed.hidden=true;
    if(account)take(account,{able:true,accounts:[account],account});
    else{if(failed)seen={able:true,accounts:[],account:null,problem:'unreadable'};draw();}
  }
  // Orbit's LinkedIn window opens here by itself, so the task starts at once.
  async function openLinkedIn(){
    if(linkedIn==='checking')return;
    linkedIn='checking';draw();
    let next,note='';
    try{
      next=(await outreachConnection(ctx,true)).ready?'ready':await connectChromeForOutreach(ctx);
      // An older Orbit chooses its tab after the start, as before.
      if(next==='manual')next='later';
    }catch(error){next='off';note=error.message;}
    if(signal.aborted)return;
    linkedIn=next;linkedInNote=note;draw();
  }
  window.addEventListener('focus',()=>{if(open && on && linkedIn==='sign_in')void openLinkedIn();},{signal});
  return {
    title,sub,panel,ready,
    get on(){return on;},
    get account(){return on?wanted:undefined;},
    get picked(){return picked;},
    hide(){on=false;},
    /** `last` is where the latest drafts went. What the goal names comes first. */
    use(next){({goal,last=''}=next);on=true;},
    /** The person is on the page: now look, and not before. */
    async show(){
      open=true;typed.hidden=true;
      const first=picked || accountInGoal(goal) || last;
      others=[...new Set([accountInGoal(goal),last,ctx.account?.email].filter(item=>item && valid(item)))];
      if(first!==wanted || !seen?.account){wanted=first;seen=null;}
      void openLinkedIn();
      if(seen){draw();return;}
      if(!first){
        // Nothing to go by: the account the person used last in Chrome.
        const run=++turn;gmailBusy='checking';draw();
        const now=await chromeGmail(config,'',false);
        if(run!==turn || signal.aborted)return;
        wanted=now.accounts[0] || '';
      }
      await checkGmail();
    },
    close(){open=false;turn++;gmailBusy='';stopChoosing?.abort();},
    /** Right before the start: Chrome may have changed since. */
    async confirm(){
      if(!on)return true;
      if(!ready())return false;
      if(seen.able)await checkGmail();
      return ready();
    }
  };
}
