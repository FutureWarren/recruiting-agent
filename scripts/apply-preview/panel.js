import { ORBIT_WORKSPACE_ORIGIN as origin } from './staging-config.js';

// The unified build loads this module alongside the native Apply and Tracker
// panel. Only the worker can authorize tabs or revoke a device grant.
function node(tag,text,kind) {
  const item=document.createElement(tag);
  if(text)item.textContent=text;
  if(kind)item.className=kind;
  if(tag==='button')item.type='button';
  return item;
}
function link(label,hash) {
  const item=node('a',label);
  item.href=origin+'/app/'+hash;
  item.target='_blank';
  item.rel='noopener';
  return item;
}
const panel=node('section',null,'workspace-tab-controls workspace-browser-status');
panel.setAttribute('aria-label','Browser connection');
const heading=node('h2','Outreach · LinkedIn','workspace-context');
const line=node('div',null,'workspace-line');
const note=node('span','Checking connection…','workspace-state');
note.setAttribute('role','status');
const setup=link('Connect Chrome','#settings/auto-apply/chrome');
const open=node('button','Return to Orbit');
const retry=node('button','Check again');
const authorize=node('button','Use this LinkedIn tab','button button-small');
const application=node('button','Use this application tab','button button-small');
const release=node('button','Release tabs');
const hint=node('p');
const error=node('p',null,'workspace-error');
error.setAttribute('role','alert');
const details=node('details');
const summary=node('summary','Browser connection');
const version=node('span','Orbit '+chrome.runtime.getManifest().version);
const disconnect=node('button','Disconnect account','workspace-disconnect');
// Sent emails and answers, read on the person's own Gmail page. Chrome itself
// asks for access to Gmail, and only this click can start that.
const gmail=node('label',null,'check-label workspace-gmail');
const gmailBox=node('input');
gmailBox.type='checkbox';
const gmailText=node('span','Update from Gmail ');
gmailText.append(node('small','Shows who you emailed and who replied. Orbit looks for people in your contacts when you open Gmail, and once a day in its own window. It changes nothing in Gmail and keeps no email text.'));
gmail.append(gmailBox,gmailText);
const actions=node('div',null,'workspace-line');
actions.append(version,retry,disconnect);
details.append(summary,actions);
line.append(note,setup,open);
panel.append(heading,line,hint,authorize,application,release,gmail,error,details);
for(const item of [heading,setup,open,authorize,application,release,gmail,disconnect,hint,error])item.hidden=true;
document.querySelector('.popup-content').prepend(panel);
const intro=document.querySelector('#apply-start p');
if(intro)intro.textContent='Save your details. Review every form before you submit.';

let timer, revision=0, closed=false, busy=false;
const commands={authorize:'authorized',application:'authorized',revoke:'released',stop:'disconnected','return-to-workspace':'opened'};
async function send(type) {
  let deadline;
  try{
    return await Promise.race([
      chrome.runtime.sendMessage({type:'orbit-panel-'+type}),
      new Promise((_,reject)=>{
        deadline=setTimeout(()=>reject(Error('Orbit did not respond. Check the connection before trying again.')),type==='status'?6000:25000);
      })
    ]);
  }finally{clearTimeout(deadline);}
}

function present(phase,title,detail='') {
  panel.dataset.phase=phase;
  if(note.textContent!==title)note.textContent=title;
  hint.hidden=!detail;
  hint.textContent=detail;
}

