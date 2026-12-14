import { applyTutorialModal } from '/app/setup-modal.js';
import { el } from '/app/ui.js';
const id='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',releaseId='0.10.0-rc.1';
let installed=false,paired=false,ready=false;
sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'review-owner'}))+'.fixture');
window.chrome??={};
Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{sendMessage(extensionId,message,done){
 let reply={}; if(extensionId===id){
 if(message.type==='orbit-installed-ping'&&installed)reply={installed:true,extensionId:id,orbitApplyPanel:true,releaseId,capabilities:{unifiedWorkspace:1}};
 if(message.type==='orbit-connect'&&installed){paired=true;reply={connected:true};}
 if(message.type==='orbit-application-profile-sync'&&paired)reply={prepared:true,version:1};
 if(message.type==='orbit-apply-readiness'&&paired)reply={checked:true,ready};
 }queueMicrotask(()=>done(reply));
}}});
const nativeFetch=window.fetch.bind(window);
window.fetch=(input,init={})=>{
 const path=new URL(typeof input==='string'?input:input.url,location.origin).pathname;
 if(!path.startsWith('/api/'))return nativeFetch(input,init);
 const data=path==='/api/extension-beta/state'?{status:paired?'Connected':'Not connected',releaseId,authorizedTabs:{}}:path==='/api/extension-beta/offers'?{code:'fixture-only'}:path==='/api/workspace/application-profile'?{accountId:'review-owner',version:1,profile:{}}:{};
 return Promise.resolve(new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}}));
};
function open(){
 const modal=applyTutorialModal({owner:'review-owner',account:{email:'review@example.test'},profile:{},signal:new AbortController().signal,config:{releaseId,extensionId:id,storeExtensionId:id}});
 const controls=el('div',{class:'review-controls'},el('strong',{},'Review controls · simulate browser actions'));
 const button=(label,fn)=>el('button',{type:'button',onclick:fn},label);
 controls.append(button('Simulate extension installed',()=>{installed=true;window.dispatchEvent(new Event('focus'));}),button('Simulate profile saved',()=>{ready=true;}));
 modal.dialog.append(controls);
 modal.dialog.addEventListener('click',e=>{const target=e.target.closest?.('a');if(target&&(target.classList.contains('chrome-install-cta')||target.getAttribute('href')?.startsWith('#'))){e.preventDefault();if(target.classList.contains('chrome-install-cta')){target.textContent='Return here after installation';}else if(target.getAttribute('href')==='#demo-application'){alert('Practice application link — isolated review; no actual application is opened.');}}});
 document.getElementById('root').append(modal.dialog);modal.show();
}
document.getElementById('open').onclick=open;open();
