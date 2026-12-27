import { api } from './api.js';
import { profileOutreach } from './outreach-settings.js';
import { resumeEditor } from './resume-editor.js';
import { applicationContact, readFirstRun, saveFirstRunProfile } from './first-run.js';
import { browserConnection } from './browser-connection.js';
import { applicationProfileEditor, group, row } from './application-profile.js';
import { creditPrices } from './credit-prices.js';
import { h, el, card, field, area, input, link, action, muted, announce, navigateProvider } from './ui.js';

export async function profileView(ctx,applicationId=null,section=null) {
  // The server snapshot used for conditional writes and the values this tab
  // started editing are distinct. Saving application details can change the
  // account name, but never gives consent to overwrite another tab's edits.
  const baseline=structuredClone(ctx.profile);
  const shared=Boolean(ctx.config.releaseId || ctx.config.storeExtensionId);
  const textarea=(value,placeholder)=>area(value,{maxlength:2000,rows:1,placeholder});
  const intake=readFirstRun(ctx,'opportunity');
  const goal=textarea(ctx.profile.goal || intake.interest,'Roles or teams you want');
  const preferences=textarea(ctx.profile.preferences || (intake.school?'School: '+intake.school:''),'Location, industries, writing style');
  // Without the shared application details, name and email live here.
  const name=input(ctx.profile.name || ctx.account.name || ctx.account.displayName,{required:true,maxlength:160,autocomplete:'name'});
  let {email,emailValues}=applicationContact(ctx,Boolean(applicationId));
  const resume=resumeEditor(ctx);
  const outreach=profileOutreach(ctx);
  const resumeState=resume.fields[0];
  resumeState.classList.add('list-value');
  const picker=el('label',{class:'text-button file-pick'},'Upload',resume.file);
  const reading=el('p',{class:'resume-feedback',role:'status'});
  const review=el('div',{class:'resume-review'},reading);
  let uploading=false;
  resume.file.addEventListener('change',async()=>{
    const file=resume.file.files?.[0];
    if(!file || uploading)return;
    uploading=true;save.disabled=true;resume.file.disabled=true;
    review.replaceChildren(reading);reading.textContent='Uploading résumé…';
    try{
      const receipt=await resume.uploadSelected();
      if(!receipt || ctx.signal.aborted)return;
      if(outreach)await outreach.editor.load();
      if(!editor){reading.textContent='Résumé uploaded.';return;}
      resume.file.disabled=true;
      reading.textContent='Checking for profile details on this device…';
      let fields={};
      try{
        const reader=await import('./resume-read.js');
        fields=await reader.suggestFromFile(file,ctx.signal);
      }catch{ctx.signal.throwIfAborted();}
      const added=await editor.suggest(fields);
      if(ctx.signal.aborted)return;
      if(!added?.length){
        reading.textContent=added===null?'Résumé uploaded. Reload your application details before editing them.':
          'Résumé uploaded. No new details could be filled confidently. Check your fields below.';
        return;
      }
      reading.textContent='Review '+added.length+' suggested fields before saving. '+added.join(', ')+'.';
      const discard=action('Discard suggestions',async()=>{
        await editor.discardSuggestions();
        review.replaceChildren(reading);
        reading.textContent='Suggestions removed. The uploaded résumé is still on file.';
      },true);
      review.append(el('div',{class:'actions'},action('Next empty field',()=>editor.focusMissing(),true),discard));
    }catch(error){
      if(!ctx.signal.aborted){reading.textContent=error.message;resume.file.value='';}
    }finally{
      uploading=false;resume.file.disabled=false;save.disabled=false;
    }
  });
  const fields={goal,preferences};
  const labels={goal:'Goal',preferences:'Preferences'};
  const initial=new Map(Object.values(fields).map(control=>[control,control.value]));
  const dirty=control=>initial.get(control)!==control.value;
  const conflicts=el('div',{class:'profile-conflicts',role:'alert'});
  async function refreshPersonal(){
    const current=await api('/api/workspace/profile',{signal:ctx.signal});
    if(ctx.signal.aborted)return;
    if(!current.profile || !Object.keys(fields).every(key=>typeof current.profile[key]==='string'))
      throw Error('Orbit could not verify the current profile. Your edits are still here.');
    Object.assign(ctx.profile,current.profile);
    ctx.applicationEmail=current.applicationEmail || '';ctx.profileSaved?.(current);
    conflicts.replaceChildren();
    for(const [key,control] of Object.entries(fields)){
      const latest=current.profile[key];
      if(latest===(baseline[key] ?? ''))continue;
      if(!dirty(control) || control.value.trim()===latest){
        baseline[key]=latest;control.value=latest;initial.set(control,latest);
        continue;
      }
      // Don't advance a conflicting field's baseline on Save or Retry.
      const label=labels[key];
      const block=el('div',{},el('strong',{},label+' changed in another session.'),
        muted('Saved value · '+(latest || '(empty)')));
      const resolve=useLatest=>{
        baseline[key]=latest;initial.set(control,latest);
        if(useLatest)control.value=latest;
        block.remove();control.focus();
        if(!conflicts.childElementCount)status.textContent='Review your edits, then save again.';
      };
      block.append(el('div',{class:'actions'},action('Use saved '+label,()=>resolve(true),true),
        action('Keep my '+label,()=>resolve(false),true)));
      conflicts.append(block);
    }
    return current.profile;
  }
  const editor=shared?applicationProfileEditor(ctx,{embedded:true,onCleared:async()=>{
    const current=await refreshPersonal();
    if(!current || ctx.signal.aborted)return;
    name.value=current.name || '';
    const contact=applicationContact(ctx,Boolean(applicationId));
    email.replaceWith(contact.email);email=contact.email;emailValues=contact.emailValues;
    hero.querySelector('h1').textContent=displayName();
    hero.querySelector('.profile-avatar').textContent=initials(displayName());
    review.replaceChildren(reading);reading.textContent='';
  }}):null;
  // With the shared details, name and email come from them and aren't shown here.
  const personal=editor?[goal,preferences]:[goal,preferences,name,email];
  for(const control of personal)initial.set(control,control.value);
  const displayName=()=>ctx.profile.name || ctx.account.name || ctx.account.displayName || 'Profile';
  const initials=value=>value.split(/\s+/).filter(Boolean).map(part=>part[0]).slice(0,2).join('').toUpperCase() || 'O';
  const hero=el('header',{class:'profile-hero'},
    el('span',{class:'profile-avatar','aria-hidden':'true'},initials(displayName())),
    el('h1',{},displayName()),
    el('p',{},ctx.account.email || ''));
  const status=el('p',{role:'status',class:'list-status'});
  const save=el('button',{type:'button',class:'primary pill'},'Save');
  save.addEventListener('click',async()=>{
    if(save.disabled || uploading)return;
    if(personal.some(control=>!control.reportValidity()))return;
    if(conflicts.childElementCount){conflicts.querySelector('button')?.focus();return;}
    save.disabled=true;status.textContent='Saving…';status.dataset.error='false';
    goals.inert=true;
    outreach?.editor.setDisabled(true);
    try{
      const detailsChanged=Boolean(editor?.isDirty());
      if(editor && !editor.isReady()){status.textContent='Wait for your saved details, or use Reload to try again.';return;}
      if(editor && !await editor.save()){status.textContent='Check the highlighted application details before saving.';return;}
      const expectedProfile=editor && (detailsChanged || personal.some(dirty))?await refreshPersonal():baseline;
      if(ctx.signal.aborted)return;
      if(conflicts.childElementCount){
        status.textContent=(detailsChanged?'Application details saved. ':'')+'Review the conflicting changes before saving your job search.';
        status.dataset.error='true';conflicts.querySelector('button')?.focus();return;
      }
      if(personal.some(dirty) && editor && !ctx.profile.name?.trim()){
        status.textContent='Add your name to save your goals.';status.dataset.error='true';
        editor.querySelector('[name=firstName]')?.focus();return;
      }
      if(personal.some(dirty)){
        const values=editor
          ?{name:expectedProfile.name,goal:dirty(goal)?goal.value.trim():expectedProfile.goal,
            preferences:dirty(preferences)?preferences.value.trim():expectedProfile.preferences}
          :{name:name.value.trim(),goal:goal.value.trim(),preferences:preferences.value.trim(),...emailValues()};
        await saveFirstRunProfile(ctx,values,expectedProfile);
        if(ctx.signal.aborted)return;
      }
      if(outreach){
        await outreach.editor.save();
        if(ctx.signal.aborted)return;
      }
      hero.querySelector('h1').textContent=displayName();
      hero.querySelector('.profile-avatar').textContent=initials(displayName());
      status.textContent='Saved.';announce('Profile saved.');
      // Back to where the person came from, as before.
      location.hash=applicationId?'task/'+applicationId:'home';
    }catch(error){if(!ctx.signal.aborted){status.textContent=error.message;status.dataset.error='true';}}
    finally{save.disabled=false;goals.inert=false;outreach?.editor.setDisabled(false);}
  });
  resume.file.removeAttribute('aria-describedby');
  const goals=group('Job search',[row('Goal',goal),row('Preferences',preferences)],'Orbit uses these to find roles and write outreach.');
  goals.id='profile-goals';
  const saving=el('div',{class:'profile-save'},status,
    editor?el('span',{},'Save to share reviewed details with Orbit for Chrome.'):null,save);
  const resumeGroup=el('section',{class:'list-group',id:'profile-resume'},el('h2',{class:'list-title'},'Résumé'),
    el('div',{class:'list-rows'},el('div',{class:'list-row'},resumeState,picker)),
    el('p',{class:'list-note'},'PDF or Word, up to 5 MB. Uploading saves this file to your account. '+(editor?'Orbit suggests missing details from text-based PDFs and DOCX files for your review.':'Orbit uses it for writing.')),review);
  return el('div',{class:'connection-page profile-page'},
    applicationId ? link('‹ Back to task','#task/'+applicationId,'settings-back') : link('‹ Settings','#settings','settings-back'),
    hero,resumeGroup,
    editor || group('About you',[row('Name',name),row('Email',email)]),
    goals,outreach?.element,conflicts,saving,
    editor?el('div',{class:'list-danger'},editor.removeButton):null);
}

