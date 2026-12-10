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
  resume.file.addEventListener('change',async()=>{
    try{if(await resume.uploadSelected())announce('Resume uploaded.');}
    catch(error){announce(error.message,true);}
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
    if(save.disabled)return;
    if(personal.some(control=>!control.reportValidity()))return;
    save.disabled=true;status.textContent='Saving…';status.dataset.error='false';
    try{
      const detailsChanged=Boolean(editor?.isDirty());
      if(editor && !await editor.save()){status.textContent='';return;}
      // Saving application details also renames the account; start from that.
      if(detailsChanged){
        const current=await api('/api/workspace/profile',{signal:ctx.signal});
        if(ctx.signal.aborted)return;
        Object.assign(ctx.profile,current.profile);expectedProfile=structuredClone(current.profile);
        ctx.profileSaved?.(current);
      }
      if(personalDirty){
        const values=editor
          ?{name:ctx.profile.name || displayName(),goal:goal.value.trim(),preferences:preferences.value.trim()}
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
  if(section==='resume')requestAnimationFrame(()=>{if(!ctx.signal.aborted)resume.file.focus();});
  if(section==='application' && editor)requestAnimationFrame(()=>{if(!ctx.signal.aborted){editor.scrollIntoView({block:'start'});}});
  const resumeGroup=el('section',{class:'list-group',id:'profile-resume'},el('h2',{class:'list-title'},'Resume'),
    el('div',{class:'list-rows'},el('div',{class:'list-row'},resumeState,picker)),
    el('p',{class:'list-note'},'PDF or Word, up to 5 MB. Orbit writes from it and attaches it where you allow.'));
  return el('div',{class:'connection-page profile-page'},
    applicationId ? link('‹ Back to task','#task/'+applicationId,'settings-back') : link('‹ Settings','#settings','settings-back'),
    hero,
    editor || group('About you',[row('Name',name),row('Email',email)]),
    group('Job search',[row('Goal',goal),row('Preferences',preferences)],'Orbit uses these to find roles and write outreach.'),
    resumeGroup,
    el('div',{class:'list-actions'},save),status,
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
  const gmail=el('section',{class:'service-section'},el('div',{class:'service-heading'},gmailIcon,el('h2',{},'Gmail')),gmailState,gmailHint,permissions,gmailActions);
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
  api('/api/tracker/gmail/status',{signal:ctx.signal}).then(showGmail).catch(e=>{if(!ctx.signal.aborted)gmailState.textContent=e.message;});
  const migration=el('section',{class:'card settings-card'});
  const { mountMigration }=await import('./desktop-migration.js');
  mountMigration(migration,api);
  return el('div',{class:'connection-page'},link('‹ Workspace','#home','settings-back'),h('Settings','Manage your profile, preferences and account.'),
    group('About you',[
      settingsLink('Personal details','Name, contact details, education and links','#profile'),
      settingsLink('Interests & goals','Roles and preferences for your recruiting','#profile'),
      settingsLink('Résumé & sharing','Manage your résumé and sharing preferences','#profile/resume'),
      settingsLink('Auto Apply profile','Complete or revisit your application questions · about 5 min','#profile/application')
    ]),
    group('Your emails',[settingsLink('Writing preferences','Manage preferences used for outreach','#profile')]),
    el('h2',{class:'list-title'},'Connections & privacy'),
    el('div',{class:'card settings-card service-sheet'},browser,gmail),
    group('Account',[settingsLink('Plan & credits','Balance, plan and billing','#billing')]),
    window.orbitAppearance?appearanceSettings(window.orbitAppearance):null,
    el('section',{class:'card settings-card'},el('h2',{},'Account & app'),muted(ctx.account.email || 'Orbit account'),action('Sign out',ctx.signOut,true)),
    migration,
    ctx.config.releaseId?link('How the connected workspace uses your data','/privacy/#connected-workspace'):null);
}

export async function billing(ctx) {
  const acct=ctx.account;
  const box=card(el('h2',{},acct.plan==='basic'?'Starter':String(acct.plan).replace(/^./,s=>s.toUpperCase())),
    el('p',{class:'balance'},String(acct.credits?.remaining ?? '—'),el('small',{},' remaining credits')),
    muted('Included '+(acct.credits?.included??'—')+' · Used '+(acct.credits?.used??'—')+' · Reserved '+(acct.credits?.reserved??'—')));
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
  } else box.append(muted('Checkout is unavailable in this environment.'));
  box.append(link('Compare plans','/pricing/'));
  return el('div',{},h('Billing and credits'),box);
}
