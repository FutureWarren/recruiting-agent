import { api } from './api.js';
import { applicationContact, clearFirstRun, saveFirstRunProfile } from './first-run.js';
import { applicationProfileEditor, group, row } from './application-profile.js';
import { emailTemplatePage, resumeAttachment } from './outreach-settings.js';
import { accountDetails, bringAnswers, forgetAnswers, readDetails, withStyle, writingStyle } from './profile-answers.js';
import { resumeEditor } from './resume-editor.js';
import { h, el, area, field, input, link, action, muted, announce } from './ui.js';

// Desktop's Settings: one page per topic, each with its own Save.
export const accountName=ctx=>ctx.profile.name || ctx.account.name || ctx.account.displayName || '';
export function settingsPage(title,detail,back,...content){
  return el('div',{class:'connection-page settings-page settings-topic'},
    el('nav',{class:'settings-breadcrumb','aria-label':'Breadcrumb'},back,el('span',{'aria-hidden':'true'},'/ '+title)),
    h(title,detail),...content);
}
const backFor=taskId=>taskId?link('‹ Back to task','#task/'+taskId,'settings-back'):link('‹ Settings','#settings','settings-back');

function saveBar(label,run,note){
  const status=el('p',{role:'status',class:'list-status'}),save=el('button',{type:'button',class:'primary'},label);
  const say=(message,error=false)=>{status.replaceChildren(message);status.dataset.error=String(error);};
  save.addEventListener('click',async()=>{
    if(save.disabled)return;
    save.disabled=true;say('Saving…');
    try{await run(say);}
    catch(error){if(error.name!=='AbortError')say(error.message,true);}
    finally{save.disabled=false;}
  });
  return {node:el('div',{class:'profile-save'},status,note?el('span',{},note):null,save),save,say};
}
function done(ctx,taskId){announce('Saved.');location.hash=taskId?'task/'+taskId:ctx.beforeProfile || 'settings';}

/**
 * One text of the workspace profile. Another tab's newer value is never
 * overwritten without asking, and a kept edit only touches this one field.
 */
function profileText(ctx,{key,label,get,set,read=value=>value || '',write=(saved,value)=>value}){
  let baseline=ctx.profile[key] || '';
  set(read(baseline));
  let initial=get();
  const conflict=el('div',{class:'profile-conflicts',role:'alert'});
  async function save(say){
    if(conflict.childElementCount){conflict.querySelector('button').focus();say('Choose which version to keep.',true);return false;}
    const {profile:latest}=await api('/api/workspace/profile',{signal:ctx.signal});
    if(typeof latest?.[key]!=='string')throw Error('Orbit could not verify the current profile. Your edits are still here.');
    Object.assign(ctx.profile,latest);
    if(get()===initial)return true;
    if(read(latest[key])!==read(baseline) && get()!==read(latest[key])){
      const settle=useSaved=>{
        baseline=latest[key];
        if(useSaved)set(read(baseline));
        initial=read(baseline);conflict.replaceChildren();say('Review your edits, then save again.');
      };
      conflict.replaceChildren(el('strong',{},label+' changed in another session.'),muted('Saved value · '+(read(latest[key]) || '(empty)')),
        el('div',{class:'actions'},action('Use saved '+label,()=>settle(true),true),action('Keep my '+label,()=>settle(false),true)));
      say('Choose which version to keep.',true);
      return false;
    }
    let name=latest.name?.trim();
    // The sign-in's name will do, unless the person deleted their details.
    if(!name){
      const details=await readDetails(ctx);
      if(!details || !details.version || Object.keys(details.profile).length)name=accountName(ctx).trim();
    }
    if(!name){say(el('span',{},'Add your name in ',link('Personal details','#profile'),' first.'),true);return false;}
    await saveFirstRunProfile(ctx,{name,goal:latest.goal,preferences:latest.preferences,[key]:write(latest[key],get().trim())},latest);
    return true;
  }
  return {conflict,save};
}

// Desktop's fields, plus the two its first question offers.
const FIELDS=['Investment Banking','Private Equity','Consulting','Venture Capital','Technology','Quant / Trading','Asset Management','Healthcare',
  'Professional Services','Retail','Education','Real Estate','Manufacturing','Nonprofit','Marketing','Engineering'];
