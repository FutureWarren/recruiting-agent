import { api } from './api.js';
import { browserConnection, extensionMessage } from './browser-connection.js';
import { completionCard, readCompletion } from './profile-completion.js';
import { accountName, initials, settingsPage } from './profile-pages.js';
import { bringAnswers } from './profile-answers.js';
import { glyph } from './navigation.js';
import { planName } from './plans.js';
import { h, el, input, link, action, muted, announce, navigateProvider } from './ui.js';

const back=()=>link('‹ Settings','#settings','settings-back');
function settingsRow(title,detail,href,value){
  return el('a',{class:'list-row settings-destination',href},
    el('span',{},el('strong',{},title),el('small',{},detail)),
    value?el('span',{class:'settings-value'},value):null,el('span',{'aria-hidden':'true',class:'settings-chevron'},'›'));
}
const settingsGroup=(title,...rows)=>el('section',{class:'list-group'},el('h2',{class:'list-title'},title),
  el('nav',{class:'list-rows','aria-label':title},...rows));

/** Desktop's overview: who you are, how complete your profile is, and one row per page. */
async function overview(ctx){
  await bringAnswers(ctx);
  const name=accountName(ctx),credits=ctx.account.credits?.remaining;
  const guide=el('div',{class:'profile-guide-place'});
  // Only a reminder: without an answer from the server the page is complete as it is.
  readCompletion(ctx).then(state=>{if(!ctx.signal.aborted && state.percent<100)guide.append(completionCard(state));}).catch(()=>{});
  return el('div',{class:'connection-page settings-page settings-overview'},h('Settings','A few details that make Orbit yours.'),
    el('a',{class:'settings-identity',href:'#profile','aria-label':'Edit your personal details'},
      el('span',{class:'profile-avatar','aria-hidden':'true'},initials(name || ctx.account.email)),
      el('span',{},el('strong',{},name || 'Add your name'),el('small',{},ctx.account.email || '')),
      el('span',{class:'settings-edit','aria-hidden':'true'},'Edit')),
    guide,
    settingsGroup('About you',
      settingsRow('Personal details','Name, contact, education and links','#profile'),
      settingsRow('Interests & goals','Industries and roles you want','#profile/goals'),
      settingsRow('Résumé & sharing','Your file and whether it is attached','#profile/resume')),
    settingsGroup('Your emails',
      settingsRow('Writing style','How your emails should sound','#profile/writing'),
      ctx.config.desktopOutreachEnabled===true?settingsRow('Email example','An email Orbit can start from','#profile/template'):null),
    settingsGroup('Connections & privacy',
      settingsRow('Connected services','Chrome and Gmail','#settings/connections'),
      ctx.config.extensionId?settingsRow('Auto Apply','What Orbit fills in for you','#settings/apply'):null,
      ctx.config.releaseId?settingsRow('Your data','How Orbit uses what you connect','/privacy/#connected-workspace'):null),
    settingsGroup('Account',
      settingsRow('Plan & credits','Balance, plan and billing','#billing',Number.isFinite(credits)?credits.toLocaleString()+' credits':planName(ctx.account.plan)),
      window.orbitAppearance?settingsRow('Appearance','Light, dark or your system setting','#settings/appearance'):null,
      settingsRow('Account & app','Sign out and bring over Desktop data','#settings/account')));
}

