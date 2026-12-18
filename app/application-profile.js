import { releaseAccepted } from './release-compat.js';
import { api } from './api.js';
import { el } from './ui.js';
import { notifyStoreExtension } from './chrome-account.js';
import { AUTOFILL_FIELD_LABELS, AUTOFILL_FIELD_LIMITS, validateAutofillProfile } from '../apply/profile/profile-state.mjs';

// This is the shared account contract. Eligibility answers and local résumé files
// stay in Chrome; they must never be silently included in an account upload.
export const ACCOUNT_APPLICATION_FIELDS = Object.freeze([
  'firstName','lastName','email','phone','city','school','major','graduationYear',
  'linkedin','github','portfolio','degree','country','state'
]);
export function sharingDisclosure() {
  return el('details',{class:'sharing-fields'},el('summary',{},'What is shared with Chrome?'),
    el('p',{},ACCOUNT_APPLICATION_FIELDS.map(key=>AUTOFILL_FIELD_LABELS[key]).join(', ')+'.'),
    el('p',{},'Your résumé file and private answers are separate. Work eligibility and voluntary disclosures stay in Chrome.'));
}
export async function shareReviewedProfile(ctx,account){
  if(account.accountId!==ctx.owner || !Number.isSafeInteger(account.version) || !account.profile)throw Error('Reload your account details before sharing.');
  const reviewed=validateAutofillProfile(account.profile);
  const profile=Object.fromEntries(ACCOUNT_APPLICATION_FIELDS.filter(key=>Object.hasOwn(account.profile,key)).map(key=>[key,reviewed[key]]));
  const result=await api('/api/workspace/application-profile',{method:'PUT',body:{profile,expectedVersion:account.version,consent:true},signal:ctx.signal});
  if(result.accountId!==ctx.owner || result.profileSyncEnabled!==true || !Number.isSafeInteger(result.version))
    throw Error('Orbit could not confirm sharing. Reload your profile to check.');
  return result;
}

// How the page groups them, like a Settings list.
const GROUPS = [
  ['Name',['firstName','lastName']],
  ['Contact',['email','phone']],
  ['Location',['city','state','country']],
  ['Education',['school','degree','major','graduationYear']],
  ['Links',['linkedin','github','portfolio']]
];
const TYPES = {email:'email',phone:'tel',linkedin:'url',github:'url',portfolio:'url'};
const AUTOCOMPLETE = {firstName:'given-name',lastName:'family-name',email:'email',phone:'tel',city:'address-level2',state:'address-level1',country:'country-name'};
const PLACEHOLDERS = {linkedin:'linkedin.com/in/…',github:'github.com/…',portfolio:'https://…',graduationYear:'2027'};

/** One labelled row of a grouped list. */
export function row(label,control) {
  return el('label',{class:'list-row'},el('span',{class:'list-label'},label),control);
}
/** A titled, rounded group of rows with an optional footnote. */
export function group(title,rows,note) {
  return el('section',{class:'list-group'},
    title?el('h2',{class:'list-title'},title):null,
    el('div',{class:'list-rows'},...rows),
    note?el('p',{class:'list-note'},note):null);
}

function prepareInChrome(extensionId, expectedAccountId, expectedVersion, setup=false) {
  if (!/^[a-p]{32}$/.test(extensionId || '') || !window.chrome?.runtime?.sendMessage) {
    throw Error('Open this page in desktop Chrome with the current Orbit extension installed.');
  }
  return new Promise((resolve,reject) => {
    const timer=setTimeout(()=>reject(Error('Orbit did not respond. Check the extension and retry.')),15000);
    chrome.runtime.sendMessage(extensionId,{
      type:'orbit-application-profile-sync', expectedAccountId, expectedVersion, ...(setup?{setup:true}:{})
    },result=>{
      clearTimeout(timer);
      if(chrome.runtime.lastError)return reject(Error('Orbit could not be reached. Reconnect Chrome in Settings.'));
      if(result?.prepared!==true)return reject(Error(result?.message || result?.error || 'Orbit could not prepare the saved application details.'));
      resolve(result);
    });
  });
}

/**
 * The account's application details as a grouped list. With `embedded`, the
 * page shows one Save for everything, calls `editor.save()`, and places
 * `editor.removeButton` itself.
 */
