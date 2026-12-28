import { api } from './api.js';
import { action, area, el, input, link } from './ui.js';
import { dialogShell } from './setup-modal.js';
import { connectChromeForOutreach, extensionMessage, outreachConnection } from './browser-connection.js';
import { applyUrl, autoApply, fillable } from './auto-apply.js';
import { stageMover } from './application-stages.js';
import { firstEmailModal } from './first-email.js';
import { validTaskId } from './task-return.js';
import { isoDay } from './sheet.js';
import { network } from './network.js';
import { applicationTracker } from './application-tracker.js';

const NEXT='/api/workspace/next',TRACKER='/api/workspace/application-tracker';
const FROM={gmail:'Seen in your Gmail',you:'You told Orbit',orbit:'Orbit’s own record',profile:'From your profile'};
const TABS=['network','applications'];
export const homeOffered=ctx=>ctx.config.nextStepEnabled===true;
/** Something in the Tracker changed: what is worth doing next may have changed with it. */
export const recordsChanged=()=>window.dispatchEvent(new Event('orbit:records-changed'));

/** One thing worth doing now, and below it everything it is based on. */
export function home(ctx,{tab='network',show=false}={}){
  const orb=el('orbit-native-orb',{size:72,state:'thinking','aria-hidden':'true'}),voice=el('div',{class:'advisor-voice'}),more=el('div',{class:'advisor-more'});
  const advisor=el('section',{class:'advisor','aria-label':'What to do next','aria-busy':'true'},orb,voice,more);
  const sheets=el('div',{class:'home-tracker'}),page=el('div',{class:'home-page','data-title':'Home'},advisor,sheets);
  const tasks={};
  let state=null,shown=null,heard='',asked=0,busy=false,exploring=false,people=null,timer,opened=null,openedTab='';
  const queue=autoApply(ctx,{changed:()=>drawMore(),submitted:job=>void submitted(job)}),move=stageMover(ctx);

  // ---- Reading -------------------------------------------------------------
  // What Orbit may say about replies depends on whether it can see the mailbox.
  let mail={gmail:'off'};
  async function readMail(){
    try{
      const status=await extensionMessage(ctx.config.extensionId || '','orbit-gmail',{action:'status',accountId:ctx.owner});
      mail=status.on && !status.problem?{gmail:'on',...(status.checkedAt?{checked:new Date(status.checkedAt).toISOString()}:{})}:{gmail:'off'};
    }catch{mail={gmail:'off'};}
  }
  const view=()=>({day:isoDay(),...mail});
  async function refresh(){
    if(ctx.signal.aborted || busy)return;
    const turn=++asked;
    clearTimeout(timer);
    await readMail();
    try{
      const next=await api(NEXT+'?'+new URLSearchParams(view()),{signal:ctx.signal});
      if(turn!==asked || ctx.signal.aborted)return;
      take(next);
    }catch(error){
      if(turn!==asked || ctx.signal.aborted || state)return;
      orb.setAttribute('state','error');advisor.removeAttribute('aria-busy');
      voice.replaceChildren(el('h1',{},'Orbit can’t look at your next step right now.'),el('p',{},error.message),el('div',{class:'advisor-acts'},action('Try again',refresh,true)));
    }
  }
  function take(next){
    const before=JSON.stringify([state?.suggestion,state?.quiet,state?.lost,state?.last]);
    state=next;
    // Somebody Orbit has just found belongs in the sheet below at once.
    if(people!==next.people){people=next.people;void opened?.then(node=>{if(node?.people && node.people()!==people)node.reload();});}
    // A search that is running answers by itself when it is done.
    if(next.working.length && !ctx.signal.aborted)timer=setTimeout(()=>document.hidden?null:void refresh(),6000);
    // What the person is reading or has just worded stays until something real changed.
    if(before===JSON.stringify([next.suggestion,next.quiet,next.lost,next.last]) && voice.childElementCount){drawMore();return;}
    shown=next.suggestion;exploring=false;draw();
    if(next.canPropose && !shown)void propose();
  }
  async function propose(){
    const mine=state;
    mine.canPropose=false;orb.setAttribute('state','thinking');
    const wait=el('p',{class:'advisor-reading',role:'status'},'Orbit is reading your résumé for a place to start…');
    voice.append(wait);
    const {suggestion}=await api(NEXT+'/propose',{method:'POST',body:{},signal:ctx.signal}).catch(()=>({suggestion:null}));
    if(ctx.signal.aborted || state!==mine)return;
    wait.remove();
    if(suggestion && !shown && !busy){shown=suggestion;draw();}else orb.setAttribute('state','idle');
  }

  // ---- Drawing -------------------------------------------------------------
  const quietButton=(label,run,extra={})=>el('button',{type:'button',class:'advisor-quiet',onclick:run,...extra},label);
  function context(){
    if(!state.goal && !state.last)return null;
    return el('p',{class:'advisor-context'},state.goal?'You’re exploring '+state.goal.text+'.':'',state.goal && state.last?' ':'',
      state.last?el('a',{href:state.last.href},state.last.text+'.'):'');
  }
  function draw(){
    advisor.removeAttribute('aria-busy');
    const focused=voice.contains(document.activeElement);
    orb.setAttribute('state',shown?'idle':state.working.length?'working':'idle');
    if(exploring || state.lost && !shown)drawStart();
    else if(shown)drawSuggestion();
    else voice.replaceChildren(...[context(),el('h1',{tabindex:'-1'},state.quiet),state.working.length?null:say(),
      state.working.length?null:el('div',{class:'advisor-acts'},quietButton('I’m not sure what I want to do',explore))].filter(Boolean));
    drawMore();
    if(focused)voice.querySelector('h1')?.focus({preventScroll:true});
  }
  function drawSuggestion(){
    const now=shown,why=el('ul',{class:'advisor-why',id:'advisor-why',hidden:true},...now.why.map(item=>el('li',{},item.text,' ',el('small',{},FROM[item.source]))));
    const reasons=quietButton('Why this?',()=>{why.hidden=!why.hidden;reasons.setAttribute('aria-expanded',String(!why.hidden));},{'aria-expanded':'false','aria-controls':'advisor-why'});
    const yes=el('button',{type:'button',class:'primary advisor-yes',onclick:()=>void accept(now)},now.yes);
    voice.replaceChildren(...[context(),heard?el('p',{class:'advisor-heard',role:'status'},heard):null,el('h1',{tabindex:'-1'},now.title),
      el('p',{class:'advisor-does'},now.does+' ',el('span',{},now.after)),
      el('div',{class:'advisor-acts'},yes,now.fact?el('button',{type:'button',class:'secondary',onclick:()=>void answer(now,now.fact.value)},now.fact.label):null,
        quietButton('Not now',()=>void answer(now,'later')),quietButton('Something else',()=>void answer(now,'no')),reasons),
      why,el('p',{class:'advisor-problem',role:'alert'}),say(),['start','goal','own'].includes(now.kind)?quietButton('I’m not sure what I want to do',explore,{class:'advisor-quiet advisor-unsure'}):null].filter(Boolean));
  }
  // Nobody has to know the name of a job to find out what it is like.
  function explore(){exploring=true;heard='';draw();voice.querySelector('h1').focus({preventScroll:true});}
  function drawStart(){
    voice.replaceChildren(...[el('h1',{tabindex:'-1'},'What would you like to know more about?'),
      el('p',{class:'advisor-does'},'You don’t need a plan. Pick what sounds interesting, and Orbit finds one person who does it every day. You can change your mind afterwards.'),
      el('div',{class:'advisor-curious',role:'group','aria-label':'What sounds interesting'},...state.curious.map(({id,label})=>el('button',{type:'button',onclick:event=>void curious(event.currentTarget,id)},label))),
      el('p',{class:'advisor-problem',role:'alert'}),say('Or say what you’re curious about'),
      exploring && !state.lost?quietButton('Back',()=>{exploring=false;draw();}):null].filter(Boolean));
  }
  async function curious(button,id){
    if(busy)return;
    await work(button,async()=>{
      const {suggestion}=await api(NEXT+'/curious',{method:'POST',body:{id},signal:ctx.signal});
      exploring=false;heard='';shown=suggestion;state.lost=false;draw();voice.querySelector('h1').focus({preventScroll:true});
    });
  }
  function say(placeholder=''){
    const text=input('',{maxlength:400,autocomplete:'off',placeholder:placeholder || (shown?.action.type==='outreach'?'Change it: “only alumni of my school, no email yet”':'Or tell Orbit what you’d rather do'),'aria-label':'Tell Orbit in your own words'});
    const send=el('button',{type:'submit','aria-label':'Tell Orbit',disabled:true},'↑'),form=el('form',{class:'advisor-say'},text,send);
    text.addEventListener('input',()=>{send.disabled=!text.value.trim();});
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const words=text.value.trim(),about=exploring?null:shown;
      if(!words || busy)return;
      await work(send,async()=>{
        const result=await api(NEXT+'/say',{method:'POST',signal:ctx.signal,body:{text:words,title:about?.title || '',view:view(),
          ...(about?{id:about.id}:{}),...(about?.action.type==='outreach'?{scope:about.action.scope}:{})}});
        if('working' in result){state=null;heard='';take(result);return;}
        if(!result.suggestion){problem(result.answer);return;}
        exploring=false;state.lost=false;shown=result.suggestion;heard=result.changed?.length?'Got it: '+result.changed.join(', ')+'.':'';draw();
        const now=shown;
        if(result.go){busy=false;await accept(now);}else voice.querySelector('.advisor-yes')?.focus({preventScroll:true});
      });
    });
    return form;
  }
  function problem(...content){const node=voice.querySelector('.advisor-problem') || voice.appendChild(el('p',{class:'advisor-problem',role:'alert'}));node.replaceChildren(...content);}
  async function work(button,run){
    if(busy)return;
    busy=true;asked++;problem();orb.setAttribute('state','thinking');button.setAttribute('aria-busy','true');
    for(const node of advisor.querySelectorAll('button,input'))node.disabled=true;
    try{await run();}
    catch(error){if(!ctx.signal.aborted)problem(...[].concat(error.nodes || error.message));}
    finally{
      busy=false;button.removeAttribute('aria-busy');
      if(!ctx.signal.aborted){
        for(const node of advisor.querySelectorAll('button,input'))node.disabled=false;
        const send=voice.querySelector('.advisor-say button'),text=voice.querySelector('.advisor-say input');if(send)send.disabled=!text.value.trim();
        if(orb.getAttribute('state')==='thinking')orb.setAttribute('state',shown?'idle':state?.working.length?'working':'idle');
      }
    }
  }
  // What else has a date or waits for the person, one line each.
  function drawMore(){
    if(!state)return;
    const rows=state.others.filter(item=>item.id!==shown?.id).map(item=>el('li',{},el('button',{type:'button',onclick:()=>{shown=item;heard='';exploring=false;draw();voice.querySelector('h1').focus();advisor.scrollIntoView({block:'nearest'});}},item.title)));
    if(shown && state.suggestion && shown.id!==state.suggestion.id && !state.others.some(item=>item.id===state.suggestion.id))rows.unshift(el('li',{},el('button',{type:'button',onclick:()=>{shown=state.suggestion;heard='';exploring=false;draw();}},state.suggestion.title)));
    const jobs=queue.jobs(),count=status=>jobs.filter(job=>status.includes(job.status)).length,forms=n=>n===1?'One form':n+' forms';
    const ready=count(['review']),stuck=count(['attention','stopped']),filling=count(['queued','applying','advancing']);
    if(ready)rows.push(el('li',{},link(forms(ready)+(ready===1?' is':' are')+' filled in. Check and submit.','#auto-apply')));
    if(stuck)rows.push(el('li',{},link(forms(stuck)+(stuck===1?' needs':' need')+' an answer from you.','#auto-apply')));
    if(filling)rows.push(el('li',{class:'is-working'},link('Orbit is filling in '+forms(filling).toLowerCase()+'.','#auto-apply')));
    for(const task of state.working)rows.push(el('li',{class:'is-working'},link(shown?'Orbit is working on: '+task.name:task.name,'#task/'+encodeURIComponent(task.taskId))));
    const next=rows.map(row=>row.textContent).join('\n');
    if(more.dataset.rows===next)return;
    more.dataset.rows=next;
    more.replaceChildren(...(rows.length?[el('h2',{},shown?'Also waiting':'In progress'),el('ul',{role:'list'},...rows)]:[]));
  }

  // ---- Doing ---------------------------------------------------------------
  async function answer(item,value){
    await work(voice.querySelector('.advisor-yes'),async()=>{
      heard='';
      // Said in this conversation only: the next best thing is already known.
      const next=await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:value,view:view()},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      state=null;take(next);voice.querySelector('h1')?.focus({preventScroll:true});
      if(['sent','replied'].includes(value))reloadSheet();
    });
  }
  const DO={
    async outreach(item){
      const task=await startOutreach(ctx,item);
      if(!ctx.signal.aborted)location.hash='task/'+encodeURIComponent(task);
    },
    async email({action:{taskId}}){
      tasks[taskId]??=(await api('/api/workspace/tasks/'+encodeURIComponent(taskId),{signal:ctx.signal})).task;
      const task=tasks[taskId],person=task.people?.find(one=>one.qualification?.status==='matched') || task.people?.[0];
      if(!person)throw Error('This person is no longer in the task.');
      const modal=firstEmailModal(ctx,task,person,{agreed:true,home:()=>{void refresh();reloadSheet();}});page.append(modal.dialog);
    },
    write:item=>writeNote(item),
    async gmail({action:{url}}){window.open(url,'_blank','noopener');},
    async apply(item){await apply(item);},
    async practice({action:{applicationId}}){location.hash='prompter/'+applicationId;},
    async task({action:{taskId}}){location.hash='task/'+encodeURIComponent(taskId);},
    async contact({action:{contactId}}){location.hash='contact/'+encodeURIComponent(contactId);},
    async link({action:{href}}){location.hash=href.replace(/^#/,'');}
  };
  async function accept(item){
    if(item.action.type==='apply'){
      // Chrome shows its question only straight from the click.
      const role={url:item.action.url,company:item.action.company,title:item.action.title},known=queue.of(role);
      if(known)item.running=queue.open(known);
      else if(queue.ready() && fillable(role.url) && queue.takes(role.url))item.running=queue.start([{url:applyUrl(role),title:[role.title,role.company].filter(Boolean).join(' at ').slice(0,300)}]);
      else if(role.url)window.open(role.url,'_blank','noopener');
      item.known=Boolean(known);
    }
    await work(voice.querySelector('.advisor-yes') || orb,()=>DO[item.action.type](item));
  }
  async function apply(item){
    const {running,known,action:{applicationId,url,company,title}}=item;
    delete item.running;delete item.known;
    if(!url && applicationId){const sheet=await openSheet('applications');sheet?.openJob?.(applicationId);throw Error('There is no link to this application yet. Add it here, then Orbit can open it.');}
    const reply=await running;
    if(running && !known){
      if(reply.denied)throw Error('Chrome needs your OK to open the employer’s site. Choose “'+item.yes+'” again, then Allow.');
      const refused=(reply.results || []).find(one=>!one.added);
      if(refused)throw Error(refused.reason);
    }
    const jobs=(await api(TRACKER,{signal:ctx.signal})).applications || [];
    let job=jobs.find(one=>applicationId?one.id===applicationId:one.company===company && one.title===title);
    if(!job){
      job={id:crypto.randomUUID(),company,title,url,location:'',stage:'saved',deadline:item.due || '',appliedOn:'',notes:''};
      const {id,...record}=job;await api(TRACKER+'/'+id,{method:'PUT',body:record,signal:ctx.signal});
    }
    await move(job,'applying');
    reloadSheet();
    const name=company || title;
    heard=running?'Orbit is on the form for '+name+'. It stops before Submit.':'The form for '+name+' is open in a new tab. Click the Orbit icon there and choose Apply to fill it in.';
    await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:'later',view:view()},signal:ctx.signal}).then(next=>{
      const words=heard;state=null;shown=null;take(next);if(!voice.querySelector('.advisor-heard'))voice.prepend(el('p',{class:'advisor-heard',role:'status'},words));heard='';
    });
  }
  async function submitted(job){
    if(!job.title)return;
    const jobs=(await api(TRACKER,{signal:ctx.signal}).catch(()=>({}))).applications || [],known=jobs.find(one=>[one.title,one.company].filter(Boolean).join(' at ')===job.title && ['saved','applying'].includes(one.stage));
    if(!known)return;
    await move(known,'applied',isoDay(job.finishedAt || undefined));reloadSheet();void refresh();
  }
  // A few sentences to start from. They go into Gmail by the person's own hand.
  async function writeNote(item){
    const {contactId,mode}=item.action,note=await api(NEXT+'/message?'+new URLSearchParams({contactId,mode}),{signal:ctx.signal});
    if(ctx.signal.aborted)return;
    const text=area(note.text,{rows:11,maxlength:4000,'aria-label':'Your message to '+note.name}),status=el('p',{class:'advisor-problem',role:'status'});
    const dialog=el('dialog',{class:'followup-panel note-panel','aria-label':'Your message to '+note.name});
    const close=()=>dialog.close();
    const go=action(note.url?'Copy and open in Gmail':'Copy the text',async()=>{
      try{await navigator.clipboard.writeText(text.value);}catch{text.focus();text.select();status.textContent='Copy the marked text, then open Gmail.';}
      if(note.url)window.open(note.url,'_blank','noopener');
      after.hidden=false;go.textContent=note.url?'Copy and open again':'Copy again';
      if(!status.textContent)status.textContent='Copied. Paste it into your conversation with '+note.name+'.';
    });
    const day=input('',{type:'date',min:isoDay()});
    const after=el('div',{class:'note-after',hidden:true},action('I sent it',async()=>{await finish('done');},true),
      mode==='reply'?el('label',{},'Did you agree on a day?',day):null);
    async function finish(value){
      if(day.value)await api('/api/tracker/contacts/'+encodeURIComponent(contactId)+'/progress',{method:'PUT',body:{field:'call',value:'scheduled',on:day.value},signal:ctx.signal});
      const next=await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:value,view:view()},signal:ctx.signal});
      dialog.close();if(ctx.signal.aborted)return;
      state=null;heard='';take(next);reloadSheet();
    }
    dialog.append(el('header',{},el('h2',{},'To '+note.name),el('button',{type:'button',class:'followup-close','aria-label':'Close',onclick:close},'×')),
      el('div',{class:'followup-panel-body'},el('p',{class:'muted'},note.note),text,status,el('div',{class:'tracker-actions'},go,after)));
    dialog.addEventListener('close',()=>dialog.remove());
    ctx.signal.addEventListener('abort',()=>dialog.remove(),{once:true});
    page.append(dialog);dialog.showModal();
  }

  // ---- The Tracker below ----------------------------------------------------
  function openSheet(next){
    openedTab=next;
    const choose=to=>{history.replaceState(history.state,'',location.pathname+location.search+'#home/'+to);openSheet(to);};
    const work=next==='applications'?applicationTracker(ctx,{home:choose}):network(ctx,{home:choose});
    opened=Promise.resolve(work).then(node=>{if(openedTab===next && !ctx.signal.aborted)sheets.replaceChildren(node);return node;})
      .catch(error=>{if(!ctx.signal.aborted)sheets.replaceChildren(el('div',{class:'network-page contacts-list'},el('p',{role:'alert'},'Your Tracker could not load. '+error.message),action('Try again',()=>openSheet(next),true)));});
    return opened;
  }
  const reloadSheet=()=>{void opened?.then(node=>node?.reload?.());};

  let soon;
  window.addEventListener('orbit:records-changed',()=>{clearTimeout(soon);soon=setTimeout(()=>void refresh(),400);},{signal:ctx.signal});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();},{signal:ctx.signal});
  ctx.signal.addEventListener('abort',()=>{clearTimeout(timer);clearTimeout(soon);},{once:true});
  void refresh();
  const ready=openSheet(TABS.includes(tab)?tab:'network');
  if(show)page.arrive=()=>ready.then(()=>sheets.scrollIntoView({block:'start'}));
  return page;
}

