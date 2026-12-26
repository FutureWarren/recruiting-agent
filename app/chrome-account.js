import { api } from './api.js';
import { el, h, muted, link } from './ui.js';
import { applicationProfileEditor } from './application-profile.js';

// Orbit for Chrome from the Chrome Web Store signs in here. This page creates a
// one-use, 90-second code for the signed-in account and hands it to the
// extension; the extension exchanges it for its own device token, which syncs
// the profile and connects Outreach. The Orbit session never leaves this page.
const validId=id=>/^[a-p]{32}$/.test(id || '');
export const storeUrl=id=>'https://chromewebstore.google.com/detail/'+id;

export function storeMessage(extensionId,type,extra={},timeout=4000) {
  const runtime=window.chrome?.runtime;
  if(!validId(extensionId) || !runtime?.sendMessage)return Promise.reject(Object.assign(Error('Open this page in Chrome on a computer.'),{missing:true}));
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Orbit for Chrome didn’t respond. Reload this page and try again.')),timeout);
    try {
      runtime.sendMessage(extensionId,{type,...extra},response=>{
        clearTimeout(timer);
        if(runtime.lastError || !response)return reject(Object.assign(Error('Orbit for Chrome isn’t installed in this Chrome profile.'),{missing:true}));
        if(response.error)return reject(Error(response.error));
        resolve(response);
      });
    } catch(error){clearTimeout(timer);reject(error);}
  });
}

/**
 * The Chrome Web Store edition is the full agent too. Once its store page is
 * public (storeListed) it is the one Orbit offers, and it wins over a
 * downloaded copy that is still installed next to it. Until then only a Chrome
 * that already has it uses it (a reviewer, a tester); everybody else keeps the
 * download, because the store page does not open for them yet.
 */
export async function chooseBrowserExtension(config) {
  const store=config?.storeExtensionId, downloaded=config?.extensionId;
  if(!validId(store) || store===downloaded)return config;
  const installed=id=>storeMessage(id,'orbit-installed-ping',{},1500).then(reply=>reply?.installed===true && reply.extensionId===id,()=>false);
  const [hasStore,hasDownload]=await Promise.all([installed(store),validId(downloaded) && installed(downloaded)]);
  config.extensionId=config.storeListed===true
    ?hasDownload && !hasStore?downloaded:store
    :hasStore && !hasDownload?store:downloaded;
  return config;
}

/** Tell a signed-in Chrome to pick up a profile change now (it also checks hourly). */
export function notifyStoreExtension(ctx) {
  const id=ctx.config?.storeExtensionId;
  if(validId(id))void storeMessage(id,'orbit-profile-changed').catch(()=>{});
}

export async function connectStoreExtension(ctx) {
  const extensionId=ctx.config.storeExtensionId;
  // Sharing must be on before Chrome first syncs, or it would see an empty
  // account and upload its own details over the saved ones.
  const current=await api('/api/workspace/application-profile',{signal:ctx.signal});
  if(current.accountId!==ctx.owner)throw Error('Your Orbit account changed. Reload and try again.');
  if(current.profileSyncEnabled===false && current.version>0) {
    await api('/api/workspace/application-profile',{method:'PUT',signal:ctx.signal,
      body:{profile:current.profile,expectedVersion:current.version,consent:true}});
  }
  const {code}=await api('/api/extension-beta/offers',{method:'POST',body:{extensionId},signal:ctx.signal});
  const result=await storeMessage(extensionId,'orbit-connect',{code},25000);
  if(result.connected!==true)throw Error('Chrome couldn’t sign in. Try again.');
}

