import { mailCheck } from './mail-check.js';
import { api } from './api.js';
import { action, announce, area, el, input, link } from './ui.js';
import { glyph } from './navigation.js';
import { resumeUpload } from './profile-pages.js';
import { dialogShell } from './setup-modal.js';
import { connectChromeForOutreach, extensionMessage, outreachConnection } from './browser-connection.js';
import { draftAccount } from './gmail-account.js';
import { autoApply } from './auto-apply.js';
import { receiptWriter } from './application-stages.js';
import { callOn, openNote } from './write-note.js';
import { canSend, sendAnswer } from './send-answer.js';
import { firstEmailModal } from './first-email.js';
import { validTaskId } from './task-return.js';
import { isoDay } from './sheet.js';
import { bubbleOrbit } from './bubble-orbit.js';
import { roleStarter } from './apply-role.js';

const NEXT='/api/workspace/next';
const FROM={gmail:'Seen in your Gmail',you:'You told me',profile:'From your profile',resume:'From your résumé'};
// Which of the three tools a step belongs to.
const toolOf=({kind,action})=>['practice','interview'].includes(kind)?'copilot':['apply','watch'].includes(action.type) || kind==='role'?'apply':'outreach';
const DIRECTIONS=['start','goal','own'];
const EXPLORE_CHOICE={key:'explore',title:'Look into another direction',name:'Other paths',icon:'search'};
// Home owns suggestions. The server's role picks can overlap its main plan.
const roleOptions=state=>[...(state?.apply?.picks || []),state?.apply?.soon].filter(Boolean);
const CHOICE_CAPTIONS={apply:'Apply',watch:'Watch',write:'Reply',callon:'Call',gmail:'Gmail draft',email:'Draft email',outreach:'Find people',practice:'HireVue',task:'Review task'};

function orbitChoice(item,orbit,you,direction=false){
  const {action,title}=item;
  const subject=orbit.bodies.find(body=>[item.about,action.applicationId,action.contactId].includes(body.id));
  const scope=action.scope;
  const ownSchool=you.school?.replace(/^New York University$/i,'NYU');
  const namesOwnSchool=ownSchool && title.toLowerCase().includes(ownSchool.toLowerCase());
  const alumni=scope?.people==='alumni' || /\balumni\b/i.test(title);
  const school=scope?.school?.replace(/^New York University$/i,'NYU') || (namesOwnSchool?ownSchool:null);
  const company=action.company || (action.roles?.length===1?action.roles[0].company:null);
  const heading=direction?title:company || subject?.name || (alumni && school?school+' alumni':null);
  const name=heading || (scope?.field?scope.field.replace(/^./,letter=>letter.toUpperCase()):title);
  // Its title is a question. In the small circle the name says enough.
  if(item.kind==='practice' || action.href==='#prompter')return {key:'step:'+item.id,title,name:'HireVue',icon:'copilot',caption:'Start',item,direction};
  const caption=item.kind==='deadline'?'Finish':alumni && action.type==='outreach'?'Outreach':CHOICE_CAPTIONS[action.type];
  const icon=direction?'target':company?'tower':subject?.kind==='person'?'profile':alumni?'campus':toolOf(item);
  return {key:'step:'+item.id,title,name,icon,caption:direction || name===title?null:caption,item,direction};
}

export const homeOffered=ctx=>ctx.config.nextStepEnabled===true;
/** Something in the Tracker changed: what is worth doing next may have changed with it. */
export const recordsChanged=()=>window.dispatchEvent(new Event('orbit:records-changed'));

