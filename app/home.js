import { lesson, PRACTICE } from './practice-interview.js';
import { api } from './api.js';
import { action, announce, area, el, input, link } from './ui.js';
import { glyph } from './navigation.js';
import { orbitMap } from './orbit-map.js';
import { resumeUpload } from './profile-pages.js';
import { dialogShell } from './setup-modal.js';
import { connectChromeForOutreach, extensionMessage, outreachConnection } from './browser-connection.js';
import { applyUrl, autoApply, fillable } from './auto-apply.js';
import { stageMover } from './application-stages.js';
import { firstEmailModal } from './first-email.js';
import { validTaskId } from './task-return.js';
import { isoDay } from './sheet.js';
import { network } from './network.js';
import { bubbleField, bubblesOf } from './bubbles.js';
import { seasonStrip } from './season.js';
import { applicationTracker } from './application-tracker.js';

const NEXT='/api/workspace/next',TRACKER='/api/workspace/application-tracker';
const FROM={gmail:'Seen in your Gmail',you:'You told me',profile:'From your profile',resume:'From your résumé'};
// Which of the three tools a step belongs to.
const toolOf=({kind,action})=>['practice','interview'].includes(kind)?'copilot':['apply','watch'].includes(action.type) || kind==='role'?'apply':'outreach';
const DIRECTIONS=['start','goal','own'];
const TABS=['network','applications'];
export const homeOffered=ctx=>ctx.config.nextStepEnabled===true;
/** Something in the Tracker changed: what is worth doing next may have changed with it. */
export const recordsChanged=()=>window.dispatchEvent(new Event('orbit:records-changed'));

