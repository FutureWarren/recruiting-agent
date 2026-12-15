import { el } from './ui.js';
import { dialogShell } from './setup-modal.js';
import { browserConnection, chromeSetupReady } from './browser-connection.js';
import { readFirstRun, writeFirstRun, deferFirstRun, resumeFirstRun } from './first-run.js';
import { onboardingScene } from './outreach-first-run.js';

const key='unified-onboarding';
export function shouldOfferUnified(ctx){
  const saved=readFirstRun(ctx,key);
  return Boolean((ctx.config.releaseId || ctx.config.storeExtensionId) && !saved.choice && !saved.dismissed &&
    (ctx.firstRunEligible || Object.values(ctx.firstRunEligibleByProduct || {}).some(Boolean)) &&
    !Number.isInteger(readFirstRun(ctx,'outreach').step));
}
export function unifiedOnboarding(ctx){
  const saved=readFirstRun(ctx,key);
  const modal=dialogShell(ctx,'Welcome to Orbit',()=>{
    writeFirstRun(ctx,key,{...readFirstRun(ctx,key),dismissed:true});
    deferFirstRun(ctx,'outreach');
    if(location.hash==='#onboarding')location.hash='outreach';
  });
  modal.dialog.classList.add('outreach-onboarding-modal');
  modal.dialog.setAttribute('aria-label','Welcome to Orbit');modal.dialog.removeAttribute('aria-labelledby');
  let step=0, state={}, panel;
  const host=el('div',{class:'orbit-onboard-v2 unified-onboard'});
  modal.content.append(host);
  const next=el('button',{type:'button',class:'primary',disabled:true},'Continue');
  const ready=()=>chromeSetupReady(state);
  const sync=()=>{next.disabled=!ready();};
  function choose(choice){
    writeFirstRun(ctx,key,{choice,dismissed:false});
    if(choice==='outreach'){
      resumeFirstRun(ctx,'outreach');
      const previous=readFirstRun(ctx,'outreach');
      writeFirstRun(ctx,'outreach',{...previous,step:Number.isInteger(previous.step)?Math.max(0,previous.step):0});
    }else deferFirstRun(ctx,'outreach');
    modal.finish();
    location.hash=choice==='outreach'?'setup/outreach':'auto-apply';
  }
  const option=(choice,title,description,mark)=>el('button',{type:'button',class:'onboard-choice',onclick:()=>choose(choice)},el('span',{class:'onboard-choice-icon','aria-hidden':'true'},mark),el('span',{class:'onboard-choice-copy'},el('strong',{},title),el('small',{},description)),el('span',{'aria-hidden':'true'},'→'));
  function render(){
    const section=el('section',{class:'first-run','aria-labelledby':'unified-title'},
      el('header',{},el('p',{class:'setup-position'},'Get started · '+(step+1)+' of 2'),
        el('div',{class:'alumni-progress',role:'progressbar','aria-label':'Getting started','aria-valuemin':1,'aria-valuemax':2,'aria-valuenow':step+1},el('span',{'data-complete':'true'}),el('span',{'data-complete':String(step===1)})),
        el('h1',{id:'unified-title',tabindex:'-1'},step===0?'Connect Orbit for Chrome':'What would you like to do first?'),
        el('p',{class:'setup-description'},step===0?'Connect once to use Auto Apply and Cold Emailing.':'Choose your first task. You can switch tools at any time.')));
    if(step===0){
      panel??=browserConnection(modal.ctx,{product:'outreach',compact:true,embeddedSetup:true,onConnectionChange:s=>{state=s;sync();}});
      section.append(panel,el('div',{class:'first-run-actions'},el('button',{type:'button',class:'setup-skip',onclick:()=>modal.dismiss()},'Set up later'),next));
    }else{
      section.append(el('div',{class:'onboard-choices'},
        option('auto-apply','Auto Apply','Open a job and let Orbit fill your application.','↗'),
        option('outreach','Cold Emailing','Find relevant people and prepare a personalized email.','✉')),
        el('div',{class:'first-run-actions'},el('button',{type:'button',class:'secondary',onclick:()=>{step=0;render();}},'Back'),el('button',{type:'button',class:'setup-skip',onclick:()=>modal.dismiss()},'Explore workspace')));
    }
    host.replaceChildren(onboardingScene(step===0?'connect':'choose'),section);sync();
    section.querySelector('h1')?.focus({preventScroll:true});
  }
  next.onclick=()=>{if(ready()){step=1;render();}};
  render();return modal;
}
