import { el, link } from './ui.js';
import { readFirstRun, writeFirstRun } from './first-run.js';
import { applicationProfileEditor } from './application-profile.js';
import { resumeEditor } from './resume-editor.js';
import { browserConnection, extensionMessage } from './browser-connection.js';
import { api } from './api.js';

const setupKey='profile-onboarding';
export function shouldOfferSetup(ctx) {
  const saved=readFirstRun(ctx,setupKey);
  return Boolean((ctx.config.releaseId || ctx.config.storeExtensionId) &&
    (ctx.firstRunEligible || Object.values(ctx.firstRunEligibleByProduct || {}).some(Boolean)) && !saved.completed && !saved.dismissed);
}

export function dialogShell(ctx,title,onDismiss) {
  const dialog=el('dialog',{class:'orbit-setup-modal','aria-labelledby':'orbit-setup-title'});
  const heading=el('h2',{id:'orbit-setup-title',tabindex:'-1'},title);
  const sub=el('p',{class:'setup-modal-description'});
  const content=el('div',{class:'setup-modal-content'});
  const footer=el('div',{class:'setup-modal-footer'});
  const close=el('button',{type:'button',class:'setup-modal-close','aria-label':'Close setup'},'×');
  let dismissed=false;
  const local=new AbortController();
  const dismiss=()=>{if(dismissed || close.disabled)return;dismissed=true;local.abort();dialog.close();onDismiss?.();};
  close.addEventListener('click',dismiss);
  dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
  dialog.append(close,el('header',{class:'setup-modal-header'},
    el('orbit-native-orb',{size:64,state:'idle','aria-hidden':'true'}),heading,sub),content,footer);
  ctx.signal.addEventListener('abort',()=>{dismissed=true;local.abort();if(dialog.open)dialog.close();dialog.remove();},{once:true});
  return {dialog,heading,sub,content,footer,close,dismiss,ctx:{...ctx,signal:local.signal},finish(){dismissed=true;local.abort();dialog.close();},show(){
    if(!ctx.signal.aborted && dialog.isConnected && !dialog.open){dialog.showModal();heading.focus();}
  }};
}

export function chromeSetupModal(ctx,product,returnHash='#'+product) {
  const modal=dialogShell(ctx,'Connect Chrome',()=>{location.hash=returnHash;});
  modal.sub.textContent='Connect once to use Orbit in your browser.';
  modal.content.append(browserConnection(modal.ctx,{product,compact:true,embeddedSetup:true}));
  modal.footer.append(link('Back to '+(product==='auto-apply'?'Auto Apply':'Outreach'),returnHash,'secondary'));
  return modal;
}

