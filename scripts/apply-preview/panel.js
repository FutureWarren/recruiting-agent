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
const goal=document.createElement('button');goal.type='button';goal.textContent='Authorize this page for goal tasks';goal.hidden=true;
const consent=document.createElement('p');consent.hidden=true;
let selectedTab;
const release=document.createElement('button');release.type='button';release.textContent='Release tab';release.hidden=true;
const open=document.createElement('a');open.href=origin+'/app/#outreach';open.target='_blank';open.rel='noopener';open.textContent='Open Orbit';
const setup=document.createElement('a');setup.href=origin+'/app/#settings/outreach/chrome';setup.target='_blank';setup.rel='noopener';setup.textContent='Connect Chrome';setup.hidden=true;
const disconnect=document.createElement('button');disconnect.type='button';disconnect.textContent='Disconnect account';disconnect.hidden=true;
const account=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Browser connection';account.append(summary,setup,disconnect);
panel.append(note,authorize,consent,goal,release,open,account);nav.after(panel);
const send=(type,expectedTab)=>chrome.runtime.sendMessage({type:'orbit-panel-'+type,expectedTab});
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
    selectedTab=tab;
    const eligible=!s.applicationHere&&s.goalEligible===true&&tab?.url?.startsWith('https://')&&!tab.pendingUrl;
    panel.hidden=!linkedIn && s.paired && !eligible && !s.goalSelected;
    goal.hidden=consent.hidden=!eligible||!s.connected||s.goalSelectedHere;
    if(!goal.hidden)consent.textContent='Allow Orbit to read and act within your task permissions on '+new URL(tab.url).origin+' in this tab. Other sites require separate authorization.';
    setup.hidden=s.paired;disconnect.hidden=!s.paired;
    authorize.hidden=!linkedIn || !s.connected || (s.selectedHere && s.state==='ready');
    release.hidden=!s.selectedHere&&!s.goalSelected;
    note.textContent=!s.paired?'Connect your Orbit account.':!s.connected?'Connecting to Orbit…':
      s.goalSelectedHere?'This tab is authorized for goal tasks. Return to Orbit to resume.':
      s.selectedHere && s.state==='ready'?'Orbit is connected to this LinkedIn tab.':linkedIn?'Allow Orbit to use this LinkedIn tab.':'Chrome connected.';
  }catch{if(rev===seq && !closed){panel.hidden=false;note.textContent='Checking Orbit connection…';goal.hidden=consent.hidden=authorize.hidden=release.hidden=true;}}
  finally{if(!closed && rev===seq)timer=setTimeout(refresh,2200);}
}
async function act(command){
  clearTimeout(timer);seq++;goal.disabled=authorize.disabled=release.disabled=disconnect.disabled=true;
  try{
    let expectedTab;
    if(command==='authorize-goal'){
      const tab=selectedTab;
      expectedTab={id:tab.id,url:tab.url};
      const origin=new URL(tab.url).origin;
      if(!await chrome.permissions.request({origins:[origin+'/*']}))throw Error('Site permission was declined.');
      const [active]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
      if(active?.id!==tab.id||active.pendingUrl||active.url!==tab.url)throw Error('The active tab changed. Check it and authorize again.');
    }
    const result=await send(command,expectedTab);if(result?.error)throw Error(result.error);await refresh();}
  catch(e){note.textContent=e.message;timer=setTimeout(refresh,4500);}
  finally{goal.disabled=authorize.disabled=release.disabled=disconnect.disabled=false;}
}
goal.onclick=()=>act('authorize-goal');
authorize.onclick=()=>act('authorize');release.onclick=()=>act('revoke');disconnect.onclick=()=>act('stop');
chrome.tabs.onActivated?.addListener(refresh);
window.addEventListener('pagehide',()=>{closed=true;seq++;clearTimeout(timer);chrome.tabs.onActivated?.removeListener(refresh);});
void refresh();