function appearanceSettings(appearance) {
  const choices=el('fieldset',{class:'appearance-choices'},el('legend',{},'Color scheme'));
  const pref=appearance.get();
  for(const value of ['system','light','dark']) {
    const radio=el('input',{type:'radio',name:'orbit-appearance',value,checked:pref===value});
    radio.addEventListener('change',()=>{if(radio.checked)appearance.set(value);});
    choices.append(el('label',{},radio,el('span',{},value[0].toUpperCase()+value.slice(1))));
  }
  return el('section',{class:'card settings-card'},el('h2',{},'Appearance'),muted('Follow your system theme, or choose a theme for Orbit.'),choices);
}

function settingsLink(title,detail,href) {
  return el('a',{class:'list-row settings-destination',href},
    el('span',{},el('strong',{},title),el('small',{},detail)),el('span',{'aria-hidden':'true',class:'settings-chevron'},'›'));
}
export async function settings(ctx,taskId,section,productKey,fromSetup=false) {
  const product=['auto-apply','outreach'].includes(productKey) ? productKey : null;
  const chromeSetup=section==='chrome' && Boolean(taskId || product);
  let task;
  if(chromeSetup && taskId) {
    try {
      ({task}=await api('/api/workspace/tasks/'+encodeURIComponent(taskId),{signal:ctx.signal}));
    } catch(error) {
      if(error.status!==403 && error.status!==404)throw error;
      return el('div',{class:'connection-page'},h('Task unavailable'),link('Open task history','#history','secondary'));
    }
  }
  const application=task?.kind==='web_application';
  const browser=browserConnection(ctx,{
    taskId:chromeSetup?taskId:null,product:application?'auto-apply':product,goalTask:task?.kind==='web_goal' || Boolean(task?.goalContract?.firstResearch),
    desktopResearch:task?.desktopResearch===true,
    applicationUrl:application?task.job?.url:null,taskStatus:task?.status,fromSetup
  });
  if(chromeSetup){
    if(task)ctx.rememberTask?.(task);
    const title=task?'Chrome setup for your task':product==='auto-apply'?'Connect Chrome for Apply':'Connect Chrome for Networking';
    return el('div',{class:'connection-page','data-product':task?(application?'auto-apply':'outreach'):product},h(title,task?.goal),el('div',{class:'card settings-card service-sheet'},browser));
  }

  const gmailState=el('p',{class:'connection-state',role:'status'},'Checking mailbox…');
  const gmailHint=muted('Connect the mailbox where you want Orbit to create drafts you approve.');
  const mailbox=input(ctx.account.email,{type:'email',required:true,placeholder:'you@example.com'});
  const readPermission=input('',{type:'checkbox'}), composePermission=input('',{type:'checkbox',checked:true});
  const sendPermission=input('',{type:'checkbox'});
  const canAuthorizeSend=Boolean(ctx.config.gmailSendEnabled || ctx.config.followupSchedulingEnabled);
  const gmailActions=el('div',{class:'actions'});
  let edited=false;
  mailbox.addEventListener('input',()=>{sendPermission.checked=false;});
  for(const control of [mailbox,readPermission,composePermission,sendPermission])control.addEventListener('input',()=>{edited=true});
  sendPermission.addEventListener('change',()=>{if(sendPermission.checked){readPermission.checked=true;composePermission.checked=true;}});
  const gmailIcon=el('span',{class:'settings-connection-icon','aria-hidden':'true'},'M');
  const permissionsSummary=el('summary',{hidden:true},'Mailbox and permissions');
  const permissions=el('details',{class:'gmail-permissions',open:true},permissionsSummary,field('Mailbox to connect',mailbox),
    el('label',{class:'check'},composePermission,'Create drafts I approve'),el('label',{class:'check'},readPermission,'Read conversation history for replies'),
    canAuthorizeSend?el('label',{class:'check'},sendPermission,ctx.config.goalEmailSendEnabled
      ?'Allow sending for approved emails, follow-ups and Networking tasks you explicitly authorize'
      :'Send only emails and follow-ups I separately approve'):null);
  const gmail=el('section',{class:'service-section',id:'mailbox'},el('div',{class:'service-heading'},gmailIcon,el('h2',{},'Gmail')),gmailState,gmailHint,permissions,gmailActions);
  const connectionFeedback=el('p',{role:'status',class:'connection-feedback'});
  gmail.append(connectionFeedback);
  const connectGmail=action('Connect Gmail',async()=>{
    if(!mailbox.reportValidity())return;
    if(!readPermission.checked && !composePermission.checked)throw Error('Choose a Gmail permission first.');
    const allowSending=canAuthorizeSend && sendPermission.checked;
    const body={expectedEmail:mailbox.value.trim(),consent:true,allowRead:readPermission.checked || allowSending,allowCompose:composePermission.checked,allowScheduledSend:allowSending,returnIntent:taskId?{view:'task',taskId}:{view:'settings'}};
    connectionFeedback.textContent='Opening Google for '+body.expectedEmail+'…';
    permissions.inert=gmailActions.inert=true;
    try{
      await api('/api/tracker/workspace-session',{method:'POST',body:{},signal:ctx.signal});
      const data=await api('/api/tracker/gmail/start',{method:'POST',body,signal:ctx.signal});
      if(!ctx.signal.aborted)navigateProvider(data.url,['accounts.google.com']);
    }catch(error){
      if(!ctx.signal.aborted)connectionFeedback.textContent=error.message+' Check your mailbox and try again.';
    }finally{permissions.inert=gmailActions.inert=false;}
  },true);
  permissions.append(connectGmail);
  function showGmail(data) {
    if(ctx.signal.aborted)return;
    const connected=data.status==='connected', needsAttention=['reconnect_required','paused'].includes(data.status);
    const email=data.email || '';
    if(!edited && email) {
      mailbox.value=email;
      if(connected){composePermission.checked=Boolean(data.compose_authorized);readPermission.checked=Boolean(data.read_authorized);sendPermission.checked=Boolean(data.send_authorized);}
    }
    permissionsSummary.hidden=!connected;
    if(!connected || !data.compose_authorized)permissions.open=true;
    else if(!edited)permissions.open=false;
    gmailActions.replaceChildren();
    gmailState.textContent=connected?'Connected'+(email?' · '+email:''):needsAttention?'Reconnect Gmail'+(email?' · '+email:''):'Gmail is not connected.';
    gmailState.dataset.phase=connected && data.compose_authorized?'ready':connected || needsAttention?'waiting':'idle';
    gmailIcon.textContent=connected?'✓':'M';
    gmailIcon.classList.toggle('connected',connected);
    gmailHint.textContent=connected
      ?(data.compose_authorized?'Your approved drafts will appear in Gmail.':'To create drafts in this mailbox, select “Create drafts I approve” and connect Gmail again.')
      :needsAttention?'Choose Connect Gmail and confirm the intended mailbox with Google.':ctx.config.goalEmailEnabled
        ?'Orbit for Chrome writes Outreach drafts on Gmail’s page, so they need no connection. Connect a mailbox for reply tracking and reviewed sending.'
        :'Choose the mailbox and permissions below. Each outreach draft requires your approval.';
    if(connected && data.read_authorized)gmailActions.append(action('Check for replies',async()=>{
      await api('/api/tracker/gmail/sync',{method:'POST',body:{}});
      connectionFeedback.replaceChildren('Reply check queued. ',link('Review contacts','#network'));
    },true));
    if(connected || needsAttention)gmailActions.append(action('Disconnect Gmail',async()=>{
      await api('/api/tracker/gmail',{method:'DELETE',body:{purgeEvents:false}});
      readPermission.checked=sendPermission.checked=false;
      composePermission.checked=true;edited=false;
      connectionFeedback.replaceChildren();
      showGmail({status:'not_connected'});announce('Mailbox disconnected.');
    },true));
  }
  async function checkMailbox(){
    gmailState.textContent='Checking mailbox…';
    permissions.hidden=true;gmailHint.hidden=true;
    try{showGmail(await api('/api/tracker/gmail/status',{signal:ctx.signal}));}
    catch(e){
      if(ctx.signal.aborted)return;
      gmailState.textContent='Mailbox status unavailable. '+e.message;
      gmailActions.replaceChildren(action('Retry connection check',checkMailbox,true));
    }finally{permissions.hidden=false;gmailHint.hidden=false;}
  }
  void checkMailbox();
  function reconcile(){
    if(!readPermission.checked || !composePermission.checked)sendPermission.checked=false;
  }
  readPermission.addEventListener('change',reconcile);
  composePermission.addEventListener('change',reconcile);
  const migration=el('section',{class:'card settings-card'});
  const { mountMigration }=await import('./desktop-migration.js');
  mountMigration(migration,api);
  return el('div',{class:'connection-page settings-page'},h('Settings',ctx.account.email),
    el('nav',{class:'settings-index','aria-label':'Settings sections'},
      ...[['Profile','.list-group'],['Chrome','.service-sheet'],['Gmail','#mailbox'],['Account','#account-options']].map(([title,selector])=>el('button',{type:'button',onclick:event=>{
        const target=event.target.closest('.settings-page').querySelector(selector);
        target.setAttribute('tabindex','-1');target.focus({preventScroll:true});target.scrollIntoView({block:'start'});
      }},title))),
    group('About you',[
      settingsLink('Personal details','Name, contact details, education and links','#profile'),
      settingsLink('Interests & goals','Roles, locations and industries','#profile/goals'),
      settingsLink('Writing preferences','Tone and context for outreach','#profile/outreach'),
      settingsLink('Résumé & sharing','Manage your résumé and sharing preferences','#profile/resume'),
      settingsLink('Application profile','Complete or revisit your application questions · about 5 min','#profile/application')
    ]),
    el('h2',{class:'list-title'},'Connections & privacy'),
    el('div',{class:'card settings-card service-sheet'},browser,gmail),
    el('div',{id:'account-options'},group('Account',[settingsLink('Plan & credits','Balance, plan and billing','#billing')])),
    window.orbitAppearance?appearanceSettings(window.orbitAppearance):null,
    el('section',{class:'card settings-card'},el('h2',{},'Account & app'),muted(ctx.account.email || 'Orbit account'),action('Sign out',ctx.signOut,true)),
    migration,
    ctx.config.releaseId?link('How the connected workspace uses your data','/privacy/#connected-workspace'):null);
}