export function profileSetupModal(ctx,{returnHash=null}={}) {
  const saved=readFirstRun(ctx,setupKey);
  const remember=values=>writeFirstRun(ctx,setupKey,{...readFirstRun(ctx,setupKey),...values});
  const modal=dialogShell(ctx,'Set up your profile',()=>{
    remember({dismissed:true});
    if(returnHash)location.hash=returnHash;
  });
  ctx=modal.ctx;
  const profile=applicationProfileEditor(ctx,{embedded:true});
  // Reuse the versioned account editor: never write a second profile or bypass consent.
  const groups=[...profile.querySelectorAll('.list-form > .list-group')];
  const resume=resumeEditor(ctx);
  const resumePanel=el('section',{class:'setup-resume'},...resume.fields.slice(0,2));
  const stepStatus=el('p',{class:'setup-modal-status',role:'status','aria-live':'polite'});
  const progress=el('div',{class:'setup-modal-progress','aria-label':'Setup progress',role:'progressbar','aria-valuemin':1,'aria-valuemax':4});
  modal.heading.before(progress);
  let step=!saved.completed && Number.isInteger(saved.step)?Math.max(0,Math.min(saved.step,3)):0;
  // Unsaved browser-local inputs are not persisted. Resume only after account save.
  if(step===1)step=0;
  let busy=false;
  let chromePanel;
  const next=el('button',{type:'button',class:'primary'},'Continue');
  const back=el('button',{type:'button',class:'secondary'},'Back');
  const later=el('button',{type:'button',class:'text-button'},'Finish later');
  function render(){
    const titles=['Tell us about yourself','Education & location','Add your résumé','Connect Chrome'];
    const descriptions=['Used for your applications and outreach.','Add what you know. You can edit this anytime.','Optional. Orbit uses it to personalize your applications and outreach.','One connection for both Outreach and Auto Apply.'];
    modal.heading.textContent=titles[step];modal.sub.textContent=descriptions[step];
    progress.setAttribute('aria-valuenow',String(step+1));
    progress.replaceChildren(el('span',{},'Step '+(step+1)+' of 4'),el('div',{class:'setup-modal-bars'},...Array.from({length:4},(_,i)=>el('i',{'data-complete':String(i<=step)}))));
    groups.forEach((group,i)=>group.hidden=step===0?i>1:i<2);
    const sync=profile.querySelector('.list-actions .text-button:not([hidden])');
    if(sync && sync.textContent==='Review in Chrome')sync.hidden=true;
    if(step<=1)modal.content.replaceChildren(profile,stepStatus);
    else if(step===2)modal.content.replaceChildren(resumePanel,stepStatus);
    else {
      chromePanel??=browserConnection(ctx,{product:'outreach',compact:true,embeddedSetup:true});
      modal.content.replaceChildren(chromePanel,stepStatus);
    }
    stepStatus.textContent='';
    next.textContent=['Continue','Save & share with Chrome',resume.file.files?.length?'Upload & continue':'Continue','Done for now'][step];
    back.hidden=step===0;next.disabled=busy;
    modal.footer.replaceChildren(back,later,next);
    modal.heading.focus();
  }
  const setBusy=value=>{busy=value;next.disabled=back.disabled=later.disabled=modal.close.disabled=value;};
  next.addEventListener('click',async()=>{
    if(busy)return;
    setBusy(true);stepStatus.textContent='';
    try{
      if(step===0){
        if(!profile.isReady())throw Error('Loading your saved profile. Try again in a moment.');
        const controls=groups.slice(0,2).flatMap(group=>[...group.querySelectorAll('input')]);
        if(controls.some(control=>!control.reportValidity()))return;
        step=1;
      }else if(step===1){
        if(!profile.isReady())throw Error('Your saved profile could not be loaded. Close and try again.');
        if(!await profile.save())return;
        step=2;remember({step:2});
      }else if(step===2){
        if(resume.file.files?.length)await resume.uploadSelected();
        if(ctx.signal.aborted)return;
        step=3;remember({step:3});
      }else{
        remember({completed:true,dismissed:false,step:3}); // Setup guide finished; Chrome readiness is verified separately.
        modal.finish();
        if(returnHash)location.hash=returnHash;
        return;
      }
      if(!ctx.signal.aborted)render();
    }catch(error){if(!ctx.signal.aborted)stepStatus.textContent=error.message;}
    finally{setBusy(false);}
  });
  back.addEventListener('click',()=>{if(!busy && step>0){step--;render();}});
  later.addEventListener('click',()=>{if(!busy)modal.dismiss();});
  resume.file.addEventListener('change',()=>{if(step===2)next.textContent=resume.file.files?.length?'Upload & continue':'Continue';});
  render();
  return modal;
}

