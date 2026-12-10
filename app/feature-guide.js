import { el } from './ui.js';

export const featureGuides=Object.freeze({
  outreach:{label:'Outreach',title:'Start with a goal',steps:['Describe the people you want to find and why you want to meet them.','Connect Orbit for Chrome when prompted, then review the people Orbit finds.','Review your email drafts and authorize sending separately when you are ready.']},
  contacts:{label:'Contacts',title:'Your network, in one place',steps:['From a task result, choose Save to My Network to keep a person here.','Search by name, company or email. Open a person to see activity, notes and next steps.','Review suggested follow-ups when available and connect Gmail to track replies.']},
  history:{label:'Task history',title:'Pick up where you left off',steps:['Open a previous task to see its saved results and current status.','Use Saved goals to revisit prompts you have kept.']},
  task:{label:'Task progress',title:'Stay in control while Orbit works',steps:['Watch the current status and results as they arrive.','Use the available Pause, Resume or Stop controls when needed.','Review the people and drafts you receive; save relevant contacts to My Network.']},
  profile:{label:'Profile',title:'Make Orbit more you',steps:['Keep your personal details and recruiting goals up to date.','Add a résumé when available and update your preferences so Orbit can personalize relevant work.']},
  settings:{label:'Settings',title:'Manage your workspace',steps:['Manage your connected services and account here.','Review Gmail permissions before enabling email actions.','Use Profile to update your background and résumé.']},
  connections:{label:'Chrome connection',title:'Work with Orbit in Chrome',steps:['Install or open Orbit for Chrome and connect your account.','Follow the connection status and return to your task when ready.']},
  apply:{label:'Auto Apply',title:'Prepare applications in Chrome',steps:['Set up your application profile in Orbit for Chrome.','Open a job application or use the practice form to learn.','Review the filled fields before you submit.']}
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
export function featureGuideKey(owner,page){return 'orbit.web.feature-guide.v1.'+encodeURIComponent(owner)+'.'+page;}
export function hasSeenFeatureGuide(storage,owner,page){
  if(!owner)return false;
  try{return storage.getItem(featureGuideKey(owner,page))==='1';}catch{return false;}
}
export function rememberFeatureGuide(storage,owner,page){
  if(!owner)return;
  try{storage.setItem(featureGuideKey(owner,page),'1');}catch{/* local help only */}
}
export function featureGuide(ctx,page,{autoOpen=true}={}){
  const info=featureGuides[page],signal=ctx.signal;
  let storage;try{storage=window.localStorage;}catch{}
  let open=Boolean(autoOpen&&ctx.owner&&!hasSeenFeatureGuide(storage,ctx.owner,page));
  const id='workspace-feature-help-'+page;
  const trigger=el('button',{type:'button',class:'workspace-feature-trigger','aria-label':'How to use '+info.label,title:'How to use '+info.label,'aria-controls':id,'aria-expanded':String(open)},'?');
  const dismiss=el('button',{type:'button',class:'workspace-feature-dismiss','aria-label':'Dismiss guide'},'×');
  const done=el('button',{type:'button',class:'primary'},'Got it');
  const panel=el('section',{id,class:'workspace-feature-panel','aria-label':'How to use '+info.label,hidden:!open},
    el('div',{class:'workspace-feature-heading'},el('strong',{},info.title),dismiss),
    el('ol',{},...info.steps.map(step=>el('li',{},step))),
    el('div',{class:'workspace-feature-footer'},done));
  const root=el('div',{class:'workspace-feature-guide'},trigger,panel);
  function setOpen(value,focus=false){
    open=value;panel.hidden=!value;trigger.setAttribute('aria-expanded',String(value));
    if(!value){rememberFeatureGuide(storage,ctx.owner,page);if(focus)trigger.focus();}
  }
  trigger.addEventListener('click',()=>setOpen(!open),{signal});
  dismiss.addEventListener('click',()=>setOpen(false,true),{signal});
  done.addEventListener('click',()=>setOpen(false,true),{signal});
  document.addEventListener('pointerdown',event=>{if(open&&!root.contains(event.target))setOpen(false);},{signal});
  root.addEventListener('keydown',event=>{if(open&&event.key==='Escape'){event.stopPropagation();setOpen(false,true);}},{signal});
  signal.addEventListener('abort',()=>root.remove(),{once:true});
  return root;
}