export async function chromeView(ctx) {
  const extensionId=ctx.config.storeExtensionId;
  const page=el('div',{class:'connection-page chrome-connect'});
  if(!validId(extensionId)) {
    page.append(h('Orbit for Chrome','Signing in from Chrome isn’t available here yet.'),link('Back to workspace','#home','secondary'));
    return page;
  }
  const status=el('p',{class:'muted',role:'status'},'Looking for Orbit in this Chrome profile…');
  const button=el('button',{type:'button',class:'primary'},'Connect Chrome');
  button.disabled=true;
  const install=el('a',{class:'primary',href:storeUrl(extensionId),target:'_blank',rel:'noopener noreferrer',hidden:true},'Add to Chrome');
  const done=el('div',{class:'chrome-done',hidden:true},
    el('p',{class:'chrome-done-title'},'Orbit is signed in on this Chrome profile.'),
    muted('Open the Orbit side panel to check your account and browser access. Review your shared details below.'),
    link('Start Networking','#outreach','secondary'));
  // Created once Chrome is connected, so it reads the version sharing left.
  const editorSlot=el('div',{class:'chrome-editor'});
  const retry=el('button',{class:'secondary',type:'button',hidden:true},'Check again');
  const actions=el('div',{class:'actions'},button,install,retry);
  const showConnected=()=>{
    actions.hidden=true;status.hidden=true;done.hidden=false;
    if(!editorSlot.firstChild)editorSlot.append(applicationProfileEditor(ctx));
  };
  button.addEventListener('click',async()=>{
    if(button.disabled || ctx.signal.aborted)return;
    button.disabled=retry.disabled=true;button.setAttribute('aria-busy','true');status.textContent='Connecting…';
    try { await connectStoreExtension(ctx); if(!ctx.signal.aborted)showConnected(); }
    catch(error){ if(!ctx.signal.aborted){status.textContent=error.message;retry.hidden=false;if(error.missing){button.hidden=true;install.hidden=false;}} }
    finally{button.disabled=retry.disabled=false;button.removeAttribute('aria-busy');}
  });
  page.append(h('Connect Chrome','Connect this Chrome profile to share your application details with Orbit.'),
    el('section',{class:'card chrome-card'},
      el('ul',{class:'chrome-points'},
        el('li',{},'Connecting turns on sharing for name, contact details, education and links.'),
        el('li',{},'Demographics, work eligibility and resumes stay in Chrome.'),
        el('li',{},'Networking works in Orbit’s own window, with Chrome’s banner showing. Stop any time.'),
        el('li',{},'Orbit never sends an email or submits an application without your approval.'),
        el('li',{},link('How Orbit for Chrome handles your data','/chrome/privacy/'))),
      actions,status,done),
    editorSlot);
  // A signed-in receipt confirms local sign-in only. The store bridge does
  // not identify the account or verify that a research tab is authorized.
  let probing=false;
  async function detect(){
    if(probing || ctx.signal.aborted || document.hidden || button.getAttribute('aria-busy')==='true')return;
    probing=true;button.disabled=retry.disabled=true;
    try{
      const reply=await storeMessage(extensionId,'orbit-installed-ping');
      if(ctx.signal.aborted)return;
      if(reply.installed!==true || (reply.extensionId && reply.extensionId!==extensionId))throw Error('Orbit could not verify this extension.');
      if(reply.signedIn===true){showConnected();return;}
      actions.hidden=false;status.hidden=false;done.hidden=true;
      install.hidden=retry.hidden=true;
      button.hidden=false;
      status.textContent='Orbit is installed. Connect your account to continue.';
    }catch(error){
      if(ctx.signal.aborted)return;
      actions.hidden=false;status.hidden=false;done.hidden=true;
      button.hidden=true;install.hidden=!error.missing;retry.hidden=false;
      status.textContent=error.missing?'Install or enable Orbit in desktop Chrome, then return here.':error.message;
    }finally{
      probing=false;button.disabled=retry.disabled=false;
    }
  }
  retry.onclick=()=>void detect();
  const refresh=()=>void detect();
  window.addEventListener('focus',refresh,{signal:ctx.signal});
  document.addEventListener('visibilitychange',refresh,{signal:ctx.signal});
  void detect();
  return page;
}