// First-time Apply is a tutorial, not another full application manager.
// Connected, or paired and briefly reconnecting: either is enough to continue.
const chromeReady=s=>Boolean(s.installed&&s.compatible&&s.hasPanel&&(s.online||s.waiting));
export function applyTutorialModal(ctx) {
  const key='apply-tutorial';
  const remember=()=>writeFirstRun(ctx,key,{completed:true});
  const modal=dialogShell(ctx,'Apply with Orbit',()=>{});
  const steps=[['Connect Orbit for Chrome','Install Orbit once and connect your account.'],['Set up your application profile','Answer your application questions once. Work eligibility and voluntary disclosures stay on this device. Orbit does not guess missing facts.'],['Open a job application','Find a role you like and open its application form in Chrome.'],['Open Orbit','Click the Orbit icon in Chrome’s toolbar to open its side panel.'],['Start Autopilot','Orbit fills the supported fields using your saved profile. Review the result and submit yourself.']];
  let step=0,connectionPanel,chromeState={installed:false,compatible:false,online:false,hasPanel:false};
  const readinessStatus=el('p',{role:'status',class:'muted'});
  const back=el('button',{type:'button',class:'secondary'},'Back');
  const next=el('button',{type:'button',class:'primary'},'Continue');
  const later=el('button',{type:'button',class:'text-button'},'Skip');
  function render(){
    modal.heading.textContent=steps[step][0];modal.sub.textContent=steps[step][1];
    const progress=el('p',{class:'setup-modal-progress'},'Step '+(step+1)+' of '+steps.length);
    const body=[progress];
    if(step===0){
      connectionPanel??=browserConnection(modal.ctx,{product:'auto-apply',compact:true,embeddedSetup:true,onConnectionChange:state=>{chromeState=state;if(step===0)next.disabled=!(chromeReady(state));}});
      body.push(connectionPanel);
    }
    if(step===1){
      const status=el('p',{role:'status',class:'muted'});
      const setup=el('button',{type:'button',class:'primary',onclick:async()=>{
        setup.disabled=true;status.textContent='Opening private setup in Chrome…';
        try{const account=await api('/api/workspace/application-profile',{signal:modal.ctx.signal});
          await extensionMessage(ctx.config.extensionId,'orbit-application-profile-sync',{expectedAccountId:account.accountId,expectedVersion:account.version,setup:true});
          status.textContent='Complete and save the application profile in the new Chrome tab, then return here.';
        }catch(error){status.textContent=error.message+' You can also open Orbit in Chrome and choose Set up Auto Apply.';}
        finally{setup.disabled=false;}
      }},'Set up Auto Apply');
      body.push(setup,status,readinessStatus,link('Connect Chrome if needed','#settings/auto-apply/chrome'),el('a',{href:'#demo-application',target:'_blank',rel:'noopener noreferrer',class:'secondary'},'Try a practice application'),el('p',{class:'muted'},'Practice is optional and does not submit an application.'));
    }
    if(step===2)body.push(el('a',{href:'#demo-application',target:'_blank',rel:'noopener noreferrer',class:'secondary'},'Open practice application'),el('p',{class:'muted'},'Practice only. Nothing is submitted.'));
    if(step===3)body.push(el('p',{class:'muted'},'If Orbit is not pinned, open the puzzle-piece menu and choose Orbit.'),link('Need to connect Chrome?','#settings/auto-apply/chrome'));
    if(step===4)body.push(el('p',{class:'muted'},'Orbit may ask for missing information. You always control the final Submit.'),link('Manage your profile','#profile'));
    modal.content.replaceChildren(...body);
    back.hidden=step===0;next.disabled=step===0&&!(chromeReady(chromeState));next.textContent=step===steps.length-1?'Got it':'Continue';modal.footer.replaceChildren(back,later,next);
  }
  back.onclick=()=>{if(step>0){step--;render();}};
  next.onclick=async()=>{
    if(step===0 && !(chromeReady(chromeState)))return;
    if(step===1){
      next.disabled=true;readinessStatus.textContent='Checking your saved setup…';
      try{const account=await api('/api/workspace/application-profile',{signal:modal.ctx.signal});
        const receipt=await extensionMessage(ctx.config.extensionId,'orbit-apply-readiness',{expectedAccountId:account.accountId});
        if(modal.ctx.signal.aborted)return;
        if(!receipt.ready){readinessStatus.textContent='Finish and save the required application details in Chrome first.';return;}
      }catch(error){readinessStatus.textContent=error.message;return;}
      finally{next.disabled=false;}
    }
    if(step<steps.length-1){step++;render();}else{remember();modal.finish();}
  };
  later.onclick=()=>modal.dismiss();render();return modal;
}