/** One thing worth doing now, and below it everything it is based on. */
export function home(ctx,{tab='network',show=false}={}){
  const map=orbitMap(),orb=map.orb,voice=el('div',{class:'advisor-voice'}),know=el('div',{class:'advisor-know'}),more=el('div',{class:'advisor-more'});
  const advisor=el('section',{class:'advisor','aria-label':'Your agent','aria-busy':'true'},voice,el('div',{class:'advisor-side'},map.node,know));
  const season=el('div',{class:'home-season',hidden:true}),ready=el('div',{class:'home-interview'}),sheets=el('div',{class:'home-tracker'}),page=el('div',{class:'home-page','data-title':'Home'},advisor,season,ready,sheets);
  const tasks={};
  let state=null,shown=null,heard='',asked=0,busy=false,exploring=false,path=null,people=null,timer,opened=null,openedTab='',judging=false,read=false,bubbles=null;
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
  const view=()=>({day:isoDay(),zone:Intl.DateTimeFormat().resolvedOptions().timeZone,...mail});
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
      voice.replaceChildren(el('h1',{},'I can’t look at your next step right now.'),el('p',{},error.message),el('div',{class:'advisor-acts'},action('Try again',refresh,true)));
    }
  }
  function take(next){
    const told=from=>JSON.stringify([from?.suggestion,from?.brief,from?.lost,from?.directions,from?.ask,from?.you,from?.thinking,from?.season,from?.interview]),before=told(state);
    state=next;
    // Somebody Orbit has just found belongs in the sheet below at once.
    if(people!==next.people){people=next.people;void opened?.then(node=>{if(node?.people && node.people()!==people)node.reload();});}
    // A search that is running answers by itself when it is done.
    if(next.working.length && !ctx.signal.aborted)timer=setTimeout(()=>document.hidden?null:void refresh(),6000);
    // What the person is reading or has just worded stays until something real changed.
    if(before===told(next) && voice.childElementCount){drawMore();drawMap();return;}
    shown=next.suggestion;exploring=false;draw();
    advise();
    if(next.thinking || next.reading && !read)void judge();
    else if(next.canPropose)void propose();
  }
  // What matters today is weighed up once, with the season, the résumé and everything under way in view.
  async function judge(){
    if(judging)return;
    judging=true;read=true;
    try{
      const next=await api(NEXT+'/plan',{method:'POST',body:{view:view()},signal:ctx.signal});
      judging=false;
      if(ctx.signal.aborted)return;
      // Somebody who is in the middle of something is not interrupted.
      if(busy){void refresh();return;}
      asked++;clearTimeout(timer);take(next);
    }catch(error){
      judging=false;
      if(ctx.signal.aborted || !state)return;
      state.thinking=false;state.reading=false;draw();
      if(!shown)problem('I could not finish that thought. ',quietButton('Try again',()=>{state=null;void refresh();}));
    }
  }
  async function propose(){
    const mine=state;
    mine.canPropose=false;
    const wait=voice.querySelector('.advisor-reading');
    if(wait)wait.hidden=false;
    const {directions}=await api(NEXT+'/propose',{method:'POST',body:{},signal:ctx.signal}).catch(()=>({}));
    if(ctx.signal.aborted || state!==mine)return;
    if(wait)wait.hidden=true;
    if(!directions?.length)return;
    state.directions=directions;
    // Nothing moves under somebody who has already chosen.
    if(choosing() && !busy && !path)draw();
  }

  // ---- Drawing -------------------------------------------------------------
  const quietButton=(label,run,extra={})=>el('button',{type:'button',class:'advisor-quiet',onclick:run,...extra},label);
  const choosing=()=>exploring || !state.thinking && !asksYear() && state.lost && (!shown || shown.id.startsWith('idea:'));
  const focusMove=()=>voice.querySelector('.move-title')?.focus({preventScroll:true});
  function draw(){
    advisor.removeAttribute('aria-busy');
    const focused=voice.contains(document.activeElement);
    orb.setAttribute('state',state.thinking?'thinking':state.working.length?'working':'idle');
    voice.replaceChildren(...[el('h1',{},state.you.name?'Hi, '+state.you.name+'.':'Hi.'),
      el('p',{class:'advisor-brief'},...state.brief.flatMap(({text,href})=>[href?el('a',{href},text):text,' '])),
      heard?el('p',{class:'advisor-heard',role:'status'},heard):null,
      choosing()?drawPaths():asksYear()?drawYear():shown?drawMove():state.thinking?drawThinking():null,more,say()].filter(Boolean));
    drawKnow();drawMore();drawMap();drawSeason();drawInterview();
    if(focused)focusMove();
  }
  function drawMap(){
    const move=choosing()?path || state.directions[0]:shown;
    map.show(state.orbit,move,choosing()?move?.title || '':move?.action.type==='outreach'?'Next person':move?.kind==='role'?move.action.company:'');
  }
  function drawThinking(){
    const {you,season:now}=state,looking=[now && 'what opens when',you.year && 'your year',you.about || state.reading?'your résumé':you.major && 'your studies'].filter(Boolean).join(', ').replace(/, (?=[^,]*$)/,' and ');
    return el('article',{class:'move is-thinking',role:'status'},el('h2',{class:'move-title',tabindex:'-1'},'Working out what matters for you today'),el('p',{class:'move-does'},'I’m going through '+(looking || 'what I know about you')+'.'),
      el('span',{class:'thinking-lines','aria-hidden':'true'},el('i',{}),el('i',{}),el('i',{})));
  }
  // The season they are in, closest lines of work first.
  let seasonTold='';
  function drawSeason(){
    const next=JSON.stringify(state.season);
    if(next===seasonTold)return;
    seasonTold=next;season.hidden=!state.season;
    if(state.season)season.replaceChildren(seasonStrip(state.season,{watch:roles=>watch(roles).then(()=>{reloadSheet();return true;},error=>{if(!ctx.signal.aborted)announce('I could not note that. '+error.message,true);return false;})}));
  }
  function drawInterview(){
    const app=state.interview,open=href=>()=>DO.link({action:{href}});
    ready.replaceChildren(el('section',{class:'interview-card','aria-label':'Interviews'},el('span',{class:'interview-mark','aria-hidden':'true'},glyph('copilot')),
      el('div',{},el('h2',{},app?'Your interview with '+app.name+' is coming up. I’ll be there.':'Got a HireVue coming up? I’ll be there with you.'),
        el('p',{},'Show me the question and I write your answer from your own résumé, in the way you talk. You just say it.')),
      el('div',{class:'advisor-acts'},el('button',{type:'button',class:'primary',onclick:app?()=>{location.hash='prompter/'+app.applicationId;}:open('#prompter')},app?'Get ready for '+app.name:'I have a HireVue'),
        app?null:quietButton('Try a sample question',()=>{location.hash=PRACTICE.replace(/^#/,'');}))));
  }
  function drawMove(){
    const now=shown,yes=el('button',{type:'button',class:'primary advisor-yes',onclick:()=>void accept(now)},now.yes);
    return el('article',{class:'move','aria-label':'What I suggest'},el('span',{class:'move-tool','aria-hidden':'true'},glyph(toolOf(now))),
      el('h2',{class:'move-title',tabindex:'-1'},now.title),
      el('ul',{class:'move-why',role:'list'},...now.why.map(item=>el('li',{},item.text,FROM[item.source]?el('small',{},FROM[item.source]):null))),
      now.prompt?el('div',{class:'move-task'},el('b',{},'The task I wrote for you'),el('p',{},now.prompt)):null,
      el('p',{class:'move-does'},...(now.prompt?[now.after]:[now.does+' ',el('span',{},now.after)])),
      el('div',{class:'advisor-acts'},yes,now.fact?el('button',{type:'button',class:'secondary',onclick:()=>void answer(now,now.fact.value)},now.fact.label):null,
        el('button',{type:'button',class:'secondary',onclick:()=>void answer(now,'later')},'Not now'),
        quietButton('Something else',()=>DIRECTIONS.includes(now.kind)?explore():void answer(now,'no'))),
      el('p',{class:'advisor-problem',role:'alert'}));
  }
  // Nobody has to know the name of a job to find out what it is like.
  function explore(){exploring=true;heard='';path=null;draw();focusMove();}
  function drawPaths(){
    const {you,goal}=state,go=el('button',{type:'button',class:'primary advisor-yes',onclick:()=>void accept(path || state.directions[0])},'Find me someone');
    const basis=[state.directions.some(({why})=>why[0]?.text.startsWith('Your résumé')) && 'your résumé',you.major && 'your '+you.major+' studies',goal && 'your interest in '+goal.text].filter(Boolean).join(', ').replace(/, (?=[^,]*$)/,' and ');
    const chosen=path || state.directions[0],shownFor=el('p',{class:'move-does'}),rows=state.directions.map(item=>{
      const radio=el('input',{type:'radio',name:'direction',value:item.id,checked:item===chosen});
      radio.addEventListener('change',()=>{path=item;tell();drawMap();});
      return el('label',{},radio,el('span',{class:'path-name'},el('b',{},item.title),item.what?el('small',{class:'path-what'},item.what):null,item.why.length?el('small',{class:'path-why'},item.why[0].text):null),
        item.open?el('span',{class:'path-open'},item.open+(item.open===1?' open role':' open roles')):null);
    });
    const tell=()=>{const item=path || state.directions[0];shownFor.replaceChildren(item.does+' ',el('span',{},item.after));};
    tell();
    return el('article',{class:'move is-choice','aria-label':'What I suggest'},
      el('h2',{class:'move-title',tabindex:'-1'},goal?'Where should I look next?':'Which of these could be you?'),
      el('p',{class:'move-does'},basis?'I picked these from '+basis+'.':'You don’t need a plan. Pick one, and I find somebody who does it every day.'),
      el('p',{class:'advisor-reading',role:'status',hidden:true},'I’m reading your résumé to make these fit you better…'),
      el('fieldset',{class:'paths'},el('legend',{},'Direction'),...rows),shownFor,
      el('div',{class:'advisor-acts'},go,exploring && shown?quietButton('Back',()=>{exploring=false;path=null;draw();focusMove();}):null),
      el('p',{class:'advisor-problem',role:'alert'}));
  }
  // Nothing Orbit could say would be right without this one answer.
  const asksYear=()=>state.ask?.id==='ask:year' && !exploring && !((shown?.rank ?? 0)>=90) && !shown?.id.startsWith('own:') && !heard;
  function drawYear(){
    const {ask}=state,later=quietButton('Later',()=>void tell(later,NEXT+'/answer',{id:ask.id,answer:'later',view:view()}));
    return el('article',{class:'move is-choice','aria-label':'First question'},el('h2',{class:'move-title',tabindex:'-1'},'Which year are you in?'),
      el('p',{class:'move-does'},'What you should do this week depends on it more than on anything else.'),
      el('div',{class:'year-options',role:'group','aria-label':'Your year'},...ask.options.map(({label,value})=>{const pick=el('button',{type:'button',onclick:()=>void tell(pick,NEXT+'/know',{graduationYear:value,view:view()})},label);return pick;})),
      el('div',{class:'advisor-acts'},later),el('p',{class:'advisor-problem',role:'alert'}));
  }
  // What the suggestions rest on, and the one thing that would make them better.
  function drawKnow(){
    const {you,goal}=state,ask=asksYear()?null:state.ask,facts=bubblesOf(you,goal),next=JSON.stringify([facts,ask]);
    if(know.dataset.told===next)return;
    know.dataset.told=next;
    let question=null;
    if(ask){
      const later=quietButton('Later',()=>void tell(later,NEXT+'/answer',{id:ask.id,answer:'later',view:view()}));
      if(ask.options)question=el('div',{class:'know-ask'},el('p',{},ask.text),el('div',{class:'know-options',role:'group','aria-label':ask.text},
        ...ask.options.map(({label,value})=>{const pick=el('button',{type:'button',onclick:()=>void tell(pick,NEXT+'/know',{graduationYear:value,view:view()})},label);return pick;})),later);
      else{
        const upload=resumeUpload(ctx,{onUploaded:()=>{know.dataset.told='';void refresh();}});
        question=el('div',{class:'know-ask'},el('p',{},ask.text),el('div',{class:'know-upload'},upload.row,later),upload.review);
      }
    }
    know.replaceChildren(...[facts.length?el('h2',{},'What I know about you'):null,
      facts.length?bubbles=sameFacts(facts):null,question].filter(Boolean));
  }
  // A new question does not shake up the bubbles.
  let fieldOf='';
  function sameFacts(facts){const next=JSON.stringify(facts);if(!bubbles || next!==fieldOf){fieldOf=next;bubbles=bubbleField(ctx,facts);}return bubbles;}
  const tell=(button,path,body)=>work(button,async()=>{const next=await api(path,{method:'POST',body,signal:ctx.signal});if(ctx.signal.aborted)return;const stay=exploring;take(next);if(stay && !exploring){exploring=true;draw();}});
  function say(){
    const text=input('',{maxlength:400,autocomplete:'off',placeholder:choosing()?'Or tell me what you’re curious about':shown?.action.type==='outreach'?'Change it: “only alumni of my school, no email yet”':'Or tell me what you’d rather do','aria-label':'Tell your agent in your own words'});
    const send=el('button',{type:'submit','aria-label':'Send',disabled:true},'↑'),form=el('form',{class:'advisor-say'},text,send);
    text.addEventListener('input',()=>{send.disabled=!text.value.trim();});
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const words=text.value.trim(),about=choosing()?null:shown;
      if(!words || busy)return;
      await work(send,async()=>{
        const result=await api(NEXT+'/say',{method:'POST',signal:ctx.signal,body:{text:words,title:about?.title || '',view:view(),
          ...(about?{id:about.id}:{}),...(about?.action.type==='outreach'?{scope:about.action.scope}:{})}});
        if('working' in result){state=null;heard='';take(result);return;}
        // A question gets its answer where Orbit speaks. The suggestion stays as it was.
        if(result.told){heard=result.answer;draw();voice.querySelector('.advisor-say input')?.focus({preventScroll:true});return;}
        if(!result.suggestion){problem(result.answer);return;}
        exploring=false;path=null;state.lost=false;shown=result.suggestion;heard=result.changed?.length?'Got it: '+result.changed.join(', ')+'.':'';draw();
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
  function pick(item){shown=item;heard='';exploring=false;path=null;draw();focusMove();advisor.scrollIntoView({block:'nearest'});}
  // What else has a date, waits for the person or is prepared, one line each.
  function drawMore(){
    if(!state)return;
    const row=item=>el('li',{},el('button',{type:'button',onclick:()=>pick(item)},glyph(toolOf(item)),el('span',{},item.title)));
    const now=choosing()?null:shown,items=state.others.filter(item=>item.id!==now?.id);
    if(state.suggestion && now?.id!==state.suggestion.id && !items.some(item=>item.id===state.suggestion.id) && !(choosing() && DIRECTIONS.includes(state.suggestion.kind)))items.unshift(state.suggestion);
    const rows=items.map(row),running=(text,href)=>el('li',{class:'is-working'},el('a',{href},el('i',{'aria-hidden':'true'}),el('span',{},text)));
    const jobs=queue.jobs(),count=status=>jobs.filter(job=>status.includes(job.status)).length,forms=n=>n===1?'One form':n+' forms';
    const ready=count(['review']),stuck=count(['attention','stopped']),filling=count(['queued','applying','advancing']);
    if(ready)rows.push(el('li',{},el('a',{href:'#auto-apply'},glyph('apply'),el('span',{},forms(ready)+(ready===1?' is':' are')+' filled in. Check and submit.'))));
    if(stuck)rows.push(el('li',{},el('a',{href:'#auto-apply'},glyph('apply'),el('span',{},forms(stuck)+(stuck===1?' needs':' need')+' an answer from you.'))));
    if(filling)rows.push(running('I’m filling in '+forms(filling).toLowerCase()+'.','#auto-apply'));
    for(const task of state.working)rows.push(running(task.name,'#task/'+encodeURIComponent(task.taskId)));
    if(!choosing() && !asksYear())rows.push(el('li',{},el('button',{type:'button',onclick:explore},glyph('search'),el('span',{},'Look into another direction'))));
    const next=rows.map(row=>row.textContent).join('\n');
    if(more.dataset.rows===next)return;
    more.dataset.rows=next;
    more.replaceChildren(...(rows.length?[el('h2',{},items.some(item=>item.rank>=50)?'Also waiting for you':'Also ready for you'),el('ul',{role:'list'},...rows)]:[]));
  }

  // ---- Doing ---------------------------------------------------------------
  async function answer(item,value){
    await work(voice.querySelector('.advisor-yes'),async()=>{
      heard='';
      // Said in this conversation only: the next best thing is already known.
      const next=await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:value,view:view()},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      state=null;take(next);focusMove();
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
    async watch(item){
      await watch(item.action.roles);
      const next=await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:'done',view:view()},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      const names=[...new Set(item.action.roles.map(({company})=>company))];
      state=null;take(next);reloadSheet();
      heard=names.length>1?'They’re on your list. I look twice a day and tell you here when one opens.':names[0]+' is on your list. I look twice a day and tell you here when it opens.';draw();heard='';
    },
    async practice({action:{applicationId}}){location.hash='prompter/'+applicationId;},
    async task({action:{taskId}}){location.hash='task/'+encodeURIComponent(taskId);},
    async contact({action:{contactId}}){location.hash='contact/'+encodeURIComponent(contactId);},
    // The first time, a sample question shows how HireVue works.
    async link({action:{href}}){location.hash=(href==='#prompter' && lesson.possible() && !lesson.seen(ctx.owner)?PRACTICE:href).replace(/^#/,'');}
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
  // Not open yet: it waits in the Tracker without an address, and Home says so on the day it opens.
  async function watch(roles){
    const jobs=(await api(TRACKER,{signal:ctx.signal})).applications || [];
    for(const {company,title} of roles){
      if(jobs.some(job=>job.company===company && job.title===title))continue;
      await api(TRACKER+'/'+crypto.randomUUID(),{method:'PUT',signal:ctx.signal,body:{company,title,url:'',location:'',stage:'saved',deadline:'',appliedOn:'',notes:'Not open yet. Orbit is watching for it.'}});
    }
  }
  async function apply(item){
    const {running,known,action:{applicationId,url,company,title}}=item;
    delete item.running;delete item.known;
    if(!url && applicationId){const sheet=await openSheet('applications');sheet?.openJob?.(applicationId);throw Error('There is no link to this application yet. Add it here, then I can open it.');}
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
    if(url && !job.url){
      const record=Object.fromEntries(['company','title','location','stage','deadline','appliedOn'].map(key=>[key,job[key] || '']));
      await api(TRACKER+'/'+job.id,{method:'PUT',signal:ctx.signal,body:{...record,url,deadline:job.deadline || item.due || '',notes:job.notes==='Not open yet. Orbit is watching for it.'?'':job.notes || ''}});job.url=url;
    }
    await move(job,'applying');
    reloadSheet();
    const name=company || title;
    heard=running?'I’m on the form for '+name+'. I stop before Submit.':'The form for '+name+' is open in a new tab. Click the Orbit icon there and choose Apply to fill it in.';
    await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:'later',view:view()},signal:ctx.signal}).then(next=>{
      state=null;shown=null;take(next);heard='';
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
    opened=Promise.resolve(work).then(node=>{if(openedTab===next && !ctx.signal.aborted)sheets.replaceChildren(node);node.advise?.(state?.rows || [],pick);return node;})
      .catch(error=>{if(!ctx.signal.aborted)sheets.replaceChildren(el('div',{class:'network-page contacts-list'},el('p',{role:'alert'},'Your Tracker could not load. '+error.message),action('Try again',()=>openSheet(next),true)));});
    return opened;
  }
  // Each person's next step stands in their own line of the sheet too.
  const advise=()=>{void opened?.then(node=>node?.advise?.(state?.rows || [],pick));};
  const reloadSheet=()=>{void opened?.then(node=>node?.reload?.());};

  let soon;
  window.addEventListener('orbit:records-changed',()=>{clearTimeout(soon);soon=setTimeout(()=>void refresh(),400);},{signal:ctx.signal});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();},{signal:ctx.signal});
  ctx.signal.addEventListener('abort',()=>{clearTimeout(timer);clearTimeout(soon);},{once:true});
  void refresh();
  const loaded=openSheet(TABS.includes(tab)?tab:'network');
  if(show)page.arrive=()=>loaded.then(()=>sheets.scrollIntoView({block:'start'}));
  return page;
}

/** Starts what was agreed on, once. The same yes always has the same request. */
async function startOutreach(ctx,item){
  const {scope}=item.action,signal=ctx.signal,begin=()=>api(NEXT+'/start',{method:'POST',body:{id:item.id,scope},signal});
  let started=await begin();
  if(started.taskId)return started.taskId;
  const {goal,name,requestId}=started,trouble=(message,label,href)=>Object.assign(Error(message),{nodes:[message+' ',link(label,href)]});
  let task;
  // The yes was for looking on LinkedIn, so Orbit connects this Chrome and opens its own window there.
  async function chromeReady(mode){
    let chrome=await outreachConnection(ctx,mode);
    if(chrome.ready)return;
    const opened=await connectChromeForOutreach(ctx).catch(error=>{throw signal.aborted?error:trouble(error.message,'Set up Chrome','#settings/outreach/chrome');});
    if(opened==='sign_in')throw Error('Sign in to LinkedIn in the window Orbit opened, then press the button again.');
    for(let n=0;n<8 && !chrome.ready && opened==='ready';n++){
      if(n)await new Promise(resolve=>setTimeout(resolve,1000));
      signal.throwIfAborted();chrome=await outreachConnection(ctx,mode);
    }
    if(!chrome.ready)throw trouble(chrome.message,'Set up Chrome','#settings/outreach/chrome');
  }
  try{
    if(scope.delivery==='draft'){
      await chromeReady(true);
      const defaults=await api('/api/workspace/outreach-defaults',{signal}),attach=defaults.outreach?.attachResume===true && defaults.resume?.version;
      let releaseId;try{({releaseId}=await extensionMessage(ctx.config.extensionId || '','orbit-installed-ping'));}catch{/* the task page asks for Chrome */}
      ({task}=await api('/api/workspace/goal-tasks',{method:'POST',signal,body:{goal,requestId,name,emailDelivery:{mode:'draft',targetCount:scope.count},
        outreach:{emailTemplate:defaults.outreach?.emailTemplate ?? null,attachResume:Boolean(attach)},...(attach?{resumeVersion:defaults.resume.version}:{}),...(releaseId?{releaseId}:{})}}));
    }else{
      await chromeReady('research');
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
