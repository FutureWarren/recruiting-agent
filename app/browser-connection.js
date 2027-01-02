import { glyph } from './navigation.js';
import { acceptsExtension, accountIssue, connectionSnapshot, supportsAccountCheck } from './chrome-state.js';
import { markBrowserHandoff } from './task-return.js';
import { api } from './api.js';
import { el, action, muted, link, announce } from './ui.js';
import { leverPostingUrl } from './jobs.js';
import { applyProfileTransfer } from './apply-profile-transfer.js';
import { chromeInstallGuide } from './chrome-install-guide.js';

// Chrome extensions cannot be installed on a phone or tablet.
const handheld=()=>/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent||'') || (navigator.maxTouchPoints>1 && /Macintosh/.test(navigator.userAgent||''));
const packagedExtensionId='iklepcigjgjccemdfajanmnkpogbnmma';

export function extensionMessage(extensionId,type,extra={}) {
  const runtime=window.chrome?.runtime;
  if(!/^[a-p]{32}$/.test(extensionId) || !runtime?.sendMessage) {
    throw Object.assign(Error('Open Orbit in desktop Chrome to use the extension.'),{missing:true});
  }
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('The extension did not respond. Check the Chrome Extensions menu, then refresh the connection.')),['orbit-connect','orbit-research-window','orbit-outreach-window','orbit-apply-readiness','orbit-application-profile-sync','orbit-application-setup','orbit-application-setup-status'].includes(type)?25000:type==='orbit-gmail-account'?45000:type==='orbit-apply-queue'?(extra.action==='start'?120000:25000):4500);
    try {
      runtime.sendMessage(extensionId,{type,...extra},response=>{
        clearTimeout(timer);
        if(runtime.lastError) return reject(Object.assign(Error('Orbit did not respond in this Chrome profile. Check that it is enabled in the Extensions menu.'),{missing:true}));
        if(type==='orbit-installed-ping') {
          if(response?.installed===true && response.extensionId===extensionId)return resolve(response);
          return reject(Object.assign(Error('Orbit could not verify the extension in this profile.'),{missing:true}));
        }
        if(type==='orbit-connect' && response?.connected===true) return resolve();
        if(type==='orbit-place-window') return resolve(response);
        if(type==='orbit-gmail-account') return Array.isArray(response?.accounts)?resolve(response):reject(Error('Orbit for Chrome did not answer. Try again.'));
        if(type==='orbit-gmail-reply') return response?.started===true?resolve(response):reject(Error(response?.error || 'Orbit for Chrome did not answer.'));
        if(type==='orbit-gmail') return typeof response?.on==='boolean'?resolve(response):reject(Error(response?.error || 'Orbit for Chrome did not answer. Try again.'));
        if(type==='orbit-apply-queue') return Array.isArray(response?.jobs)?resolve(response):reject(Error(response?.error || 'Orbit for Chrome did not answer. Try again.'));
        if(type==='orbit-research-window' && response?.opened===true) return resolve(response);
        if(type==='orbit-research-window' && typeof response?.error==='string') return reject(Error(response.error));
        if(type==='orbit-outreach-window' && (response?.authorized===true || response?.needsSignIn===true)) return resolve(response);
        if(type==='orbit-outreach-window' && typeof response?.error==='string') return reject(Error(response.error));
        if(type==='orbit-apply-readiness' && response?.checked===true && typeof response.ready==='boolean') return resolve(response);
        if(type==='orbit-apply-readiness' && response?.error) return reject(Error(response.error));
        if(type==='orbit-application-profile-sync' && response?.prepared===true) return resolve(response);
        if(type==='orbit-application-setup' && response?.saved===true) return resolve(response);
        if(type==='orbit-application-setup-status' && response?.checked===true && Array.isArray(response.answered)) return resolve(response);
        if(type==='orbit-application-setup-status' && response?.error) return reject(Error(response.error));
        if(type==='orbit-application-setup' && response?.error) return reject(Error(response.message || response.error));
        if(type==='orbit-application-profile-sync' && response?.error) return reject(Error(response.message || response.error));
        if(response?.error==='Orbit connection request failed (409).')return reject(Error('Update Orbit for Chrome and reconnect.'));
        if(response?.error==='Orbit connection request failed (410).')return reject(Error('That connection request expired. Choose Connect extension to try again.'));
        if(response?.error==='Disconnect this browser before pairing it again.') {
          return reject(Error('This Chrome profile already has an Orbit connection. To switch accounts, open Settings in the Orbit side panel and choose Disconnect this Chrome, then connect here again.'));
        }
        reject(Error('Chrome could not complete the connection. Open the extension to check its status, then try again.'));
      });
    } catch(error) {
      clearTimeout(timer);reject(error);
    }
  });
}