/** The first line lists the chosen fields in order. Anything else is the person's own words. */
export function readInterests(goal){
  const [first,...rest]=(goal || '').split('\n'),names=first.split(',').map(value=>value.trim()).filter(Boolean);
  const chosen=names.map(name=>FIELDS.find(known=>known.toLowerCase()===name.toLowerCase()));
  return names.length && chosen.every(Boolean)?{chosen:[...new Set(chosen)],words:rest.join('\n').trim()}:{chosen:[],words:(goal || '').trim()};
}
export const writeInterests=({chosen,words})=>[chosen.join(', '),words.trim()].filter(Boolean).join('\n');

function goalsPage(ctx,taskId){
  let chosen=[];
  const words=area('',{rows:3,maxlength:1500,placeholder:'e.g. Summer analyst roles in New York, healthcare teams first'});
  const tiles=el('div',{class:'field-tiles',role:'group','aria-label':'Industries and interests'});
  function draw(){
    tiles.replaceChildren(...FIELDS.map(name=>{
      const place=chosen.indexOf(name)+1;
      return el('button',{type:'button','aria-pressed':String(place>0),onclick:()=>{
        chosen=place?chosen.filter(value=>value!==name):[...chosen,name];draw();
        [...tiles.children].find(node=>node.dataset.field===name)?.focus();
      },'data-field':name},name,place?el('span',{class:'field-place','aria-label':'Priority '+place},String(place)):null);
    }));
  }
  const text=profileText(ctx,{key:'goal',label:'Interests & goals',get:()=>writeInterests({chosen,words:words.value}),
    set:value=>{const saved=readInterests(value);chosen=saved.chosen;words.value=saved.words;draw();}});
  const bar=saveBar('Save goals',async say=>{if(await text.save(say))done(ctx,taskId);});
  return settingsPage('Interests & goals','Optional. Used when a task does not say otherwise.',backFor(taskId),
    el('section',{class:'card settings-card'},el('h2',{},'Industries & interests'),muted('Pick as many as you like. The first one you pick comes first.'),tiles),
    el('section',{class:'card settings-card'},field('Roles or teams you want',words)),
    text.conflict,bar.node);
}

// The same four voices Desktop offers.
const TONES=[
  ['Warm and direct','Write warmly and plainly. Short sentences. Get to the ask by the third paragraph and keep the whole note under 150 words.'],
  ['Formal','Write formally and precisely. No contractions, no exclamation marks. Address the reader by title where it is known.'],
  ['Student to student','Write the way one student writes to another a few years ahead. Casual but never sloppy. Lead with what we have in common.'],
  ['Very brief','Keep the whole email under 80 words. One paragraph of context, one sentence asking for time. Nothing else.']];
function stylePage(ctx,taskId){
  const words=area('',{rows:5,maxlength:1800,placeholder:'e.g. Ask for 20 minutes. Never mention my internships.'});
  const tones=el('div',{class:'tone-choices',role:'group','aria-label':'Tone'});
  const mark=()=>{for(const button of tones.children)button.setAttribute('aria-pressed',String(button.dataset.words===words.value.trim()));};
  tones.append(...TONES.map(([name,value])=>el('button',{type:'button','data-words':value,onclick:()=>{words.value=value;mark();}},name)));
  words.addEventListener('input',mark);
  const text=profileText(ctx,{key:'preferences',label:'Writing style',get:()=>words.value,read:writingStyle,write:withStyle,
    set:value=>{words.value=value;mark();}});
  const bar=saveBar('Save',async say=>{if(await text.save(say))done(ctx,taskId);});
  return settingsPage('Writing style','The way you like to say things. Used for new drafts unless a task says otherwise.',backFor(taskId),
    el('section',{class:'card settings-card'},el('h2',{},'How your emails should sound'),muted('Pick a starting point, then edit it.'),
      tones,field('Your instructions',words)),text.conflict,bar.node);
}

// Details Orbit read from a résumé on the résumé page, on their way to the form.
let found=null;
/** Upload a résumé and read what this device can recognise in it. */
export function resumeUpload(ctx,{onFields,onUploaded}){
  const editor=resumeEditor(ctx),state=editor.fields[0],feedback=el('p',{class:'resume-feedback',role:'status'});
  const review=el('div',{class:'resume-review'},feedback),label=document.createTextNode('Upload');
  state.classList.add('list-value');editor.file.removeAttribute('aria-describedby');
  const picker=el('label',{class:'text-button file-pick'},label,editor.file);
  editor.file.setAttribute('aria-label','Choose a résumé');
  const show=()=>{label.data=/^On file/.test(state.textContent)?'Replace':'Upload';};
  new MutationObserver(show).observe(state,{childList:true,characterData:true,subtree:true});
  let busy=false;
  editor.file.addEventListener('change',async()=>{
    const file=editor.file.files?.[0];
    if(!file || busy)return;
    busy=true;review.replaceChildren(feedback);feedback.textContent='Uploading résumé…';
    try{
      const receipt=await editor.uploadSelected();
      if(!receipt || ctx.signal.aborted)return;
      onUploaded?.(receipt);
      if(!onFields){feedback.textContent='Résumé uploaded.';return;}
      feedback.textContent='Checking for profile details on this device…';
      let fields={};
      try{fields=await (await import('./resume-read.js')).suggestFromFile(file,ctx.signal);}catch{ctx.signal.throwIfAborted();}
      await onFields(fields || {},{review,feedback});
    }catch(error){if(!ctx.signal.aborted){feedback.textContent=error.message;editor.file.value='';}}
    finally{busy=false;}
  });
  return {row:el('div',{class:'list-row'},state,picker),review,busy:()=>busy};
}

