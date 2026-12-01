import { network, contactView } from './network.js';
import { api, setSession, session } from './api.js';
import { finishLinkedIn, googleButton, startLinkedIn, startAuth0, finishAuth0, logoutAuth0 } from './auth.js';
import { h, el, card, link, action, announce, muted } from './ui.js';
import { home, historyView, taskView } from './tasks.js';
import { profileView, settings, billing } from './account.js';
import { toolsView, prompter } from './tools.js';

import { brand, welcome, sampleTask } from './welcome.js';

const root=document.getElementById('workspace');
const pages={home:['Workspace',home],history:['Task history',historyView],network:['My Network',network],profile:['Profile',profileView],
  tools:['Recruiting tools',toolsView],billing:['Billing and credits',billing],settings:['Settings',settings]};
let state, controller, prepController, publicAuth, bootVersion=0, signingOut=false;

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
  ++bootVersion;
  controller?.abort(); prepController?.abort();
  state=null;
  root.replaceChildren();
  void boot();
}

async function signOut() {
  if(signingOut)return;
  signingOut=true;
  try {
    // Revoke the tracker cookie as well. Its logout route uses cookie CSRF
    // protection when the request does not carry a bearer token.
    const me=await api('/api/tracker/me',{authenticated:false}).catch(error=>{
      if([401,403,404,503].includes(error.status))return null;
      throw error;
    });
    if(me?.csrf) {
      const response=await fetch('/api/tracker/logout',{method:'POST',credentials:'same-origin',headers:{'X-Tracker-CSRF':me.csrf},redirect:'error'});
      if(!response.ok)throw Error('Tracker sign-out failed. Try again to sign out of both sessions.');
    }
    window.google?.accounts?.id?.disableAutoSelect();
    sessionStorage.removeItem('orbit.web.pending-task.'+state.owner);
    sessionStorage.removeItem('orbit.web.gmail-review.'+state.owner);
    window.OrbitNetworkingBridge?.clear();
    setSession(''); history.replaceState(null,'','/app/');
    if (await logoutAuth0(state.auth)) return;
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
function shell() {
  const nav=el('nav',{'aria-label':'Workspace'});
  for (const [path,[label]] of Object.entries(pages)) {
    const item=link(label,'#'+path);
    if(path==='profile')item.classList.add('nav-divider');
    nav.append(item);
  }
  const identity=state.profile.name || state.account.email || 'Orbit member';
  const initials=identity.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
  const balance=state.account.credits?.remaining;
  root.replaceChildren(el('div',{class:'shell'},el('aside',{class:'sidebar'},brand('#home'),nav,
    el('a',{href:'#profile',class:'identity'},el('span',{class:'monogram','aria-hidden':'true'},initials),
      el('span',{},el('small',{},'Signed in as'),el('strong',{},identity)))),
    el('div',{class:'body'},el('header',{class:'topbar'},el('span',{id:'route-name'},'Workspace'),
      el('div',{class:'topbar-links'},Number.isFinite(balance)?link(balance+' credits','#billing'):null,link('Help','/support/'))),
      el('p',{id:'notice',role:'status','aria-live':'polite'}),el('main',{id:'content',tabindex:'-1'}))));
}
function renderGuest(message='') {
  if(!publicAuth)return;
  if(location.hash.split('/')[0]==='#preview') {
    root.replaceChildren(sampleTask());
    document.title='Sample task · Orbit';
    document.getElementById('content').focus({preventScroll:true});
    window.scrollTo(0,0);
    return;
  }
  const auth=publicAuth, buttons=el('div',{class:'login-actions'}), google=el('div',{class:'google-action'});
  if(auth.auth0?.enabled)buttons.append(action('Continue with Auth0',()=>startAuth0(auth)));
  if(auth.linkedinEnabled)buttons.append(action('Continue with LinkedIn',()=>startLinkedIn(auth),Boolean(auth.auth0?.enabled)));
  if(auth.googleClientId)buttons.append(google);
  if(!buttons.childElementCount)buttons.append(muted('Sign-in is unavailable in this environment.'));
  root.replaceChildren(welcome(buttons));
  document.title='Outreach workspace · Orbit';
  if(message)announce(message,true);
  if(auth.googleClientId)void googleButton(google,auth.googleClientId,boot,e=>announce(e.message,true)).catch(e=>announce(e.message,true));
}
async function route() {
  if(!state){renderGuest();return;}
  controller?.abort(); controller=new AbortController();
  const signal=controller.signal;
  const [key='home',id]=location.hash.slice(1).split('/');
  const name=key || 'home';
  const active=name==='task'?'history':name==='prompter'?'tools':name==='contact'?'network':name;
  const main=document.getElementById('content');
  document.getElementById('route-name').textContent=({task:'Task review',contact:'Contact details',prompter:'Script prompter'})[name] || pages[active]?.[0] || 'Workspace';
  for(const a of root.querySelectorAll('nav a')) {
    if(a.hash==='#'+active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
  announce('');
  main.replaceChildren(muted('Loading…'));
  try {
    const ctx={...state,signOut,signal};
    let content;
    if(name==='task' && /^[\da-f-]{36}$/i.test(id || '')) content=await taskView(ctx,id);
    else if(name==='contact' && /^[\da-f-]{36}$/i.test(id||'')) content=await contactView(ctx,id);
    else if(name==='settings') content=await settings(ctx,/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id||'')?id:null);
    else if(name==='prompter') content=await prompter(ctx);
    else if(Object.hasOwn(pages,name)) content=await pages[name][1](ctx);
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
    main.replaceChildren(content);
    document.title=(content.querySelector('h1')?.textContent || 'Workspace')+' · Orbit';
    main.focus({preventScroll:true}); window.scrollTo(0,0);
  } catch(error) {
    if(signal.aborted)return;
    main.replaceChildren(card(h('This page could not load'),muted(error.message),action('Try again',route,true)));
  }
}
async function boot() {
  const revision=++bootVersion;
  try {
    await finishLinkedIn();
    const [config,auth]=await Promise.all([api('/api/workspace/config',{authenticated:false}),api('/api/auth/config',{authenticated:false})]);
    if(revision!==bootVersion)return;
    if(!config.enabled || !auth.accountsEnabled)throw Error('This environment has not enabled the signed-in workspace.');
    publicAuth=auth;
    let signInError='';
    try { await finishAuth0(auth); } catch(error) { signInError=error.message; }
    if(revision!==bootVersion)return;
    if(!session()) { renderGuest(signInError);return; }
    const me=await api('/api/me');
    if(revision!==bootVersion)return;
    if(!me.account){setSession('');return signedOut();}
    if(me.token)setSession(me.token);
    const {profile}=await api('/api/workspace/profile');
    if(revision!==bootVersion)return;
    state={config,auth,account:me.account,profile,owner:sessionOwner()};
    if(!location.hash && !profile.name)history.replaceState(null,'','/app/#profile');
    prepController?.abort(); prepController=new AbortController();
    if(config.outreachPreparationEnabled)monitorOutreach(prepController.signal);
    shell(); await route();
  } catch(error) {
    if(revision!==bootVersion)return;
    root.replaceChildren(el('main',{class:'login',id:'content'},brand(),card(h('Workspace unavailable'),muted(error.message),action('Try again',boot,true))));
  }
}
window.addEventListener('hashchange',route);
window.addEventListener('orbit:signed-out',signedOut);
window.addEventListener('orbit:profile-updated',async()=>{
  const ownerState=state;
  try {
    const {profile}=await api('/api/workspace/profile');
    if(state===ownerState && state)Object.assign(state.profile,profile);
  } catch(error){if(state===ownerState)announce(error.message,true);}
});
window.addEventListener('pageshow',event=>{if(event.persisted)void boot();});
void boot();