export function applicationProfileEditor(ctx,{onCleared,embedded=false}={}) {
  const inPanel=self!==top;
  const status=el('p',{role:'status',class:'list-status'});
  const controls=new Map();
  let dirty=false,mutating=false,snapshot;
  const imported=new Map(), touched=new Set();
  const groups=GROUPS.map(([title,keys])=>group(title,keys.map(key=>{
    const control=el('input',{maxlength:AUTOFILL_FIELD_LIMITS[key],type:TYPES[key] || 'text',autocomplete:AUTOCOMPLETE[key] || 'off',
      placeholder:PLACEHOLDERS[key] || '',name:key,...(key==='graduationYear'?{inputmode:'numeric'}:{})});
    controls.set(key,control);
    control.addEventListener('input',()=>{touched.add(key);imported.delete(key);control.removeAttribute('data-suggestion');});
    return row(AUTOFILL_FIELD_LABELS[key],control);
  })));
  groups.at(-1).append(el('p',{class:'list-note'},'Orbit fills applications with these. They sync to Orbit for Chrome.'));
  const form=el('form',{class:'list-form','aria-label':'Application details'},...groups);
  const save=el('button',{type:'submit',class:'primary pill'},'Save');
  const reload=el('button',{type:'button',class:'text-button',hidden:true},'Reload');
  const sync=el('button',{type:'button',class:'text-button',hidden:!ctx.config.extensionId || ctx.config.extensionId===ctx.config.storeExtensionId || inPanel},'Review in Chrome');
  const guided=el('button',{type:'button',class:'primary pill',hidden:sync.hidden},'Set up Auto Apply');
  const share=el('button',{type:'button',class:'secondary',hidden:true},'Enable sharing with Chrome');
  share.onclick=async()=>{
    if(mutating || dirty || !snapshot || !form.reportValidity())return;
    mutating=true;update();say('Checking sharing…');
    try{
      const profile=reviewedFields();
      const result=await shareReviewedProfile(ctx,{...snapshot,profile});
      if(!ctx.signal.aborted){accept(result);say('Sharing enabled. Continue in Chrome to review your profile.');}
    }catch(error){if(!ctx.signal.aborted){say(error.message,true);reload.hidden=false;}}
    finally{mutating=false;update();}
  };
  const remove=el('button',{type:'button',class:'text-button destructive'},'Delete from account');
  const say=(message,error=false)=>{status.textContent=message;status.dataset.error=String(error);};
  const update=()=>{
    save.disabled=mutating || !snapshot;
    for(const control of controls.values())control.disabled=save.disabled;
    sync.disabled=mutating || dirty || !snapshot || snapshot.profileSyncEnabled===false;
    guided.disabled=sync.disabled;
    share.hidden=inPanel || !snapshot || snapshot.profileSyncEnabled!==false || dirty;
    share.disabled=mutating;
    if(embedded && !sync.hidden)guided.hidden=!share.hidden;
    remove.disabled=mutating || !snapshot;
  };
  function accept(result){
    if(result?.accountId!==ctx.owner || !Number.isSafeInteger(result.version) || !result.profile)
      throw Error('Orbit could not verify these application details for your signed-in account.');
    const profile=validateAutofillProfile(result.profile);
    if(!Object.hasOwn(result.profile,'firstName') && !Object.hasOwn(result.profile,'lastName') && ctx.profile?.name){
      const parts=ctx.profile.name.trim().split(/\s+/);
      if(parts.length===2)[profile.firstName,profile.lastName]=parts;
    }
    if(!Object.hasOwn(result.profile,'email') && ctx.applicationEmail)profile.email=ctx.applicationEmail;
    snapshot=result;
    imported.clear();touched.clear();
    for(const control of controls.values())control.removeAttribute('data-suggestion');
    for(const [key,control] of controls)control.value=profile[key];
    dirty=false;reload.hidden=true;update();
  }
  async function load(){
    try{
      const result=await api('/api/workspace/application-profile',{signal:ctx.signal});
      if(ctx.signal.aborted)return;
      accept(result);
      say(result.profileSyncEnabled===false?'Sharing is off. Review your details before enabling it.':'');
    }catch(error){
      if(!ctx.signal.aborted){say(error.status===404?'Application details aren’t available here.':error.message,true);reload.hidden=false;}
    }
  }
  function reviewedFields(){
    const values=validateAutofillProfile(Object.fromEntries([...controls].map(([key,control])=>[key,control.value])));
    const profile=Object.fromEntries(ACCOUNT_APPLICATION_FIELDS.map(key=>[key,values[key]]));
    // The API treats an explicit blank as removal. A display name with
    // ambiguous parts can't be split safely and must remain untouched.
    if(!profile.firstName && !profile.lastName && ctx.profile?.name &&
       !touched.has('firstName') && !touched.has('lastName') &&
       !Object.hasOwn(snapshot.profile,'firstName') && !Object.hasOwn(snapshot.profile,'lastName')){
      delete profile.firstName;
      delete profile.lastName;
    }
    return profile;
  }
  /** Saves if there is anything to save. Resolves true when saved or unchanged. */
  async function submit(){
    if(!snapshot || mutating)return false;
    if(!dirty)return true;
    if(!form.reportValidity())return false;
    mutating=true;update();say('Saving…');
    try {
      const profile=reviewedFields();
      const result=await api('/api/workspace/application-profile',{method:'PUT',body:{profile,expectedVersion:snapshot.version,consent:true},signal:ctx.signal});
      if(ctx.signal.aborted)return false;
      accept(result);say('Saved.');
      notifyStoreExtension(ctx);
      return true;
    }catch(error){
      if(ctx.signal.aborted)return false;
      if(error.status===409){reload.hidden=false;say('Changed somewhere else. Your edits are still here. Choose Reload to see the latest.',true);}
      else say(error.message,true);
      return false;
    }finally{mutating=false;update();}
  }
  form.addEventListener('input',()=>{dirty=true;update();if(status.dataset.error!=='true')say('');});
  form.addEventListener('submit',event=>{event.preventDefault();void submit();});
  reload.addEventListener('click',async()=>{
    if(dirty && !confirm('Replace your edits with the latest saved details?'))return;
    await load();
  });
  sync.addEventListener('click',async()=>{
    if(sync.disabled || !ctx.config.extensionId)return;
    try{
      const result=await prepareInChrome(ctx.config.extensionId,ctx.owner,snapshot.version);
      if(ctx.signal.aborted)return;
      if(result.version!==snapshot.version || (ctx.config.releaseId && !releaseAccepted(ctx.config,result.releaseId)))
        throw Error('Orbit has different saved details or needs an update. Reload and reconnect Chrome.');
      say('Ready in Chrome. Open Orbit → Profile to review and save.');
    }catch(error){if(!ctx.signal.aborted)say(error.message,true);}
  });
  guided.addEventListener('click',async()=>{
    if(guided.disabled || !ctx.config.extensionId)return;
    guided.disabled=true;
    try{
      const result=await prepareInChrome(ctx.config.extensionId,ctx.owner,snapshot.version,true);
      if(ctx.signal.aborted)return;
      if(result.version!==snapshot.version || (ctx.config.releaseId && !releaseAccepted(ctx.config,result.releaseId)))
        throw Error('Orbit needs an update. Reload and reconnect Chrome.');
      say('Continue setup in the Chrome tab. You can come back here anytime.');
    }catch(error){if(!ctx.signal.aborted)say(error.message,true);}
    finally{update();}
  });
  remove.addEventListener('click',async()=>{
    if(!snapshot || mutating)return;
    if(!confirm('Delete your application details from your Orbit account? Chrome stops syncing and keeps its own copy until you clear it there.'))return;
    mutating=true;update();
    try{
      const result=await api('/api/workspace/application-profile',{method:'DELETE',body:{expectedVersion:snapshot.version,consent:true},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      accept(result);
      say('Deleted from your account. Sharing with Chrome is off.');
      try{await onCleared?.();}catch{say('Deleted from your account. Reload this page to refresh your other details.');}
    }catch(error){if(!ctx.signal.aborted){if(error.status===409)reload.hidden=false;say(error.status===409?'Changed somewhere else. Reload, then try again.':error.message,true);}}
    finally{mutating=false;update();}
  });
  const node=el('div',{class:'application-profile',id:'application-profile'},
    el('section',{class:'application-setup-intro'},el('h2',{},'Auto Apply profile'),el('p',{class:'muted'},'About 5 minutes. Start with your résumé, answer missing questions, and review what Orbit can reuse. Private application answers stay in Chrome.'),sharingDisclosure(),share,guided),form,
    el('div',{class:'list-actions'},embedded?null:save,inPanel
      ?el('a',{class:'text-button',href:'/app/#profile',target:'_blank',rel:'noopener'},'Open in a new tab')
      :sync,reload),status,
    embedded?null:el('div',{class:'list-danger'},remove));
  if(!embedded)save.addEventListener('click',event=>{event.preventDefault();void submit();});
  node.save=submit;
  node.isDirty=()=>dirty;
  node.isReady=()=>Boolean(snapshot) && !mutating;
  node.removeButton=remove;
  update();
  const ready=load();
  node.suggest=async fields=>{
    await ready;
    if(!snapshot || mutating || ctx.signal.aborted)return null;
    for(const [key,control] of controls){
      // Replace only untouched suggestions from the previous file.
      if(imported.has(key)){
        control.value='';control.removeAttribute('data-suggestion');imported.delete(key);
      }
      const value=fields[key];
      if(control.value || touched.has(key) || !value || value.length>AUTOFILL_FIELD_LIMITS[key])continue;
      control.value=value;
      if(!control.validity.valid){control.value='';continue;}
      imported.set(key,value);
      control.dataset.suggestion='true';
    }
    dirty=touched.size>0 || imported.size>0;
    update();
    return [...imported.keys()].map(k=>AUTOFILL_FIELD_LABELS[k]);
  };
  node.discardSuggestions=()=>node.suggest({});
  node.focusMissing=()=>[...controls.values()].find(c=>!c.value.trim() && !c.disabled)?.focus();
  node.hasSuggestions=()=>imported.size>0;
  return node;
}
