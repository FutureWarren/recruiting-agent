import { el } from './ui.js';

export function chromeInstallGuide({storeUrl=null,downloadUrl=null}={}) {
  const root=el('section',{class:'chrome-install-flow','aria-label':'Install Orbit for Chrome'});
  const primary=storeUrl?
    el('a',{class:'primary chrome-install-cta',href:storeUrl,target:'_blank',rel:'noopener noreferrer'},'Add to Chrome'):
    el('a',{class:'primary chrome-install-cta',href:downloadUrl,download:'orbit-for-chrome.zip'},'Download Orbit for Chrome');
  const status=el('p',{class:'chrome-install-status',role:'status'});
  const manual=el('details',{class:'extension-guide chrome-manual-install',open:true});
  const instructions=el('ol');
  manual.append(el('summary',{},'Install in this Chrome profile'),instructions);
  const data=el('p',{class:'chrome-install-status chrome-install-data'},'Orbit works on the applications and tasks you start. ',
    el('a',{href:'/chrome/privacy/',target:'_blank',rel:'noopener'},'What it reads and where it goes'));
  root.append(primary,manual,status,data);
  function update({installed=false,compatible=true,online=false,checking=false,started=false}={}){
    const phase=checking?'checking':installed&&!compatible?'update':installed&&online?'connected':installed?'connect':started?'installing':'install';
    if(root.dataset.phase===phase)return;
    root.dataset.phase=phase;
    const updating=phase==='update';
    primary.hidden=checking || (installed && compatible);
    manual.hidden=Boolean(storeUrl) || primary.hidden;
    data.hidden=primary.hidden;
    const menu=el('code',{},'chrome://extensions');
    instructions.replaceChildren(...(updating?[
      el('li',{},'Unzip the update. Replace the files in the folder Chrome already uses for Orbit.'),
      el('li',{},'Open ',menu,' and choose Reload on Orbit. Removing Orbit can erase local answers.'),
      el('li',{},'Return here to check the version.')
    ]:[
      el('li',{},'Unzip the download. Keep the folder on this computer.'),
      el('li',{},'Open ',menu,' in Chrome and turn on Developer mode.'),
      el('li',{},'Choose Load unpacked and select the folder containing manifest.json.')
    ]));
    status.textContent={
      checking:'Looking for Orbit…',
      update:storeUrl?'Open the Chrome Web Store, update Orbit and return here.':'Keep your current Orbit folder to preserve local data.',
      connected:'Orbit is connected.',connect:'Orbit is installed.',
      installing:storeUrl?'Waiting for Chrome. Come back to this tab once Orbit is added.':'Waiting for Orbit. Return to this tab after installation.',
      install:storeUrl?'':'Orbit will check automatically when you return.'
    }[phase];
    status.hidden=!status.textContent;
  }
  update({checking:true});
  return Object.assign(root,{update,installLinks:[primary]});
}
