import { el } from './ui.js';
import { firstPrompt, firstPromptDone } from './first-email.js';
import { readFirstRun } from './first-run.js';

export const featureGuides=Object.freeze({
  home:{label:'Home',steps:[
    {target:'.move, .advisor-voice h1',title:'Your next step, made for you',body:'I look at your profile, emails and deadlines and pick what helps most.'},
    {target:'.advisor-acts',title:'Say yes, or not now',body:'Yes does exactly what the card says and nothing more.'},
    {target:'.advisor-say',title:'Or say it in your own words',body:'“Only alumni of my school, and no email yet.” The rest stays as it is.'},
    {target:'.sky',title:'Everyone in your orbit',body:'The closer to the middle, the further along. Click one to open it.'},
    {target:'.product-nav [href="#network"]',title:'The details are in the Tracker',body:'What was sent, who answered and when things are due.'}]},
  outreach:{label:'Outreach',steps:[
    {target:'.native-task-part textarea',title:'Tell Orbit who to meet',body:'A school, a firm, a role or a city. Use your own words.'},
    {target:'.native-examples',title:'Or start from an example',body:'Click one and change the details to yours.'},
    {target:'.native-task-actions',title:'You review it first',body:'Choose how many people, and Draft or Send. Nothing starts before that.'},
    {target:'.native-recent',title:'Your tasks stay here',body:'Open one any time to see the people and their emails.'}]},
  contacts:{label:'Tracker',steps:[
    {target:'.tracker-tabs, .contact-heading',title:'Two sheets, one place',body:'People is for everyone you meet. Applications is for roles you applied to.'},
    {target:'.network-page .sheet, .network-empty, .contact-heading',title:'Orbit fills it in',body:'Everyone Orbit finds lands here with their company, title and email.'},
    {target:'.mail-check, .network-filters, .network-page .page-title',title:'Sent and answered',body:'Orbit marks an email once you send it and once they reply.'},
    {target:'.network-search-input, .network-page .page-title',title:'Find anyone',body:'Search by name or company. Blue cells are yours to edit.'}]},
  history:{label:'Task history',steps:[
    {target:'.outreach-history .task-row, .outreach-history .page-title',title:'Pick up where you left off',body:'Open a task to see its saved work.'},
    {target:'.outreach-history h2',title:'Reuse a favorite',body:'Find prompts you have saved.'}]},
  task:{label:'Task progress',steps:[
    {target:'.task-progress',title:'Watch Orbit work',body:'See who Orbit is looking at and how far it is.'},
    {target:'.task-option-trigger, .task-progress',title:'Stay in control',body:'Pause, resume or stop at any time. Finished work stays.'},
    {target:'.person-actions, .task-progress',title:'Everyone is saved',body:'People Orbit finds also appear in your Tracker.'}]},
  profile:{label:'Profile',steps:[
    {target:'.settings-topic .page-title',title:'What Orbit knows about you',body:'Your setup answers are already here. Change them any time.'},
    {target:'.settings-topic .profile-save, .settings-topic .page-title',title:'Save when you’re done',body:'New emails and applications use it right away.'}]},
  settings:{label:'Settings',steps:[
    {target:'.orbit-profile-guide, .settings-identity',title:'Make Orbit yours',body:'A fuller profile means better emails. Nothing here is required.'},
    {target:'.settings-overview [href="#settings/connections"], .settings-topic .page-title',title:'Connect Chrome and Gmail',body:'Both are on one page, one button each.'}]},
  connections:{label:'Connections',steps:[
    {target:'.connection-page .service-section',title:'Connect Orbit',body:'Install or open Orbit for Chrome.'},
    {target:'.connection-page .connection-state, .connection-page .page-title',title:'Check your connection',body:'Return to your task when ready.'}]},
  apply:{label:'Apply',steps:[
    {target:'.job-map',title:'See who is hiring',body:'Click a city to see its open roles.'},
    {target:'.chrome-start-card',title:'Set up once',body:'Your details and résumé go into every form after that.'},
    {target:'.job-board',title:'Tick the roles you want',body:'Orbit fills in the forms one after another. You check and submit.'},
    {target:'.chrome-start-card [href="#demo-application"], .chrome-start-card',title:'Try it first',body:'The practice form is never submitted.'}]}
});

// The last part of the guided start: the first task in the person's own words.
const ownTask=example=>({label:'Your first task',steps:[
  {target:'.native-task-part textarea',title:'Now it’s your turn',body:'Say who you want to meet, in your own words. For example: “'+example+'”',example},
  {target:'.native-task-actions .primary',title:'Then click here',body:'Orbit shows you its plan first.',click:true},
  {target:'.review-actions .primary',title:'Start it',body:'Check the plan, then start. Orbit works in its own window.',click:true,waits:true}]});