// The receipt checks account ownership. Its "ready" flag describes the
// application profile, not permission to use a LinkedIn tab.
async function readIdentity(ctx,ping) {
  if(!supportsAccountCheck(ping) || !acceptsExtension(ctx.config,ping))return;
  if(!ctx.owner)return {state:'unknown'};
  try {
    const receipt=await extensionMessage(ctx.config.extensionId,'orbit-apply-readiness',{expectedAccountId:ctx.owner});
    return {state:'verified',ready:receipt.ready};
  } catch(error) {
    return {state:accountIssue(error.message)};
  }
}

async function readBrowserState(signal){
  const device=await api('/api/extension-beta/state',{signal});
  if(!['Connected','Reconnecting','Stopped','Disconnected','Not connected'].includes(device?.status)){
    throw Error('Chrome status is unavailable. Check the connection again.');
  }
  return device;
}

const goalAccess='Open https://www.linkedin.com in Chrome. In Orbit for Chrome, choose “Authorize this page for goal tasks”.';
const grantSteps='On your signed-in LinkedIn tab, open Orbit for Chrome from the Extensions menu and choose “Use this LinkedIn tab”.';
const grantCheck='If Orbit already shows an authorized tab, keep it open and check again here.';
// This signal comes from the running background worker. Two older packages
// have the same release number, and a missing tab grant is not a version check.
export const needsOutreachUpdate=ping=>ping?.installed===true && !(ping.outreachTabVersion>=1);
export const outreachUpdateSteps='Update Orbit for Outreach. Replace the files in your unpacked extension folder, open chrome://extensions and click Reload on Orbit. Refresh this page, then choose “Authorize this page for goal tasks” on the tab you want to use.';
export function outreachDownload(config){
  const store=config.storeExtensionId && config.extensionId===config.storeExtensionId;
  return store?link('Update Orbit in the Chrome Web Store','https://chromewebstore.google.com/detail/'+config.storeExtensionId):
    link('Download the updated Chrome extension','/app/assets/orbit-apply-preview.zip');
}
/** The few words next to “Chrome extension” in the menu. Only looks, never connects. */
export async function extensionStatus(ctx){
  if(handheld() || !ctx.config.extensionId)return null;
  let state;
  try{state=await outreachConnection(ctx);}catch{return null;}
  return !state.installed?{tone:'off',label:'Add'}:!state.compatible?{tone:'act',label:'Update'}:state.local==='mismatch'?{tone:'act',label:'Other account'}:
    state.online?{tone:'on',label:'Connected'}:state.waiting?{tone:'wait',label:'Reconnecting'}:state.local==='unknown'?null:{tone:'act',label:'Connect'};
}
export async function outreachConnection(ctx,goalTask=false) {
  // A read-only check. Never claim a pairing code or switch tabs on submit.
  const {config,signal}=ctx;
  const [device,ping]=await Promise.all([
    readBrowserState(AbortSignal.any([signal,AbortSignal.timeout(12000)])),
    Promise.resolve().then(()=>extensionMessage(config.extensionId,'orbit-installed-ping')).catch(error=>{
      if(!error.missing)throw error;
      return null;
    })
  ]);
  if(signal.aborted)throw signal.reason;
  const identity=await readIdentity(ctx,ping);
  const state=connectionSnapshot(config,device,ping,identity);
  if(goalTask){
    state.authorized=state.online && !needsOutreachUpdate(ping) && device.goalBrowserReady===true && device.authorizedTabs?.browser>0;
    state.ready=state.authorized && device.agentReady!==false;
  }
  const ownWindow=ping?.outreachWindow>=1;
  const message=!state.installed?'Install or enable Orbit for Chrome in this profile.':
    !state.compatible?'Update Orbit for Chrome and reconnect.':
    state.local==='mismatch'?'This Chrome profile uses a different Orbit account. Switch profiles before continuing.':
    state.local==='expired'?'Your Chrome connection expired. Reconnect this profile.':
    state.local==='unknown'?'Orbit could not verify the account in this Chrome profile. Check your connection and try again.':
    goalTask && needsOutreachUpdate(ping)?outreachUpdateSteps:
    state.waiting?'Chrome is reconnecting. Keep Chrome open and check again.':
    !state.online?'Connect this Chrome profile to your Orbit account.':
    device.agentReady===false?'Chrome is connected, but the browser agent is unavailable. Check again later.':
    goalTask && ownWindow?(state.ready?'Chrome is ready.':'Orbit needs its LinkedIn window in Chrome.'):
    goalTask==='research'?(state.ready?'Browser tab authorized. Check that the selected tab is https://www.linkedin.com.':goalAccess):
    goalTask?(state.ready?'Browser tab authorized. Check the selected tab before resuming.':
      'In Orbit for Chrome, choose “Authorize this page for goal tasks”. LinkedIn search access alone is insufficient.'):
    state.ready?'LinkedIn authorized for this account. Keep that tab open.':
    device.authorizedTabs?.linkedin>0?'Check the selected LinkedIn tab for a sign-in or verification prompt. Then check again here.':
    grantSteps+' '+grantCheck;
  return {...state,message};
}

