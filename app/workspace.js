import { extensionStatus } from './browser-connection.js';
import { navigation, initialsFor, accountLabel } from './navigation.js';
import { contactView } from './contact-page.js';
import { api, setSession, session } from './api.js';
import { browserSessionVersion, endBrowserSession, observeBrowserSession, renewBrowserSession, restoreBrowserSession } from './browser-session.js';
import { finishLinkedIn, googleButton, startLinkedIn } from './auth.js';
import { h, el, card, field, link, action, announce, muted } from './ui.js';
import { outreachPage, historyView, taskView } from './tasks.js';
import { watchActiveTasks } from './task-controls.js';
import { chromeApplicationsPage, jobSearchPage } from './applications-page.js';
import { browserHandoff, clearBrowserHandoff, forgetTask, rememberTask, resumableTask, validTaskId } from './task-return.js';
import { clearFirstRun, deferFirstRun, isFirstRunDeferred, readFirstRun, resumeFirstRun } from './first-run.js';
import { firstOpportunity } from './first-opportunity.js';
import { chromeSetupModal, applyTutorialModal, dialogShell } from './setup-modal.js';
import { observeVisit } from './student-pilot.js';
import { unifiedOnboarding, shouldOfferUnified } from './unified-onboarding.js';
import { offerElsewhere, offerWelcome, welcomeDialog, welcomePrice } from './offers.js';
import { claimInvitation, invitationNotice, invitePage, keepInvitation } from './invite.js';
import { billing } from './account.js';
import { profileView } from './profile-pages.js';
import { settings } from './settings.js';
import { plansPage } from './plans.js';
import { toolsView, prompter } from './tools.js';
import { interviewCopilot } from './interview-copilot.js';
import { lesson, practiceInterviewPage, PRACTICE } from './practice-interview.js';
import { featureGuide, featureGuidePage, opensByItself } from './feature-guide.js';
import { tracker } from './tracker.js';
import { consumeApplicationHandoff } from './application-handoff.js';
import { home as homePage, homeOffered } from './home.js';

import { brand, welcome, sampleTask } from './welcome.js';

const root=document.getElementById('workspace');
if(self!==top && new URLSearchParams(location.search).get('panel')==='1')root.classList.add('extension-workspace');
const productKeys=['outreach','auto-apply'];
const pages={history:['Task history',historyView],network:['Tracker',ctx=>tracker(ctx,'network')],applications:['Tracker',(ctx,id)=>tracker(ctx,'applications',id)],profile:['Profile',profileView],
  tools:['Recruiting tools',toolsView],billing:['Billing and credits',billing],plans:['Plans',plansPage],settings:['Settings',settings]};
let state, controller, prepController, publicAuth, bootVersion=0, signingOut=false, sessionExpired=false;
let interviewDrawer=null;

function monitorOutreach(signal) {
  let running=false,timer;
  const check=async()=>{
    clearTimeout(timer);
    if(signal.aborted || running)return;
    running=true;
    try {
      const {id}=await api('/api/workspace/outreach-preparation/pending',{signal});
      if(id && !signal.aborted)await api('/api/workspace/tasks/'+encodeURIComponent(id)+'/prepare-outreach',{method:'POST',body:{},signal});
    } catch { /* Durable requests will be rechecked after reconnect or a new sign-in. */ }
    finally {
      running=false;
      if(!signal.aborted)timer=setTimeout(check,10000);
    }
  };
  window.addEventListener('orbit:outreach-pending',check,{signal});
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  void check();
}

function signedOut() {
  closeInterviewDrawer();
  ++bootVersion;
  controller?.abort(); prepController?.abort();
  state=null;
  root.replaceChildren();
  void boot();
}

