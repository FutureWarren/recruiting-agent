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
  if(!validId(extensionId) || !runtime?.sendMessage)return Promise.reject(Error('Open this page in Chrome on a computer.'));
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
 * The Chrome Web Store edition is the full agent too. When it, and not the
 * internal connector, is installed in this Chrome, the workspace's browser
 * features (connect, Outreach tabs, Stop) talk to it.
 */
export async function chooseBrowserExtension(config) {
  const store=config?.storeExtensionId;
  if(!validId(store) || store===config.extensionId)return config;
  const installed=id=>storeMessage(id,'orbit-installed-ping',{},1500).then(reply=>reply?.installed===true && reply.extensionId===id,()=>false);
  if(validId(config.extensionId) && await installed(config.extensionId))return config;
  // New users get the configured store edition even before installing it.
  await installed(store);
  config.extensionId=store;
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
  const status=el('p',{class:'muted',role:'status'});
  const button=el('button',{type:'button',class:'primary'},'Connect Chrome');
  const install=el('a',{class:'primary',href:storeUrl(extensionId),target:'_blank',rel:'noopener noreferrer',hidden:true},'Add to Chrome');
  const done=el('div',{class:'chrome-done',hidden:true},
    el('p',{class:'chrome-done-title'},'Chrome is connected.'),
    muted('Your profile now syncs, and Outreach can work in the LinkedIn and Gmail tabs you authorize. Edit your profile below or any time on Orbit.'),
    link('Start Outreach','#outreach','secondary'));
  // Created once Chrome is connected, so it reads the version sharing left.
  const editorSlot=el('div',{class:'chrome-editor'});
  const actions=el('div',{class:'actions'},button,install);
  const showConnected=()=>{
    actions.hidden=true;status.hidden=true;done.hidden=false;
    if(!editorSlot.firstChild)editorSlot.append(applicationProfileEditor(ctx));
  };
  button.addEventListener('click',async()=>{
    if(button.disabled)return;
    button.disabled=true;status.textContent='Connecting…';
    try { await connectStoreExtension(ctx); if(!ctx.signal.aborted)showConnected(); }
    catch(error){ if(!ctx.signal.aborted){status.textContent=error.message;if(error.missing){button.hidden=true;install.hidden=false;}} }
    finally{button.disabled=false;}
  });
  page.append(h('Connect Chrome','Sign in once. Your profile syncs, and Orbit’s agent can work in Chrome when you start a task.'),
    el('section',{class:'card chrome-card'},
      el('ul',{class:'chrome-points'},
        el('li',{},'Name, contact, education and links sync.'),
        el('li',{},'Demographics, work eligibility and resumes stay in Chrome.'),
        el('li',{},'Outreach works only in tabs you authorize, with Chrome’s banner showing. Stop any time.'),
        el('li',{},'Orbit never sends an email or submits an application without your approval.')),
      actions,status,done),
    editorSlot);
  // Already signed in: say so instead of asking again.
  storeMessage(extensionId,'orbit-installed-ping').then(reply=>{
    if(ctx.signal.aborted)return;
    if(reply.signedIn)showConnected();
  },error=>{
    if(ctx.signal.aborted || !error.missing)return;
    button.hidden=true;install.hidden=false;status.textContent='Add Orbit for Chrome, then reload this page.';
  });
  return page;
}
