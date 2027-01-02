import { milestone } from './student-pilot.js';
import { extensionMessage } from './browser-connection.js';
import { applyUrl, fillable, formOnly, isFor } from './auto-apply-sites.js';
import { el } from './ui.js';
import { api } from './api.js';
import { leaveAgreements } from './agreements.js';
import { keepWorkHistory } from './work-history.js';
import { startDates } from './start-date.js';
import { applicationOutcome, creditPrices, creditsLeft } from './credit-prices.js';

export { applyUrl, fillable, formOnly };
export const MOST=50;
export const STATE={queued:['Waiting','muted'],applying:['Filling in',null],advancing:['Filling in',null],attention:['Needs you','warn'],stopped:['Needs you','warn'],review:['Ready to submit','good'],
  confirming:['Check receipt','warn'],uncertain:['Check receipt','warn'],submitted:['Applied','good']};
const plural=(n,one,many)=>n+' '+(n===1?one:many);

// The person's applications in Orbit for Chrome. The extension fills them in on
// this computer; the page only starts them and shows how far they are. What a
// form still asks is said and answered at the form itself.
export function autoApply(ctx,{changed=()=>{},submitted=()=>{}}={}){
  const id=ctx.config.extensionId || '',watchers=new Set([changed]);
  const dates=startDates(ctx),kinds=new Map();
  let state=null,support='checking',forms=false,timer;
  const send=(action,extra={})=>extensionMessage(id,'orbit-apply-queue',{action,expectedAccountId:ctx.owner,...extra});

  // The extension knows how each application ended, the account has the
  // credits: what changed is passed on, one message at a time.
  const own='/api/workspace/application-credits',told=new Map();
  let telling=false,quietUntil=0,opened=false;
  async function report(){
    if(!creditPrices(ctx) || telling || !state?.ready || Date.now()<quietUntil)return;
    const now=new Map(state.jobs.map(job=>[job.scope,applicationOutcome(job)]));
    // Taken off the list before it was filled in: its credits are free again.
    for(const [scope,outcome] of told)if(!now.has(scope) && outcome==='open')now.set(scope,'failed');
    const jobs=[...now].filter(([scope,outcome])=>told.get(scope)!==outcome).slice(-200).map(([scope,outcome])=>({scope,outcome}));
    if(opened && !jobs.length)return;
    telling=true;
    try{
      const {charged,released}=await api(own+'/report',{method:'POST',body:{jobs},signal:ctx.signal});
      opened=true;for(const {scope,outcome} of jobs)told.set(scope,outcome);
      if(charged>0)milestone(ctx,'filled');
      if(charged || released)window.dispatchEvent(new Event('orbit:balance-changed'));
    }catch{quietUntil=Date.now()+15000;/* told again with a later look */}
    finally{telling=false;}
  }
  const working=()=>state?.jobs.some(job=>['queued','applying','advancing'].includes(job.status));
  function take(next){
    if(ctx.signal.aborted)return;
    const was=working(),told=()=>JSON.stringify([state?.jobs,state?.notice]),before=told();
    state=next;
    // The extension words this for plans; here it is about credits.
    if(creditPrices(ctx) && /paid plan/i.test(state.notice || ''))state={...state,notice:'You’re out of credits, so Orbit fills in only the simple questions. Add credits, then choose Continue.'};
    void report();
    // The start date follows the form being filled in, and is the usual one again afterwards.
    const filling=state.jobs.find(job=>['applying','advancing'].includes(job.status));
    if(filling)void dates.use({title:filling.title,kind:kinds.get(filling.from)});else if(was && !working())void dates.use(null);
    for(const job of state.jobs)if(job.status==='submitted')submitted(job);
    if(before!==told())for(const watch of watchers)watch();
    clearTimeout(timer);
    if(state.jobs.length)timer=setTimeout(()=>void refresh(),state.jobs.some(job=>['queued','applying','advancing','confirming'].includes(job.status))?2000:8000);
  }
  async function refresh(){
    if(ctx.signal.aborted || document.hidden || support!=='ready')return;
    try{take(await send('status'));}catch{/* the extension restarts or was removed */clearTimeout(timer);timer=setTimeout(()=>void refresh(),8000);}
  }
  // Older versions of the extension cannot take roles from this page.
  async function check(){
    await null;
    try{const ping=await extensionMessage(id,'orbit-installed-ping');forms=ping.applyForms===1;support=ping.applyQueue===1?'ready':'old';}catch{support='none';}
    if(support==='ready'){void leaveAgreements(ctx).catch(()=>{});void keepWorkHistory(ctx);await refresh();}
    if(!ctx.signal.aborted)for(const watch of watchers)watch();
  }
  ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  document.addEventListener('visibilitychange',()=>void (support==='ready'?refresh():check()),{signal:ctx.signal});
  const checked=check();
  return {check,checked,watch:watch=>watchers.add(watch),
    // Something is being filled in or waits for the person.
    active:()=>state?.jobs.some(job=>!['submitted','confirming','uncertain'].includes(job.status))===true,support:()=>support,ready:()=>support==='ready' && state?.ready===true,jobs:()=>state?.jobs || [],
    // Without the extension nothing is wrong yet: the setup installs the newest one.
    takes:url=>!formOnly(url) || forms || !['ready','old'].includes(support),
    of:role=>state?.jobs.find(job=>isFor(job.from,role)),
    open:job=>send('open',{scope:job.scope}).then(take),act:(action,scope)=>send(action,{scope}).then(take),notice:()=>state?.notice || '',
    // Called straight from a click: Chrome shows its question only then.
    async start(roles){
      const starting=send('start',{roles:roles.map(({url,title})=>({url,title}))});
      for(const role of roles)if(role.kind)kinds.set(role.url,role.kind);
      if(!working())void dates.use(roles[0]);
      let reply=await starting;
      const added=new Set((reply.results || []).filter(item=>item.added).map(item=>item.from)),jobs=reply.jobs.filter(job=>added.has(job.from));
      if(creditPrices(ctx) && jobs.length)try{
        await api(own+'/hold',{method:'POST',body:{jobs:jobs.map(job=>job.scope)},signal:ctx.signal});
        for(const job of jobs)told.set(job.scope,'open');
        window.dispatchEvent(new Event('orbit:balance-changed'));
      }catch(error){
        // Only a clear no stops them. Without an answer, each is charged once filled in.
        if(error.status===402){
          for(const job of jobs)reply=await send('remove',{scope:job.scope}).catch(()=>reply);
          take(reply);window.dispatchEvent(new Event('orbit:balance-changed'));throw error;
        }
      }
      take(reply);return reply;
    }};
}