export function browserConnection(ctx,{taskId,product,applicationUrl,taskStatus,goalTask=false,desktopResearch=false,fromSetup=false,compact=false,embeddedSetup=false,row=false,onConnectionChange}={}) {
  if(ctx.config.desktopOutreachEnabled===true && product==='outreach' && !taskId)desktopResearch=true;
  if(desktopResearch)goalTask=true;
  if(self!==top && new URLSearchParams(location.search).get('panel')==='1') {
    const setupHash=taskId?'#settings/'+encodeURIComponent(taskId)+'/chrome':'#settings/'+(product || 'outreach')+'/chrome';
    return el('section',{class:'service-section'},el('h2',{},'Connect this Chrome profile'),
      muted(goalTask?'Check the Chrome profile and selected tab for this action in secure setup.':'Open secure setup in a browser tab to pair once. Then choose your LinkedIn or employer tab in Orbit for Chrome and continue your task here.'),
      el('a',{href:'/app/'+setupHash,target:'_blank',rel:'noopener',class:'primary'},'Open Chrome setup'),
      taskId && link('Return to this task','#task/'+encodeURIComponent(taskId),'secondary'));
  }
  const extensionId=ctx.config.extensionId || '';
  const timedSignal=()=>AbortSignal.any([ctx.signal,AbortSignal.timeout(12000)]);
  const packaged=location.origin==='https://app.orbit-reaches.com' && extensionId===packagedExtensionId;
  const apply=product==='auto-apply';
  const posting=apply && applicationUrl ? leverPostingUrl(applicationUrl) : null;
  const scoped=Boolean(taskId || product);
  const nextLabel=taskId?'Return to this task':fromSetup?'Return to setup':apply?'Return to Apply':product==='outreach'?'Return to Outreach':'Open workspace';
  const returnHash=taskId?'#task/'+taskId:fromSetup && product?'#setup/'+product:product?'#'+product:'#home';
  const icon=el('span',{class:'settings-connection-icon','aria-hidden':'true'},glyph('chrome'));
  const section=el('section',{class:'service-section orbit-chrome'},el('div',{class:'service-heading'},icon,el('h2',{},'Chrome extension')));
  const accountState=el('p',{class:'connection-state',role:'status'},'Checking account connection…');
  const installation=el('p',{class:'muted',role:'status'},'Checking for the Orbit extension…');
  const hint=muted('');
  const toolbar=el('p',{class:'chrome-toolbar-guide',hidden:true},
    el('span',{'aria-hidden':'true'},'↗'),'Chrome toolbar → Extensions → Orbit for Chrome');
  const versionNote=el('p',{class:'connection-error',role:'status',hidden:true});
  const storeUrl=ctx.config.storeExtensionId===extensionId && /^[a-p]{32}$/.test(ctx.config.storeExtensionId || '') ? 'https://chromewebstore.google.com/detail/'+ctx.config.storeExtensionId : null;
  // The downloaded copy never updates itself. Once Orbit is in the Chrome Web Store, say how to move over.
  const storeId=ctx.config.storeListed===true && ctx.config.storeExtensionId!==extensionId && /^[a-p]{32}$/.test(ctx.config.storeExtensionId || '')?ctx.config.storeExtensionId:null;
  const move=storeId && !compact?el('p',{class:'muted',hidden:true},'Orbit is now in the Chrome Web Store and updates itself there. ',
    el('a',{href:'https://chromewebstore.google.com/detail/'+storeId,target:'_blank',rel:'noopener noreferrer'},'Add it to Chrome'),
    ', return here and connect it. Then remove this copy in chrome://extensions and set up Apply again.'):null;
  const guide=storeUrl || packaged ? chromeInstallGuide({storeUrl,downloadUrl:packaged&&!storeUrl?'/app/assets/orbit-apply-preview.zip':null}) : null;
  if(guide && compact)guide.classList.add('compact-install-guide');
  const mark=()=>{autoPairAttempted=false;const url=new URL(location.href);url.searchParams.set('orbitInstall','1');history.replaceState(null,'',url.href);guide?.update({started:true});void refresh(true);};
  guide?.installLinks.forEach(node=>node.addEventListener('click',mark));
  const manage=taskId?el('details',{class:'connection-options'},el('summary',{},'Connection options')):null;
  const target=goalTask && !desktopResearch?null:apply
    ? posting && el('a',{href:posting+'/apply',target:'_blank',rel:'noopener noreferrer',class:'secondary'},'Open employer form')
    : el('a',{href:'https://www.linkedin.com/',target:'_blank',rel:'noopener noreferrer',class:'secondary'},'Open LinkedIn in a new tab');
  if(target) {
    target.hidden=true;
    // The popup can focus the workspace tab where this Chrome profile was first paired.
    // Leave this tab on its own task when the user opens a new tab to grant access.
    if(taskId)target.addEventListener('click',event=>{
      if(!event.defaultPrevented && event.button===0) {
        markBrowserHandoff(ctx.owner,taskId);
        if(!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey)location.hash=returnHash;
      }
    });
  }
  const next=link(nextLabel,returnHash,'secondary');
  next.hidden=!scoped;
  const resume=action(goalTask?'Continue this task':'Continue this search',async()=>{
    const path='/api/workspace/tasks/'+taskId;
    const {task}=await api(path,{signal:ctx.signal});
    if(task?.id!==taskId || ctx.signal.aborted)return;
    if(task.status==='paused_browser'){
      // A focus refresh may predate the user releasing or switching a tab.
      if(checking)await checking;
      if(ctx.signal.aborted || document.hidden || changePending)return;
      await refresh(true);
      if(ctx.signal.aborted || !state?.ready || changePending)return;
      await api(path+'/resume',{method:'POST',body:{},signal:ctx.signal});
    }
    if(!ctx.signal.aborted)location.hash=returnHash;
  });
  resume.hidden=true;
  const failure=el('p',{class:'connection-error',role:'alert',hidden:true});

  let state, timer, checking, changePending=false, autoPairAttempted=false, pairedHere=false;
  let verification, lastStatus, failedAction, revocationDeadline=0, relayDeadline=0;
  const clearingGrant=()=>revocationDeadline>Date.now();
  const hasInstallIntent=()=>new URL(location.href).searchParams.get('orbitInstall')==='1';
  function clearInstallIntent(){
    const url=new URL(location.href);
    url.searchParams.delete('orbitInstall');
    history.replaceState(null,'',url.href);
  }
  // A verified receipt says the grant belongs to this account. A false ready
  // flag only means the application profile still needs review.
  async function checkAccount(ping, force=false) {
    if(!supportsAccountCheck(ping) || !acceptsExtension(ctx.config,ping))return;
    if(!ctx.owner)return {state:'unknown'};
    if(!force && verification?.release===ping.releaseId && verification.until>Date.now())return verification;
    const result=await readIdentity(ctx,ping);
    if(ctx.signal.aborted)return;
    // Bound device API reads while the account status is stable. Revalidate
    // on focus, install, explicit checks, state transitions and before pairing.
    verification={...result,release:ping.releaseId,until:Date.now()+(result.state==='verified'?30000:8000)};
    return verification;
  }
  function maybeAutoPair(){
    if(!hasInstallIntent() || !state || ctx.signal.aborted || document.hidden)return;
    if(state.accountVerified || (state.local==='legacy' && state.online)){clearInstallIntent();return;}
    if(!state.installed || !state.hasPanel || state.incompatible || state.active || connect.hidden)return;
    if(autoPairAttempted || changePending)return;
    autoPairAttempted=true;
    connect.click();
  }
  const guidance={
    mismatch:'This Chrome profile uses a different Orbit account. Switch Chrome profiles, or open Settings in the Orbit side panel and choose Disconnect this Chrome first.',
    expired:'Your previous Chrome connection expired. Open Settings in the Orbit side panel, choose Disconnect this Chrome and reconnect here.',
    unknown:'Check your internet connection and try again. Orbit could not verify which account this Chrome profile uses.'
  };
  async function pair(){
    const current=await extensionMessage(extensionId,'orbit-installed-ping');
    if(!acceptsExtension(ctx.config,current))throw Error('Update Orbit in this Chrome profile before reconnecting. Your saved task will stay here.');
    const identity=await checkAccount(current,true);
    if(ctx.signal.aborted || identity?.state==='verified')return;
    if(guidance[identity?.state])throw Error(guidance[identity.state]);
    const {code}=await api('/api/extension-beta/offers',{method:'POST',body:{extensionId},signal:timedSignal()});
    if(ctx.signal.aborted)return;
    await extensionMessage(extensionId,'orbit-connect',{code});
    pairedHere=true;
    // A local claim can finish before the relay publishes its first heartbeat.
    // Retry reads briefly without issuing another offer or inferring a grant.
    relayDeadline=Date.now()+12000;
    revocationDeadline=0;
    if(hasInstallIntent())clearInstallIntent();
  }
  const connect=action('Connect extension',()=>changeConnection('connect',async()=>{
    // An install can focus a new setup tab while the original tab is still open.
    // Serialize claims across tabs and recheck ownership inside the lock.
    if(navigator.locks)await navigator.locks.request('orbit-connect-'+extensionId,{signal:ctx.signal},pair);
    else await pair();
  }));
  connect.hidden=true;
  function closeWarning(){
    warning.hidden=true;
    disconnect.setAttribute('aria-expanded','false');
  }
  const disconnect=action('Disconnect Chrome from this account',()=>{
    if(!warning.hidden){closeWarning();return;}
    warning.hidden=false;
    disconnect.setAttribute('aria-expanded','true');
    cancel.focus();
  },true);
  const cancel=action('Cancel',()=>{closeWarning();disconnect.focus();},true);
  const confirm=action('Disconnect all profiles',()=>changeConnection('disconnect',async()=>{
    const receipt=await api('/api/extension-beta/stop',{method:'POST',body:{},signal:timedSignal()});
    if(ctx.signal.aborted)return;
    if(receipt?.status!=='Stopped')throw Error('Orbit could not confirm the disconnection. Try again.');
    // This endpoint revokes all devices on the current account. It never
    // touches the local extension's grant for a different account.
    closeWarning();
    pairedHere=false;
    relayDeadline=0;
    verification=undefined;
    revocationDeadline=Date.now()+30000;
    clearInstallIntent();
    announce('Chrome access revoked for this Orbit account.');
  }),true);
  const warning=el('div',{class:'chrome-revoke-warning',role:'group','aria-label':'Disconnect all Chrome profiles?',hidden:true},
    el('strong',{},'Disconnect all Chrome profiles?'),
    el('p',{},'This revokes Chrome access on every device for this Orbit account and pauses queued or running browser tasks.'),
    el('p',{},'To disconnect just one profile, open Settings in that profile’s Orbit side panel.'),
    el('div',{class:'actions'},cancel,confirm));
  closeWarning();
  disconnect.hidden=true;
  const refreshButton=action('Refresh connection',()=>{
    if(signInNeeded)autoOutreachTried=false;
    return refresh(true);
  },true);
  const advanced=compact?el('details',{class:'connection-options compact-connection-details'},
    el('summary',{},'Connection details'),installation,versionNote,disconnect,warning):null;

  async function changeConnection(kind,change) {
    if(changePending || ctx.signal.aborted)return;
    changePending=true;
    failedAction=undefined;
    failure.hidden=true;
    connect.disabled=disconnect.disabled=cancel.disabled=confirm.disabled=refreshButton.disabled=true;
    clearTimeout(timer);
    try{
      await checking;
      if(!ctx.signal.aborted)await change();
    } catch(error){
      if(!ctx.signal.aborted){
        failedAction=kind;
        failure.hidden=false;
        failure.textContent=error.name==='TimeoutError'?'The request timed out. Check your Chrome connection before trying again.':error.message;
      }
    } finally {
      changePending=false;
      connect.disabled=disconnect.disabled=cancel.disabled=confirm.disabled=refreshButton.disabled=false;
      if(!ctx.signal.aborted)await refresh(true);
    }
  }

  // With an Outreach-capable extension, open and authorize LinkedIn on our own:
  // installing Orbit for Chrome should be the only step the user takes.
  let autoOutreachTried=false,signInNeeded=false;
  function maybeOpenOutreach(snapshot,ping){
    if(autoOutreachTried || !goalTask || ctx.signal.aborted || document.hidden || changePending)return;
    if(!(ping?.outreachWindow>=1) || !snapshot.installed || !snapshot.compatible || snapshot.authorized)return;
    autoOutreachTried=true;
    connectChromeForOutreach(ctx).then(outcome=>{
      if(ctx.signal.aborted)return;
      signInNeeded=outcome==='sign_in';
      void refresh(true);
    },error=>{
      if(ctx.signal.aborted)return;
      autoOutreachTried=false;
      failure.textContent=error.message;failure.hidden=false;
    });
  }
  function render(snapshot,device,ping,probeError){
    // A failed relay revoke can hide the device from /state before the
    // server confirms revocation. Keep retry available and disable handoffs.
    const retryStop=failedAction==='disconnect';
    const updateOutreach=goalTask && (ctx.config.outreachDraftsEnabled || ctx.config.desktopOutreachEnabled===true) && needsOutreachUpdate(ping);
    if(goalTask){
      const authorized=!updateOutreach && snapshot.online && device.goalBrowserReady===true && device.authorizedTabs?.browser>0;
      snapshot={...snapshot,authorized,ready:authorized && device.agentReady!==false};
    }
    if(retryStop)snapshot={...snapshot,online:false,waiting:false,ready:false,authorized:false,setupComplete:false};
    state=snapshot;
    const {online,waiting,ready,authorized,active,accountOnline,installed,compatible,incompatible,staleDevice,local,accountVerified}=snapshot;
    if(active || local!=='expired')revocationDeadline=0;
    if(!active && !accountVerified)pairedHere=false;
    if(online || !pairedHere || retryStop)relayDeadline=0;
    const busy=active && (pairedHere || accountVerified || !installed);
    connect.hidden=retryStop || !installed || incompatible || busy || accountVerified || Boolean(guidance[local]);
    connect.textContent=active?'Connect this Chrome profile':'Connect extension';
    disconnect.hidden=!active && !retryStop;
    if(disconnect.hidden)closeWarning();
    if(manage)manage.hidden=disconnect.hidden;
    resume.hidden=!(taskId && taskStatus==='paused_browser' && ready);
    next.hidden=compact || (!scoped && !ready);
    next.className=ready && resume.hidden?'primary':'secondary';
    if(target) {
      target.hidden=compact || !online || authorized;
      target.className='primary';
    }
    if(scoped)connect.className=online?'secondary':'primary';
    const mobile=handheld();
    installation.textContent=installed
      ? !snapshot.hasPanel && !storeUrl?'The earlier Orbit Browser Connection is installed. Upgrade to Orbit for Chrome for the side panel.':'Installed in this profile'+(ping.releaseId?' · Orbit '+ping.releaseId:'')+'.'
      : mobile?'Open Orbit in Chrome on a computer to use browser tasks.'
      : probeError || 'Extension not detected in this browser. Check the Extensions menu in this Chrome profile.';
    versionNote.hidden=compatible && !updateOutreach;
    if(move)move.hidden=!installed;
    const required=ctx.config.minimumReleaseId?ctx.config.minimumReleaseId+' or newer':ctx.config.releaseId;
    versionNote.textContent=compatible?'':(required?'This workspace needs Orbit '+required+'. ':'')+'Your saved tasks will stay here.';
    if(updateOutreach)versionNote.replaceChildren(outreachDownload(ctx.config),' ',outreachUpdateSteps);
    if(guide){
      guide.hidden=mobile || (installed && !incompatible);
      guide.update({installed,compatible:!incompatible,online,started:hasInstallIntent()});
    }
    let message,help;
    if(retryStop){
      message='Disconnection not confirmed';
      help='Check your network, then retry disconnecting all Chrome profiles.';
    } else if(incompatible){
      message='Update Orbit to continue';
      help='Update this extension and check the connection again.';
    } else if(!installed){
      message=mobile?'Use Chrome on a computer':storeUrl?'Add Orbit to Chrome':accountOnline?'Check this Chrome profile':'Orbit not detected';
      help=mobile?'You can review saved tasks here. Install Orbit in desktop Chrome to run them.':
        // One click opens the store page; this page notices the installation and connects by itself.
        storeUrl?probeError || 'Choose Add to Chrome in the store, then come back here. Orbit connects by itself.':
        accountOnline?'Your account has a browser connection elsewhere. Install or enable Orbit here to use this profile.':
        probeError || (guide?'Install Orbit or enable it in Chrome’s Extensions menu.':'Install the extension supplied by your workspace in desktop Chrome.');
    } else if(staleDevice){
      message='Reconnect after updating';
      help='The account still has an older connection. Disconnect it, then connect this Chrome profile.';
    } else if(clearingGrant()){
      message='Access revoked';
      help='Waiting for this Chrome profile to clear its old connection. Orbit will check again automatically.';
    } else if(guidance[local]){
      message=local==='mismatch'?'Different Orbit accounts':local==='expired'?'Reconnect Chrome':'Unable to verify Chrome';
      help=guidance[local];
    } else if(updateOutreach){
      message='Outreach extension update required';
      help='Your task is saved. Reload Orbit before resuming.';
    } else if(goalTask && online && ping?.outreachWindow>=1){
      message=ready?'Chrome is ready':authorized?'Waiting for the browser agent':signInNeeded?'Sign in to LinkedIn':'Opening LinkedIn…';
      help=ready?'Orbit works in its own LinkedIn window. Keep that window open.':authorized?'Keep Orbit’s LinkedIn window open. This usually takes a moment.':
        signInNeeded?'Sign in to LinkedIn in the window Orbit opened, then choose Continue.':'Orbit opens its own LinkedIn window. This takes a few seconds.';
    } else if(goalTask && online){
      message=embeddedSetup?(ready?'Browser tab authorized':authorized?'Waiting for the browser agent':'Authorize your LinkedIn tab'):ready?'Browser tab authorized':authorized?'Waiting for the browser agent':'Outreach needs a browser tab';
      help=desktopResearch && !authorized?goalAccess:embeddedSetup?(ready?'Keep the authorized LinkedIn tab open.':'After authorizing LinkedIn, choose Check again.'):authorized?'Keep the selected tab open and check the task before resuming.':
        'Check for Outreach tab access in this Chrome profile. If the extension only offers LinkedIn search or application tabs, contact support for a compatible version.';
    } else if(authorized) {
      message=ready?'Ready · LinkedIn tab authorized':'LinkedIn tab authorized';
      help=(!accountVerified?'This account has an authorized LinkedIn tab. It may be in another Chrome profile. ':'')+
        (ready?'Keep the authorized tab open. '+(resume.hidden?'You can return to your search.':'Choose Continue this search below to resume.'):
        'The browser agent is unavailable. Keep your tab open and check again later.');
    } else if(online){
      message=accountVerified?'Chrome connected':'A Chrome extension is connected to this Orbit account.';
      help=apply?(posting?'Open the employer form and choose “Use this application tab” in Orbit. Then return to the task to check the form.':'Open an application in Chrome and choose Orbit from your toolbar.'):
        device.authorizedTabs?.linkedin>0?'If LinkedIn asks for verification, finish it in that tab and authorize the tab again.':
        compact?'Orbit will ask before using your LinkedIn tab.':grantSteps+' '+grantCheck;
    } else if(waiting || accountVerified){
      message='Reconnecting to Orbit for Chrome…';
      help='Keep Chrome open. Orbit will check again automatically. If this continues, open the Orbit side panel and see what it says.';
    } else if(active){
      message='This Chrome profile is not connected';
      help='Another browser is linked to your account. Connect this profile to work here.';
    } else {
      message='Ready to connect';
      help='Connect this Chrome profile to your signed-in Orbit account.';
    }
    if(accountState.textContent!==message)accountState.textContent=message;
    toolbar.hidden=compact || apply || goalTask || !online || authorized;
    const signingIn=signInNeeded && online && !authorized;
    refreshButton.textContent=signingIn?'Continue':compact?'Check again':'Refresh connection';
    refreshButton.className=signingIn?'primary':'secondary';
    // In a setup step there is nothing to check once Chrome is ready, or on a phone.
    // Nor before Orbit comes from the store: the page looks again on its own.
    if(embeddedSetup)refreshButton.hidden=advanced.hidden=ready || mobile || Boolean(storeUrl && !installed && !probeError);
    if(hint.textContent!==help)hint.textContent=help;
    // As one row of Settings there is nothing to do once Chrome is connected. The rest is on its own page.
    if(row){advanced.hidden=true;refreshButton.hidden=online || mobile || Boolean(storeUrl && !installed && !probeError);}
    if(failedAction==='connect' && accountVerified)failure.hidden=true;
    accountState.dataset.phase=ready || (apply && online)?'ready':active || !compatible || guidance[local]?'waiting':'idle';
    icon.replaceChildren(glyph(online?'check':'chrome'));
    icon.classList.toggle('connected',online);
    onConnectionChange?.(snapshot);
    maybeOpenOutreach(snapshot,ping);
  }

  async function check(force){
    let probeError='';
    const probe=Promise.resolve().then(()=>extensionMessage(extensionId,'orbit-installed-ping')).catch(error=>{
      if(!error.missing)probeError=error.message;
      return null;
    });
    const [device,ping]=await Promise.all([readBrowserState(timedSignal()),probe]);
    if(ctx.signal.aborted || changePending)return;
    if(!ping || !supportsAccountCheck(ping))verification=undefined;
    const identity=await checkAccount(ping,force || device.status!==lastStatus);
    if(ctx.signal.aborted || changePending)return;
    lastStatus=device.status;
    render(connectionSnapshot(ctx.config,device,ping,identity,apply),device,ping,probeError);
  }
  function refresh(force=false) {
    clearTimeout(timer);
    if(!extensionId || ctx.signal.aborted || document.hidden || changePending)return Promise.resolve();
    if(checking)return checking;
    checking=check(force || clearingGrant()).catch(error=>{
      if(ctx.signal.aborted || changePending)return;
      state=undefined;verification=undefined;
      onConnectionChange?.({installed:false,compatible:false,online:false,ready:false});
      accountState.textContent='Account connection could not be checked.';
      accountState.dataset.phase='waiting';
      hint.textContent=error.status===401?'Sign in again, then check Chrome.':'Check your internet connection and try again.';
      installation.textContent='';versionNote.hidden=toolbar.hidden=true;
      if(guide)guide.hidden=true;
      if(target)target.hidden=true;
      resume.hidden=connect.hidden=disconnect.hidden=true;
      closeWarning();
      next.hidden=compact || !scoped;next.className='secondary';
      icon.replaceChildren(glyph('chrome'));icon.classList.remove('connected');
      if(manage)manage.hidden=true;
    }).finally(()=>{
      checking=undefined;
      if(ctx.signal.aborted || document.hidden || changePending)return;
      const awaitingRelay=state?.accountVerified && !state.active && relayDeadline>Date.now();
      const interval=awaitingRelay ? 1200 : clearingGrant() || state?.waiting || (!state?.installed && hasInstallIntent()) ? 2800 :
        state?.online && (taskId || compact) ? 4500 : state?.installed && state.online ? 15000 : 8000;
      timer=setTimeout(()=>refresh(),interval);
      maybeAutoPair();
    });
    return checking;
  }
  if(scoped && !compact)section.append(muted(goalTask?'Your task stays open here while you connect.':apply
    ? 'Orbit uses Chrome to prepare the employer form you select. Your application stays open here while you connect.'
    : 'Orbit uses the LinkedIn tab you select to verify people for this search. Your search stays open here while you connect.'));
  if(compact){
    section.classList.add('compact-browser-connection');
    section.append(accountState,hint,failure);
  }else section.append(accountState,installation,versionNote,toolbar,hint,failure);
  if(move)section.append(move);
  if(guide)section.append(guide);
  section.append(el('div',{class:'actions'},resume,target,connect,compact?null:next,refreshButton,manage||compact?null:disconnect));
  if(!compact && !manage)section.append(warning);
  if(compact){
    refreshButton.textContent='Check again';
    if(row)refreshButton.after(link('Manage','#settings/chrome','secondary'));
    section.append(advanced);
  }
  if(manage){manage.hidden=true;manage.append(disconnect,warning);section.append(manage);}
  if(apply && !taskId && !compact){
    if(ctx.config.releaseId || ctx.config.storeExtensionId){
      section.append(link('Manage application profile','#profile/application','secondary'));
    }else{
      // Compatibility for older standalone extensions without account sync.
      section.append(applyProfileTransfer(ctx,fromSetup));
    }
  }
  if(extensionId) {
    for(const event of ['focus','online','offline','pageshow'])window.addEventListener(event,()=>void refresh(true),{signal:ctx.signal});
    document.addEventListener('visibilitychange',()=>{
      clearTimeout(timer);
      if(!document.hidden)void refresh(true);
    },{signal:ctx.signal});
    ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    void refresh(true);
  } else {
    accountState.textContent='Chrome pairing is unavailable.';
    installation.hidden=true;hint.textContent='An extension has not been configured for this workspace.';
    connect.hidden=true;refreshButton.hidden=true;
  }
  return section;
}