/** Starts what was agreed on, once. The same yes always has the same request. */
async function startOutreach(ctx,item){
  const {scope}=item.action,signal=ctx.signal,begin=()=>api(NEXT+'/start',{method:'POST',body:{id:item.id,scope},signal});
  let started=await begin();
  if(started.taskId)return started.taskId;
  const {goal,name,requestId}=started,trouble=(message,label,href)=>Object.assign(Error(message),{nodes:[message+' ',link(label,href)]});
  let task;
  try{
    if(scope.delivery==='draft'){
      const defaults=await api('/api/workspace/outreach-defaults',{signal}),attach=defaults.outreach?.attachResume===true && defaults.resume?.version;
      let releaseId;try{({releaseId}=await extensionMessage(ctx.config.extensionId || '','orbit-installed-ping'));}catch{/* the task page asks for Chrome */}
      ({task}=await api('/api/workspace/goal-tasks',{method:'POST',signal,body:{goal,requestId,name,emailDelivery:{mode:'draft',targetCount:scope.count},
        outreach:{emailTemplate:defaults.outreach?.emailTemplate ?? null,attachResume:Boolean(attach)},...(attach?{resumeVersion:defaults.resume.version}:{}),...(releaseId?{releaseId}:{})}}));
    }else{
      let chrome=await outreachConnection(ctx,'research');
      if(!chrome.ready){
        // The yes was for looking on LinkedIn, so Orbit opens its own window there.
        const opened=await connectChromeForOutreach(ctx).catch(error=>{throw signal.aborted?error:trouble(error.message,'Set up Chrome','#settings/outreach/chrome');});
        if(opened==='sign_in')throw Error('Sign in to LinkedIn in the window Orbit opened, then press the button again.');
        for(let n=0;n<8 && !chrome.ready && opened==='ready';n++){
          if(n)await new Promise(resolve=>setTimeout(resolve,1000));
          signal.throwIfAborted();chrome=await outreachConnection(ctx,'research');
        }
      }
      if(!chrome.ready)throw trouble(chrome.message,'Set up Chrome','#settings/outreach/chrome');
      const plan=await api('/api/workspace/plan',{method:'POST',signal,body:{goal,requestedAction:'people_research',targetCount:scope.count}});
      if(plan.requestedAction!=='people_research' || plan.targetCount!==scope.count || !plan.planSignature)throw Error('Orbit could not plan this search. Say it a little differently.');
      ({task}=await api('/api/workspace/tasks',{method:'POST',signal,body:{goal,name,requestId,query:plan.query,qualificationCriteria:plan.qualificationCriteria,planSignature:plan.planSignature,requestedAction:plan.requestedAction,targetCount:plan.targetCount}}));
    }
  }catch(error){
    if(error.status===402)throw trouble('There aren’t enough credits for this.','Get credits','#plans');
    // The first answer was lost, but the task is there.
    if(error.status!==409)throw error;
    started=await begin();
    if(!started.taskId)throw error;
    return started.taskId;
  }
  if(!validTaskId(task?.id))throw trouble('Orbit did not confirm the task.','Check task history','#history');
  window.dispatchEvent(new Event('orbit:balance-changed'));
  return task.id;
}
