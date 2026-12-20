import { releaseAccepted } from './release-compat.js';
import { el, link } from './ui.js';
import { deferFirstRun, firstRunProgress, readFirstRun, writeFirstRun } from './first-run.js';
import { applicationProfileEditor, shareReviewedProfile, sharingDisclosure } from './application-profile.js';
import { resumeEditor } from './resume-editor.js';
import { browserConnection, extensionMessage, chromeSetupReady } from './browser-connection.js';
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
  const dismiss=()=>{if(dismissed || close.disabled)return;dismissed=true;local.abort();dialog.close();dialog.remove();onDismiss?.();};
  close.addEventListener('click',dismiss);
  dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
  dialog.append(close,el('header',{class:'setup-modal-header'},
    el('orbit-native-orb',{size:64,state:'idle','aria-hidden':'true'}),heading,sub),content,footer);
  ctx.signal.addEventListener('abort',()=>{dismissed=true;local.abort();if(dialog.open)dialog.close();dialog.remove();},{once:true});
  return {dialog,heading,sub,content,footer,close,dismiss,ctx:{...ctx,signal:local.signal},finish(){dismissed=true;local.abort();dialog.close();dialog.remove();},show(){
    if(ctx.signal.aborted || !dialog.isConnected || dialog.open)return;
    dialog.showModal();
    // Do not open a software keyboard over the question on a phone.
    const answer=matchMedia('(pointer:fine)').matches && dialog.querySelector('.single-input input');
    (answer || dialog.querySelector('h1') || heading).focus({preventScroll:true});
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
  const profile=applicationProfileEditor(ctx,{embedded:true,progressive:true});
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
    const descriptions=['Used for your applications and outreach.','Add what you know. You can edit this anytime.','Optional. Keep the résumé on file or choose a new one.','One connection for both Outreach and Auto Apply.'];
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

// Auto Apply setup is a short question flow; see apply-setup.js.
export { applyTutorialModal } from './apply-setup.js';
