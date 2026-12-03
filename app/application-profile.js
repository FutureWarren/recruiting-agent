import { api } from './api.js';
import { action, el, field, input, muted } from './ui.js';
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

export function applicationProfileEditor(ctx) {
  const status=el('p',{role:'status',class:'muted'});
  const content=el('div',{});
  const details=el('details',{class:'card settings-card application-profile'},
    el('summary',{},'Application details shared with Chrome'),
    muted('Save the contact, education and profile links you want to reuse. In Orbit for Chrome, review these details before saving them to your application profile.'),content,status);
  let loaded=false,dirty=false,snapshot;
  const controls=new Map();
  const form=el('form',{'aria-label':'Shared application details'});
  for(const key of ACCOUNT_APPLICATION_FIELDS){
    const control=input('',{maxlength:AUTOFILL_FIELD_LIMITS[key],type:key==='email'?'email':'text',autocomplete:'off'});
    controls.set(key,control);
    form.append(field('Application '+AUTOFILL_FIELD_LABELS[key].toLowerCase(),control));
  }
  const save=el('button',{type:'submit',class:'primary'},'Save application details');
  const sync=action('Review in Orbit for Chrome',async()=>{
    if(dirty || !snapshot || !ctx.config.extensionId)return;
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
  const update=()=>{sync.disabled=dirty || !snapshot || !ctx.config.extensionId;};
  form.addEventListener('input',()=>{dirty=true;update();status.textContent='Save these edits before reviewing them in Chrome.';});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(save.disabled || !snapshot || !form.reportValidity())return;
    save.disabled=true;sync.disabled=true;status.textContent='Saving application details…';
    try {
      const validated=validateAutofillProfile(Object.fromEntries([...controls].map(([key,control])=>[key,control.value])));
      const profile=Object.fromEntries(ACCOUNT_APPLICATION_FIELDS.map(key=>[key,validated[key]]));
      const result=await api('/api/workspace/application-profile',{method:'PUT',body:{profile,expectedVersion:snapshot.version},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      accept(result);status.textContent='Application details saved to your Orbit account.';
    }catch(error){if(!ctx.signal.aborted)status.textContent=error.status===409?'Your application details changed elsewhere. Your edits are still here. Reload saved details before saving again.':error.message;}
    finally{save.disabled=false;update();}
  });
  form.append(el('div',{class:'actions'},save,sync,reload));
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
      status.textContent='These details belong to your signed-in Orbit account. Each Chrome profile reviews changes before using them.';
    }catch(error){if(!ctx.signal.aborted)status.textContent=error.status===404?'Shared application details are unavailable in this workspace.':error.message;}
  }
  details.addEventListener('toggle',()=>{if(details.open && !loaded)void load();});
  return details;
}
