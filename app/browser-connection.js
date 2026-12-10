import { platformGuide } from './platform-guide.js';
import { markBrowserHandoff } from './task-return.js';
import { api } from './api.js';
import { el, action, muted, link, announce } from './ui.js';
import { leverPostingUrl } from './jobs.js';
import { applyProfileTransfer } from './apply-profile-transfer.js';

const previewOrigin='https://web-first-preview-staging.up.railway.app';
const previewExtensionId='iklepcigjgjccemdfajanmnkpogbnmma';

export function extensionMessage(extensionId,type,extra={}) {
  const runtime=window.chrome?.runtime;
  if(!/^[a-p]{32}$/.test(extensionId) || !runtime?.sendMessage) {
    throw Error('Open this page in desktop Chrome and reload it after installing Orbit Apply.');
  }
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('The extension did not respond. Check the Chrome Extensions menu, then refresh the connection.')),['orbit-connect','orbit-research-window','orbit-apply-readiness'].includes(type)?25000:4500);
    try {
      runtime.sendMessage(extensionId,{type,...extra},response=>{
        clearTimeout(timer);
        if(runtime.lastError) return reject(Error('Orbit Apply could not be reached. Check that it is enabled in this Chrome profile and reload this page.'));
        if(type==='orbit-installed-ping' && response?.installed===true && response.extensionId===extensionId) return resolve(response);
        if(type==='orbit-connect' && response?.connected===true) return resolve();
        if(type==='orbit-research-window' && response?.opened===true) return resolve(response);
        if(type==='orbit-research-window' && typeof response?.error==='string') return reject(Error(response.error));
        if(type==='orbit-apply-readiness' && response?.checked===true && typeof response.ready==='boolean') return resolve(response);
        if(type==='orbit-apply-readiness' && response?.error) return reject(Error(response.error));
        if(type==='orbit-application-profile-sync' && response?.prepared===true) return resolve(response);
        if(type==='orbit-application-profile-sync' && response?.error) return reject(Error(response.message || response.error));
        if(response?.error==='Disconnect this browser before pairing it again.') {
          return reject(Error('This Chrome profile already has an Orbit connection. To switch accounts, open Orbit Apply, choose Disconnect account, then connect here again.'));
        }
        reject(Error('Chrome could not complete the connection. Open the extension to check its status, then try again.'));
      });
    } catch(error) {
      clearTimeout(timer);reject(error);
    }
  });
}

function previewInstallation() {
  const download=el('a',{href:'/app/assets/orbit-apply-preview.zip',download:'orbit-apply-preview.zip'},'Download Orbit Apply for staging');
  return el('details',{class:'extension-guide'},el('summary',{},'Install the preview extension'),
    el('ol',{},
      el('li',{},download,' and unzip the file on the computer where you use Chrome.'),
      el('li',{},'In Chrome, enter ',el('code',{},'chrome://extensions'),' in the address bar. Turn on ',
        el('strong',{},'Developer mode'),', choose ',el('strong',{},'Load unpacked'),', and select the extracted folder containing ',el('code',{},'manifest.json'),'.'),
      el('li',{},'Return to this Orbit page. Orbit connects automatically after an installation you started here. If needed, choose ',el('strong',{},'Connect extension'),'.')));
}