function gmailService(ctx,taskId){
  const canSend=Boolean(ctx.config.gmailSendEnabled || ctx.config.followupSchedulingEnabled);
  const icon=el('span',{class:'settings-connection-icon','aria-hidden':'true'},glyph('outreach'));
  const state=el('p',{class:'connection-state',role:'status'},'Checking mailbox…'),hint=muted('');
  const mailbox=input(ctx.account.email,{type:'email',required:true,placeholder:'you@example.com','aria-label':'Mailbox to connect'});
  const address=el('div',{class:'service-mailbox',hidden:true},mailbox);
  const actions=el('div',{class:'actions'}),feedback=el('p',{role:'status',class:'connection-feedback'});
  let edited=false;
  mailbox.addEventListener('input',()=>{edited=true;});
  // Everything Orbit does with a mailbox at once. Draft or Send is chosen per task.
  async function connect(){
    if(!mailbox.reportValidity())return;
    const expectedEmail=mailbox.value.trim();
    feedback.textContent='Opening Google for '+expectedEmail+'…';
    address.inert=actions.inert=true;
    const start=allowCompose=>api('/api/tracker/gmail/start',{method:'POST',signal:ctx.signal,body:{expectedEmail,consent:true,
      allowRead:true,allowCompose,allowScheduledSend:canSend,returnIntent:taskId?{view:'task',taskId}:{view:'settings'}}});
    try{
      await api('/api/tracker/workspace-session',{method:'POST',body:{},signal:ctx.signal});
      // Writing drafts through Gmail belongs to paid plans. Without one, Orbit
      // for Chrome writes them on Gmail's own page, so the rest still connects.
      const data=await start(true).catch(error=>{if(error.status!==402)throw error;return start(false);});
      if(!ctx.signal.aborted)navigateProvider(data.url,['accounts.google.com']);
    }catch(error){if(!ctx.signal.aborted)feedback.textContent=error.message+' Check your mailbox and try again.';}
    finally{address.inert=actions.inert=false;}
  }
  function show(data){
    if(ctx.signal.aborted)return;
    const connected=data.status==='connected',broken=['reconnect_required','paused'].includes(data.status),email=data.email || '';
    const partial=connected && (!data.read_authorized || (canSend && data.send_authorized===false));
    if(!edited && email)mailbox.value=email;
    state.textContent=connected?'Connected'+(email?' · '+email:''):broken?'Reconnect Gmail'+(email?' · '+email:''):'Not connected';
    state.dataset.phase=connected && !partial?'ready':connected || broken?'waiting':'idle';
    icon.replaceChildren(glyph(connected?'check':'outreach'));icon.classList.toggle('connected',connected);
    hint.textContent=connected && !partial?'Orbit sees replies and sends what you approve.':
      partial?'Reconnect once so Orbit can see replies and send what you approve.':
      'Lets Orbit see replies and send what you approve. You choose Draft or Send for every task.';
    address.hidden=connected && !partial;
    actions.replaceChildren(...[
      !connected || partial?action(broken || partial?'Reconnect Gmail':'Connect Gmail',connect):null,
      connected && data.read_authorized?action('Check for replies',async()=>{
        await api('/api/tracker/gmail/sync',{method:'POST',body:{}});
        feedback.replaceChildren('Reply check queued. ',link('Review contacts','#network'));
      },true):null,
      connected || broken?action('Disconnect Gmail',async()=>{
        await api('/api/tracker/gmail',{method:'DELETE',body:{purgeEvents:false}});
        edited=false;feedback.replaceChildren();show({status:'not_connected'});announce('Mailbox disconnected.');
      },true):null].filter(Boolean));
  }
  async function check(){
    state.textContent='Checking mailbox…';hint.hidden=true;
    try{show(await api('/api/tracker/gmail/status',{signal:ctx.signal}));}
    catch(error){
      if(ctx.signal.aborted)return;
      state.textContent='Mailbox status unavailable. '+error.message;
      actions.replaceChildren(action('Retry connection check',check,true));
    }finally{hint.hidden=false;}
  }
  void check();
  return el('section',{class:'service-section',id:'mailbox'},el('div',{class:'service-heading'},icon,el('h2',{},'Gmail')),state,hint,address,actions,feedback);
}

function connections(ctx,taskId){
  return settingsPage('Connected services','Passwords stay with Google and LinkedIn. You can disconnect at any time.',
    taskId?link('‹ Back to task','#task/'+taskId,'settings-back'):back(),
    el('div',{class:'card settings-card service-sheet'},browserConnection(ctx,{compact:true,row:true}),gmailService(ctx,taskId)));
}

// Kept by Orbit for Chrome on this computer, on unless turned off here.
const APPLY_SWITCHES=[
  ['agreeToTerms','Tick privacy notices and terms','On employers’ application forms.'],
  ['bestGuess','Fill a best guess','Preferences and short drafts, outlined for you to check.'],
  ['declineVoluntary','Decline voluntary questions','Sexual orientation, religion and age get “Prefer not to say”.']];
