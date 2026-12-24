import { el } from './ui.js';

export const featureGuides=Object.freeze({
  outreach:{label:'Outreach',steps:[
    {target:'.native-task-part textarea',title:'Give Orbit a goal',body:'Say who you want to meet and why.'},
    {target:'.native-task-actions',title:'Ready when you are',body:'Review your task before starting.'}]},
  contacts:{label:'Contacts',steps:[
    {target:'.network-contact, .network-empty, .contact-heading',title:'Meet your network',body:'Open a person to see their activity.'},
    {target:'.network-search-input, .contact-heading, .network-page .page-title',title:'Find anyone',body:'Search by name, company or email.'},
    {target:'.network-next, .network-page .page-title',title:'Keep in touch',body:'Review notes and suggested next steps.'}]},
  history:{label:'Task history',steps:[
    {target:'.outreach-history .task-row, .outreach-history .page-title',title:'Pick up where you left off',body:'Open a task to see its saved work.'},
    {target:'.outreach-history h2',title:'Reuse a favorite',body:'Find prompts you have saved.'}]},
  task:{label:'Task progress',steps:[
    {target:'.task-progress',title:'Watch Orbit work',body:'See your status and results in real time.'},
    {target:'.task-option-trigger, .task-progress',title:'Stay in control',body:'Pause, resume or stop your Outreach task. More options has additional controls.'},
    {target:'.person-actions, .task-progress',title:'Build your network',body:'Save relevant people to Contacts.'}]},
  profile:{label:'Profile',steps:[
    {target:'.profile-hero',title:'Make Orbit yours',body:'Keep your profile and goals up to date.'},
    {target:'.profile-page input[type="file"], .profile-page form',title:'Add your background',body:'Add a résumé for more personal results.'}]},
  settings:{label:'Settings',steps:[
    {target:'.connection-page .service-sheet',title:'Connect your tools',body:'Manage Chrome and Gmail permissions.'},
    {target:'.connection-page .settings-card:not(.service-sheet)',title:'Your account, your way',body:'Manage account and appearance.'}]},
  connections:{label:'Chrome connection',steps:[
    {target:'.connection-page .service-sheet',title:'Connect Orbit',body:'Install or open Orbit for Chrome.'},
    {target:'.connection-page .connection-state, .connection-page .page-title',title:'Check your connection',body:'Return to your task when ready.'}]},
  apply:{label:'Auto Apply',steps:[
    {target:'.chrome-start-card',title:'Get ready to apply',body:'Set up your application profile in Chrome.'},
    {target:'.chrome-start-card [href="#demo-application"], .chrome-start-card',title:'Try it first',body:'Practice autofill before a real application.'}]}
});

export function featureGuidePage(name,product,section){
  if(name==='network'||name==='contact')return 'contacts';
  if(name==='history')return 'history';
  if(name==='task')return 'task';
  if(name==='profile')return 'profile';
  if(name==='settings')return section==='chrome'?'connections':'settings';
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
export function featureGuide(ctx,page,{autoOpen=true}={}){
  const info=featureGuides[page],signal=ctx.signal;
  let storage;try{storage=window.localStorage;}catch{}
  let open=Boolean(autoOpen&&ctx.owner&&!hasSeenFeatureGuide(storage,ctx.owner,page)),index=0,timer=0,frame=0;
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
    copy.replaceChildren(el('h2',{},step.title),el('p',{},step.body));
    copy.classList.remove('step-enter');void copy.offsetWidth;copy.classList.add('step-enter');
    dots.replaceChildren(...info.steps.map((_,i)=>el('i',{class:i===index?'current':''})));
    back.hidden=index===0;next.textContent=index===info.steps.length-1?'Done':'Next →';bringIntoView(step.target);schedule();
  }
  function setOpen(value,focus=false){
    open=value;layer.hidden=!value;trigger.setAttribute('aria-expanded',String(value));clearInterval(timer);
    if(value){index=0;render();next.focus({preventScroll:true});timer=setInterval(schedule,160);}
    else{rememberFeatureGuide(storage,ctx.owner,page);if(focus)trigger.focus();}
  }
  trigger.addEventListener('click',()=>setOpen(!open),{signal});
  skip.addEventListener('click',()=>setOpen(false,true),{signal});
  back.addEventListener('click',()=>{if(index>0){index--;render();}},{signal});
  next.addEventListener('click',()=>{if(index===info.steps.length-1)setOpen(false,true);else{index++;render();}},{signal});
  document.addEventListener('pointerdown',event=>{if(open&&!root.contains(event.target)&&!panel.contains(event.target))setOpen(false);},{signal});
  document.addEventListener('keydown',event=>{if(open&&event.key==='Escape'){event.stopPropagation();setOpen(false,true);}},{signal});
  window.addEventListener('resize',schedule,{signal});document.addEventListener('scroll',schedule,{signal,capture:true});
  signal.addEventListener('abort',()=>{clearInterval(timer);cancelAnimationFrame(frame);root.remove();layer.remove();},{once:true});
  if(open){render();timer=setInterval(schedule,160);}
  return root;
}