export async function billing(ctx) {
  const acct=ctx.account;
  const amount=value=>Number.isFinite(value)?value.toLocaleString():'—';
  const planName=id=>({basic:'Starter',jobpass:'Recruiting Season Pass'})[id] ||
    (id || 'Plan unavailable').replace(/^./,s=>s.toUpperCase());
  const balances=el('section',{class:'plan-balance','aria-label':'Credit balance'});
  const details=el('div',{class:'billing-snapshot'});
  const status=el('p',{class:'balance-check',role:'status'});
  const refresh=action('Refresh balance',async()=>{
    status.textContent='Checking your balance…';
    await ctx.refreshAccount();
    if(!ctx.signal.aborted)render();
  },true);
  balances.append(details,el('div',{class:'balance-actions'},status,ctx.refreshAccount?refresh:null));
  const box=el('section',{class:'plan-details'},el('h2',{},'Subscription'));
  const options=el('div',{class:'plan-options'});
  const handoff=el('p',{class:'billing-handoff',role:'status'});
  box.append(options,handoff);
  // What each tool costs and what this period's credits went to.
  const prices=creditPrices(ctx),used={};
  const tool=(name,price,note,key)=>{
    const spent=el('dd',{class:'credit-used'});if(key)used[key]=spent;
    return el('div',{},el('dt',{},name),el('dd',{},el('strong',{},price),el('span',{},note)),spent);
  };
  const costs=prices?el('section',{class:'plan-details credit-prices'},el('h2',{},'What credits pay for'),el('dl',{},
    tool('Networking',prices.person+' credits per person','3 when Orbit finds the address, '+(prices.person-3)+' when the email is ready. No address, no charge.'+(prices.opened?' From the side panel, for someone you found yourself: '+prices.opened+'.':''),'networking'),
    tool('Apply',prices.application+' credits per role','Once Orbit has filled in the form. Going back to the same role is free.','applications'),
    tool('HireVue','No credits',prices.hirevueMembers?'Included in every paid plan. '+prices.hirevueTrial+' free answers to try it.':'Use it as much as you like.'))):null;
  async function usage(){
    if(!prices)return;
    try{
      const spent=await api('/api/workspace/application-credits',{signal:ctx.signal});
      for(const [key,node] of Object.entries(used))node.textContent=Number.isFinite(spent[key])?amount(spent[key])+' used':'';
    }catch{/* the total above still stands */}
  }
  // Stripe takes the first-month discount off by itself, for a first plan only.
  const price=(p,each)=>(p.id==='basic' && p.priceUsd===19 && acct.starterIntroEligible?'$9.99 first month, then ':'')+'$'+p.priceUsd+each;
  let managing,opening=false;
  async function checkout(path,body){
    if(opening || ctx.signal.aborted)return;
    opening=true;options.inert=true;
    handoff.textContent='Opening billing…';
    try{
      const receipt=await api('/api/billing/'+path,{method:'POST',body,signal:ctx.signal});
      if(!ctx.signal.aborted)navigateProvider(receipt.url,['checkout.stripe.com','billing.stripe.com']);
    }catch(error){
      if(!ctx.signal.aborted)handoff.textContent=error.message+' Check your subscription before retrying.';
    }finally{options.inert=false;opening=false;}
  }
  function subscription(){
    // A balance refresh may also change subscription eligibility. Keep an
    // existing plan selection intact when only the balance has changed.
    if(managing===Boolean(acct.hasBilling))return;
    managing=Boolean(acct.hasBilling);
    options.replaceChildren();
    if(!ctx.auth.billingEnabled)options.append(muted('Online checkout is currently unavailable. Your existing plan stays in place.'));
    else if(managing){
      if(acct.billingProvider==='stripe')options.append(muted('Open Stripe to review invoices and manage your subscription.'));
      options.append(action('Manage subscription',()=>checkout('portal',{}),true));
    }else if(ctx.auth.stripeCheckoutEnabled){
      const select=el('select',{});
      for(const p of (ctx.auth.plans || []).filter(p=>p.id!=='free'))
        select.append(el('option',{value:p.id},planName(p.id)+' · '+price(p,p.id==='jobpass'?' / 3 months':' / month')+' · '+amount(p.credits)+' credits'));
      if(select.options.length)options.append(field('Choose a plan',select),action('Continue to Stripe',()=>checkout('checkout',{plan:select.value})));
    }
    if(!options.childElementCount)options.append(muted('Plan changes are currently unavailable.'));
    if(!prices){options.append(link('Compare plans','/pricing/'));return;}
    const plans=(ctx.auth.plans || []).filter(p=>p.id!=='free' && p.priceUsd>0).sort((a,b)=>a.priceUsd-b.priceUsd);
    if(plans.length)box.append(el('ul',{class:'plan-list',role:'list'},...plans.map(p=>el('li',{'data-current':p.id===acct.plan || null},el('strong',{},planName(p.id)),
      el('span',{},price(p,p.id==='jobpass'?' for 3 months':' a month')),el('span',{},amount(p.credits)+' credits'),
      el('small',{},'About '+amount(Math.floor(p.credits/prices.person))+' people or '+amount(Math.floor(p.credits/prices.application))+' roles')))));
  }
  function render(){
    const credits=acct.credits || {};
    const stale=!navigator.onLine || ctx.balanceUnavailable?.() || !Number.isFinite(credits.remaining);
    const row=(label,value)=>el('div',{},el('dt',{},label),el('dd',{},amount(value)));
    const through=Date.parse(acct.paidThrough || '');
    const state=(acct.subscriptionStatus || '').replaceAll('_',' ');
    details.replaceChildren(
      el('div',{class:'plan-heading'},el('h2',{},planName(acct.plan)),state?el('span',{},state):null,
        Number.isFinite(through)?el('small',{},'Paid through '+new Date(through).toLocaleDateString(undefined,{dateStyle:'medium'})):null),
      el('div',{class:'balance-ledger'},
        el('p',{class:'balance'},amount(credits.remaining),el('small',{},stale?' last known credits':' available credits')),
        el('dl',{},row('Included',credits.included),row('Used',credits.used),row('Reserved',credits.reserved))),
      muted(stale?'Refresh to verify the latest credit and subscription details.':
        prices && acct.plan==='free' && credits.remaining>0?'Your free credits are yours to use at any time. They are given once and do not refill.':
        credits.remaining===0?'No credits available. Check your subscription before starting another paid task.':
        'Reserved credits are held for work in progress and already excluded from your available balance.'));
    status.dataset.stale=String(stale);
    status.textContent=stale?(navigator.onLine?'Balance unavailable':'Offline · Balance unavailable'):
      'Checked at '+new Date().toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'});
    subscription();
  }
  window.addEventListener('orbit:balance-updated',()=>{render();void usage();},{signal:ctx.signal});
  window.addEventListener('offline',render,{signal:ctx.signal});
  render();void usage();
  return el('div',{class:'billing-page'},h('Billing and credits',acct.email),balances,costs,box,link('Questions about a charge? Contact support','/support/'));
}