async function applying(ctx){
  const send=(type,extra={})=>extensionMessage(ctx.config.extensionId,type,{expectedAccountId:ctx.owner,...extra});
  let status=null;
  try{
    const ping=await extensionMessage(ctx.config.extensionId,'orbit-installed-ping');
    if(ping?.capabilities?.applicationSetup>=2)status=await send('orbit-application-setup-status');
  }catch{ctx.signal?.throwIfAborted();}
  const feedback=el('p',{role:'status',class:'connection-feedback'});
  const rows=status?APPLY_SWITCHES.map(([name,title,detail])=>{
    const box=el('input',{type:'checkbox',role:'switch','aria-label':title});
    box.checked=!status.off?.includes(name);
    box.addEventListener('change',async()=>{
      box.disabled=true;feedback.textContent='';
      try{await send('orbit-application-setup',{answers:{[name]:box.checked}});announce('Saved.');}
      catch(error){box.checked=!box.checked;feedback.textContent=error.message;}
      finally{box.disabled=false;}
    });
    return el('label',{class:'apply-switch'},el('span',{},el('strong',{},title),el('small',{},detail)),box);
  }):[muted('Connect the newest Orbit for Chrome to change these.'),link('Connected services','#settings/connections','secondary')];
  return settingsPage('Auto Apply','You always check and submit yourself.',back(),
    el('section',{class:'card settings-card'},...rows,feedback));
}

function appearance(){
  const theme=window.orbitAppearance,choices=el('fieldset',{class:'appearance-choices'},el('legend',{},'Color scheme'));
  for(const value of ['system','light','dark']){
    const radio=el('input',{type:'radio',name:'orbit-appearance',value,checked:theme.get()===value});
    radio.addEventListener('change',()=>{if(radio.checked)theme.set(value);});
    choices.append(el('label',{},radio,el('span',{},value[0].toUpperCase()+value.slice(1))));
  }
  return settingsPage('Appearance','Make yourself at home.',back(),
    el('section',{class:'card settings-card'},el('h2',{},'Theme'),muted('Follow your system, or choose one for Orbit.'),choices));
}

async function accountPage(ctx){
  const migration=el('section',{class:'card settings-card'});
  const { mountMigration }=await import('./desktop-migration.js');
  mountMigration(migration,api);
  return settingsPage('Account & app','Your sign-in and your data.',back(),
    el('section',{class:'card settings-card settings-account'},el('div',{},el('h2',{},'Signed in'),muted(ctx.account.email || 'Orbit account')),action('Sign out',ctx.signOut,true)),
    migration);
}

/** `page` is a page of Settings. A task or product with `section` chrome opens its own Chrome setup. */
export async function settings(ctx,{page=null,taskId=null,section=null,product=null,fromSetup=false}={}){
  if(section==='chrome' && (taskId || product))return chromeSetup(ctx,{taskId,product,fromSetup});
  if(taskId || ['connections','gmail'].includes(page))return connections(ctx,taskId);
  if(page==='chrome')return settingsPage('Orbit for Chrome','Orbit works in its own window in your Chrome.',link('‹ Connected services','#settings/connections','settings-back'),
    el('div',{class:'card settings-card service-sheet'},browserConnection(ctx)));
  if(page==='apply' && ctx.config.extensionId)return applying(ctx);
  if(page==='appearance' && window.orbitAppearance)return appearance();
  if(page==='account')return accountPage(ctx);
  return overview(ctx);
}

async function chromeSetup(ctx,{taskId,product,fromSetup}){
  let task;
  if(taskId){
    try{({task}=await api('/api/workspace/tasks/'+encodeURIComponent(taskId),{signal:ctx.signal}));}
    catch(error){
      if(error.status!==403 && error.status!==404)throw error;
      return el('div',{class:'connection-page'},h('Task unavailable'),link('Open task history','#history','secondary'));
    }
  }
  const application=task?.kind==='web_application';
  if(task)ctx.rememberTask?.(task);
  const title=task?'Chrome setup for your task':product==='auto-apply'?'Connect Chrome for Apply':'Connect Chrome for Outreach';
  return el('div',{class:'connection-page','data-product':task?(application?'auto-apply':'outreach'):product},h(title,task?.goal),
    el('div',{class:'card settings-card service-sheet'},browserConnection(ctx,{
      taskId,product:application?'auto-apply':product,goalTask:task?.kind==='web_goal' || Boolean(task?.goalContract?.firstResearch),
      desktopResearch:task?.desktopResearch===true,
      applicationUrl:application?task.job?.url:null,taskStatus:task?.status,fromSetup})));
}