// Setup can proceed during a verified reconnect; actual browser work still checks its own readiness.
// One click from a task: pair this Chrome profile if needed, then let the
// extension open LinkedIn and authorize that tab. Older extensions fall back
// to the manual popup step. Returns 'ready', 'sign_in' or 'manual'.
export async function connectChromeForOutreach(ctx) {
  const extensionId=ctx.config.extensionId||'';
  let ping;
  try { ping=await extensionMessage(extensionId,'orbit-installed-ping'); }
  catch(error){ throw Object.assign(Error(error.missing?'Install Orbit for Chrome in this Chrome profile, then try again.':error.message),{install:Boolean(error.missing)}); }
  if(!acceptsExtension(ctx.config,ping))throw Error('Update Orbit for Chrome, then try again.');
  const identity=await readIdentity(ctx,ping);
  if(identity?.state==='mismatch')throw Error('This Chrome profile is signed in to a different Orbit account. Use the Chrome profile you connected before, or disconnect it in the Orbit side panel.');
  if(identity?.state!=='verified'){
    const claim=async()=>{
      const {code}=await api('/api/extension-beta/offers',{method:'POST',body:{extensionId},signal:AbortSignal.any([ctx.signal,AbortSignal.timeout(12000)])});
      await extensionMessage(extensionId,'orbit-connect',{code});
    };
    if(navigator.locks)await navigator.locks.request('orbit-connect-'+extensionId,{signal:ctx.signal},claim); else await claim();
  }
  if(!(ping.outreachWindow>=1))return 'manual';
  const account=await api('/api/workspace/application-profile',{signal:ctx.signal});
  if(!account?.accountId || account.accountId!==ctx.owner)throw Error('Your Orbit account could not be verified. Refresh and try again.');
  // The relay may take a moment to see a fresh pairing.
  for(let attempt=0;;attempt++){
    try{
      const result=await extensionMessage(extensionId,'orbit-outreach-window',{accountId:account.accountId});
      return result.authorized?'ready':'sign_in';
    }catch(error){
      if(attempt>=3 || !/Connect this Chrome profile to Orbit first/.test(error.message))throw error;
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
  }
}

export const chromeSetupReady = s=>Boolean(s.installed&&s.compatible&&s.hasPanel&&(s.online||s.waiting));