function resumePage(ctx,taskId){
  const attachment=resumeAttachment(ctx),details=accountDetails(ctx);
  const upload=resumeUpload(ctx,{onUploaded:()=>void attachment?.load(),onFields:details?(fields,{review,feedback})=>{
    const count=Object.values(fields).filter(value=>typeof value==='string' && value.trim()).length;
    if(!count){feedback.textContent='Résumé uploaded.';return;}
    feedback.textContent='Résumé uploaded. Orbit also found '+count+(count===1?' detail':' details')+' for your profile.';
    review.append(el('div',{class:'actions'},action('Review and add',()=>{found={owner:ctx.owner,fields};location.hash=taskId?'profile/'+taskId:'profile';},true)));
  }:null});
  return settingsPage('Résumé & sharing','Orbit uses it to write your emails and to fill in applications.',backFor(taskId),
    el('section',{class:'list-group',id:'profile-resume'},el('h2',{class:'list-title'},'Your file'),
      el('div',{class:'list-rows'},upload.row,attachment?.element),
      el('p',{class:'list-note'},'PDF or Word, up to 5 MB.'),upload.review));
}

const pause=(ms,signal)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(resolve,ms);
  signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason);},{once:true});
});
/** Reads the person's own LinkedIn profile in Orbit's window and returns what it shows. */
export async function readLinkedIn(ctx){
  const {id}=await api('/api/workspace/own-profile',{method:'POST',body:{},signal:ctx.signal});
  for(const end=Date.now()+150000;Date.now()<end;){
    await pause(1200,ctx.signal);
    const answer=await api('/api/workspace/own-profile/'+encodeURIComponent(id),{signal:ctx.signal});
    if(answer.state==='ready')return answer.fields || {};
    if(answer.state!=='working')throw Error(answer.error || 'LinkedIn did not load your profile. Try again in a moment.');
  }
  throw Error('LinkedIn is taking too long. Try again in a moment.');
}

