import { ORBIT_WORKSPACE_ORIGIN as origin } from './staging-config.js';

// The connection to the Orbit account, for the side panel. While everything
// works it says nothing: the line at the top appears only when the person has to
// do something, and the rest is in Settings. Only the worker can authorize tabs
// or revoke a device grant.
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
const line=node('div',null,'workspace-line');
const note=node('span','Checking connection…','workspace-state');
note.setAttribute('role','status');
const setup=link('Connect','#settings/auto-apply/chrome');
const open=link('Open Orbit','#home');
const retry=node('button','Check again');
const authorize=node('button','Use this LinkedIn tab','button button-small');
// Orbit opens its own LinkedIn window. Some older tasks still ask for this tab.
const take=node('button','Use this LinkedIn tab');
const application=node('button','Use this application tab','button button-small');
const release=node('button','Stop using my tabs');
const hint=node('p');
const error=node('p',null,'workspace-error');
error.setAttribute('role','alert');
const details=node('section',null,'workspace-settings');
const foot=node('section',null,'workspace-settings');
const version=node('span','Orbit '+chrome.runtime.getManifest().version);
const disconnect=node('button','Disconnect this Chrome','workspace-disconnect');
// Sent emails and answers, read on the person's own Gmail page. Chrome itself
// asks for access to Gmail, and only this click can start that.
const gmail=node('label',null,'check-label workspace-gmail');
const gmailBox=node('input');
gmailBox.type='checkbox';
const gmailText=node('span','See who replied in Gmail ');
gmailText.append(node('small','Orbit looks when you open Gmail and once a day. It keeps no email text.'));
gmail.append(gmailText,gmailBox);
const actions=node('div',null,'workspace-line');
actions.append(open,take,release,disconnect);
const group=node('div',null,'settings-group');
group.append(gmail);
details.append(group);
foot.append(actions,version);
line.append(note,setup,retry);
panel.append(line,hint,authorize,application,error);
for(const item of [panel,setup,retry,open,authorize,take,application,release,gmail,disconnect,hint,error])item.hidden=true;
document.querySelector('.popup-content').prepend(panel);
document.querySelector('#settings-browser').append(details);
document.querySelector('#settings-foot').append(foot);
const intro=document.querySelector('#apply-start p');
if(intro)intro.textContent='Add your details and resume. Orbit fills in every form with them.';

let timer, revision=0, closed=false, busy=false;
const commands={authorize:'authorized',application:'authorized',revoke:'released',stop:'disconnected'};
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
  // Nothing to say while Orbit is connected and has no question.
  panel.hidden=phase==='quiet';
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
    setup.hash='settings/'+(linkedIn?'outreach':'auto-apply')+'/chrome';
    authorize.textContent='Use this LinkedIn tab';
    setup.hidden=s.paired;
    retry.hidden=true;
    open.hidden=!s.paired;
    disconnect.hidden=!s.paired;
    // Only a task that lost its LinkedIn tab needs another one.
    authorize.hidden=!online || !linkedIn || verification || s.selectedHere || !s.selected || otherTab;
    take.hidden=!online || !linkedIn || verification || s.selectedHere || !authorize.hidden;
    application.hidden=!online || !s.applicationHere || s.applicationSelectedHere;
    release.hidden=!s.paired || !s.selected;
    gmail.hidden=!s.paired;
    gmailBox.checked=s.gmailOn===true;
    if(!s.paired)present('idle','Connect Chrome to your Orbit account');
    else if(!online){
      present('waiting','Reconnecting…','Keep Chrome open.');
      interval=2800;
    }else if(verification || s.state==='verification')present('waiting','LinkedIn needs you','Finish signing in to LinkedIn, then Orbit goes on.');
    else if(!authorize.hidden)present('online','Orbit lost its LinkedIn tab');
    else if(!application.hidden)present('online','Orbit has a task for this page');
    else present('quiet','Connected');
  }catch{
    if(closed || ticket!==revision)return;
    for(const item of [authorize,take,application,release,gmail,disconnect,open,setup])item.hidden=true;
    retry.hidden=false;
    present('waiting','Orbit is not responding','Close this panel and open it again.');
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
  const buttons=[...panel.querySelectorAll('button'),...foot.querySelectorAll('button')];
  buttons.forEach(button=>{button.disabled=true;});
  try{
    const result=await send(command);
    if(result?.[commands[command]]!==true)throw Error(result?.error || 'Orbit could not confirm that action. Check again before retrying.');
  }catch(e){
    panel.hidden=false;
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
take.onclick=()=>act('authorize');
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
    panel.hidden=false;
    error.textContent=e.message;
    error.hidden=false;
  }
};
release.onclick=()=>act('revoke');
disconnect.onclick=()=>act('stop');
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