async function signOut() {
  if(signingOut || !state)return;
  const startingState=state, version=browserSessionVersion();
  signingOut=true;
  try {
    // Revoke the tracker cookie as well. Its logout route uses cookie CSRF
    // protection when the request does not carry a bearer token.
    const me=await api('/api/tracker/me',{authenticated:false}).catch(error=>{
      if([401,403,404,503].includes(error.status))return null;
      throw error;
    });
    if(state!==startingState || browserSessionVersion()!==version)return;
    if(me?.csrf) {
      const response=await fetch('/api/tracker/logout',{signal:AbortSignal.timeout(20000),method:'POST',credentials:'same-origin',headers:{'X-Tracker-CSRF':me.csrf},redirect:'error'});
      if(!response.ok)throw Error('Tracker sign-out failed. Try again to sign out of both sessions.');
    }
    if(state!==startingState || browserSessionVersion()!==version)return;
    if(startingState.config.browserSessionEnabled)await endBrowserSession(startingState.owner,version);
    if(state!==startingState)return;
    window.google?.accounts?.id?.disableAutoSelect();
    sessionStorage.removeItem('orbit.web.pending-task.'+state.owner);
    sessionStorage.removeItem('orbit.web.pending-task.'+state.owner+'.apply');
    sessionStorage.removeItem('orbit.web.pending-task.'+state.owner+'.cold-email');
    sessionStorage.removeItem('orbit.web.pending-task.'+state.owner+'.cold-email.goal');
    for(const store of [localStorage,sessionStorage])store.removeItem('orbit.web.action-editor.'+state.owner);
    sessionStorage.removeItem('orbit.web.cold-email-editor.'+state.owner);
    localStorage.removeItem('orbit.web.cold-email-editor.'+state.owner);
    sessionStorage.removeItem('orbit.web.reuse.'+state.owner);
    sessionStorage.removeItem('orbit.web.reuse-review.'+state.owner);
    sessionStorage.removeItem('orbit.web.reuse-application.'+state.owner);
    sessionStorage.removeItem('orbit.web.application-handoff.'+state.owner);
    sessionStorage.removeItem('orbit.web.job-request.'+state.owner);
    localStorage.removeItem('orbit.web.job-request.'+state.owner);
    localStorage.removeItem('orbit.web.job-search.'+state.owner);
    sessionStorage.removeItem('orbit.web.job-search.'+state.owner);
    sessionStorage.removeItem('orbit.web.auto-apply-editor.'+state.owner);
    localStorage.removeItem('orbit.web.auto-apply-editor.'+state.owner);
    sessionStorage.removeItem('orbit.web.auto-apply-request.'+state.owner);
    localStorage.removeItem('orbit.web.auto-apply-request.'+state.owner);
    sessionStorage.removeItem('orbit.web.gmail-review.'+state.owner);
    for(const key of Object.keys(sessionStorage)){
      if(key.startsWith('orbit.web.blocked-review.'+state.owner+'.'))sessionStorage.removeItem(key);
    }
    for(const product of ['auto-apply','outreach','opportunity','unified-onboarding'])clearFirstRun(state,product);
    localStorage.removeItem('orbit.web.apply-target.'+state.owner);
    clearBrowserHandoff(state.owner);
    forgetTask(state.owner);
    window.OrbitNetworkingBridge?.clear();
    setSession(''); history.replaceState(null,'','/app/');
    signedOut();
  } finally { signingOut=false; }
}
function sessionOwner() {
  // Used only for browser-local UI state after the server verified /api/me.
  const base=session().split('.')[1]?.replaceAll('-','+').replaceAll('_','/');
  const owner=JSON.parse(atob(base)).sub;
  if(typeof owner!=='string' || !owner)throw Error('The account session is invalid.');
  return owner;
}
function closeInterviewDrawer(restoreFocus=false) {
  const current=interviewDrawer;
  if(!current)return;
  interviewDrawer=null;
  current.controller.abort();
  current.panel.remove();
  current.trigger.setAttribute('aria-expanded','false');
  if(restoreFocus&&current.trigger.isConnected)current.trigger.focus();
}
// From Home, the Tracker or any link: the small window itself, never a page in between.
async function openHireVue(applicationId=null) {
  const trigger=root.querySelector('[aria-controls="orbit-script-drawer"]');
  if(!trigger)return;
  closeInterviewDrawer();
  await toggleInterviewDrawer(trigger,applicationId);
}
document.addEventListener('click',event=>{
  const to=event.target.closest?.('a[href^="#prompter"]');
  if(!to || to.hasAttribute('aria-controls') || event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !root.querySelector('[aria-controls="orbit-script-drawer"]'))return;
  event.preventDefault();
  void openHireVue(to.hash.split('/')[1]);
},true);
async function toggleInterviewDrawer(trigger,applicationId=null) {
  if(interviewDrawer){closeInterviewDrawer(true);return;}
  if(!state)return;
  const one=validTaskId(applicationId) && homeOffered(state)?applicationId:null;
  const learning=!one && lesson.possible() && (location.hash===PRACTICE || !lesson.seen(state.owner));
  const controller=new AbortController();
  const panel=el('aside',{class:'orbit-script-drawer','aria-label':'HireVue',id:'orbit-script-drawer'});
  const close=el('button',{type:'button',class:'orbit-script-close','aria-label':'Close HireVue'},'×');
  close.addEventListener('click',()=>closeInterviewDrawer(true),{signal:controller.signal});
  const body=el('div',{class:'orbit-script-drawer-content'},muted('Opening HireVue…'));
  panel.append(close,body);
  root.append(panel);
  const current={controller,panel,trigger};
  interviewDrawer=current;
  trigger.setAttribute('aria-expanded','true');
  close.focus();
  window.addEventListener('keydown',e=>{if(e.key==='Escape'&&interviewDrawer===current){e.preventDefault();closeInterviewDrawer(true);}},{signal:controller.signal});
  try {
    const application=one?(await api('/api/workspace/next/applications/'+one,{signal:controller.signal})).application:null;
    if(interviewDrawer!==current)return;
    const view=interviewCopilot({...state,signal:controller.signal,onClose:()=>{if(interviewDrawer===current)closeInterviewDrawer();}},{application});
    panel.hidden=true;
    body.replaceChildren(view);
    const floated=await view.openFloating();
    if(interviewDrawer===current&&!controller.signal.aborted&&!floated){panel.hidden=false;close.focus();}
    if(interviewDrawer===current&&!controller.signal.aborted&&learning)lesson.begin();
  } catch {
    if(interviewDrawer===current){panel.hidden=false;body.replaceChildren(muted('Could not open HireVue. Close and try again.'));}
  }
}
function shell() {
  root.replaceChildren(navigation(state,toggleInterviewDrawer));
  connectionNotice();chromeSeen=0;void chromeStatus();
  root.querySelector('.rail-credits')?.addEventListener('click',event=>{
    if(!welcomePrice(state || {}) || event.ctrlKey || event.metaKey || event.shiftKey || event.button)return;
    if(welcomeDialog({...state,signal:prepController.signal}))event.preventDefault();
  });
}
// The lower first month, once the free credits are used up: it opens once by
// itself and then waits next to the balance.
function creditOffer(){
  const note=root.querySelector('.rail-offer'),price=state && welcomePrice(state);
  if(!note)return;
  note.hidden=!price;note.textContent=price?'2,000 more for $'+price:'';
  if(price && self===top && !document.hidden && !interviewDrawer && !['#plans','#billing','#prompter'].includes(location.hash))offerWelcome({...state,signal:prepController.signal});
  if(self===top && !document.hidden && !interviewDrawer && !['#plans','#billing','#prompter'].includes(location.hash))offerElsewhere({...state,signal:prepController.signal});
}
// Whether the extension works is visible from every page. Looking again costs one small request.
let chromeSeen=0;
async function chromeStatus(){
  const current=state;
  if(!current || !session() || document.hidden || !navigator.onLine || Date.now()-chromeSeen<4000)return;
  chromeSeen=Date.now();
  const seen=await extensionStatus({...current,signal:AbortSignal.timeout(15000)}),mark=root.querySelector('.rail-status');
  if(state!==current || !mark)return;
  mark.hidden=!seen;mark.dataset.tone=seen?.tone || '';mark.textContent=seen?.label || '';
  if(seen?.tone==='wait')setTimeout(chromeStatus,6000);
}
function connectionNotice(){
  const alert=root.querySelector('.service-alert');
  if(!alert)return;
  alert.hidden=navigator.onLine;
  alert.textContent=alert.hidden?'':'You’re offline. Task status and credits may be out of date. Reconnect before making changes.';
}
window.addEventListener('offline',connectionNotice);
window.addEventListener('online',()=>{connectionNotice();void refreshAccount();});
window.addEventListener('keydown',event=>{
  if(!(event.ctrlKey || event.metaKey) || event.key.toLowerCase()!=='k' || event.altKey || event.isComposing)return;
  const search=root.querySelector('.quick-switch');
  if(!search || document.querySelector('dialog[open]'))return;
  event.preventDefault();search.openSearch();
});

