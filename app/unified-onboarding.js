import { milestone } from './student-pilot.js';
import { el } from './ui.js';
import { lesson, PRACTICE } from './practice-interview.js';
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
  milestone(ctx,'welcome');
  const modal=dialogShell(ctx,'Welcome to Orbit',()=>{
    writeFirstRun(ctx,key,{...readFirstRun(ctx,key),dismissed:true});
    deferFirstRun(ctx,'outreach');
    if(location.hash==='#onboarding')location.hash='outreach';
  });
  modal.dialog.classList.add('outreach-onboarding-modal');
  modal.dialog.setAttribute('aria-labelledby','unified-title');
  function choose(choice){
    if(choice==='home')milestone(ctx,'undecided');
    writeFirstRun(ctx,key,{choice,dismissed:false});
    if(choice==='outreach'){
      resumeFirstRun(ctx,'outreach');
    }else{
      deferFirstRun(ctx,'outreach');
      if(choice==='auto-apply')resumeFirstRun(ctx,'apply-tutorial');
    }
    modal.finish();
    location.hash=choice==='outreach'?'details/outreach':choice==='hirevue'?PRACTICE.slice(1):choice;
  }

  // Keep the example available on demand without competing with the first choice.
  const tour=el('details',{class:'first-tour'},el('summary',{},'See how Orbit works'));
  let preview='outreach';
  tour.addEventListener('toggle',()=>{
    if(tour.open && !tour.querySelector('.demo-stage'))tour.append(productDemo(preview));
  });
  const option=(choice,title,description)=>{
    const selectPreview=()=>{if(choice==='outreach'||choice==='auto-apply')preview=choice;};
    return el('button',{type:'button',class:'onboard-choice',onclick:()=>choose(choice),onfocus:selectPreview,onpointerenter:selectPreview},
      el('span',{class:'onboard-choice-copy'},el('strong',{},title),el('small',{},description)),el('span',{'aria-hidden':'true'},'→'));
  };
  const section=el('section',{class:'first-run first-welcome'},
    el('orbit-native-orb',{size:76,state:'idle','aria-hidden':'true'}),
    el('p',{class:'setup-position'},'Welcome to Orbit'),
    el('h1',{id:'unified-title',tabindex:'-1'},'What would you like to do first?'),
    el('div',{class:'onboard-choices'},
      ctx.config.nextStepEnabled?option('home','I’m not sure where to start','Help me choose a direction and suggest a first step.'):null,
      option('outreach','Find people to email','Meet an alum in your field. You decide whether to reach out.'),
      option('auto-apply','Fill a job application','Prepare a form in Chrome using your résumé. You review and submit.'),
      // Orbit reads the question from the screen, which a phone cannot share.
      lesson.possible()?option('hirevue','Get answers in a HireVue','It reads the question and gives you an answer from your résumé. Use it where AI help is permitted.'):null),
    tour);
  modal.content.append(el('div',{class:'unified-onboard desktop-intake'},section));
  return modal;
}
