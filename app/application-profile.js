import { api } from './api.js';
import { action, el, field, input, muted } from './ui.js';
import { notifyStoreExtension } from './chrome-account.js';
import { AUTOFILL_FIELD_LABELS, AUTOFILL_FIELD_LIMITS, validateAutofillProfile } from '../apply/profile/profile-state.mjs';

// This is the shared account contract. Eligibility answers and local résumé files
// stay in Chrome; they must never be silently included in an account upload.
export const ACCOUNT_APPLICATION_FIELDS = Object.freeze([
  'firstName','lastName','email','phone','city','school','major','graduationYear',
  'linkedin','github','portfolio','degree','country','state'
]);

function prepareInChrome(extensionId, expectedAccountId, expectedVersion) {
  if (!/^[a-p]{32}$/.test(extensionId || '') || !window.chrome?.runtime?.sendMessage) {
    throw Error('Open this page in desktop Chrome with the current Orbit extension installed.');
  }
  return new Promise((resolve,reject) => {
    const timer=setTimeout(()=>reject(Error('Orbit did not respond. Check the extension and retry.')),15000);
    chrome.runtime.sendMessage(extensionId,{
      type:'orbit-application-profile-sync', expectedAccountId, expectedVersion
    },result=>{
      clearTimeout(timer);
      if(chrome.runtime.lastError)return reject(Error('Orbit could not be reached. Reconnect Chrome in Settings.'));
      if(result?.prepared!==true)return reject(Error(result?.message || result?.error || 'Orbit could not prepare the saved application details.'));
      resolve(result);
    });
  });
}

export function applicationProfileEditor(ctx,{onCleared}={}) {
  const status=el('p',{role:'status',class:'muted'});
  const content=el('div',{});
  const details=el('details',{class:'card settings-card application-profile'},
    el('summary',{},'Application details shared with Chrome'),
    muted('Orbit fills applications with these. Saving syncs them to Orbit for Chrome.'),content,status);
  const inPanel=self!==top;
  let loaded=false,dirty=false,mutating=false,snapshot;
  const controls=new Map();
  const form=el('form',{'aria-label':'Shared application details'});
  for(const key of ACCOUNT_APPLICATION_FIELDS){
    const control=input('',{maxlength:AUTOFILL_FIELD_LIMITS[key],type:key==='email'?'email':'text',autocomplete:'off'});
    controls.set(key,control);
    form.append(field('Application '+AUTOFILL_FIELD_LABELS[key].toLowerCase(),control));
  }
  const save=el('button',{type:'submit',class:'primary'},'Save and share application details');
  const sync=action('Review in Orbit for Chrome',async()=>{
    if(inPanel || dirty || !snapshot || snapshot.profileSyncEnabled===false || !ctx.config.extensionId)return;
    const result=await prepareInChrome(ctx.config.extensionId,ctx.owner,snapshot.version);
    if(ctx.signal.aborted)return;
    if(result.version!==snapshot.version || (ctx.config.releaseId && result.releaseId!==ctx.config.releaseId))
      throw Error('Orbit has different saved details or needs an update. Reload the saved details and reconnect Chrome.');
    status.textContent='Ready to review in Orbit for Chrome. Open Apply → Your application profile and save the reviewed details there.';
  },true);
  const reload=action('Reload saved details',async()=>{
    if(dirty && !confirm('Replace the unsaved application details in this form with your saved account version?'))return;
    await load();
  },true);
  const clear=action('Clear account application details',async()=>{
    if(!snapshot || mutating)return;
    if(!confirm('Clear the application details stored in your Orbit account and stop sharing them with Chrome? Your saved profile and answers in Chrome must be cleared separately in Apply.'))return;
    mutating=true;save.disabled=true;update();
    try{
      const result=await api('/api/workspace/application-profile',{method:'DELETE',body:{expectedVersion:snapshot.version,consent:true},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      accept(result);
      status.textContent='Account application details cleared. Profile sharing is paused. Clear the saved profile separately in Chrome if you also want to remove that local copy.';
      try{await onCleared?.();}catch{status.textContent+=' Reload this page to refresh the other account fields.';}
    }catch(error){if(!ctx.signal.aborted)status.textContent=error.status===409?'These details changed elsewhere. Reload saved details and review them before clearing.':error.message;}
    finally{mutating=false;save.disabled=false;update();}
  },true);
  const update=()=>{sync.disabled=inPanel || mutating || dirty || !snapshot || snapshot.profileSyncEnabled===false || !ctx.config.extensionId;clear.disabled=mutating || !snapshot;};
  form.addEventListener('input',()=>{dirty=true;update();status.textContent='Save these edits before reviewing them in Chrome.';});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(save.disabled || !snapshot || !form.reportValidity())return;
    mutating=true;save.disabled=true;update();status.textContent='Saving application details…';
    try {
      const validated=validateAutofillProfile(Object.fromEntries([...controls].map(([key,control])=>[key,control.value])));
      const profile=Object.fromEntries(ACCOUNT_APPLICATION_FIELDS.map(key=>[key,validated[key]]));
      const result=await api('/api/workspace/application-profile',{method:'PUT',body:{profile,expectedVersion:snapshot.version,consent:true},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      accept(result);status.textContent='Application details saved to your Orbit account. Profile sharing is enabled for your paired Chrome extension.';
      notifyStoreExtension(ctx);
    }catch(error){if(!ctx.signal.aborted)status.textContent=error.status===409?'Your application details changed elsewhere. Your edits are still here. Reload saved details before saving again.':error.message;}
    finally{mutating=false;save.disabled=false;update();}
  });
  // The store extension syncs by itself; only the connector reviews a copy.
  sync.hidden=!ctx.config.extensionId;
  form.append(el('div',{class:'actions'},save,inPanel
    ?el('a',{class:'secondary',href:'/app/#profile',target:'_blank',rel:'noopener'},'Open application details in a browser tab')
    :sync,reload),clear);
  function accept(result){
    if(result?.accountId!==ctx.owner || !Number.isSafeInteger(result.version) || !result.profile)
      throw Error('Orbit could not verify these application details for your signed-in account.');
    const profile=validateAutofillProfile(result.profile);
    snapshot=result;
    for(const [key,control] of controls)control.value=profile[key];
    dirty=false;update();
  }
  async function load(){
    status.textContent='Loading your saved application details…';
    try{
      const result=await api('/api/workspace/application-profile',{signal:ctx.signal});
      if(ctx.signal.aborted)return;
      accept(result);content.replaceChildren(form);loaded=true;
      status.textContent=result.profileSyncEnabled===false
        ?'Profile sharing is paused. Save and share these details when you want your paired Chrome extension to review them again.'
        :ctx.config.extensionId?'These details belong to your signed-in Orbit account. Each Chrome profile reviews changes before using them.':'These details belong to your Orbit account.';
    }catch(error){if(!ctx.signal.aborted)status.textContent=error.status===404?'Shared application details are unavailable in this workspace.':error.message;}
  }
  details.addEventListener('toggle',()=>{if(details.open && !loaded)void load();});
  return details;
}
