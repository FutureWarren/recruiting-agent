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

// The saved step is a return point. Only a fresh account-bound receipt can
// advance the tutorial past private setup, even after a browser restart.
export function applyTutorialModal(ctx) {
  const key='apply-tutorial';
  const modal=dialogShell(ctx,'Apply with Orbit',()=>deferFirstRun(ctx,key));
  modal.dialog.addEventListener('close',()=>window.dispatchEvent(new Event('orbit:apply-guide')),{once:true});
  const saved=readFirstRun(ctx,key);
  const panel=modal.ctx;
  const returning=saved.step>0 && !saved.completed;
  const header=el('div',{class:'apply-progress'});
  modal.heading.before(header);
  modal.dialog.classList.add('apply-guide','desktop-apply-guide');
  const back=el('button',{type:'button',class:'secondary'},'Back');
  const next=el('button',{type:'button',class:'primary'},'Continue');
  const later=el('button',{type:'button',class:'text-button',onclick:()=>modal.dismiss()},'Set up later');
  const notice=el('p',{role:'status',class:'setup-modal-status'});
  const titles=['Connect Orbit for Chrome','Prepare your application profile','Fill a form in Chrome'];
  const notes=['Use the Chrome profile where you open job applications.',
    'Use your saved details, then finish private questions in Chrome.',
    'Open an employer’s application in Chrome. You control the final submission.'];
  let step=0, state={}, busy=false, initial=true;
  const persist=()=>writeFirstRun(ctx,key,{step,completed:false});
  const canContinue=()=>chromeSetupReady(state) && state.online;
  const controls=()=>{
    next.disabled=busy || (step!==2 && !canContinue());
    back.disabled=setup.disabled=busy;
    back.hidden=step===0;
    setup.disabled=busy || !canContinue();
    next.textContent=step===2?'Got it':step===1 && !state.setupComplete?'Check my profile':'Continue';
    // Emphasize only the next usable action. Secondary checks remain available.
    const needsSetup=step===1 && !state.setupComplete;
    next.className=needsSetup?'secondary':'primary';
    setup.className=state.setupComplete?'secondary':'primary';
  };
  function move(index){
    step=index;initial=false;persist();render();modal.heading.focus({preventScroll:true});modal.dialog.scrollTop=0;
  }
  let reviewed;
  const consent=el('div',{class:'sharing-consent',hidden:true},
    el('p',{},'Profile sharing is off. Enable it to review your saved details in Chrome, or set up locally from the extension.'),
    sharingDisclosure());
  const setup=el('button',{type:'button',class:'primary'},'Set up Auto Apply');
  const reconnectHint='Check the Chrome connection below before continuing.';
  const reconnect=el('details',{class:'onboard-reconnect'},el('summary',{},'Chrome connection'));
  const connection=browserConnection(panel,{product:'auto-apply',compact:true,embeddedSetup:true,onConnectionChange:s=>{
    state=s;
    if(initial && canContinue()){
      initial=false;
      if(s.setupComplete && !saved.completed)move(2);
      else if(returning || !saved.completed)move(1);
    }else if(step===1 && !canContinue()){
      reviewed=null;consent.hidden=true;setup.textContent='Set up Auto Apply';
      notice.textContent=reconnectHint;
      reconnect.open=true;
    }else if(step===1 && canContinue() && s.setupComplete && !busy){
      notice.textContent='Chrome verified your saved profile. Continue when you’re ready.';
    }else if(step===1 && canContinue() && !busy && notice.textContent===reconnectHint){
      notice.textContent='';
    }
    controls();
  }});
  const practice=()=>el('a',{href:'#demo-application',target:'_blank',rel:'noopener noreferrer',class:'secondary'},'Try a practice application');
  function render(){
    header.replaceChildren(firstRunProgress('Auto Apply',step+1,3));
    modal.heading.textContent=titles[step];modal.sub.textContent=notes[step];
    notice.textContent='';
    const body=[];
    if(step===0)body.push(connection,link('Start with your résumé instead','#profile/resume'));
    if(step===1){
      reconnect.append(connection);
      body.push(consent,setup,notice,el('p',{class:'muted'},'Eligibility and voluntary disclosures stay in Chrome.'),
        el('div',{class:'apply-review-links'},link('Review shared profile','#profile/application'),practice()),reconnect);
    }
    if(step===2)body.push(el('ol',{class:'apply-how'},
      el('li',{},'Open Orbit from the Chrome extensions menu.'),
      el('li',{},'Choose Apply and start Autopilot on the selected form.'),
      el('li',{},'Check the filled fields and complete any missing answers.')),practice(),
      el('p',{class:'muted'},'The practice form never submits a job application.'),link('Manage your profile','#profile'));
    modal.content.replaceChildren(...body);
    modal.footer.replaceChildren(later,back,next);
    controls();
  }
  async function verify(open){
    if(busy || !canContinue())return;
    busy=true;controls();
    notice.textContent=open?'Opening your private setup…':'Checking your saved answers…';
    try{
      let account;
      if(open && reviewed){
        const snapshot=reviewed;
        reviewed=null;consent.hidden=true;setup.textContent='Set up Auto Apply';
        account=await shareReviewedProfile(panel,snapshot);
      }else account=await api('/api/workspace/application-profile',{signal:panel.signal});
      panel.signal.throwIfAborted();
      if(account.accountId!==ctx.owner || !Number.isSafeInteger(account.version))throw Error('Check the signed-in account and reconnect Chrome.');
      if(open && account.profileSyncEnabled===false){
        reviewed=account;consent.hidden=false;
        setup.textContent='Enable sharing and open Chrome';
        notice.textContent='';
        return;
      }
      if(open){
        if(!canContinue())throw Error('Reconnect Chrome before opening setup.');
        const result=await extensionMessage(ctx.config.extensionId,'orbit-application-profile-sync',{expectedAccountId:ctx.owner,expectedVersion:account.version,setup:true});
        if(result.version!==account.version || !releaseAccepted(ctx.config,result.releaseId))throw Error('Update Orbit and reload your saved profile before continuing.');
        notice.textContent='Save your answers in the new Chrome tab, then return here.';
      }else{
        const result=await extensionMessage(ctx.config.extensionId,'orbit-apply-readiness',{expectedAccountId:ctx.owner});
        if(panel.signal.aborted)return;
        if(!canContinue())throw Error('Reconnect Chrome and check the profile again.');
        if(result.ready)move(2);
        else notice.textContent='Finish the required answers in Chrome and save your profile first.';
      }
    }catch(error){if(!panel.signal.aborted)notice.textContent=error.message;}
    finally{busy=false;controls();}
  }
  setup.onclick=()=>verify(true);
  back.onclick=()=>{if(step>0)move(step-1);};
  next.onclick=()=>{
    if(busy)return;
    if(step===0 && canContinue())move(1);
    else if(step===1)void verify(false);
    else if(step===2){writeFirstRun(ctx,key,{completed:true});modal.finish();}
  };
  render();return modal;
}
