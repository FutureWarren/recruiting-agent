import { api } from './api.js';
import { h, el, card, field, area, input, link, action, muted, announce, navigateProvider } from './ui.js';

export async function profileView(ctx,applicationId=null) {
  const expectedProfile=structuredClone(ctx.profile);
  const name=input(ctx.profile.name,{required:true, maxlength:160});
  const goal=area(ctx.profile.goal,{required:true,maxlength:1000,rows:3,placeholder:'What roles or teams interest you?'});
  const preferences=area(ctx.profile.preferences,{maxlength:2000,rows:3,placeholder:'Location, industries or how you like to write'});
  const resumeBlock=el('section',{class:'card settings-card'},el('h2',{},'Resume'));
  const resumeState=muted('Reading your resume status…');
  const file=input('',{type:'file',accept:'.pdf,.doc,.docx','aria-describedby':'resume-writing-help'});
  const writingHelp=el('p',{id:'resume-writing-help',class:'muted'},'For personalized drafts, choose a PDF with selectable text or a DOCX with typed text. Orbit keeps image-only scans and older DOC files on file and writes from your profile. Uploading provides writing context only, with no email attachment.');
  const types={pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
  const upload=action('Upload resume',async()=>{
    const selected=file.files[0];
    if(!selected || !selected.size || selected.size>5*1024*1024) throw Error('Choose a PDF or Word document up to 5 MB.');
    const type=types[selected.name.split('.').pop().toLowerCase()];
    if(!type) throw Error('Choose a PDF or Word document.');
    const dataBase64=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]); reader.onerror=()=>reject(Error('The file could not be read.'));
      reader.readAsDataURL(selected);
    });
    if(ctx.signal.aborted) return;
    const { resume }=await api('/api/profile/resume',{method:'PUT',body:{filename:selected.name,contentType:type,dataBase64,attachToOutreach:false,talentPoolConsent:false}});
    resumeState.textContent='On file · '+resume.filename; file.value=''; announce('Resume uploaded.');
  },true);
  resumeBlock.append(resumeState,field('PDF or Word document · up to 5 MB',file),writingHelp,upload);
  api('/api/profile/resume',{signal:ctx.signal}).then(data=>{resumeState.textContent=data.resume ? 'On file · '+data.resume.filename : 'You can add a resume to your account.';}).catch(error=>{resumeState.textContent=error.message;});
  return el('div',{class:'connection-page'},applicationId ? link('Back to application','#task/'+applicationId,'settings-back') : link('‹ Settings','#settings','settings-back'),
    h('Your recruiting profile','Orbit uses your background and preferences to personalize outreach.'),
    el('div',{class:'profile-columns'},el('section',{class:'card settings-card'},el('h2',{},'Personal details'),field('Your name',name),field('Recruiting goal',goal),field('Preferences',preferences),action('Save profile',async()=>{
      if(!name.reportValidity() || !goal.reportValidity()) return;
      const { profile }=await api('/api/workspace/profile',{method:'PUT',body:{name:name.value.trim(),goal:goal.value.trim(),preferences:preferences.value.trim(),expectedProfile}});
      if(ctx.signal.aborted)return;
      Object.assign(ctx.profile,profile); announce('Profile saved.'); location.hash=applicationId?'task/'+applicationId:'home';
    })),resumeBlock));
}

function extensionMessage(extensionId,type,extra={}) {
  if(!/^[a-p]{32}$/.test(extensionId) || !window.chrome?.runtime?.sendMessage) throw Error('Open Orbit in desktop Chrome, load the extension for this workspace, and reload this page.');
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Chrome did not respond. Check the extension and try again.')),5000);
    chrome.runtime.sendMessage(extensionId,{type,...extra},response=>{
      clearTimeout(timer);
      const ok = type === 'orbit-installed-ping' ? response?.installed && response.extensionId === extensionId : type === 'orbit-connect' ? response?.connected : response?.disconnected;
      if(chrome.runtime.lastError || !ok) reject(Error('Chrome could not complete this action. Open the Orbit extension and check its connection.'));
      else resolve(response);
    });
  });
}
// This package is bound to one preview origin by its manifest and background script.
const previewOrigin='https://web-first-preview-staging.up.railway.app';
const previewExtensionId='iklepcigjgjccemdfajanmnkpogbnmma';

