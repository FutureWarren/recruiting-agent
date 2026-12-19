import { el } from './ui.js';
import { dialogShell } from './setup-modal.js';
import { readFirstRun, writeFirstRun, deferFirstRun, resumeFirstRun, isFirstRunDeferred } from './first-run.js';
import { productDemo } from './product-demo.js';

const key='unified-onboarding';
export function shouldOfferUnified(ctx){
  if(ctx.firstRunEligibleByProduct?.outreach===false)return false;
  const saved=readFirstRun(ctx,key);
  return Boolean((ctx.config.releaseId || ctx.config.storeExtensionId) && !saved.choice && !saved.dismissed && !isFirstRunDeferred(ctx,'outreach') &&
    (ctx.firstRunEligible || Object.values(ctx.firstRunEligibleByProduct || {}).some(Boolean)) &&
    !Number.isInteger(readFirstRun(ctx,'outreach').step));
}

export function unifiedOnboarding(ctx){
  const modal=dialogShell(ctx,'Welcome to Orbit',()=>{
    writeFirstRun(ctx,key,{...readFirstRun(ctx,key),dismissed:true});
    deferFirstRun(ctx,'outreach');
    if(location.hash==='#onboarding')location.hash='outreach';
  });
  modal.dialog.classList.add('outreach-onboarding-modal');
  modal.dialog.setAttribute('aria-labelledby','unified-title');
  function choose(choice){
    writeFirstRun(ctx,key,{choice,dismissed:false});
    if(choice==='outreach'){
      resumeFirstRun(ctx,'outreach');
    }else{
      deferFirstRun(ctx,'outreach');
      if(choice==='auto-apply')resumeFirstRun(ctx,'apply-tutorial');
    }
    modal.finish();
    location.hash=choice==='outreach'?'details/outreach':choice;
  }
  const demo=el('div',{class:'demo-host'},productDemo('outreach',false));
  let selected='outreach';
  const option=(choice,title,description)=>{
    const preview=()=>{
      if(selected===choice)return;
      selected=choice;
      demo.replaceChildren(productDemo(choice,false));
    };
    return el('button',{type:'button',class:'onboard-choice',onclick:()=>choose(choice),onfocus:preview,onpointerenter:preview},
      el('span',{class:'onboard-choice-copy'},el('strong',{},title),el('small',{},description)),el('span',{'aria-hidden':'true'},'→'));
  };
  const section=el('section',{class:'first-run'},
    el('p',{class:'setup-position'},'Welcome to Orbit'),
    el('h1',{id:'unified-title',tabindex:'-1'},'What would you like to do first?'),
    el('div',{class:'onboard-choices'},
      option('outreach','Find people to email','Search LinkedIn for alumni and review a personal introduction.'),
      option('auto-apply','Fill a job application','Use your résumé to prepare a form in Chrome. You submit it.')),
    el('div',{class:'first-run-actions'},el('button',{type:'button',class:'setup-skip',onclick:()=>modal.dismiss()},'Set up later'),
      el('button',{type:'button',class:'secondary',onclick:()=>choose('tools')},'Explore tools')));
  modal.content.append(el('div',{class:'orbit-onboard-v2 unified-onboard'},demo,section));
  return modal;
}