function detailsPage(ctx,taskId){
  if(!ctx.config.releaseId && !ctx.config.storeExtensionId)return simpleDetails(ctx,taskId);
  const editor=applicationProfileEditor(ctx,{embedded:true,plain:true,onCleared:async()=>{
    // Deleted means deleted: neither onboarding nor this browser may bring it back.
    for(const product of ['outreach','opportunity','auto-apply'])clearFirstRun(ctx,product);
    forgetAnswers(ctx);
    const latest=await api('/api/workspace/profile',{signal:ctx.signal});
    Object.assign(ctx.profile,latest.profile);ctx.applicationEmail=latest.applicationEmail || '';ctx.profileSaved?.(latest);
  }});
  // What each source offered. A résumé is the more careful text, so it goes first.
  let fromResume={},fromLinkedIn={};
  async function suggest(fields,{review,feedback},linkedin=false){
    if(linkedin)fromLinkedIn=fields;else fromResume=fields;
    const given=value=>typeof value==='string' && value.trim();
    const only=Object.keys(fromLinkedIn).filter(key=>!given(fromResume[key]));
    const added=await editor.suggest({...fromResume,...Object.fromEntries(only.map(key=>[key,fromLinkedIn[key]]))},{linkedin:only});
    if(ctx.signal.aborted)return;
    if(!added?.length){feedback.textContent=added===null?'Reload your details before editing them.':(linkedin?'LinkedIn read.':'Résumé uploaded.')+' Nothing new to fill in.';return;}
    feedback.textContent='Check '+added.length+' suggested '+(added.length===1?'field':'fields')+' before saving. '+added.join(', ')+'.';
    review.append(el('div',{class:'actions'},action('Next empty field',()=>editor.focusMissing(),true),action('Discard suggestions',async()=>{
      fromResume={};fromLinkedIn={};
      await editor.discardSuggestions();review.replaceChildren(feedback);feedback.textContent=linkedin?'Suggestions removed.':'Suggestions removed. Your résumé is still on file.';
    },true)));
  }
  const upload=resumeUpload(ctx,{onFields:suggest});
  const linkedIn=ctx.config.ownProfileEnabled===true?el('button',{type:'button',class:'text-button','aria-label':'Fill in from LinkedIn',onclick:async()=>{
    if(linkedIn.disabled || upload.busy())return;
    const {review}=upload,feedback=review.querySelector('.resume-feedback');
    linkedIn.disabled=true;linkedIn.textContent='Reading…';
    review.replaceChildren(feedback);feedback.textContent='Orbit is reading your profile in its own Chrome window. This takes a few seconds.';
    try{const fields=await readLinkedIn(ctx);review.replaceChildren(feedback);await suggest(fields,{review,feedback},true);}
    catch(error){
      if(ctx.signal.aborted)return;
      review.replaceChildren(feedback);feedback.textContent=error.message;
      if(error.code==='chrome')review.append(el('div',{class:'actions'},link('Connect Chrome','#settings/connections','button')));
    }finally{linkedIn.disabled=false;linkedIn.textContent='Fill in';}
  }},'Fill in'):null;
  if(found?.owner===ctx.owner){const {fields}=found;found=null;void suggest(fields,{review:upload.review,feedback:upload.review.firstChild});}
  const bar=saveBar('Save',async say=>{
    if(upload.busy()){say('Wait for your résumé to finish.');return;}
    if(!editor.isReady()){say('Wait for your saved details, or use Reload to try again.',true);return;}
    if(!await editor.save()){say('Check the details above before saving.',true);return;}
    const latest=await api('/api/workspace/profile',{signal:ctx.signal});
    if(latest?.profile){Object.assign(ctx.profile,latest.profile);ctx.applicationEmail=latest.applicationEmail || '';ctx.profileSaved?.(latest);}
    done(ctx,taskId);
  },'Saved to your account and used by Orbit for Chrome.');
  const page=settingsPage('Personal details','Optional. Orbit introduces you with these and fills them into applications.',backFor(taskId),
    el('section',{class:'list-group',id:'profile-resume'},el('div',{class:'list-rows'},upload.row,
      linkedIn?el('div',{class:'list-row'},el('p',{class:'list-value'},'Your LinkedIn profile'),linkedIn):null),
      el('p',{class:'list-note'},(linkedIn?'Orbit fills in what it finds in your résumé or on LinkedIn.':'Add your résumé and Orbit fills in what it finds.')+' You check it before saving.'),upload.review),
    editor,el('p',{class:'list-note'},'Work eligibility and voluntary answers stay in Chrome. They are never saved here.'),
    bar.node,el('div',{class:'list-danger'},editor.removeButton));
  page.classList.add('settings-details');
  return page;
}
// Workspaces without the shared application details keep a name and an address.
function simpleDetails(ctx,taskId){
  const name=input(accountName(ctx),{required:true,maxlength:160,autocomplete:'name'});
  const {email,emailValues}=applicationContact(ctx,Boolean(taskId));
  const bar=saveBar('Save',async say=>{
    if(!name.reportValidity() || !email.reportValidity()){say('');return;}
    await saveFirstRunProfile(ctx,{name:name.value.trim(),goal:ctx.profile.goal,preferences:ctx.profile.preferences,...emailValues()},structuredClone(ctx.profile));
    if(!ctx.signal.aborted)done(ctx,taskId);
  });
  const page=settingsPage('Personal details','Orbit introduces you with these.',backFor(taskId),
    group('About you',[row('Name',name),row('Email',email)]),bar.node);
  page.classList.add('settings-details');
  return page;
}
export const initials=value=>(value || '').split(/[\s@]+/).filter(Boolean).map(part=>part[0]).slice(0,2).join('').toUpperCase() || 'O';

export async function profileView(ctx,taskId=null,section=null){
  await bringAnswers(ctx);
  const page={goals:goalsPage,writing:stylePage,resume:resumePage}[section];
  if(page)return page(ctx,taskId);
  if(['template','outreach'].includes(section) && ctx.config.desktopOutreachEnabled===true)
    return emailTemplatePage(ctx,(...parts)=>settingsPage('Email example','Give Orbit a starting point, not a script.',backFor(taskId),...parts),()=>done(ctx,taskId));
  return detailsPage(ctx,taskId);
}
