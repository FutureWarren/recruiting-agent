import { el, link } from './ui.js';

// The miniature uses the same controls and labels as the actual onboarding surfaces.
export function platformGuide(taskId, product, initial=0) {
  const scenes=[
    {name:'Profile',title:'Make it yours',description:'Add your name and application email here. In the Chrome side panel, Apply → Your application profile also keeps education, work eligibility and reusable answers on this device.',
      labels:['Your recruiting profile','Your name','Application email'],action:'Edit my profile',href:taskId?'#profile/'+taskId:'#profile'},
    {name:'Résumé',title:'Get ready for an application',description:'Upload a résumé for workspace tasks. For applications you fill from the Chrome side panel, choose Apply → Your application profile → Add a resume file.',
      labels:['Application profile','Résumé · PDF or Word','Upload resume'],action:'Add my résumé',href:(taskId?'#profile/'+taskId:'#profile')+'/resume'},
    {name:'Chrome',title:'Work alongside your browser tab',description:'Pin Orbit Apply in Chrome. In the side panel, choose Apply to fill a job form or Outreach to research people. Choose the LinkedIn tab you want Orbit to use.',
      labels:['Chrome extensions','Pin Orbit Apply','Apply  ·  Outreach  ·  Tracker'],action:'Set up Chrome',href:taskId?'#settings/'+taskId+'/chrome':'#settings/'+product+'/chrome'}
  ];
  const details=el('details',{class:'platform-guide',open:initial===0});
  const nav=el('div',{class:'guide-nav',role:'group','aria-label':'Guide topics'});
  const content=el('div',{class:'guide-scene','aria-live':'polite'});
  function show(index){
    const item=scenes[index];
    [...nav.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
    const scene=el('div',{'aria-hidden':'true',class:'guide-model','data-scene':String(index)},
      el('div',{class:'guide-window'},el('div',{class:'guide-titlebar'},el('i'),el('i'),el('i')),
        el('strong',{},item.labels[0]),el('div',{class:'guide-line'},item.labels[1]),el('div',{class:'guide-highlight'},item.labels[2])),
      el('div',{class:'guide-pointer'}));
    content.replaceChildren(scene,el('h3',{},item.title),el('p',{},item.description),link(item.action,item.href));
  }
  scenes.forEach((item,i)=>nav.append(el('button',{type:'button',onclick:()=>show(i)},item.name)));
  details.append(el('summary',{},'Using Orbit · profile, résumé and Chrome'),nav,content);
  show(initial);
  return details;
}