/** What Orbit may say about replies depends on whether it can see the mailbox. */
async function mailbox(ctx){
  try{
    const status=await extensionMessage(ctx.config.extensionId || '','orbit-gmail',{action:'status',accountId:ctx.owner});
    return status.on && !status.problem?{gmail:'on',...(status.checkedAt?{checked:new Date(status.checkedAt).toISOString()}:{})}:{gmail:'off'};
  }catch{return {gmail:'off'};}
}
export const viewWith=mail=>({day:isoDay(),zone:Intl.DateTimeFormat().resolvedOptions().timeZone,...mail});
/** The next step of everybody in the Tracker, for their own line there. */
export const nextRows=async ctx=>(await nextStep(ctx)).next.rows || [];
/** What Orbit has decided for this person today, for the other pages that show a part of it. */
export async function nextStep(ctx){const view=viewWith(await mailbox(ctx));return {view,next:await api(NEXT+'?'+new URLSearchParams(view),{signal:ctx.signal})};}
// A step chosen in the Tracker is the one Home opens with.
let wanted=null;
export function openStep(item){wanted=item;location.hash='home';}

/** One thing worth doing now. Everything that is written down lives in the Tracker. */
export function home(ctx){
  const focus=bubbleOrbit(previewChoice,ctx.signal),orb=focus.orb;
  const voice=el('div',{class:'advisor-voice'}),know=el('div',{class:'advisor-know'});
  const activity=el('div',{class:'advisor-activity'});
  const tracker=el('nav',{class:'tracker-links','aria-label':'Open Tracker'});
  const list=el('ul',{role:'list'});
  const summary=el('summary',{},'All suggestions');
  const suggestions=el('details',{class:'orbit-suggestions',hidden:true},summary,list);
  const advisor=el('section',{class:'advisor','aria-label':'Your agent','aria-busy':'true'},voice,
    el('div',{class:'advisor-side'},focus.node,el('div',{class:'orbit-nav'},tracker),suggestions,know));
  const page=el('div',{class:'home-page','data-title':'Home'},advisor);
  const tasks={};
  let state=null,shown=null,heard='',asked=0,busy=false,exploring=false,path=null,timer,judging=false,read=false,wished=wanted;
  wanted=null;
  const queue=autoApply(ctx,{changed:()=>drawActivity(),submitted:receiptWriter(ctx,()=>void refresh())}),roles=roleStarter(ctx,queue);

  // ---- Reading -------------------------------------------------------------
  let mail={gmail:'off'};
  const view=()=>viewWith(mail);
  async function refresh(){
    if(ctx.signal.aborted || busy)return;
    const turn=++asked;
    clearTimeout(timer);
    mail=await mailbox(ctx);
    try{
      const next=await api(NEXT+'?'+new URLSearchParams(view()),{signal:ctx.signal});
      if(turn!==asked || ctx.signal.aborted)return;
      take(next);
      // They may have written once more since.
      if(answerOf(shown))void prepare(shown);
    }catch(error){
      if(turn!==asked || ctx.signal.aborted || state)return;
      orb.setAttribute('state','error');advisor.removeAttribute('aria-busy');
      voice.replaceChildren(el('h1',{},'I can’t look at your next step right now.'),el('p',{},error.message),el('div',{class:'advisor-acts'},action('Try again',refresh,true)));
    }
  }
  // Keep the same editor through background updates. Its text belongs to the
  // suggestion being edited, even if the next response promotes another one.
  const editor=say(),field=editor.querySelector('textarea');
  let draftFor='';
  const contextKey=()=>{const item=choosing()?path:shown;return JSON.stringify([item?.id,item?.action?.scope]);};
  field.addEventListener('input',()=>{if(!field.value.trim() || !draftFor)draftFor=field.value.trim()?contextKey():'';});
  // ---- Answers -------------------------------------------------------------
  // What is ready to go out stands here with Send under it, where Orbit for Chrome can send it.
  // null: it cannot, and the text is taken into Gmail by hand.
  const answers=new Map(),preparing=new Set();
  const firstOf=name=>(name || '').trim().split(/\s+/)[0] || 'they';
  const answerOf=item=>item?.action.type==='write'?answers.get(item.id):null;
  async function prepare(item){
    const {id,action:{contactId,mode}}=item,had=answers.get(id);
    if(preparing.has(id) || had?.active())return;
    preparing.add(id);
    let made=null;
    try{
      if(await canSend(ctx)){
        const [note,{sending}]=await Promise.all([api(NEXT+'/message?'+new URLSearchParams({contactId,mode}),{signal:ctx.signal}),
          api(NEXT+'/contact/'+encodeURIComponent(contactId)+'?'+new URLSearchParams(view()),{signal:ctx.signal}).catch(()=>({}))]);
        const key=JSON.stringify(sending?[sending.id]:[note.text,note.last,note.resume]);
        if(had?.key===key)return;
        if(sending || note.url)made={key,...sendAnswer(ctx,{contactId,name:note.name,...(sending?{open:sending}:{note,extra:quietButton('Not now',()=>void answer(item,'later'))}),
          changed:refresh,sent:async()=>{
            answers.delete(id);wished=null;
            heard='Sent. I tell you here when '+firstOf(note.name)+' writes back.';
            if(shown?.id===id)shown=null;
            state={...state,suggestion:null};await refresh();
          }})};
      }
    }catch{if(had)return;}
    finally{preparing.delete(id);}
    if(ctx.signal.aborted || had?.active())return;
    answers.set(id,made);
    if(state && shown?.id===id)draw();
  }
  function drawAnswer(now){
    const ready=answers.get(now.id),[line,...rest]=now.why;
    return el('article',{class:'move is-answer','aria-label':'What I suggest'},
      el('div',{class:'move-head'},el('span',{class:'move-tool'},glyph(toolOf(now)),'Up next'),el('a',{class:'move-person',href:'#contact/'+encodeURIComponent(now.action.contactId)},'So far with '+firstOf((state.orbit.bodies.find(body=>body.id===now.action.contactId) || {name:'them'}).name))),
      el('h2',{class:'move-title',tabindex:'-1'},now.title),
      line?el('p',{class:'move-does'},line.text,rest.length && now.kind!=='reply'?' '+rest[0].text:''):null,
      ready?ready.node:el('span',{class:'thinking-lines','aria-hidden':'true'},el('i',{}),el('i',{}),el('i',{})),
      el('p',{class:'advisor-problem',role:'alert'}));
  }
  function take(next){
    const told=from=>JSON.stringify([from?.suggestion,from?.brief,from?.lost,from?.directions,from?.ask,from?.goal,from?.you,from?.thinking,from?.interview,from?.others,from?.rows,roleOptions(from)]),before=told(state);
    // Keep a valid recommendation in front during background re-ranking.
    // Explicit answers reset state first, releasing the selection.
    const retained=state && shown && [...next.others,...roleOptions(next)].find(item=>item.id===shown.id);
    state=next;
    // A search that is running answers by itself when it is done.
    if(next.working.length && !ctx.signal.aborted)timer=setTimeout(()=>document.hidden?null:void refresh(),6000);
    // An answer that is going out, or may have gone out, stays in view until that is clear.
    if(answerOf(shown)?.active()){drawActivity();drawMap();return;}
    // What the person is reading or has just worded stays until something real changed.
    if(before===told(next) && voice.childElementCount){drawActivity();drawMap();return;}
    const active=wished || retained;
    shown=active && [next.suggestion,...next.others,...roleOptions(next),...next.rows].find(item=>item?.id===active.id) || next.suggestion;
    path=next.directions?.find(item=>item.id===path?.id) || null;
    if(!next.lost && !exploring)path=null;
    exploring=Boolean(exploring && next.directions?.length && (path || field.value));
    draw();
    if(next.thinking || next.reading && !read)void judge();
    else if(next.canPropose)void propose();
  }
  // What matters today is weighed up once, with the season, the résumé and everything under way in view.
  async function judge(){
    if(judging)return;
    const turn=asked;
    judging=true;read=true;
    try{
      const next=await api(NEXT+'/plan',{method:'POST',body:{view:view()},signal:ctx.signal});
      judging=false;
      if(ctx.signal.aborted)return;
      if(turn!==asked){void refresh();return;}
      // Somebody who is in the middle of something is not interrupted.
      if(busy){void refresh();return;}
      asked++;clearTimeout(timer);take(next);
    }catch(error){
      judging=false;
      if(ctx.signal.aborted || !state || turn!==asked)return;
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
  const choosing=()=>state.directions?.length>0 && (exploring || !state.thinking && !asksYear() && state.lost && (!shown || shown.id.startsWith('idea:')));
  const focusMove=()=>voice.querySelector('.move-title')?.focus({preventScroll:true});
  const briefText=parts=>parts.flatMap(({text,href})=>[href?el('a',{href},text):text,' ']);
  function draw(){
    advisor.removeAttribute('aria-busy');
    const focused=voice.contains(document.activeElement),editing=document.activeElement===field,scrolled=field.scrollTop;
    // So does the answer somebody is changing.
    const held=document.activeElement?.matches('.send-answer textarea')?document.activeElement:null,at=held && [held.selectionStart,held.selectionEnd,held.scrollTop];
    const selection=[field.selectionStart,field.selectionEnd,field.selectionDirection];
    field.placeholder=choosing()?'Or tell me what you’re curious about':shown?.action.type==='outreach'?'Change the search or ask Orbit':'Ask Orbit or change the plan';
    orb.setAttribute('state',state.thinking?'thinking':state.working.length?'working':'idle');
    const suggest=shown && !choosing() && !asksYear();
    // A running task can have a follow-up instruction (for example, keep Chrome open).
    const brief=suggest && !state.working.length?state.brief.slice(0,1):state.brief;
    const today=new Date();
    const date=el('time',{class:'advisor-date',datetime:isoDay(today)},today.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'}));
    voice.replaceChildren(...[date,el('h1',{},state.you.name?'Hi, '+state.you.name+'.':'Hi.'),
      brief.length?el('p',{class:'advisor-brief'},...briefText(brief)):null,
      heard?el('p',{class:'advisor-heard',role:'status'},heard):null,
      choosing()?drawPaths():asksYear()?drawYear():shown?drawMove(state.brief.slice(brief.length)):state.thinking?drawThinking():null,editor,activity].filter(Boolean));
    drawKnow();drawActivity();drawMap();
    fitField();
    if(editing){field.focus({preventScroll:true});field.setSelectionRange(...selection);}
    else if(held?.isConnected){held.focus({preventScroll:true});held.setSelectionRange(at[0],at[1]);held.scrollTop=at[2];}
    else if(focused)focusMove();
    field.scrollTop=scrolled;
    // A whole task stands for itself. Only a short remark like “yes” depends on what is shown.
    if(field.value.trim() && field.value.trim().length<=160 && draftFor!==contextKey()){
      problem('Your next step changed. Check your message before sending it.');
      field.addEventListener('input',()=>problem(),{once:true});
    }
  }
  let lastChoices='';
  function drawMap(){
    const {orbit,you}=state,{people,roles}=orbit;
    if(tracker.dataset.counts!==people+','+roles){
      tracker.dataset.counts=people+','+roles;
      tracker.replaceChildren(el('a',{href:'#network'},people===1?'1 person':people+' people'),
        el('a',{href:'#applications'},roles===1?'1 application':roles+' applications'));
    }
    const choosingPath=choosing(),asking=asksYear();
    const move=choosingPath?path || state.directions[0]:asking?null:shown;
    const candidates=choosingPath?state.directions:asking?[]:[state.suggestion,...state.others,...roleOptions(state)];
    const unique=new Map();
    for(const item of candidates)if(item && !unique.has(item.id))unique.set(item.id,item);
    if(move)unique.set(move.id,move);
    const choices=[...unique.values()].map(item=>orbitChoice(item,orbit,you,choosingPath));
    if(!choosingPath && !asking && state.directions?.length)choices.push(EXPLORE_CHOICE);
    const current=move?'step:'+move.id:null;
    focus.show(choices,current);
    const signature=JSON.stringify([choices,current]);
    if(lastChoices===signature)return;
    lastChoices=signature;
    const focused=list.contains(document.activeElement)?document.activeElement.dataset.choice:null;
    suggestions.hidden=choices.length<2;
    summary.textContent='All suggestions ('+choices.length+')';
    list.replaceChildren(...choices.map(choice=>{
      const selected=choice.key===current;
      return el('li',{},el('button',{type:'button','aria-pressed':String(selected),
        'data-choice':choice.key,onclick:()=>previewChoice(choice)},glyph(choice.icon),el('span',{},choice.title),
        selected?el('small',{},'Selected'):null));
    }));
    if(focused && !suggestions.hidden){
      ([...list.querySelectorAll('button')].find(button=>button.dataset.choice===focused) || summary).focus({preventScroll:true});
    }
  }
  function drawThinking(){
    const {you}=state,looking=[you.year && 'what is open for your year',you.about || state.reading?'your résumé':you.major && 'your studies'].filter(Boolean).join(', ').replace(/, (?=[^,]*$)/,' and ');
    return el('article',{class:'move is-thinking',role:'status'},el('h2',{class:'move-title',tabindex:'-1'},'Working out what matters for you today'),el('p',{class:'move-does'},'I’m going through '+(looking || 'what I know about you')+'.'),
      el('span',{class:'thinking-lines','aria-hidden':'true'},el('i',{}),el('i',{}),el('i',{})));
  }
  function drawMove(context){
    if(shown.action.type==='write' && answers.get(shown.id)!==null){
      if(!answers.has(shown.id))void prepare(shown);
      return drawAnswer(shown);
    }
    const now=shown,deadline=now.kind==='deadline' && now.action.type==='apply';
    const yes=el('button',{type:'button',class:'primary advisor-yes',onclick:()=>void accept(now)},now.yes);
    const title=deadline?now.title.replace(/ Finish that application first\?$/,''):now.title;
    // Only shorten the known prefill disclosure. Always keep the server's fee and any new conditions.
    const prefill=deadline && now.does==='I open this one form and fill in what I know about you.' && !now.prompt;
    const after=prefill?now.after.replace('I stop before the last button. You check everything and submit it yourself.','You review and submit.')
      .replace(/(\d+) credits for a form I have not filled in before\.$/,'$1 credits on first fill.'):now.after;
    const why=el('div',{class:'move-details',hidden:true,id:'move-reasons'},
      now.why.length?el('ul',{class:'move-why',role:'list'},...now.why.map(item=>el('li',{},item.text,FROM[item.source]?el('small',{},FROM[item.source]):null))):null,
      context.length?el('p',{class:'move-does'},...briefText(context)):null);
    const whyButton=el('button',{type:'button','aria-expanded':'false','aria-controls':'move-reasons',class:'move-explain',onclick:()=>{
      why.hidden=!why.hidden;
      whyButton.setAttribute('aria-expanded',String(!why.hidden));
    }},'Why this?');
    return el('article',{class:'move','aria-label':'What I suggest'},
      el('div',{class:'move-head'},el('span',{class:'move-tool'},glyph(toolOf(now)),deadline && now.action.title || 'Up next'),
        now.why.length || context.length?whyButton:null),
      el('h2',{class:'move-title',tabindex:'-1'},title),why,
      now.prompt?el('div',{class:'move-task'},el('b',{},'The task I wrote for you'),el('p',{},now.prompt)):null,
      el('p',{class:'move-does'},...(now.prompt?[after]:[prefill?'I’ll prefill the form. ':now.does+' ',el('span',{},after)])),
      el('div',{class:'advisor-acts'},yes,now.fact?el('button',{type:'button',class:'secondary',onclick:()=>void answer(now,now.fact.value)},now.fact.label):null,
        el('button',{type:'button',class:'secondary',onclick:()=>void answer(now,'later')},'Not now'),
        quietButton('Something else',()=>DIRECTIONS.includes(now.kind)?explore():void answer(now,'no'))),
      el('p',{class:'advisor-problem',role:'alert'}));
  }
  // Nobody has to know the name of a job to find out what it is like.
  function explore(){wished=null;exploring=true;heard='';path=null;draw();focusMove();}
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
  const asksYear=()=>state.ask?.id==='ask:year' && !exploring && !wished && !((shown?.rank ?? 0)>=90) && !shown?.id.startsWith('own:') && !heard;
  function drawYear(){
    const {ask}=state,later=quietButton('Later',()=>void tell(later,NEXT+'/answer',{id:ask.id,answer:'later',view:view()}));
    return el('article',{class:'move is-choice','aria-label':'First question'},el('h2',{class:'move-title',tabindex:'-1'},'Which year are you in?'),
      el('p',{class:'move-does'},'What you should do this week depends on it more than on anything else.'),
      el('div',{class:'year-options',role:'group','aria-label':'Your year'},...ask.options.map(({label,value})=>{const pick=el('button',{type:'button',onclick:()=>void tell(pick,NEXT+'/know',{graduationYear:value,view:view()})},label);return pick;})),
      el('div',{class:'advisor-acts'},later),el('p',{class:'advisor-problem',role:'alert'}));
  }
  // Ask for missing information without adding profile facts to the task orbit.
  function drawKnow(){
    const ask=asksYear()?null:state.ask,next=JSON.stringify(ask);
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
    know.replaceChildren(...(question?[question]:[]));
  }
  const tell=(button,path,body)=>work(button,async()=>{const next=await api(path,{method:'POST',body,signal:ctx.signal});if(ctx.signal.aborted)return;const stay=exploring;take(next);if(stay && !exploring){exploring=true;draw();}});
  function say(){
    const text=area('',{rows:1,maxlength:8000,autocomplete:'off',enterkeyhint:'send','aria-label':'Tell your agent in your own words'});
    const send=el('button',{type:'submit','aria-label':'Send',disabled:true},'↑'),form=el('form',{class:'advisor-say'},text,send);
    text.addEventListener('input',()=>{send.disabled=!text.value.trim();fitField();});
    // Enter sends, Shift and Enter starts a new line. Enter that picks a Chinese word does neither.
    text.addEventListener('keydown',event=>{
      if(event.key!=='Enter' || event.shiftKey || event.altKey || event.isComposing || event.keyCode===229)return;
      event.preventDefault();form.requestSubmit();
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const words=text.value.trim(),about=choosing()?path:shown;
      const preview=choosing() || draftFor!==contextKey();
      if(!words || busy)return;
      await work(send,async()=>{
        const result=await api(NEXT+'/say',{method:'POST',signal:ctx.signal,body:{text:words,title:about?.title || '',view:view(),
          ...(about?{id:about.id}:{}),...(about?.action.type==='outreach'?{scope:about.action.scope}:{})}});
        // A task written out in full is not a remark about the suggestion: Outreach reads all of it and shows it before it starts.
        if(result.move==='task'){
          sessionStorage.setItem('orbit.web.reuse.'+ctx.owner,result.goal);
          sessionStorage.setItem('orbit.web.reuse-review.'+ctx.owner,'true');
          location.hash='outreach';return;
        }
        if('working' in result || result.told || result.suggestion){text.value='';draftFor='';fitField();}
        if('working' in result){state=null;heard=result.move==='later'?'Paused. Nothing was started.':'';take(result);return;}
        // A question gets its answer where Orbit speaks. The suggestion stays as it was.
        if(result.told){heard=result.answer;draw();voice.querySelector('.advisor-say textarea')?.focus({preventScroll:true});return;}
        if(!result.suggestion){problem(result.answer);return;}
        exploring=false;path=null;state.lost=false;shown=result.suggestion;heard=result.changed?.length?'Got it: '+result.changed.join(', ')+'.':'';draw();
        const now=shown;
        if(result.go && !preview){busy=false;await accept(now);}else voice.querySelector('.advisor-yes')?.focus({preventScroll:true});
      });
    });
    return form;
  }
  // Grows with the words, up to a third of the screen. After that it scrolls.
  function fitField(){
    if(!field.isConnected)return;
    field.style.height='auto';
    field.style.height=Math.min(field.scrollHeight+2,Math.max(140,Math.round(innerHeight*.34)))+'px';
  }
  window.addEventListener('resize',()=>fitField(),{signal:ctx.signal});
  function problem(...content){const node=voice.querySelector('.advisor-problem') || voice.appendChild(el('p',{class:'advisor-problem',role:'alert'}));node.replaceChildren(...content);}
  async function work(button,run){
    if(busy)return;
    busy=true;asked++;problem();orb.setAttribute('state','thinking');button.setAttribute('aria-busy','true');
    for(const node of advisor.querySelectorAll('button,input,textarea'))node.disabled=true;
    try{await run();}
    catch(error){if(!ctx.signal.aborted)problem(...[].concat(error.nodes || error.message));}
    finally{
      busy=false;button.removeAttribute('aria-busy');
      if(!ctx.signal.aborted){
        for(const node of advisor.querySelectorAll('button,input,textarea'))node.disabled=false;
        answerOf(shown)?.draw();
        const send=voice.querySelector('.advisor-say button'),text=voice.querySelector('.advisor-say textarea');if(send)send.disabled=!text.value.trim();
        if(orb.getAttribute('state')==='thinking')orb.setAttribute('state',shown?'idle':state?.working.length?'working':'idle');
      }
    }
  }
  function pick(item){wished=null;shown=item;heard='';exploring=false;path=null;draw();focusMove();voice.querySelector('.move-title')?.scrollIntoView({block:'nearest'});}
  function previewChoice(choice){
    if(busy)return;
    if(choice===EXPLORE_CHOICE){explore();return;}
    if(choice.direction){
      path=choice.item;
      draw();focusMove();
      voice.querySelector('.move-title')?.scrollIntoView({block:'nearest'});
    }else pick(choice.item);
  }

  // Existing work stays visible below the editor.
  let lastRows='';
  function drawActivity(){
    if(!state)return;
    const active=[],running=(text,href)=>el('li',{class:'is-working'},el('a',{href},el('i',{'aria-hidden':'true'}),el('span',{},text)));
    const jobs=queue.jobs(),count=status=>jobs.filter(job=>status.includes(job.status)).length,forms=n=>n===1?'One form':n+' forms';
    const ready=count(['review']),stuck=count(['attention','stopped']),filling=count(['queued','applying','advancing']);
    if(ready)active.push(el('li',{},el('a',{href:'#auto-apply'},glyph('apply'),el('span',{},forms(ready)+(ready===1?' is':' are')+' filled in. Check and submit.'))));
    if(stuck)active.push(el('li',{},el('a',{href:'#auto-apply'},glyph('apply'),el('span',{},forms(stuck)+(stuck===1?' needs':' need')+' an answer from you.'))));
    if(filling)active.push(running('I’m filling in '+forms(filling).toLowerCase()+'.','#auto-apply'));
    for(const task of state.working)active.push(running(task.name,'#task/'+encodeURIComponent(task.taskId)));
    const next=JSON.stringify(active.map(row=>[row.textContent,row.querySelector('a')?.hash]));
    if(lastRows===next)return;
    lastRows=next;
    activity.replaceChildren(...(active.length?[el('ul',{role:'list'},...active)]:[]));
  }

  // ---- Doing ---------------------------------------------------------------
  async function answer(item,value){
    wished=null;
    await work(voice.querySelector('.advisor-yes') || orb,async()=>{
      heard='';
      // Said in this conversation only: the next best thing is already known.
      const next=await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:value,view:view()},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      state=null;take(next);focusMove();
    });
  }
  const DO={
    async outreach(item){
      const task=await startOutreach(ctx,item,()=>void accept(item));
      if(!ctx.signal.aborted)location.hash='task/'+encodeURIComponent(task);
    },
    async email({action:{taskId}}){
      tasks[taskId]??=(await api('/api/workspace/tasks/'+encodeURIComponent(taskId),{signal:ctx.signal})).task;
      const task=tasks[taskId],person=task.people?.find(one=>one.qualification?.status==='matched') || task.people?.[0];
      if(!person)throw Error('This person is no longer in the task.');
      const modal=firstEmailModal(ctx,task,person,{agreed:true,home:()=>void refresh()});page.append(modal.dialog);
    },
    async write(item){
      const ready=answerOf(item);
      if(!ready){await writeNote(item);return;}
      // Only Send sends, never a yes that was typed.
      setTimeout(()=>{ready.focus();problem('Read it once, then press Send under it.');});
    },
    async callon(item){
      await callOn(ctx,item.action.contactId,item.action.day);
      const next=await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:'done',view:view()},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      state=null;heard='The call is in your Tracker.';take(next);
    },
    async gmail({action:{url}}){window.open(url,'_blank','noopener');},
    async apply(item){await apply(item);},
    async watch(item){
      await roles.watch(item.action.roles);
      const next=await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:'done',view:view()},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      const names=[...new Set(item.action.roles.map(({company})=>company))];
      state=null;take(next);
      heard=names.length>1?'They’re on your list. I look twice a day and tell you here when one opens.':names[0]+' is on your list. I look twice a day and tell you here when it opens.';draw();heard='';
    },
    async practice({action:{applicationId}}){await ctx.openHireVue(applicationId);},
    async task({action:{taskId}}){location.hash='task/'+encodeURIComponent(taskId);},
    async contact({action:{contactId}}){location.hash='contact/'+encodeURIComponent(contactId);},
    async link({action:{href}}){if(href==='#prompter')await ctx.openHireVue();else location.hash=href.replace(/^#/,'');}
  };
  async function accept(item){
    if(busy || !item)return;
    if(field.value.trim()){
      problem('Send your changes first, or clear the message to continue.');
      field.addEventListener('input',()=>problem(),{once:true});
      field.focus();return;
    }
    if(item.action.type==='apply')item.begun=roles.begin(item);
    await work(voice.querySelector('.advisor-yes') || orb,()=>DO[item.action.type](item));
  }
  async function apply(item){
    const {begun}=item;delete item.begun;
    heard=await roles.finish(item,begun);
    if(!heard)return;
    await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:'later',view:view()},signal:ctx.signal}).then(next=>{
      state=null;shown=null;take(next);heard='';
    });
  }
  const writeNote=item=>openNote(ctx,page,item,async(value,day)=>{
    if(day)await callOn(ctx,item.action.contactId,day);
    const next=await api(NEXT+'/answer',{method:'POST',body:{id:item.id,answer:value,view:view()},signal:ctx.signal});
    if(ctx.signal.aborted)return;
    state=null;heard='';take(next);
  });

  let soon;
  window.addEventListener('orbit:records-changed',()=>{clearTimeout(soon);soon=setTimeout(()=>void refresh(),400);},{signal:ctx.signal});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();},{signal:ctx.signal});
  ctx.signal.addEventListener('abort',()=>{clearTimeout(timer);clearTimeout(soon);},{once:true});
  // Gmail is read along here too: what was sent and who answered decides the next step.
  mailCheck(ctx,()=>void refresh());
  void refresh();
  return page;
}

/** Starts what was agreed on, once. The same yes always has the same request. */
async function startOutreach(ctx,item,again){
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
      const {account,releaseId}=await draftAccount(ctx,again);
      ({task}=await api('/api/workspace/goal-tasks',{method:'POST',signal,body:{goal,requestId,name,emailDelivery:{mode:'draft',targetCount:scope.count},
        outreach:{emailTemplate:defaults.outreach?.emailTemplate ?? null,attachResume:Boolean(attach)},...(attach?{resumeVersion:defaults.resume.version}:{}),...(releaseId?{releaseId}:{}),...(account?{gmailAccount:account}:{})}}));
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
