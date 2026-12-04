import { api } from './api.js';
import { resumeEditor } from './resume-editor.js';
import { applicationContact, readFirstRun, saveFirstRunProfile } from './first-run.js';
import { browserConnection } from './browser-connection.js';
import { applicationProfileEditor } from './application-profile.js';
import { h, el, card, field, area, input, link, action, muted, announce, navigateProvider } from './ui.js';

export async function profileView(ctx,applicationId=null,section=null) {
  let expectedProfile=structuredClone(ctx.profile);
  const name=input(ctx.profile.name || ctx.account.name || ctx.account.displayName,{required:true, maxlength:160});
  let { email, emailValues }=applicationContact(ctx,Boolean(applicationId));
  const intake=readFirstRun(ctx,'opportunity');
  const goal=area(ctx.profile.goal || intake.interest,{maxlength:2000,rows:3,placeholder:'What roles or teams interest you?'});
  const preferences=area(ctx.profile.preferences || (intake.school?'School: '+intake.school:''),{maxlength:2000,rows:3,placeholder:'Location, industries or how you like to write'});
  const resumeBlock=el('section',{class:'card settings-card',id:'profile-resume'},el('h2',{},'Resume'),...resumeEditor(ctx).fields);
  if(section==='resume')requestAnimationFrame(()=>{if(!ctx.signal.aborted)resumeBlock.querySelector('input[type=file]')?.focus();});
  return el('div',{class:'connection-page'},applicationId ? link('Back to task','#task/'+applicationId,'settings-back') : link('‹ Settings','#settings','settings-back'),
    h('Your recruiting profile','Orbit uses your details to prepare applications and personalize outreach.'),
    el('div',{class:'profile-columns'},el('section',{class:'card settings-card'},el('h2',{},'Personal details'),field('Your name',name),field('Application email',email),field('Recruiting goal',goal),field('Preferences',preferences),action('Save profile',async()=>{
      if(!name.reportValidity() || !email.reportValidity() || !goal.reportValidity()) return;
      await saveFirstRunProfile(ctx,{name:name.value.trim(),goal:goal.value.trim(),preferences:preferences.value.trim(),...emailValues()},expectedProfile);
      if(ctx.signal.aborted)return;
      announce('Profile saved.'); location.hash=applicationId?'task/'+applicationId:'home';
    })),resumeBlock),ctx.config.releaseId?applicationProfileEditor(ctx,{onCleared:async()=>{
      const current=await api('/api/workspace/profile',{signal:ctx.signal});
      if(ctx.signal.aborted)return;
      Object.assign(ctx.profile,current.profile);expectedProfile=structuredClone(current.profile);
      ctx.applicationEmail=current.applicationEmail || '';ctx.profileSaved?.(current);
      name.value=current.profile.name || '';
      const contact=applicationContact(ctx,Boolean(applicationId));
      email.replaceWith(contact.email);email=contact.email;emailValues=contact.emailValues;
    }}):null);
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
  const goalTask=task?.kind==='web_goal' || (!task && ctx.config.goalAgentEnabled===true && product!=='auto-apply');
  const browser=browserConnection(ctx,{
    taskId:chromeSetup?taskId:null,product:application?'auto-apply':product,
    applicationUrl:application?task.job?.url:null,taskStatus:task?.status,fromSetup,goalTask,
    goalOrigin:goalTask?task?.agentState?.needsAuthorization?.requiredOrigin:undefined
  });
  if(chromeSetup){
    if(task)ctx.rememberTask?.(task);
    const title=task?'Chrome setup for your task':goalTask?'Connect Chrome for your goal':product==='auto-apply'?'Connect Chrome for Auto Apply':'Connect Chrome for Outreach';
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
  return el('div',{class:'connection-page'},link('‹ Workspace','#home','settings-back'),h('Settings','Manage your connected services and account.'),
    el('div',{class:'card settings-card service-sheet'},browser,gmail),
    el('section',{class:'card settings-card'},el('h2',{},'Orbit account'),muted(ctx.account.email || 'LinkedIn account'),action('Sign out',ctx.signOut,true)),
    window.orbitAppearance?appearanceSettings(window.orbitAppearance):null,migration,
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