export function browserConnection(ctx,{taskId,product,applicationUrl,taskStatus,fromSetup=false,compact=false,embeddedSetup=false,onConnectionChange}={}) {
  if(self!==top && new URLSearchParams(location.search).get('panel')==='1') {
    const setupHash=taskId?'#settings/'+encodeURIComponent(taskId)+'/chrome':'#settings/'+(product || 'outreach')+'/chrome';
    return el('section',{class:'service-section'},el('h2',{},'Connect this Chrome profile'),
      muted('Open secure setup in a browser tab to pair once. Then choose your LinkedIn or employer tab in Orbit Apply and continue your task here.'),
      el('a',{href:'/app/'+setupHash,target:'_blank',rel:'noopener',class:'primary'},'Open Chrome setup'),
      taskId && link('Return to this task','#task/'+encodeURIComponent(taskId),'secondary'));
  }
  const extensionId=ctx.config.extensionId || '';
  const packaged=[previewOrigin,'https://app.orbit-reaches.com'].includes(location.origin) && extensionId===previewExtensionId;
  const apply=product==='auto-apply';
  const posting=apply && applicationUrl ? leverPostingUrl(applicationUrl) : null;
  const scoped=Boolean(taskId || product);
  const nextLabel=taskId?'Return to this task':fromSetup?'Return to setup':apply?'Return to Auto Apply':product==='outreach'?'Return to Outreach':'Open workspace';
  const returnHash=taskId?'#task/'+taskId:fromSetup && product?'#setup/'+product:product?'#'+product:'#home';
  const icon=el('span',{class:'settings-connection-icon','aria-hidden':'true'},'↗');
  const section=el('section',{class:'service-section'},el('div',{class:'service-heading'},icon,el('h2',{},'Chrome extension')));
  const accountState=el('p',{class:'connection-state',role:'status'},'Checking account connection…');
  const installation=el('p',{class:'muted',role:'status'},'Looking for Orbit Apply in this browser…');
  const hint=muted('');
  const versionNote=el('p',{class:'connection-error',role:'status',hidden:true});
  const guide=packaged?previewInstallation():null;
  const storeUrl=ctx.config.storeExtensionId===extensionId && /^[a-p]{32}$/.test(ctx.config.storeExtensionId || '') ? 'https://chromewebstore.google.com/detail/'+ctx.config.storeExtensionId : null;
  const installLink=storeUrl ? el('a',{href:storeUrl,target:'_blank',rel:'noopener',class:'primary',hidden:true},'Install Orbit for Chrome') : null;
  if(guide && compact)guide.classList.add('compact-install-guide');
  // The install opens in a separate tab; only a user who clicked install
  // explicitly asks the new extension to return to this exact onboarding tab.
  if(embeddedSetup || fromSetup){
    const mark=()=>{const url=new URL(location.href);url.searchParams.set('orbitInstall','1');history.replaceState(null,'',url.href);};
    installLink?.addEventListener('click',mark);
    guide?.querySelector('a[download]')?.addEventListener('click',mark);
  }
  const manage=taskId?el('details',{class:'connection-options'},el('summary',{},'Connection options')):null;
  const target=apply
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
  const resume=action('Continue this search',async()=>{
    const path='/api/workspace/tasks/'+taskId;
    const {task}=await api(path,{signal:ctx.signal});
    if(task?.id!==taskId || ctx.signal.aborted)return;
    if(task.status==='paused_browser')await api(path+'/resume',{method:'POST',body:{},signal:ctx.signal});
    if(!ctx.signal.aborted)location.hash=returnHash;
  });
  resume.hidden=true;
  const failure=el('p',{class:'connection-error',role:'alert',hidden:true});

  const connect=action('Connect extension',()=>changeConnection(async()=>{
    try {
      const current=await extensionMessage(extensionId,'orbit-installed-ping');
      if(ctx.config.releaseId && (current.releaseId!==ctx.config.releaseId || current.capabilities?.unifiedWorkspace!==1))
        throw Error('Update Orbit in this Chrome profile before reconnecting. Your saved task will stay here.');
      if(ctx.signal.aborted)return;
      showInstall(true);
      const {code}=await api('/api/extension-beta/offers',{method:'POST',body:{extensionId},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      await extensionMessage(extensionId,'orbit-connect',{code});
    } catch(error) {
      if(!ctx.signal.aborted){failure.hidden=false;failure.textContent=error.message;}
      return;
    }
    if(ctx.signal.aborted)return;
    justPaired=true;
    if(hasInstallIntent())clearInstallIntent();
    announce('');
    await refreshStateAfterAction();
  }));
  const disconnect=action('Disconnect Chrome from this account',()=>changeConnection(async()=>{
    await api('/api/extension-beta/stop',{method:'POST',body:{},signal:ctx.signal});
    if(ctx.signal.aborted)return;
    // The server revokes this account's devices. A local extension may belong to another account.
    justPaired=false;
    announce('Chrome access revoked for this Orbit account.');
    await refreshStateAfterAction();
  }),true);
  disconnect.hidden=true;
  const refreshButton=action('Refresh connection',()=>refresh(true),true);
  let hasPanel=false,installed,compatible=true,justPaired=false,status='',pending,timer,interval=12000,installRequest,autoPairAttempted=false;
  const hasInstallIntent=()=>new URL(location.href).searchParams.get('orbitInstall')==='1';
  function clearInstallIntent(){const url=new URL(location.href);url.searchParams.delete('orbitInstall');history.replaceState(null,'',url.href);}
  function maybeAutoPair(){
    if(!(embeddedSetup || fromSetup) || !hasInstallIntent() || !installed || !hasPanel || !compatible || ctx.signal.aborted || document.hidden)return;
    if(status==='Connected'){clearInstallIntent();return;}
    if(status!=='Stopped' && status!=='Disconnected' && status!=='Not connected')return;
    if(autoPairAttempted || connect.disabled)return;
    autoPairAttempted=true;
    connect.click();
  }

  async function changeConnection(change) {
    if(connect.disabled || disconnect.disabled)return;
    failure.hidden=true;connect.disabled=true;disconnect.disabled=true;
    try { await change(); } finally {connect.disabled=false;disconnect.disabled=false;}
  }
  function showInstall(found) {
    if(guide && !compact && (found!==installed || !compatible))guide.open=!found || !compatible;
    if(guide && compact)guide.hidden=found && compatible;
    if(guide && taskId)guide.hidden=found && hasPanel && compatible;
    installed=found;
    
    if(installLink)installLink.hidden=found && compatible;
    installation.textContent=found?(hasPanel?'Orbit Apply is installed in this Chrome profile.':'The earlier Orbit Browser Connection is installed. Upgrade to Orbit Apply for the side panel.'):
      packaged?'Extension not detected in this browser. Install it in desktop Chrome, then reload this page.':
        'Extension not detected in this browser. Load the extension supplied by your workspace in desktop Chrome, then reload this page.';
    updateConnect();
  }
  function updateConnect() {
    const active=status==='Connected' || status==='Reconnecting';
    connect.hidden=!compatible || (packaged && installed===false) || (active && (justPaired || !installed));
    connect.textContent=active?'Connect this Chrome profile':'Connect extension';
  }
  function checkInstall() {
    if(!installRequest)installRequest=Promise.resolve().then(()=>extensionMessage(extensionId,'orbit-installed-ping'))
      .then(result=>{
        hasPanel=result.orbitApplyPanel===true;
        compatible=!ctx.config.releaseId || (result.releaseId===ctx.config.releaseId && result.capabilities?.unifiedWorkspace===1);
        if(!ctx.signal.aborted){
          versionNote.hidden=compatible;
          versionNote.textContent=compatible?'':'Update Orbit in this Chrome profile to continue. This workspace needs Orbit '+ctx.config.releaseId+'. Your saved tasks will stay here.';
        }
        return true;
      },()=>{compatible=true;return false;}).then(found=>{if(!ctx.signal.aborted)showInstall(found);})
      .finally(()=>{installRequest=null;});
    return installRequest;
  }
  function render(data) {
    status=data.status;
    const online=status==='Connected',waiting=status==='Reconnecting';
    const matchingRelease=!ctx.config.releaseId || data.releaseId===ctx.config.releaseId;
    const linkedInReady=online && !apply && data.browserReady===true && data.authorizedTabs?.linkedin>0;
    if(!online && !waiting)justPaired=false;
    interval=waiting?2200:online?4500:12000;
    disconnect.hidden=!online && !waiting;
    if(manage)manage.hidden=disconnect.hidden;
    updateConnect();
    if(target)target.hidden=!online || linkedInReady;
    next.hidden=!scoped && (!linkedInReady || data.agentReady===false);
    const researchReady=linkedInReady && data.agentReady!==false && compatible && matchingRelease;
    resume.hidden=!(taskId && taskStatus==='paused_browser' && researchReady);
    next.className=researchReady && resume.hidden?'primary':'secondary';
    if(target)target.className=online && !linkedInReady?'primary':'secondary';
    if(scoped)connect.className=online?'secondary':'primary';
    const detail=apply
      ? posting?'In this employer form, open Orbit Apply and choose “Use this application tab”. Choose “Check authorized form” on this task after authorizing the tab.'
        :'After you choose a role in Auto Apply, open its employer form in the connected Chrome profile and choose “Use this application tab” in the extension.'
      :'In the connected Chrome profile, open a signed-in LinkedIn tab. Open Orbit Apply from the Extensions menu and choose “Use this LinkedIn tab”.';
    let message,help;
    if(!compatible || (online && !matchingRelease)) {
      message='Update Orbit to continue';
      help='Install the matching Orbit preview in this Chrome profile, then reconnect this account. Your task has been kept.';
      if(guide){guide.hidden=false;if(!compact)guide.open=true;}
      if(target)target.hidden=true;
    } else if(linkedInReady) {
      message='Ready · LinkedIn tab authorized';
      help=data.agentReady===false?'The account has an authorized tab. Networking searches are paused in this workspace.':
        'Keep the authorized LinkedIn tab open in the connected Chrome profile while Orbit researches people.';
    } else if(online) {
      message='A Chrome extension is connected to this Orbit account.';
      help=!apply && data.authorizedTabs?.linkedin>0?'The selected LinkedIn tab is being checked. If LinkedIn asks for verification, finish it in that tab and authorize the tab again.':detail;
    } else if(waiting) {
      message='Reconnecting to Orbit Apply…';
      help='Open the Chrome profile you previously connected and keep it online. Orbit checks again automatically.';
    } else {
      message='No Chrome connection for this Orbit account.';
      help=installed===false?'After installing, reload this page and choose Connect extension. Your task stays here.':'Choose Connect extension in the Chrome profile you want to use.';
    }
    if(compact && !taskId){
      if(!compatible || (online && !matchingRelease)){message='Update Orbit';help='Update the existing extension, then refresh.';}
      else if(online && installed && compatible){message='Chrome connected';help='Open Orbit on the page you want to use.';}
      else if(online && !installed){message='Check this Chrome profile';help='An account connection exists, but Orbit was not detected in this browser.';}
      else if(waiting){message='Reconnecting…';help='Open the Chrome profile you connected.';}
      else if(installed===false){message='Orbit not detected';help='Install or enable Orbit in this Chrome profile.';}
      else {message='Connect your browser';help='Sign in to Orbit for Chrome.';}
      if(target)target.hidden=true;
      next.hidden=true;
    }
    if(accountState.textContent!==message)accountState.textContent=message;
    if(taskId && online && !linkedInReady)help+=hasPanel?' Open Orbit Apply from the toolbar and choose Use this LinkedIn tab.':' If “Return to Orbit” opens an earlier Orbit tab, use the link there to continue this task.';
    if(hint.textContent!==help)hint.textContent=help;
    onConnectionChange?.({installed:installed===true,compatible:compatible && matchingRelease,online,ready:researchReady,hasPanel});
    accountState.dataset.phase=(compatible && matchingRelease && (linkedInReady || (apply && online)))?'ready':online || waiting?'waiting':'idle';
    icon.textContent=online?'✓':'↗';
    icon.classList.toggle('connected',online);
  }
  function refresh(withInstall=false) {
    clearTimeout(timer);
    if(!extensionId || ctx.signal.aborted || document.hidden)return Promise.resolve();
    const probe=withInstall?checkInstall():undefined;
    if(!pending)pending=Promise.all([api('/api/extension-beta/state',{signal:ctx.signal}),probe]).then(([data])=>{
      if(!ctx.signal.aborted){render(data);queueMicrotask(maybeAutoPair);}
    }).catch(error=>{
      if(!ctx.signal.aborted){
        status='';onConnectionChange?.({installed:false,compatible:false,online:false,ready:false});accountState.textContent='Account connection could not be checked.';
        accountState.dataset.phase='waiting';hint.textContent=error.message;
        if(target)target.hidden=true;
        resume.hidden=true;
        next.hidden=!scoped;next.className='secondary';
        icon.textContent='↗';icon.classList.remove('connected');disconnect.hidden=true;
        if(manage)manage.hidden=true;
        updateConnect();
      }
    }).finally(()=>{
      pending=null;
      if(!ctx.signal.aborted && !document.hidden)timer=setTimeout(()=>refresh((compact || hasInstallIntent()) && installed!==true),(compact || hasInstallIntent()) && installed!==true?3000:interval);
    });
    return Promise.all([probe,pending]);
  }
  async function refreshStateAfterAction() {
    await pending;
    await refresh();
  }
  if(scoped && !compact)section.append(muted(apply
    ? 'Orbit uses Chrome to prepare the employer form you select. Your application stays open here while you connect.'
    : 'Orbit uses the LinkedIn tab you select to verify people for this search. Your search stays open here while you connect.'));
  if(compact){
    section.classList.add('compact-browser-connection');
    section.append(accountState,hint,failure);
  }else section.append(accountState,installation,versionNote,hint,failure);
  if(installLink)section.append(installLink);
  if(guide)section.append(guide);
  section.append(el('div',{class:'actions'},resume,target,connect,compact?null:next,refreshButton,manage||compact?null:disconnect));
  if(compact){
    refreshButton.textContent='Check again';
    const advanced=el('details',{class:'connection-options compact-connection-details'},el('summary',{},'Connection details'),installation,versionNote,disconnect);
    section.append(advanced);
  }
  if(manage){manage.hidden=true;manage.append(disconnect);section.append(manage);}
  if(apply && !taskId && !compact){
    if(ctx.config.releaseId || ctx.config.storeExtensionId){
      section.append(link('Manage application profile','#profile/application','secondary'));
    }else{
      // Compatibility for older standalone extensions without account sync.
      section.append(applyProfileTransfer(ctx,fromSetup));
    }
  }
  if(scoped && !compact)section.append(platformGuide(taskId,product || 'outreach',2));
  if(extensionId) {
    window.addEventListener('focus',()=>void refresh(true),{signal:ctx.signal});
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
