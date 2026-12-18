import { api } from './api.js';
import { resumeEditor } from './resume-editor.js';
import { applicationContact, readFirstRun, saveFirstRunProfile } from './first-run.js';
import { browserConnection } from './browser-connection.js';
import { applicationProfileEditor, group, row } from './application-profile.js';
import { h, el, card, field, area, input, link, action, muted, announce, navigateProvider } from './ui.js';

export async function profileView(ctx,applicationId=null,section=null) {
  let expectedProfile=structuredClone(ctx.profile);
  const shared=Boolean(ctx.config.releaseId || ctx.config.storeExtensionId);
  const textarea=(value,placeholder)=>area(value,{maxlength:2000,rows:1,placeholder});
  const intake=readFirstRun(ctx,'opportunity');
  const goal=textarea(ctx.profile.goal || intake.interest,'Roles or teams you want');
  const preferences=textarea(ctx.profile.preferences || (intake.school?'School: '+intake.school:''),'Location, industries, writing style');
  // Without the shared application details, name and email live here.
  const name=input(ctx.profile.name || ctx.account.name || ctx.account.displayName,{required:true,maxlength:160,autocomplete:'name'});
  let {email,emailValues}=applicationContact(ctx,Boolean(applicationId));
  const resume=resumeEditor(ctx);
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
  const editor=shared?applicationProfileEditor(ctx,{embedded:true,onCleared:async()=>{
    const current=await api('/api/workspace/profile',{signal:ctx.signal});
    if(ctx.signal.aborted)return;
    Object.assign(ctx.profile,current.profile);expectedProfile=structuredClone(current.profile);
    ctx.applicationEmail=current.applicationEmail || '';ctx.profileSaved?.(current);
    name.value=current.profile.name || '';
    const contact=applicationContact(ctx,Boolean(applicationId));
    email.replaceWith(contact.email);email=contact.email;emailValues=contact.emailValues;
    hero.querySelector('h1').textContent=displayName();
    review.replaceChildren(reading);reading.textContent='';
  }}):null;
  let personalDirty=false;
  // With the shared details, name and email come from them and aren't shown here.
  const personal=editor?[goal,preferences]:[goal,preferences,name,email];
  for(const control of personal)control.addEventListener('input',()=>{personalDirty=true;});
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
    save.disabled=true;status.textContent='Saving…';status.dataset.error='false';
    try{
      const detailsChanged=Boolean(editor?.isDirty());
      if(editor && !editor.isReady()){status.textContent='Wait for your saved details, or use Reload to try again.';return;}
      if(editor && !await editor.save()){status.textContent='Check the highlighted application details before saving.';return;}
      // Saving application details also renames the account; start from that.
      if(detailsChanged){
        const current=await api('/api/workspace/profile',{signal:ctx.signal});
        if(ctx.signal.aborted)return;
        Object.assign(ctx.profile,current.profile);expectedProfile=structuredClone(current.profile);
        ctx.profileSaved?.(current);
      }
      if(personalDirty && editor && !ctx.profile.name?.trim()){
        status.textContent='Add your name to save your goals.';status.dataset.error='true';
        editor.querySelector('[name=firstName]')?.focus();return;
      }
      if(personalDirty){
        const values=editor
          ?{name:ctx.profile.name,goal:goal.value.trim(),preferences:preferences.value.trim()}
          :{name:name.value.trim(),goal:goal.value.trim(),preferences:preferences.value.trim(),...emailValues()};
        await saveFirstRunProfile(ctx,values,expectedProfile);
        if(ctx.signal.aborted)return;
        expectedProfile=structuredClone(ctx.profile);personalDirty=false;
      }
      hero.querySelector('h1').textContent=displayName();
      hero.querySelector('.profile-avatar').textContent=initials(displayName());
      status.textContent='Saved.';announce('Profile saved.');
      // Back to where the person came from, as before.
      location.hash=applicationId?'task/'+applicationId:'home';
    }catch(error){if(!ctx.signal.aborted){status.textContent=error.message;status.dataset.error='true';}}
    finally{save.disabled=false;}
  });
  resume.file.removeAttribute('aria-describedby');
  const goals=group('Job search',[row('Goal',goal),row('Preferences',preferences)],'Orbit uses these to find roles and write outreach.');
  goals.id='profile-goals';
  const saving=el('div',{class:'profile-save'},status,
    editor?el('span',{},'Save to share reviewed details with Orbit for Chrome.'):null,save);
  const resumeGroup=el('section',{class:'list-group',id:'profile-resume'},el('h2',{class:'list-title'},'Resume'),
    el('div',{class:'list-rows'},el('div',{class:'list-row'},resumeState,picker)),
    el('p',{class:'list-note'},'PDF or Word, up to 5 MB. Uploading saves this file to your account. '+(editor?'Orbit suggests missing details from text-based PDFs and DOCX files for your review.':'Orbit uses it for writing.')),review);
  return el('div',{class:'connection-page profile-page'},
    applicationId ? link('‹ Back to task','#task/'+applicationId,'settings-back') : link('‹ Settings','#settings','settings-back'),
    hero,resumeGroup,
    editor || group('About you',[row('Name',name),row('Email',email)]),
    goals,saving,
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
    taskId:chromeSetup?taskId:null,product:application?'auto-apply':product,
    applicationUrl:application?task.job?.url:null,taskStatus:task?.status,fromSetup
  });
  if(chromeSetup){
    if(task)ctx.rememberTask?.(task);
    const title=task?'Chrome setup for your task':product==='auto-apply'?'Connect Chrome for Auto Apply':'Connect Chrome for Outreach';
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
  for(const control of [mailbox,readPermission,composePermission,sendPermission])control.addEventListener('input',()=>{edited=true});
  sendPermission.addEventListener('change',()=>{if(sendPermission.checked){readPermission.checked=true;composePermission.checked=true;}});
  const gmailIcon=el('span',{class:'settings-connection-icon','aria-hidden':'true'},'M');
  const permissionsSummary=el('summary',{hidden:true},'Mailbox and permissions');
  const permissions=el('details',{class:'gmail-permissions',open:true},permissionsSummary,field('Mailbox to connect',mailbox),
    el('label',{class:'check'},composePermission,'Create drafts I approve'),el('label',{class:'check'},readPermission,'Read conversation history for replies'),
    canAuthorizeSend?el('label',{class:'check'},sendPermission,'Send only emails and follow-ups I separately approve'):null);
  const gmail=el('section',{class:'service-section',id:'mailbox'},el('div',{class:'service-heading'},gmailIcon,el('h2',{},'Gmail')),gmailState,gmailHint,permissions,gmailActions);
  const connectGmail=action('Connect Gmail',async()=>{
    if(!mailbox.reportValidity())return;
    if(!readPermission.checked && !composePermission.checked)throw Error('Choose a Gmail permission first.');
    await api('/api/tracker/workspace-session',{method:'POST',body:{}});
    const allowSending=canAuthorizeSend && sendPermission.checked;
    const data=await api('/api/tracker/gmail/start',{method:'POST',body:{expectedEmail:mailbox.value.trim(),consent:true,allowRead:readPermission.checked || allowSending,allowCompose:composePermission.checked,allowScheduledSend:allowSending,returnIntent:taskId?{view:'task',taskId}:{view:'settings'}}});
    navigateProvider(data.url,['accounts.google.com']);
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
      :needsAttention?'Choose Connect Gmail and confirm the intended mailbox with Google.':'Choose the mailbox and permissions below. Each outreach draft requires your approval.';
    if(connected && data.read_authorized)gmailActions.append(action('Check for replies',async()=>{
      await api('/api/tracker/gmail/sync',{method:'POST',body:{}});
      announce('Reply check queued. Open My Network to review conversations.');
    },true));
    if(connected || needsAttention)gmailActions.append(action('Disconnect Gmail',async()=>{
      await api('/api/tracker/gmail',{method:'DELETE',body:{purgeEvents:false}});
      showGmail({status:'not_connected'});announce('Mailbox disconnected.');
    },true));
  }
  async function checkMailbox(){
    gmailState.textContent='Checking mailbox…';
    try{showGmail(await api('/api/tracker/gmail/status',{signal:ctx.signal}));}
    catch(e){
      if(ctx.signal.aborted)return;
      gmailState.textContent='Mailbox status unavailable. '+e.message;
      gmailActions.replaceChildren(action('Retry connection check',checkMailbox,true));
    }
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
  return el('div',{class:'connection-page settings-page'},h('Settings','Manage your profile, preferences and account.'),
    el('nav',{class:'settings-index','aria-label':'Settings sections'},
      ...[['Profile','.list-group'],['Connections','.service-sheet'],['Account','#account-options']].map(([title,selector])=>el('button',{type:'button',onclick:event=>{
        const target=event.target.closest('.settings-page').querySelector(selector);
        target.setAttribute('tabindex','-1');target.focus({preventScroll:true});target.scrollIntoView({block:'start'});
      }},title))),
    group('About you',[
      settingsLink('Personal details','Name, contact details, education and links','#profile'),
      settingsLink('Interests & goals','Roles and preferences for your recruiting','#profile/goals'),
      settingsLink('Résumé & sharing','Manage your résumé and sharing preferences','#profile/resume'),
      settingsLink('Auto Apply profile','Complete or revisit your application questions · about 5 min','#profile/application')
    ]),
    group('Your emails',[settingsLink('Writing preferences','Writing style and recruiting goals','#profile/goals')]),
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
  const box=el('section',{class:'plan-details'});
  const balances=el('div',{class:'plan-balance','aria-live':'polite'});
  const render=()=>{
    const stale=ctx.balanceUnavailable?.() || !acct.credits;
    const credits=acct.credits || {};
    const amount=value=>Number.isFinite(value)?value.toLocaleString():'—';
    const name=({basic:'Starter',jobpass:'Recruiting Season Pass'})[acct.plan] ||
      (acct.plan || 'Plan unavailable').replace(/^./,s=>s.toUpperCase());
    const row=(label,value)=>el('div',{},el('dt',{},label),el('dd',{},amount(value)));
    const through=Date.parse(acct.paidThrough || '');
    balances.replaceChildren(el('h2',{},name),
      el('p',{class:'balance'},amount(credits.remaining),el('small',{},stale?' last known credits':' available credits')),
      el('dl',{},row('Included',credits.included),row('Used',credits.used),row('Reserved',credits.reserved)),
      muted(stale?'The latest balance could not be verified. Reconnect and refresh to check your credits.':
        credits.remaining===0?'You have no available credits. Review your plan before starting another paid task.':
        'Reserved credits are set aside for work in progress. Your available balance already accounts for them.'));
    if(Number.isFinite(through))balances.append(muted('Paid through '+new Date(through).toLocaleDateString(undefined,{dateStyle:'medium'})));
    if(ctx.refreshAccount)balances.append(action('Refresh balance',ctx.refreshAccount,true));
  };
  window.addEventListener('orbit:balance-updated',render,{signal:ctx.signal});
  window.addEventListener('offline',render,{signal:ctx.signal});
  render();
  box.append(el('h2',{},'Subscription'));
  const checkout=async(path,body)=>{
    const receipt=await api('/api/billing/'+path,{method:'POST',body});
    navigateProvider(receipt.url,['checkout.stripe.com','billing.stripe.com']);
  };
  if(ctx.auth.billingEnabled) {
    if(acct.hasBilling) box.append(action('Manage subscription',()=>checkout('portal',{}),true));
    else if(ctx.auth.stripeCheckoutEnabled) {
      const select=el('select',{});
      for(const p of (ctx.auth.plans || []).filter(p=>p.id!=='free'))
        select.append(el('option',{value:p.id},({basic:'Starter',pro:'Pro',power:'Power',jobpass:'Recruiting Season Pass'}[p.id] || p.id)+' · $'+p.priceUsd+' / '+(p.id==='jobpass'?'3 months':'month')+' · '+p.credits+' credits'));
      if(select.options.length) box.append(field('Choose a plan',select),action('Continue to Stripe',()=>checkout('checkout',{plan:select.value})));
    }
    if(!box.querySelector('button'))box.append(muted('Plan changes are currently unavailable.'));
  } else box.append(muted('Online checkout is currently unavailable. Your existing plan stays in place.'));
  box.append(link('Compare plans','/pricing/'));
  return el('div',{class:'billing-page'},h('Billing and credits'),balances,box,link('Questions about a charge? Contact support','/support/'));
}
