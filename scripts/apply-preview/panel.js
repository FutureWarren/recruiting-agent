import { ORBIT_WORKSPACE_ORIGIN as origin } from './staging-config.js';
const native=document.querySelector('.popup-shell');
const nav=native.querySelector('.mode-switch');
// Apply and Tracker are the only product tabs. The research transport stays
// alive in the worker; this is only an authorization and status control.
const panel=document.createElement('section');
panel.className='workspace-tab-controls workspace-browser-status';
panel.hidden=true;
const note=document.createElement('p');note.setAttribute('role','status');
const authorize=document.createElement('button');authorize.type='button';authorize.textContent='Use this LinkedIn tab';authorize.hidden=true;
const release=document.createElement('button');release.type='button';release.textContent='Release tab';release.hidden=true;
const open=document.createElement('a');open.href=origin+'/app/#outreach';open.target='_blank';open.rel='noopener';open.textContent='Open Orbit';
const setup=document.createElement('a');setup.href=origin+'/app/#settings/outreach/chrome';setup.target='_blank';setup.rel='noopener';setup.textContent='Connect Chrome';setup.hidden=true;
const disconnect=document.createElement('button');disconnect.type='button';disconnect.textContent='Disconnect account';disconnect.hidden=true;
const account=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Browser connection';account.append(summary,setup,disconnect);
panel.append(note,authorize,release,open,account);nav.after(panel);
const send=type=>chrome.runtime.sendMessage({type:'orbit-panel-'+type});
let timer,seq=0,closed=false;
async function refresh(){
  clearTimeout(timer);const rev=++seq;
  try{
    const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
    const s=await send('status');
    if(closed || rev!==seq)return;
    if(typeof s?.paired!=='boolean')throw Error('Connection status unavailable.');
    let linkedIn=false;
    try{linkedIn=new URL(tab?.url||tab?.pendingUrl).origin==='https://www.linkedin.com';}catch{}
    panel.hidden=!linkedIn && s.paired;
    setup.hidden=s.paired;disconnect.hidden=!s.paired;
    authorize.hidden=!linkedIn || !s.connected || (s.selectedHere && s.state==='ready');
    release.hidden=!linkedIn || !s.selectedHere;
    note.textContent=!s.paired?'Connect your Orbit account.':!s.connected?'Connecting to Orbit…':
      s.selectedHere && s.state==='ready'?'Orbit is connected to this LinkedIn tab.':linkedIn?'Allow Orbit to use this LinkedIn tab.':'Chrome connected.';
  }catch{if(rev===seq && !closed){panel.hidden=false;note.textContent='Checking Orbit connection…';authorize.hidden=release.hidden=true;}}
  finally{if(!closed && rev===seq)timer=setTimeout(refresh,2200);}
}
async function act(command){
  clearTimeout(timer);seq++;authorize.disabled=release.disabled=disconnect.disabled=true;
  try{const result=await send(command);if(result?.error)throw Error(result.error);await refresh();}
  catch(e){note.textContent=e.message;timer=setTimeout(refresh,4500);}
  finally{authorize.disabled=release.disabled=disconnect.disabled=false;}
}
authorize.onclick=()=>act('authorize');release.onclick=()=>act('revoke');disconnect.onclick=()=>act('stop');
chrome.tabs.onActivated?.addListener(refresh);
window.addEventListener('pagehide',()=>{closed=true;seq++;clearTimeout(timer);chrome.tabs.onActivated?.removeListener(refresh);});
void refresh();