async function refresh(){
  clearTimeout(timer);
  if(closed || busy || document.hidden)return;
  const ticket=++revision;
  let interval=10000;
  try{
    const [[tab],s]=await Promise.all([chrome.tabs.query({active:true,lastFocusedWindow:true}),send('status')]);
    if(closed || ticket!==revision)return;
    if(typeof s?.paired!=='boolean' || typeof s.connected!=='boolean')throw Error('Connection status unavailable.');
    let linkedIn=false,verification=false;
    try{
      const url=new URL(tab?.pendingUrl||tab?.url);
      linkedIn=url.origin==='https://www.linkedin.com';
      verification=linkedIn && /^\/(login|checkpoint|authwall|signup|uas|challenge)(\/|$)/i.test(url.pathname);
    }catch{}
    const online=s.paired && s.connected;
    const otherTab=s.state==='ready' && !s.selectedHere;
    heading.hidden=!linkedIn;
    setup.hash=linkedIn?'settings/outreach/chrome':'settings/auto-apply/chrome';
    authorize.textContent=otherTab?'Switch to this LinkedIn tab':'Use this LinkedIn tab';
    authorize.classList.toggle('button-primary',!otherTab);
    setup.hidden=s.paired;
    open.hidden=!s.paired;
    disconnect.hidden=!s.paired;
    authorize.hidden=!online || !linkedIn || verification || (s.selectedHere && s.state==='ready');
    application.hidden=!online || !s.applicationHere || s.applicationSelectedHere;
    release.hidden=!s.paired || !s.selected;
    gmail.hidden=!s.paired;
    gmailBox.checked=s.gmailOn===true;
    if(!s.paired){
      present('idle','Account not linked',linkedIn?'Connect Chrome first. Then use this panel to authorize your LinkedIn tab.':'');
    }else if(!online){
      present('waiting','Reconnecting','Keep Chrome open. If this continues, check your network and reopen Orbit.');
      interval=2800;
    }else if(verification){
      present('waiting','LinkedIn needs attention','Finish signing in to LinkedIn before authorizing this tab.');
    }else if(!authorize.hidden){
      if(otherTab)present('online','Another LinkedIn tab is authorized','Keep that tab open. Switching interrupts an active search. If your task is paused, return to Orbit and choose Resume.');
      else present('online','Authorize LinkedIn','Allow Orbit to use this tab for Outreach. Keep it open during the search.');
    }else if(!application.hidden){
      present('online','Orbit connected','Choose this Lever posting for your Orbit task. You review and submit the form.');
    }else if(s.applicationSelectedHere){
      present('online','Application tab authorized');
    }else if(s.state==='ready'){
      present('online',s.selectedHere?'LinkedIn tab authorized':'Another LinkedIn tab is authorized',
        'Keep the authorized tab open. If your task is paused, return to Orbit and choose Resume.');
    }else if(s.state==='verification'){
      present('waiting','Check LinkedIn','Finish verification on the selected tab and authorize it again.');
    }else{
      present('online','Orbit connected');
    }
  }catch{
    if(closed || ticket!==revision)return;
    for(const item of [authorize,application,release,gmail,disconnect,open,setup])item.hidden=true;
    present('waiting','Connection unavailable','Open Browser connection and check again. If this continues, reopen the side panel.');
    details.open=true;
    interval=6000;
  }finally{
    if(!closed && !document.hidden && ticket===revision)timer=setTimeout(refresh,interval);
  }
}
async function act(command){
  if(busy || closed)return;
  clearTimeout(timer);
  revision++;
  busy=true;
  panel.setAttribute('aria-busy','true');
  error.hidden=true;
  const buttons=panel.querySelectorAll('button');
  buttons.forEach(button=>{button.disabled=true;});
  try{
    const result=await send(command);
    if(result?.[commands[command]]!==true)throw Error(result?.error || 'Orbit could not confirm that action. Check again before retrying.');
  }catch(e){
    error.textContent=e.message;
    error.hidden=false;
  }finally{
    busy=false;
    panel.removeAttribute('aria-busy');
    buttons.forEach(button=>{button.disabled=false;});
    await refresh();
  }
}
authorize.onclick=()=>act('authorize');
application.onclick=()=>act('application');
gmailBox.onchange=async()=>{
  const on=gmailBox.checked;
  error.hidden=true;
  try{
    // Asked for first: Chrome shows its question only right after a click.
    if(on && !await chrome.permissions.request({origins:['https://mail.google.com/*']}))throw Error('Chrome did not get access to Gmail, so this stays off.');
    const result=await chrome.runtime.sendMessage({type:'orbit-panel-gmail',on});
    if(result?.on!==on)throw Error(result?.error || 'This could not be saved. Try again.');
  }catch(e){
    gmailBox.checked=!on;
    error.textContent=e.message;
    error.hidden=false;
  }
};
release.onclick=()=>act('revoke');
disconnect.onclick=()=>act('stop');
open.onclick=()=>act('return-to-workspace');
retry.onclick=()=>{error.hidden=true;void refresh();};
const update=(id,change,tab)=>{if(tab.active && (change.url || change.status==='complete'))void refresh();};
const storage=(changes,area)=>{
  if((area==='local' && (changes.grant || changes.gmailWatch)) || (area==='session' && (changes.selection || changes.applicationTab)))void refresh();
};
chrome.tabs.onActivated.addListener(refresh);
chrome.tabs.onUpdated.addListener(update);
chrome.storage.onChanged.addListener(storage);
document.addEventListener('visibilitychange',refresh);
window.addEventListener('online',refresh);
window.addEventListener('offline',refresh);
window.addEventListener('pagehide',()=>{
  closed=true;
  revision++;
  clearTimeout(timer);
  chrome.tabs.onActivated.removeListener(refresh);
  chrome.tabs.onUpdated.removeListener(update);
  chrome.storage.onChanged.removeListener(storage);
});
void refresh();
