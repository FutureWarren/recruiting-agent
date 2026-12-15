import { el } from './ui.js';
export function chromeInstallGuide({storeUrl=null,downloadUrl=null}={}) {
  const root=el('section',{class:'chrome-install-flow','aria-label':'Install Orbit for Chrome'});
  const steps=el('ol',{class:'chrome-install-steps'});
  const items=[['Install Orbit for Chrome',storeUrl?'Choose Add to Chrome, then Add extension.':'Download Orbit and follow the instructions below.'],['Pin Orbit to your toolbar','Open Chrome’s puzzle-piece menu and pin Orbit.'],['Return to Orbit','We detect Chrome automatically. Connect your account once.']];
  const nodes=items.map(([title,detail],i)=>el('li',{'data-step':i+1},el('span',{class:'chrome-step-number','aria-hidden':'true'},String(i+1)),el('div',{},el('strong',{},title),el('p',{},detail))));
  steps.append(...nodes);
  const status=el('p',{class:'chrome-install-status',role:'status','aria-live':'polite'},'Checking Chrome…');
  const primary=storeUrl?el('a',{class:'primary chrome-install-cta',href:storeUrl,target:'_blank',rel:'noopener noreferrer'},'Add to Chrome'):null;
  const manual=downloadUrl?el('details',{class:'extension-guide chrome-manual-install',open:!primary},el('summary',{},'Install manually'),el('ol',{},
    el('li',{},el('a',{href:downloadUrl,download:'orbit-for-chrome.zip'},'Download Orbit for Chrome'),' and unzip the file.'),
    el('li',{},'Open ',el('code',{},'chrome://extensions'),' in Chrome. Turn on Developer mode.'),
    el('li',{},'Choose Load unpacked and select the folder containing manifest.json.'),
    el('li',{},'Return here. Orbit will check for the extension.'))):null;
  root.append(el('div',{class:'chrome-install-heading'},el('span',{class:'chrome-install-orb','aria-hidden':'true'}),el('div',{},el('h3',{},'Get Orbit for Chrome'),el('p',{},'Install once. Use Orbit for outreach and applications.'))),steps,primary,manual,status);
  function update({installed=false,compatible=true,online=false,checking=false,started=false}={}){
    const phase=checking?'checking':installed&&!compatible?'update':installed&&online?'connected':installed?'connect':started?'installing':'install';
    root.dataset.phase=phase;
    const active=phase==='connected'?4:phase==='connect'?3:phase==='installing'?2:1;
    nodes.forEach((node,i)=>{node.dataset.complete=String(i===0?installed:online);if(i+1===active)node.setAttribute('aria-current','step');else node.removeAttribute('aria-current');});
    status.textContent={checking:'Checking Chrome…',update:storeUrl?'Chrome updates Orbit automatically. Restart Chrome to finish the update, then return here.':'Download the latest Orbit below, remove the old copy in chrome://extensions, then load the new folder.',connected:'Orbit is connected. Tip: pin Orbit from Chrome’s puzzle-piece menu so it’s one click away.',connect:'Orbit is installed. Connect your account to continue.',installing:'Waiting for installation. Return here when done.',install:'Orbit will detect the extension after installation.'}[phase];
    if(primary)primary.hidden=installed&&compatible;
    if(manual)manual.hidden=installed&&compatible;
  }
  update({checking:true});
  return Object.assign(root,{update,installLinks:[primary,manual?.querySelector('a')].filter(Boolean)});
}