function previewInstallation(application=false) {
  const download=el('a',{href:'/app/assets/orbit-browser.zip',download:'orbit-browser.zip'},'Download Orbit Browser Connection');
  return el('details',{class:'extension-guide',open:true},
    el('summary',{},'Install the preview extension'),
    el('ol',{},
      el('li',{},download,' and unzip the file on the computer where you use Chrome.'),
      el('li',{},'In Chrome, enter ',el('code',{},'chrome://extensions'),' in the address bar. Turn on ',
        el('strong',{},'Developer mode'),', choose ',el('strong',{},'Load unpacked'),', and select the extracted folder containing ',
        el('code',{},'manifest.json'),'.'),
      el('li',{},'Reload this page and choose ',el('strong',{},'Connect extension'),application?'. In the employer form tab, open the Chrome Extensions menu, select ':'. In a signed-in LinkedIn tab, open the Chrome Extensions menu, select ',
        el('strong',{},'Orbit Browser Connection'),', then ',el('strong',{},application?'Use this application tab':'Use this LinkedIn tab'),'.')));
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

export async function settings(ctx,taskId,section) {
  const chromeSetup=section==='chrome' && Boolean(taskId);
  let task;
  if(chromeSetup) {
    try {
      ({task}=await api('/api/workspace/tasks/'+encodeURIComponent(taskId),{signal:ctx.signal}));
    } catch(error) {
      if(error.status!==403 && error.status!==404)throw error;
      return el('div',{class:'connection-page'},h('Task unavailable'),link('Open task history','#history','secondary'));
    }
  }
  const applicationUrl=task?.kind==='web_application'?task.job?.url:null;
  const chromeIcon=el('span',{class:'settings-connection-icon','aria-hidden':'true'},'in');
  const browser=el('section',{class:'service-section'},el('div',{class:'service-heading'},chromeIcon,el('h2',{},'Chrome extension')));
  const state=el('p',{class:'connection-state',role:'status'},'Checking browser connection…');
  const hint=muted(applicationUrl?'Choose this employer’s application tab in the Orbit extension.':'Orbit uses a LinkedIn tab you choose in Chrome to research people.');
  const extId=ctx.config.extensionId || '';
  const guide=location.origin===previewOrigin && extId===previewExtensionId ? previewInstallation(Boolean(applicationUrl)) : null;
  const linkedIn=el('a',{href:applicationUrl?applicationUrl+'/apply':'https://www.linkedin.com/',target:'_blank',rel:'noopener noreferrer',hidden:true},applicationUrl?'Open employer form':'Open LinkedIn in a new tab');
  const nextTask=link(taskId?'Return to this task':'Open workspace',taskId?'#task/'+taskId:'#home',chromeSetup?'secondary':null);
  nextTask.hidden=!chromeSetup;
  const connect=action('Connect extension',async()=>{
    if(!extId)throw Error('An extension ID has not been configured for this workspace.');
    await extensionMessage(extId,'orbit-installed-ping');
    const { code }=await api('/api/extension-beta/offers',{method:'POST',body:{extensionId:extId}});
    await extensionMessage(extId,'orbit-connect',{code});
    await pending?.catch(()=>{});await refresh();announce(applicationUrl?'Chrome connected. Choose the application tab in the extension.':'Chrome connected. Choose the LinkedIn tab to authorize in the extension.');
  });
  const disconnect=action('Disconnect Chrome',async()=>{
    await api('/api/extension-beta/stop',{method:'POST',body:{}});
    try { await extensionMessage(extId,'orbit-local-stop'); } catch { /* The server has revoked the grant even when Chrome is offline. */ }
    await pending?.catch(()=>{});await refresh();announce('Chrome access revoked.');
  },true);
  disconnect.hidden=true;
  let pending,timer,interval=4500,initialState=true;
  const poll=()=>refresh().catch(error=>{if(!ctx.signal.aborted)state.textContent=error.message;});
  const refresh=()=>{
    clearTimeout(timer);
    if(!extId || ctx.signal.aborted || document.hidden)return Promise.resolve();
    if(pending)return pending;
    pending=api('/api/extension-beta/state',{signal:ctx.signal}).then(data=>{
      if(ctx.signal.aborted)return;
      const connected=data.status==='Connected', waiting=data.status==='Reconnecting', ready=!applicationUrl && connected && data.browserReady===true;
      interval=waiting?2200:connected?4500:12000;
      disconnect.hidden=!connected && !waiting;
      connect.hidden=connected;
      linkedIn.hidden=!connected || ready;
      if(chromeSetup)nextTask.className=ready && data.agentReady!==false?'primary':'secondary';
      else nextTask.hidden=!ready || data.agentReady===false;
      if (guide && initialState && (connected || waiting)) guide.open=false;
      initialState=false;
      let message='Chrome is not connected.';
      let detail=applicationUrl?'Connect the extension, then choose the employer form for this application.':guide?'Orbit can read people-search results and profiles in the LinkedIn tab you choose.'
        :'Load Orbit Browser Connection, the extension supplied by your workspace administrator, in desktop Chrome. Then connect it to this Orbit account.';
      if(applicationUrl && connected) {
        message='Chrome connected. Open this employer form and choose Use this application tab in Orbit.';
        detail='Keep the employer tab open. Return to this task to check the form.';
      } else if(ready) {
        message='Ready · LinkedIn tab authorized';
        detail=data.agentReady===false?'Your tab is authorized. Networking searches are currently paused in this workspace.'
          :chromeSetup?'Keep the LinkedIn tab open. Return to your task to see its progress.':'Keep that Chrome tab open while Orbit researches people. You can now start or resume a networking task.';
      } else if(connected && data.authorizedTabs?.linkedin>0) {
        message='Checking the authorized LinkedIn tab…';
        detail='Keep the selected tab open. If LinkedIn asks for verification, finish it in that tab and authorize the tab again.';
      } else if(connected) {
        message='Chrome connected. Open a LinkedIn tab, open Orbit Browser Connection, and choose Use this LinkedIn tab.';
        detail=chromeSetup?'After choosing your tab, use Return to Orbit in the extension or switch back to this page.':'Use a tab where you are signed in to LinkedIn. Find Orbit Browser Connection in the Chrome Extensions menu.';
      } else if(waiting) {
        message='Reconnecting to Orbit Browser Connection…';
        detail='Open the Chrome profile where you installed Orbit and keep it online. This page checks the connection automatically.';
      }
      if(state.textContent!==message)state.textContent=message;
      if(hint.textContent!==detail)hint.textContent=detail;
      state.dataset.phase=ready?'ready':connected || waiting?'waiting':'idle';
      chromeIcon.textContent=ready?'✓':'in';
      chromeIcon.classList.toggle('connected',ready);
    }).finally(()=>{
      pending=null;
      if(!ctx.signal.aborted && !document.hidden)timer=setTimeout(poll,interval);
    });
    return pending;
  };
  document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden)void poll();},{signal:ctx.signal});
  ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  browser.append(state,hint);
  if(guide)browser.append(guide);
  const refreshButton=action('Refresh connection',refresh,true);
  refreshButton.hidden=!extId;
  browser.append(el('div',{class:'actions'},connect,linkedIn,nextTask,refreshButton,disconnect));
  if(extId)void poll();
  else {state.textContent='Chrome pairing is unavailable.';hint.textContent='An extension has not been configured for this workspace.';connect.disabled=true;}

  if(chromeSetup)return el('div',{class:'connection-page'},
    h('Chrome setup for your task',task.goal),el('div',{class:'card settings-card service-sheet'},browser));

  const gmailState=el('p',{class:'connection-state',role:'status'},'Checking mailbox…');
  const gmailHint=muted('Connect the mailbox where you want Orbit to create drafts you approve.');
  const mailbox=input(ctx.account.email,{type:'email',required:true,placeholder:'you@example.com'});
  const readPermission=input('',{type:'checkbox'}), composePermission=input('',{type:'checkbox',checked:true});
  const gmailActions=el('div',{class:'actions'});
  let edited=false;
  for(const control of [mailbox,readPermission,composePermission])control.addEventListener('input',()=>{edited=true});
  const gmailIcon=el('span',{class:'settings-connection-icon','aria-hidden':'true'},'M');
  const permissionsSummary=el('summary',{hidden:true},'Mailbox and permissions');
  const permissions=el('details',{class:'gmail-permissions',open:true},permissionsSummary,field('Mailbox to connect',mailbox),
    el('label',{class:'check'},composePermission,'Create drafts I approve'),el('label',{class:'check'},readPermission,'Read conversation history for replies'));
  const gmail=el('section',{class:'service-section'},el('div',{class:'service-heading'},gmailIcon,el('h2',{},'Gmail')),gmailState,gmailHint,permissions,gmailActions);
  const connectGmail=action('Connect Gmail',async()=>{
    if(!mailbox.reportValidity())return;
    if(!readPermission.checked && !composePermission.checked)throw Error('Choose a Gmail permission first.');
    await api('/api/tracker/workspace-session',{method:'POST',body:{}});
    const data=await api('/api/tracker/gmail/start',{method:'POST',body:{expectedEmail:mailbox.value.trim(),consent:true,allowRead:readPermission.checked,allowCompose:composePermission.checked,allowScheduledSend:false,returnIntent:taskId?{view:'task',taskId}:{view:'settings'}}});
    navigateProvider(data.url,['accounts.google.com']);
  },true);
  permissions.append(connectGmail);
  function showGmail(data) {
    if(ctx.signal.aborted)return;
    const connected=data.status==='connected', needsAttention=['reconnect_required','paused'].includes(data.status);
    const email=data.email || '';
    if(!edited && email) {
      mailbox.value=email;
      if(connected){composePermission.checked=Boolean(data.compose_authorized);readPermission.checked=Boolean(data.read_authorized);}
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
    window.orbitAppearance?appearanceSettings(window.orbitAppearance):null,migration);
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