// The line above the role list: what is ticked, and the one button that starts.
export function autoApplyBar(ctx,queue,{selected,clear,started,setup,kindOf=()=>''}){
  const text=el('p',{role:'status'}),go=el('button',{type:'button',class:'primary'}),none=el('button',{type:'button',class:'followup-quiet',onclick:()=>{note='';clear();}},'Clear');
  const node=el('div',{class:'auto-apply-bar'},text,none,go);
  const progress=()=>el('button',{type:'button',class:'sheet-link',onclick:()=>window.dispatchEvent(new Event('orbit:apply-run'))},'See progress');
  let note='',busy=false,waiting=false;
  function draw(){
    const count=selected().length,each=creditPrices(ctx)?.application,left=creditsLeft(ctx),short=Boolean(each && left!==null && count*each>left);
    go.textContent=busy?'Starting…':count?'Auto apply to '+plural(count,'role','roles'):'Auto apply';
    go.disabled=busy || !count || short;none.hidden=!count || busy;
    text.replaceChildren(...(note?[].concat(note):short?[plural(count,'role costs','roles cost')+' '+count*each+' credits, and you have '+left.toLocaleString()+'. ',el('a',{class:'sheet-link',href:'#plans'},'Get credits')]:
      each?[count?(count>=MOST?'That is the most at a time. ':'')+'Up to '+count*each+' credits. You pay only for forms Orbit fills in. It stops before Submit.':
        'Tick the roles you want. Orbit fills in each form for '+each+' credits, and you check and submit it.']:[count?(count>=MOST?'That is the most at a time. ':'')+'Orbit fills in the forms and stops before Submit.':'Tick the roles you want. Orbit fills in each form, and you check and submit it.']));
  }
  async function start(){
    const roles=selected();
    if(busy || !roles.length)return;
    note='';
    if(queue.support()==='old'){
      // The store updates Orbit by itself: nothing to download, and nothing to ask for.
      note=ctx.config.extensionId && ctx.config.extensionId===ctx.config.storeExtensionId?'Open a role and click Orbit in Chrome’s toolbar to fill it in. Starting from this list comes with the next update, which Chrome installs by itself.':
        'Update Orbit for Chrome to start from this list. Until then, open a role and choose Apply in the extension.';
      return draw();
    }
    // The setup takes over once; afterwards the ticked roles start by themselves.
    if(!queue.ready()){waiting=true;setup();return;}
    busy=true;
    const running=queue.start(roles.map(role=>({url:applyUrl(role),title:(role.title+' at '+role.company).slice(0,300),kind:role.list || kindOf()})));
    draw();
    try{
      const reply=await running;
      if(ctx.signal.aborted)return;
      if(reply.denied)note='Chrome needs your OK to open employer sites. Choose Auto apply again, then Allow.';
      else{
        const added=reply.results.filter(item=>item.added),failed=reply.results.filter(item=>!item.added);
        note=[(added.length?plural(added.length,'role','roles')+' added. Orbit fills them in one after another. ':'')+
          (failed.length?plural(failed.length,'role was','roles were')+' not added: '+failed[0].reason+' ':''),...(added.length?[progress()]:[])];
        clear();await started(roles.filter(role=>added.some(item=>item.from===applyUrl(role))));
      }
    }catch(error){if(!ctx.signal.aborted)note=/user gesture/i.test(error.message)?'Choose Auto apply once more to start.':error.message;}
    finally{busy=false;draw();}
  }
  go.addEventListener('click',()=>void start());
  window.addEventListener('orbit:apply-guide',async()=>{
    await queue.check();
    const go=waiting && queue.ready();waiting=false;
    if(go && !ctx.signal.aborted)void start();
  },{signal:ctx.signal});
  for(const event of ['orbit:balance-updated','offline','online'])window.addEventListener(event,draw,{signal:ctx.signal});
  queue.watch(draw);draw();
  return {node,draw,touched(){note='';draw();},tell(words){note=words;draw();}};
}