// The guided walk after sign-up: Outreach, Tracker or Home, Apply, HireVue. Each opens
// by itself on the first visit, and its last step leads to the next one not seen yet.
const WALK=[['outreach','Outreach','#outreach'],['contacts','Tracker','#network'],['home','Home','#home'],['apply','Apply','#auto-apply'],['hirevue','HireVue',null]];

/** Forms open without a card in front of their fields; their "?" explains them. */
export const opensByItself=page=>!['profile','connections'].includes(page);
export function featureGuidePage(name,product,section,id){
  if(name==='home' && !product)return 'home';
  if(['network','applications','contact'].includes(name))return 'contacts';
  if(name==='history')return 'history';
  if(name==='task')return 'task';
  if(name==='profile')return !id || id==='application' || /^[\da-f-]{36}$/i.test(id) && !section?'profile':null;
  if(name==='settings')return !id && !section?'settings':['appearance','account'].includes(id)?null:'connections';
  if(name==='home'||name==='outreach'||name==='cold-email'||name==='auto-apply'||name==='jobs')return product==='auto-apply'||name==='auto-apply'||name==='jobs'?'apply':'outreach';
  return null;
}
export function featureGuideKey(owner,page){return 'orbit.web.feature-guide.v2.'+encodeURIComponent(owner)+'.'+page;}
export function hasSeenFeatureGuide(storage,owner,page){
  if(!owner)return false;
  try{return storage.getItem(featureGuideKey(owner,page))==='1';}catch{return false;}
}
export function rememberFeatureGuide(storage,owner,page){
  if(!owner)return;
  try{storage.setItem(featureGuideKey(owner,page),'1');}catch{/* local help only */}
}
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
// A step lists its targets in order of preference; the first one shown on this page is used.
function findTarget(selector){
  for(const part of selector.split(', '))for(const node of document.querySelectorAll(part)){
    const r=node.getBoundingClientRect(),style=getComputedStyle(node);
    if(r.width>0&&r.height>0&&style.visibility!=='hidden'&&style.display!=='none')return node;
  }
  return null;
}
function visibleTarget(selector){
  const r=findTarget(selector)?.getBoundingClientRect();
  if(!r||r.bottom<=8||r.top>=innerHeight-8||r.right<=8||r.left>=innerWidth-8)return null;
  const x=Math.max(4,r.left-5),y=Math.max(4,r.top-5);
  return {x,y,w:Math.min(innerWidth-4,r.right+5)-x,h:Math.min(innerHeight-4,r.bottom+5)-y};
}
function bringIntoView(selector){
  const node=findTarget(selector),r=node?.getBoundingClientRect();
  if(!r||(r.top<innerHeight-80&&r.bottom>80))return;
  node.scrollIntoView({block:r.height<innerHeight*.7?'center':'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}
export function featureGuide(ctx,page,{autoOpen=true,walk=false,seenElsewhere=()=>false,openHireVue}={}){
  const own=page==='outreach' && firstPrompt(ctx),signal=ctx.signal;
  const info=own?ownTask(readFirstRun(ctx,'first-prompt').example):featureGuides[page];
  let storage;try{storage=window.localStorage;}catch{}
  let open=Boolean(ctx.owner&&(own||autoOpen&&!hasSeenFeatureGuide(storage,ctx.owner,page))),index=0,timer=0,frame=0;
  const id='workspace-feature-help-'+page;
  const trigger=el('button',{type:'button',class:'workspace-feature-trigger','aria-label':'How to use '+info.label,title:'How to use '+info.label,'aria-controls':id,'aria-expanded':String(open)},'?');
  const root=el('div',{class:'workspace-feature-guide'},trigger);
  const label=el('span'),skip=el('button',{type:'button',class:'workspace-feature-skip'},'Skip');
  const copy=el('div',{class:'workspace-feature-copy'}),dots=el('div',{class:'workspace-feature-dots','aria-hidden':'true'});
  const back=el('button',{type:'button',class:'secondary'},'Back'),next=el('button',{type:'button',class:'primary'},'Next →');
  const ring=el('div',{class:'workspace-feature-ring','aria-hidden':'true'},el('i'));
  const panel=el('section',{id,class:'workspace-feature-panel','aria-label':'How to use '+info.label},
    el('div',{class:'workspace-feature-top'},label,skip),copy,el('div',{class:'workspace-feature-footer'},dots,back,next));
  const layer=el('div',{class:'workspace-feature-tour',hidden:!open},ring,panel);
  document.body.append(layer);
  function position(){
    if(!open||signal.aborted)return;
    const target=visibleTarget(info.steps[index].target),anchor=target||visibleTarget('.workspace-feature-trigger');
    ring.hidden=!target;
    // The next button only exists once Orbit has read the prompt.
    panel.hidden=!target && info.steps[index].waits===true;
    if(target)Object.assign(ring.style,{left:target.x+'px',top:target.y+'px',width:target.w+'px',height:target.h+'px'});
    const w=Math.min(300,innerWidth-24);panel.style.width=w+'px';
    const h=panel.offsetHeight||175;
    const x=clamp(anchor?anchor.x+anchor.w/2-w/2:innerWidth-w-12,12,innerWidth-w-12);
    const below=anchor?anchor.y+anchor.h+14:72,above=anchor?anchor.y-h-14:72;
    panel.style.left=x+'px';panel.style.top=clamp(below+h<=innerHeight-12?below:above,12,Math.max(12,innerHeight-h-12))+'px';
  }
  function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(position);}
  function render(){
    const step=info.steps[index];label.textContent=info.label+' · '+(index+1)+'/'+info.steps.length;
    copy.replaceChildren(el('h2',{},step.title),el('p',{},step.body),...(step.example?[el('button',{type:'button',class:'text-button',onclick:()=>{
      const prompt=findTarget(step.target);
      if(!prompt)return;
      prompt.value=step.example;prompt.dispatchEvent(new Event('input',{bubbles:true}));index++;render();
    }},'Use this example')]:[]));
    copy.classList.remove('step-enter');void copy.offsetWidth;copy.classList.add('step-enter');
    dots.replaceChildren(...info.steps.map((_,i)=>el('i',{class:i===index?'current':''})));
    const following=nextStop();
    skip.hidden=own;next.hidden=step.click===true;
    back.hidden=index===0 || step.waits===true;next.textContent=index<info.steps.length-1?'Next →':following?'Next: '+following[1]+' →':'Done';bringIntoView(step.target);schedule();
  }
  function nextStop(){
    const here=WALK.findIndex(([name])=>name===page);
    if(!walk || here<0)return null;
    // From wherever they started, once around.
    return [...WALK.slice(here+1),...WALK.slice(0,here)].filter(([name])=>name!=='home' || ctx.config?.nextStepEnabled===true).find(([name])=>name==='hirevue'?openHireVue && !seenElsewhere(name):!hasSeenFeatureGuide(storage,ctx.owner,name)) || null;
  }
  function setOpen(value,focus=false){
    open=value;layer.hidden=!value;trigger.setAttribute('aria-expanded',String(value));clearInterval(timer);
    if(value){index=0;render();next.focus({preventScroll:true});timer=setInterval(schedule,160);}
    else{rememberFeatureGuide(storage,ctx.owner,page);if(own)firstPromptDone(ctx);if(focus)trigger.focus();}
  }
  trigger.addEventListener('click',()=>setOpen(!open),{signal});
  skip.addEventListener('click',()=>setOpen(false,true),{signal});
  back.addEventListener('click',()=>{if(index>0){index--;render();}},{signal});
  next.addEventListener('click',()=>{
    // The first task needs words before there is a button to click.
    const prompt=info.steps[index].example && findTarget(info.steps[index].target);
    if(prompt && !prompt.value.trim()){prompt.focus();return;}
    if(index<info.steps.length-1){index++;render();return;}
    const following=nextStop();
    setOpen(false,!following);
    if(following)following[2]?location.hash=following[2]:openHireVue();
  },{signal});
  document.addEventListener('pointerdown',event=>{
    if(!open || root.contains(event.target) || panel.contains(event.target))return;
    // Doing what the card says does not close it.
    if(own)return;
    setOpen(false);
  },{signal});
  if(own)document.addEventListener('click',event=>{
    if(!open || !info.steps[index].click || !event.target.closest?.(info.steps[index].target))return;
    if(index<info.steps.length-1){index++;render();}else setOpen(false);
  },{signal,capture:true});
  document.addEventListener('keydown',event=>{if(open&&event.key==='Escape'){event.stopPropagation();setOpen(false,true);}},{signal});
  window.addEventListener('resize',schedule,{signal});document.addEventListener('scroll',schedule,{signal,capture:true});
  signal.addEventListener('abort',()=>{clearInterval(timer);cancelAnimationFrame(frame);root.remove();layer.remove();},{once:true});
  if(open){render();timer=setInterval(schedule,160);}
  // After a setup dialog on the same page has been finished.
  root.offer=()=>{if(!open && ctx.owner && !signal.aborted && !hasSeenFeatureGuide(storage,ctx.owner,page))setOpen(true);};
  return root;
}
