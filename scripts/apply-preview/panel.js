import { ORBIT_WORKSPACE_ORIGIN as origin } from './staging-config.js';
const native = document.querySelector('.popup-shell');
const navigation = native.querySelector('.mode-switch');
const outreach = document.createElement('button');
outreach.id='workspace-outreach'; outreach.type='button'; outreach.textContent='Outreach'; outreach.setAttribute('aria-pressed','false');
navigation.insertBefore(outreach,document.getElementById('mode-tracker'));
const panel=document.createElement('section');
panel.className='workspace-side-panel';panel.hidden=true;
const controls=document.createElement('div');controls.className='workspace-tab-controls';
const note=document.createElement('p');note.setAttribute('role','status');
const choose=document.createElement('button');choose.type='button';choose.hidden=true;
const release=document.createElement('button');release.type='button';release.textContent='Release tab';release.hidden=true;
const setup=document.createElement('a');setup.href=origin+'/app/#settings/outreach/chrome';setup.target='_blank';setup.rel='noopener';setup.textContent='Connect Orbit';
const disconnect=document.createElement('button');disconnect.type='button';disconnect.textContent='Disconnect account';disconnect.hidden=true;
controls.append(note,choose,release,setup,disconnect);panel.append(controls);
const frame=document.createElement('iframe');frame.title='Orbit research workspace';
frame.setAttribute('sandbox','allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads');
panel.append(frame);navigation.after(panel);
const message=type=>chrome.runtime.sendMessage({type:'orbit-panel-'+type});
let timer, generation=0;
async function refresh(){
  clearTimeout(timer);const rev=++generation;
  if(panel.hidden)return;
  try {
    const s=await message('status');
    if(rev!==generation || panel.hidden)return;
    if(typeof s?.paired!=='boolean')throw Error('Connection status unavailable.');
    setup.hidden=Boolean(s?.paired);disconnect.hidden=!s?.paired;release.hidden=!s?.selected;
    const isJob=s?.applicationHere;
    choose.textContent=isJob?'Use this application tab':'Use this LinkedIn tab';
    choose.hidden=!s?.connected || (isJob?s.applicationSelectedHere:(s.selectedHere && s.state==='ready'));
    choose.dataset.command=isJob?'application':'authorize';
    note.textContent=!s?.paired?'Connect this Chrome profile once to use research.':!s.connected?'Reconnecting to Orbit…':
      isJob && s.applicationSelectedHere?'This application tab is authorized.':s.state==='ready'?'LinkedIn tab authorized.':
      isJob?'Allow Orbit to prepare this employer form for your review.':'Open a signed-in LinkedIn tab and choose it to search profiles.';
  } catch { if(rev===generation)note.textContent='Checking the connection…'; }
  finally { if(rev===generation && !panel.hidden)timer=setTimeout(refresh,2200); }
}
async function act(command) {
  clearTimeout(timer);generation++;choose.disabled=release.disabled=disconnect.disabled=true;
  try { const r=await message(command); if(r?.error)throw Error(r.error);await refresh(); }
  catch(e){note.textContent=e.message;timer=setTimeout(refresh,4500);}
  finally{choose.disabled=release.disabled=disconnect.disabled=false;}
}
choose.onclick=()=>act(choose.dataset.command);release.onclick=()=>act('revoke');
disconnect.onclick=()=>act('stop');
function openPanel(){
  native.classList.add('show-workspace-outreach');panel.hidden=false;outreach.setAttribute('aria-pressed','true');
  if(!frame.hasAttribute('src'))frame.src=origin+'/app/?panel=1#panel/outreach';
  void refresh();
}
function closePanel(){
  panel.hidden=true;native.classList.remove('show-workspace-outreach');outreach.setAttribute('aria-pressed','false');
  generation++;clearTimeout(timer);
}
outreach.onclick=openPanel;
for(const id of ['mode-autofill','mode-tracker','nav-settings'])document.getElementById(id).addEventListener('click',closePanel);
window.addEventListener('pagehide',()=>{generation++;clearTimeout(timer);});