let balanceRequest,balanceRetry;
const retryDelays=[1500,5000,15000];
function retryBalance(current){
  const attempt=current.balanceRetries || 0;
  if(attempt>=retryDelays.length || document.hidden || !navigator.onLine)return;
  current.balanceRetries=attempt+1;
  balanceRetry=setTimeout(()=>{
    if(state===current && current.balanceStale && !document.hidden)void refreshAccount();
  },retryDelays[attempt]);
}
async function refreshAccount(event){
  const current=state;
  if(!current || !session() || !navigator.onLine)return;
  if(balanceRequest?.owner===current){
    // A receipt arriving in flight may be newer than the requested balance.
    if(event)balanceRequest.refreshAgain=true;
    return balanceRequest.promise;
  }
  clearTimeout(balanceRetry);
  const entry={owner:current};
  balanceRequest=entry;
  entry.promise=api('/api/me').then(({account})=>{
    if(state!==current)return;
    if(!Number.isFinite(account?.credits?.remaining))throw Error('Balance unavailable');
    Object.assign(current.account,account);
    current.balanceStale=false;current.balanceRetries=0;
    const count=root.querySelector('[data-credits]');
    if(count)count.textContent=account.credits.remaining.toLocaleString()+' credits';
    creditOffer();
    window.dispatchEvent(new Event('orbit:balance-updated'));
  }).catch(error=>{
    if(state!==current || !session())return;
    current.balanceStale=true;
    if(!error.status || error.status>=500)retryBalance(current);
    const count=root.querySelector('[data-credits]');
    if(count)count.textContent='Check credits';
    window.dispatchEvent(new Event('orbit:balance-updated'));
  }).finally(()=>{
    if(balanceRequest!==entry)return;
    balanceRequest=null;
    if(entry.refreshAgain && state===current)return refreshAccount();
  });
  return entry.promise;
}
window.addEventListener('orbit:balance-changed',refreshAccount);
window.addEventListener('orbit:verify-session',refreshAccount);
function restoreBalance(){
  if(!document.hidden && state && (state.balanceStale || ['#billing','#plans','#history'].includes(location.hash)
      || /^#settings(?:\/[^/]+)?\/chrome$/.test(location.hash)))void refreshAccount();
}
document.addEventListener('visibilitychange',restoreBalance);
window.addEventListener('focus',restoreBalance);
document.addEventListener('visibilitychange',()=>void chromeStatus());
window.addEventListener('focus',()=>void chromeStatus());
window.addEventListener('hashchange',()=>void chromeStatus());
function renderSample() {
  root.replaceChildren(sampleTask(Boolean(state)));
  document.title='Sample task · Orbit';
  document.getElementById('content').focus({preventScroll:true});
  window.scrollTo(0,0);
}
function renderGuest() {
  if(!publicAuth)return;
  keepInvitation();
  if(new URLSearchParams(location.search).has('panel') && self!==top){
    root.replaceChildren(el('main',{id:'content',class:'workspace-sign-in'},card(h('Sign in to Orbit'),
      muted('Sign in once in this Chrome profile, then return to your panel.'),
      el('a',{href:'/app/#outreach',target:'_blank',rel:'noopener',class:'primary'},'Sign in to Orbit'),
      action('Check sign-in',()=>boot(),true))));
    return;
  }
  const auth=publicAuth, buttons=el('div',{class:'login-actions'}), google=el('div',{class:'google-action'});
  if(auth.linkedinEnabled)buttons.append(action('Continue with LinkedIn',()=>startLinkedIn(auth)));
  if(auth.googleClientId)buttons.append(google);
  if(!buttons.childElementCount)buttons.append(muted('Sign-in is unavailable right now. Try again in a few minutes.'));
  const [entry,product]=location.hash.slice(1).split('/');
  root.replaceChildren(welcome(buttons,['start','setup','details'].includes(entry)?product:entry));
  document.title='Log in · Orbit';
  void invitationNotice(auth.creditSystem?.unified?.freeOnce).then(note=>{if(note && buttons.isConnected)root.querySelector('.entry-copy header')?.after(note);});
  async function mountGoogle() {
    google.replaceChildren(el('span',{role:'status',class:'provider-loading'},'Loading Google sign-in…'));
    try{
      await googleButton(google,auth.googleClientId,()=>boot(true),e=>announce(e.message,true));
      google.querySelector('.provider-loading')?.remove();
    }catch(e){
      if(!google.isConnected)return;
      announce(e.message,true);
      google.replaceChildren(action('Retry Google sign-in',()=>{announce('');return mountGoogle();},true));
    }
  }
  if(auth.googleClientId)void mountGoogle();
}
function hasGuideDraft(product) {
  return Number.isInteger(readFirstRun(state,product).step);
}
function shouldOpenGuide(product) {
  const intake=readFirstRun(state,'opportunity');
  if(intake.completed || intake.dismissed || isFirstRunDeferred(state,product))return false;
  const eligible=state.firstRunEligibleByProduct?.[product] ?? (state.firstRunEligible && state.account.onboardingCompleted!==true);
  return hasGuideDraft(product) || eligible;
}
function homeDestination() {
  // Resume a legacy setup only if the user explicitly started it.
  const drafts=productKeys.filter(product=>!isFirstRunDeferred(state,product) && hasGuideDraft(product));
  if(drafts.length===1)return drafts[0]==='auto-apply'?'auto-apply':(state.config.releaseId || state.config.storeExtensionId)?'outreach':'setup/outreach';
  const preference=readFirstRun(state,'unified-onboarding');
  if(!preference.dismissed && preference.choice==='auto-apply' && !isFirstRunDeferred(state,'apply-tutorial') && !readFirstRun(state,'apply-tutorial').completed)return 'auto-apply';
  const draft=readFirstRun(state,'opportunity');
  if(!draft.completed && !draft.dismissed && productKeys.includes(draft.mode))return 'start/'+draft.mode;
  return 'outreach';
}
async function route() {
  if(!lesson.keeps(location.hash))closeInterviewDrawer();
  controller?.abort();
  if(location.hash.split('/')[0]==='#preview'){renderSample();return;}
  if(!state){if(publicAuth && !session())renderGuest();else await boot();return;}
  if(!root.querySelector('.shell'))shell();
  controller=new AbortController();
  const signal=controller.signal;
  const [key='home',id,section,origin]=location.hash.slice(1).split('/');
  const name=key || 'home';
  // Old bookmarks still work, but no separate setup or search page is rendered.
  if(name==='setup-profile'){
    history.replaceState(null,'',location.pathname+location.search+'#profile/application');
    return route();
  }
  if(name==='jobs' || (['start','choose','setup','details'].includes(name) && id==='auto-apply')){
    history.replaceState(null,'',location.pathname+location.search+'#auto-apply');
    return route();
  }
  // Google sends people back to Settings. Show them the connection they just made.
  if(name==='settings' && !id && new URLSearchParams(location.search).has('gmail')){
    history.replaceState(null,'',location.pathname+location.search+'#settings/connections');
    return route();
  }
  // Saving a profile page returns to the page that sent the person there.
  if(name!=='profile')state.beforeProfile=name==='task' && validTaskId(id)?'task/'+id:
    ['home','network','applications','outreach','auto-apply','history'].includes(name)?name:'settings';
  const linkedTask=validTaskId(id) && ['task','settings','profile'].includes(name)?id:null;
  if(state.viewedTaskId && state.viewedTaskId!==linkedTask)forgetTask(state.owner,state.viewedTaskId);
  state.viewedTaskId=linkedTask;
  // The Tracker was a part of Home for a while. Those addresses lead to the same sheets.
  if(name==='home' && ['network','applications'].includes(id)){
    history.replaceState(history.state,'',location.pathname+location.search+'#'+id);
    return route();
  }
  const going=name==='home' ? (window.OrbitNetworkingBridge?.read()?.goal ? 'outreach' : homeDestination()) : null;
  const atHome=name==='home' && homeOffered(state) && going==='outreach' && !window.OrbitNetworkingBridge?.read()?.goal;
  const home=atHome?null:going;
  if(home?.startsWith('setup/') || home?.startsWith('start')){
    history.replaceState(null,'',location.pathname+location.search+'#'+home);
    return route();
  }
  const product=['auto-apply','jobs'].includes(name)?'auto-apply':['outreach','cold-email'].includes(name)?'outreach':productKeys.includes(home)?home:null;
  const explicitSetup=productKeys.includes(id) && (name==='setup' || name==='details');
  const setupProduct=explicitSetup && (name==='details' || hasGuideDraft(id)) ? id : null;
  const intro=name==='start' || name==='choose' || (explicitSetup && !setupProduct);
  const introProduct=intro ? (id==='outreach'?'outreach':'auto-apply') : null;
  if(product==='outreach' && window.OrbitNetworkingBridge?.read()?.goal)deferFirstRun(state,product);
  if(product && hasGuideDraft(product) && shouldOpenGuide(product) && !['home','outreach','auto-apply','jobs'].includes(name)){
    history.replaceState(null,'',location.pathname+location.search+(hasGuideDraft(product)?'#setup/':'#start/')+product);
    return route();
  }
  const active=['contact','applications','network'].includes(name)?'network':name;
  const main=document.getElementById('content');
  root.querySelector('.workspace-feature-guide')?.remove();
  const menu=root.querySelector('.account-menu');
  if(menu) {
    menu.open=false;
    const identity=state.profile.name || state.account.email || 'Orbit member';
    menu.querySelector('.rail-avatar').textContent=initialsFor(identity);
    menu.querySelector('.rail-name').textContent=identity;
    menu.querySelector('summary').title=identity;
    menu.querySelector('summary').setAttribute('aria-label',accountLabel(identity));
    menu.querySelector('.account-name').textContent=identity;
  }
  const handoffNotice=el('aside',{class:'browser-handoff',hidden:true,'aria-label':'Browser task'});
  root.querySelector('.browser-handoff')?.remove();
  main.before(handoffNotice);
  function showHandoff() {
    const pending=browserHandoff(state.owner);
    handoffNotice.hidden=!pending || pending===linkedTask;
    if(handoffNotice.hidden)return;
    const back=link('Continue the task you connected in Chrome','#task/'+pending);
    back.addEventListener('click',()=>clearBrowserHandoff(state.owner,pending));
    handoffNotice.replaceChildren(back);
  }
  window.addEventListener('focus',showHandoff,{signal});
  window.addEventListener('storage',showHandoff,{signal});
  showHandoff();
  const routeState=document.getElementById('route-state');
  routeState.hidden=true;
  routeState.removeAttribute('href');
  routeState.textContent='';
  let watchingTasks=false;
  const productLinks=root.querySelectorAll('.product-nav a[data-product]');
  const markProduct=(selected,insideTask=false)=>{
    for(const a of productLinks){
      const tool=a.dataset.product;
      const prefix=intro ? '#start/' : setupProduct && (tool===setupProduct || hasGuideDraft(tool)) ? '#setup/' : '#';
      a.setAttribute('href',prefix+tool);
      if(tool===selected)a.setAttribute('aria-current',insideTask?'location':'page');
      else a.removeAttribute('aria-current');
    }
  };
  markProduct(introProduct || setupProduct || product);
  for(const a of root.querySelectorAll('.workspace-nav a:not([data-product]),.account-menu nav a,.rail-bottom a')) {
    if(a.hash==='#'+(active==='plans'?'billing':active))a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
  announce('');
  main.replaceChildren(el('div',{class:'route-loading',role:'status'},el('span',{},'Loading…'),el('i'),el('i'),el('i')));
  try {
    const ctx={...state,signOut,signal,refreshAccount,openHireVue,balanceUnavailable:()=>state?.balanceStale || !navigator.onLine,rememberTask(task){
      if(task?.id===id && !signal.aborted)rememberTask(state.owner,task);
    },profileSaved(result){
      state.firstRunEligible=result.firstRunEligible===true;
      state.firstRunEligibleByProduct=result.firstRunEligibleByProduct;
      if(typeof result.applicationEmail==='string')state.applicationEmail=result.applicationEmail;
    }};
    if(self===top && name!=='panel')observeVisit(ctx);
    let content, modal;
    const standaloneChrome=name==='settings' && section==='chrome' && productKeys.includes(id) && origin!=='setup' && self===top;
    if(name==='panel' && id==='outreach'){
      const pending=await resumableTask(state.owner,true) || await resumableTask(state.owner);
      if(signal.aborted)return;
      const answers=readFirstRun(ctx,'opportunity');
      let destination=['web_people_search','web_goal'].includes(pending?.kind)?'task/'+pending.id:null;
      if(!destination && validTaskId(answers.peopleTaskId)){
        try {const {task}=await api('/api/workspace/tasks/'+answers.peopleTaskId,{signal});
          if(task?.id===answers.peopleTaskId && task.kind==='web_people_search')destination='task/'+task.id;
        }catch(e){if(![403,404].includes(e.status))throw e;}
      }
      if(signal.aborted)return;
      history.replaceState(null,'',location.pathname+location.search+'#'+(destination || 'outreach'));
      return route();
    }
    if(setupProduct)resumeFirstRun(ctx,setupProduct);
    if(intro)content=firstOpportunity(ctx,introProduct);
    else if(setupProduct==='outreach' && self===top && (ctx.config.releaseId || ctx.config.storeExtensionId)){
      content=await outreachPage(ctx);
      modal=dialogShell(ctx,'Welcome to Orbit',()=>{deferFirstRun(ctx,'outreach');location.hash='outreach';});
      modal.dialog.setAttribute('aria-labelledby','first-run-title');
      modal.dialog.classList.add('outreach-onboarding-modal');
      modal.content.append(await (await import('./outreach-first-run.js')).outreachFirstRun(modal.ctx,{guided:true,onSkip:()=>modal.dismiss()}));
    }
    else if(setupProduct==='outreach')content=await (await import('./outreach-first-run.js')).outreachFirstRun(ctx);
    else if(name==='job-search'){
      if(ctx.config.capabilities?.job_search?.status==='Integrated')markProduct('auto-apply');
      content=await jobSearchPage(ctx);
    }
    else if(atHome)content=homePage(ctx);
    else if(product==='auto-apply')content=await chromeApplicationsPage(ctx);
    else if(product==='outreach' || name==='onboarding'){
      // Old bookmarks enter the same composer. Never restore sending from a URL.
      const legacy=name==='outreach' && id==='action';
      if(legacy){
        const url=new URL(location.href);url.hash='outreach';
        history.replaceState({outreachDraftFor:ctx.owner},'',url);
      }
      content=await outreachPage(ctx,{initialAction:legacy || history.state?.outreachDraftFor===ctx.owner});
    }
    else if(name==='task' && validTaskId(id)){
      const verified=state.returnTask?.id===id?state.returnTask:null;
      state.returnTask=null;
      content=await taskView(ctx,id,verified);
    }
    else if(name==='contact' && /^[\da-f-]{36}$/i.test(id||'')) content=await contactView(ctx,id);
    else if(name==='profile' && /^[\da-f-]{36}$/i.test(id||'')) content=await profileView(ctx,id,section);
    else if(name==='profile' && ['resume','application','goals','writing','template','outreach'].includes(id))content=await profileView(ctx,null,id);
    else if(standaloneChrome){
      content=await (id==='auto-apply'?chromeApplicationsPage(ctx):outreachPage(ctx));
      modal=chromeSetupModal(ctx,id);
    }
    else if(name==='demo-application'){
      const fields=[['First name','given-name','text'],['Last name','family-name','text'],['Email','email','email'],['Phone','tel','tel'],['City','address-level2','text'],['University','organization','text']];
      const form=el('form',{class:'practice-form',autocomplete:'off'},...fields.map(([label,auto,type])=>field(label,el('input',{name:auto,autocomplete:auto,type}))));
      form.addEventListener('submit',event=>event.preventDefault());
      content=card(h('Practice application','Sample employer · Summer Analyst'),muted('Click Orbit in the toolbar and choose Apply. Choose “Autofill anyway”, then “Copilot: fill this page”. Nothing is submitted.'),form,link('Return to Apply','#auto-apply','secondary'));
    }
    else if(name==='billing'){await refreshAccount();if(signal.aborted)return;content=await billing(ctx);}
    else if(name==='invite' && ctx.config.invitations)content=await invitePage(ctx);
    else if(name==='plans'){await refreshAccount();if(signal.aborted)return;content=await plansPage(ctx);}
    else if(name==='settings') content=await settings(ctx,{page:id,taskId:validTaskId(id)?id:null,section,product:productKeys.includes(id)?id:null,fromSetup:origin==='setup'});
    // Only an old bookmark leads here. Chrome opens the small window on a click, so that click is all there is.
    else if(name==='prompter' && window.documentPictureInPicture) content=el('section',{class:'hirevue-start'},
      el('orbit-native-orb',{size:96,state:'idle','aria-hidden':'true'}),el('h1',{},'HireVue'),
      muted('It reads the question and gives you an answer from your résumé, in a small window.'),
      el('a',{class:'primary',href:'#prompter'+(validTaskId(id)?'/'+id:'')},'Start HireVue'));
    else if(name==='prompter') content=await interviewCopilot(ctx,{application:validTaskId(id) && homeOffered(state)?(await api('/api/workspace/next/applications/'+id,{signal})).application:null});
    else if(name==='script') content=await prompter(ctx);
    else if('#'+name===PRACTICE) content=practiceInterviewPage(ctx);
    else if(name==='chrome') content=await (await import('./chrome-account.js')).chromeView(ctx);
    else if(Object.hasOwn(pages,name)) content=await pages[name][1](ctx,validTaskId(id)?id:undefined);
    else content=card(h('Page not found'),link('Back to workspace','#home'));
    if(signal.aborted)return;
    const url=new URL(location.href),result=url.searchParams.get('gmail');
    if(['settings','task'].includes(name) && ['connected','cancelled','expired','failed','wrong_mailbox'].includes(result)){
      let message,detail;
      if(result==='connected'){
        const mailbox=await api('/api/tracker/gmail/status',{signal}).catch(()=>null);
        if(signal.aborted)return;
        if(mailbox?.status==='connected'){message='Gmail connected';detail=mailbox.compose_authorized?(name==='task'?'Continue reviewing your outreach below.':'You can now review outreach in your networking tasks.'):'Your mailbox permissions are ready in Settings.';}
        else {message='Check your Gmail connection';detail='Open Gmail settings to confirm the connected mailbox.';}
      }else if(result==='cancelled'){message='Gmail connection cancelled';detail='You can keep working and connect Gmail when you are ready.';}
      else if(result==='expired'){message='Gmail connection expired';detail='Start the connection again in Settings.';}
      else {message='Gmail could not connect';detail=result==='wrong_mailbox'?'Choose the mailbox you entered in Settings.':'Try connecting your mailbox again in Settings.';}
      const banner=el('section',{class:'connection-result',role:'status'},el('h2',{},message),muted(detail));
      if(name==='settings' && result==='connected')banner.append(link('Open task history','#history'));
      else if(name==='task' && result!=='connected')banner.append(link('Open Gmail settings','#settings/'+id));
      content.prepend(banner);url.searchParams.delete('gmail');history.replaceState(null,'',url.pathname+url.search+url.hash);
    }
    content.classList?.add('route-arrive');
    main.replaceChildren(content);
    watchActiveTasks(signal,routeState);
    watchingTasks=true;
    // A post-install URL can reopen in a second tab after setup was deferred
    // elsewhere. Keep explicit Getting started navigation available.
    if(self===top && url.searchParams.get('orbitInstall')==='1'){
      const preference=readFirstRun(ctx,'unified-onboarding');
      const deferred=preference.dismissed || isFirstRunDeferred(ctx,'outreach');
      // Installation is device-scoped. Returning Outreach accounts can
      // reconnect without replaying setup or auto-claiming a new browser.
      if(name==='onboarding' && ctx.firstRunEligibleByProduct?.outreach===false &&
          !['auto-apply','tools'].includes(preference.choice)){
        url.searchParams.delete('orbitInstall');
        url.hash='settings/outreach/chrome';
        history.replaceState(history.state,'',url);
        return route();
      }
      if(name==='onboarding' && (deferred || preference.choice)){
        url.hash=['auto-apply','tools'].includes(preference.choice)?preference.choice:'outreach';
        if(deferred && preference.choice!=='auto-apply')url.searchParams.delete('orbitInstall');
        history.replaceState(history.state,'',url);
        return route();
      }
      if(name==='outreach' && deferred){
        url.searchParams.delete('orbitInstall');
        history.replaceState(history.state,'',url);
      }
    }
    if(!modal && self===top && !id && (name==='onboarding' || (['home','outreach'].includes(name) && !window.OrbitNetworkingBridge?.read()?.goal && shouldOfferUnified(ctx)))) {
      modal=unifiedOnboarding(ctx);
    }
    if(!modal && self===top && !id && ['home','outreach'].includes(name) && readFirstRun(ctx,'unified-onboarding').choice!=='auto-apply' && !window.OrbitNetworkingBridge?.read()?.goal &&
      ((ctx.firstRunEligibleByProduct?.outreach ?? ctx.firstRunEligible) || Number.isInteger(readFirstRun(ctx,'outreach').step)) && !isFirstRunDeferred(ctx,'outreach') &&
      (ctx.config.releaseId || ctx.config.storeExtensionId)) {
      modal=dialogShell(ctx,'Welcome to Orbit',()=>deferFirstRun(ctx,'outreach'));
      modal.dialog.setAttribute('aria-labelledby','first-run-title');modal.dialog.classList.add('outreach-onboarding-modal');
      modal.content.append(await (await import('./outreach-first-run.js')).outreachFirstRun(modal.ctx,{guided:true,onSkip:()=>modal.dismiss()}));
      if(signal.aborted)return;
    }
    // Only who chose Apply when signing up starts with it. Everyone else is asked once they start a role.
    if(!modal && self===top && product==='auto-apply' && readFirstRun(ctx,'unified-onboarding').choice==='auto-apply' && !isFirstRunDeferred(ctx,'apply-tutorial') && !readFirstRun(ctx,'apply-tutorial').completed)modal=applyTutorialModal(ctx);
    // Orbit for Chrome sends people here for setup, even if they postponed it before.
    if(self===top && product==='auto-apply' && url.searchParams.get('applySetup')==='1'){
      url.searchParams.delete('applySetup');history.replaceState(history.state,'',url);
      modal??=applyTutorialModal(ctx);
    }
    if(modal){main.append(modal.dialog);modal.show();}
    // Someone who just signed up is walked through every section, one per first
    // visit. "Set up later" or closing the setup ends that; "?" is always there.
    const walking=()=>{const start=readFirstRun(ctx,'unified-onboarding');return Boolean(start.choice) && !start.dismissed;};
    const setupClosed=()=>product==='outreach'?isFirstRunDeferred(ctx,'outreach') && Number.isInteger(readFirstRun(ctx,'outreach').step):
      product==='auto-apply' && isFirstRunDeferred(ctx,'apply-tutorial') && !readFirstRun(ctx,'apply-tutorial').completed;
    const guidePage=featureGuidePage(name,product,section,id);
    if(self===top && !signal.aborted && !intro && !setupProduct && guidePage){
      const nav=root.querySelector('.workspace-nav');
      if(nav){
        const script=nav.querySelector('[aria-controls="orbit-script-drawer"]');
        const guide=featureGuide(ctx,guidePage,{autoOpen:!modal && opensByItself(guidePage) && walking() && !setupClosed(),walk:walking(),
          seenElsewhere:()=>!lesson.possible() || lesson.seen(ctx.owner),openHireVue:script?()=>script.click():null});
        nav.before(guide);
        // Not while the answer to the dialog is already opening another page.
        const here=location.hash;
        modal?.dialog.addEventListener('close',()=>setTimeout(()=>{
          if(!signal.aborted && location.hash===here && walking() && !setupClosed())guide.offer();
        }),{signal});
      }
    }
    if(name==='settings' && section==='chrome' && content.dataset.product)markProduct(content.dataset.product,true);
    if(name==='task'){
      const updateStatus=()=>markProduct(content.dataset.product,true);
      updateStatus();
      const observer=new MutationObserver(updateStatus);
      observer.observe(content,{attributes:true,attributeFilter:['data-orbit-state','data-product']});
      signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    }
    document.title=(content.dataset?.title || content.querySelector('h1')?.textContent || 'Workspace')+' · Orbit';
    if(!modal?.dialog.open)main.focus({preventScroll:true});
    window.scrollTo(0,0);
    void content.arrive?.();
    // The mailbox is the second service on its page.
    if(name==='settings' && (id==='gmail' || section==='gmail' && validTaskId(id)))main.querySelector('#mailbox')?.scrollIntoView({block:'center'});
  } catch(error) {
    if(signal.aborted)return;
    if(name==='task' && [403,404].includes(error.status)){forgetTask(state.owner,id);clearBrowserHandoff(state.owner,id);}
    const back=name==='task'?link('Open task history','#history'):name==='contact'?link('Open Tracker','#network'):null;
    main.replaceChildren(card(h('This page could not load'),muted(error.message),el('div',{class:'actions'},action('Try again',route,true),back)));
    if(!watchingTasks)watchActiveTasks(signal,routeState);
  }
}
async function boot(providerSignIn=false) {
  const revision=++bootVersion;
  if(!session() && location.hash.split('/')[0]==='#preview' && !location.search){renderSample();return;}
  try {
    let loginIssue;
    const linkedInSignIn=await finishLinkedIn().catch(error=>{
      loginIssue=/expired or was cancelled/.test(error.message)?error.message:
        'LinkedIn sign-in couldn’t be completed. Try again or choose another sign-in method.';
      return false;
    });
    const [config,auth]=await Promise.all([api('/api/workspace/config',{authenticated:false}),api('/api/auth/config',{authenticated:false})]);
    if(revision!==bootVersion)return;
    if(!config.enabled || !auth.accountsEnabled)throw Error('This environment has not enabled the signed-in workspace.');
    if(config.storeExtensionId)await (await import('./chrome-account.js')).chooseBrowserExtension(config);
    if(revision!==bootVersion)return;
    publicAuth=auth;
    if(config.browserSessionEnabled)await restoreBrowserSession(providerSignIn===true || linkedInSignIn===true);
    if(revision!==bootVersion)return;
    if(!session()) {
      controller?.abort();prepController?.abort();state=null;
      await route();
      const issue=loginIssue || (sessionExpired?'Your sign-in expired. Sign in to pick up where you left off.':'');
      if(issue)announce(issue,true);
      return;
    }
    const me=await api('/api/me');
    if(revision!==bootVersion)return;
    if(!me.account){setSession('');return signedOut();}
    sessionExpired=false;
    if(me.token){
      if(config.browserSessionEnabled)await renewBrowserSession(me.token);
      else setSession(me.token);
    }
    if(revision!==bootVersion)return;
    const {profile,firstRunEligible,firstRunEligibleByProduct,applicationEmail}=await api('/api/workspace/profile');
    if(revision!==bootVersion)return;
    const owner=sessionOwner();
    state={config,auth,account:me.account,profile,owner,firstRunEligible:firstRunEligible===true,firstRunEligibleByProduct,
      applicationEmail:applicationEmail || '',supportsApplicationEmail:typeof applicationEmail==='string'};
    await consumeApplicationHandoff(state);
    if(revision!==bootVersion)return;
    if(!location.hash && window.OrbitNetworkingBridge?.read()?.goal){
      history.replaceState(null,'',location.pathname+location.search+'#outreach');
    }
    if(!location.hash){
      // Home says itself what is still running. Only a task connected in Chrome opens directly.
      let task=await resumableTask(owner,true) || (homeOffered(state)?null:await resumableTask(owner));
      const intake=readFirstRun(state,'opportunity');
      if(!task && !homeOffered(state) && validTaskId(intake.taskId)){
        try {
          const result=await api('/api/workspace/tasks/'+intake.taskId);
          if(result.task?.id===intake.taskId)task=result.task;
        } catch { /* History remains available if a previous result cannot be opened. */ }
      }
      if(revision!==bootVersion)return;
      if(task && !location.hash){
        state.returnTask=task;
        history.replaceState(null,'',location.pathname+location.search+'#task/'+task.id);
      }
    }
    // Coming back in the middle of the first questions continues with them.
    const unfinished=readFirstRun(state,'unified-onboarding').choice==='outreach' && hasGuideDraft('outreach') && shouldOpenGuide('outreach') &&
      state.firstRunEligibleByProduct?.outreach!==false;
    const reloaded=performance.getEntriesByType('navigation')[0]?.type==='reload';
    if(self===top && unfinished && !reloaded && !new URLSearchParams(location.search).has('gmail') &&
      ['#network','#applications','#history','#tools','#settings','#profile'].includes(location.hash))history.replaceState(null,'',location.pathname+location.search+'#outreach');
    if(!location.hash){
      const to=homeDestination();history.replaceState(null,'',location.pathname+location.search+'#'+(homeOffered(state) && to==='outreach'?'home':to));
    }
    keepInvitation();
    const invited=await claimInvitation();
    if(revision!==bootVersion)return;
    prepController?.abort(); prepController=new AbortController();
    if(config.outreachPreparationEnabled)monitorOutreach(prepController.signal);
    shell(); await route();
    if(invited){announce(invited);void refreshAccount();}
    creditOffer();
    if(loginIssue)announce(loginIssue,true);
    if(state?.applicationHandoffNotice)announce(state.applicationHandoffNotice);
  } catch(error) {
    if(revision!==bootVersion)return;
    // Everyone on a campus network can share one address. That passes within a minute.
    const wait=error.retryAfter && Math.min(60,error.retryAfter);
    if(wait)setTimeout(()=>{if(revision===bootVersion)void boot();},wait*1000);
    root.replaceChildren(el('main',{class:'login',id:'content'},brand(),card(
      h(wait?'Orbit is busy right now':'Workspace unavailable'),
      muted(wait?'Orbit is getting many requests from your network. This page tries again on its own in '+(wait===1?'a second.':wait+' seconds.'):error.message),
      action('Try again',()=>boot(),true))));
  }
}
document.querySelector('.skip').addEventListener('click',event=>{
  event.preventDefault(); document.getElementById('content')?.focus();
});
window.addEventListener('hashchange',event=>{
  // Back can arrive before the previous navigation's hashchange. Only the
  // current route may consume a pending review or another one-time handoff.
  if(!event.newURL || event.newURL===location.href)void route();
});
window.addEventListener('orbit:signed-out',()=>{sessionExpired=true;signedOut();});
observeBrowserSession(()=>{setSession('');signedOut();});
window.addEventListener('orbit:profile-updated',async()=>{
  const ownerState=state;
  try {
    const {profile,firstRunEligible,firstRunEligibleByProduct,applicationEmail}=await api('/api/workspace/profile');
    if(state===ownerState && state){
      Object.assign(state.profile,profile);
      state.firstRunEligible=firstRunEligible===true;
      state.firstRunEligibleByProduct=firstRunEligibleByProduct;
      if(typeof applicationEmail==='string')state.applicationEmail=applicationEmail;
    }
  } catch(error){if(state===ownerState)announce(error.message,true);}
});
window.addEventListener('pageshow',event=>{if(event.persisted)signedOut();});
void boot();
