import { el, link } from './ui.js';

export const brand = (href='/') => el('a',{href,class:'brand','aria-label':'Orbit'},
  el('span',{class:'brand-mark','aria-hidden':'true'}), 'Orbit');

const steps = [
  {key:'goal',label:'Search goal'},
  {key:'evidence',label:'Profile evidence'},
  {key:'draft',label:'Gmail review'}
];

function masthead() {
  return el('header',{class:'masthead'},brand(),link('Help & support','/support/','support-link'));
}
function footer() {
  return el('footer',{class:'welcome-footer'},link('Privacy','/privacy/'),link('Terms','/terms/'));
}
function sampleLink() {
  return el('a',{class:'sample-feature',href:'#preview/goal'},
    el('img',{src:'/app/assets/armillary.webp',alt:'',width:720,height:900,fetchpriority:'high'}),
    el('span',{class:'sample-feature-caption'},
      el('span',{},el('small',{},'Explore a sample task'),el('strong',{},'Climate research in New York')),
      el('span',{class:'arrow-disc','aria-hidden':'true'},'↗')));
}
export function welcome(buttons) {
  const signIn=el('section',{class:'welcome-intro','aria-labelledby':'welcome-title'},
    el('h1',{id:'welcome-title'},'Your outreach',el('em',{},'workspace.')),
    el('p',{class:'welcome-lead'},'Find people on LinkedIn and turn what you learn into a personal email. You review every draft.'),
    el('div',{class:'signin-area'},el('h2',{},'Sign in to Orbit'),buttons,el('p',{id:'notice',role:'status','aria-live':'polite'})));
  return el('div',{class:'welcome-wrap'},masthead(),
    el('main',{id:'content',class:'welcome-layout',tabindex:'-1'},signIn,sampleLink()),footer());
}
function evidenceRow(label,value,source) {
  return el('div',{class:'example-evidence'},el('dt',{},label),
    el('dd',{},el('strong',{},value),el('span',{},source)));
}
function sampleBody(key) {
  if(key==='goal') return el('section',{class:'sample-body'},el('h2',{},'Search goal'),
    el('blockquote',{},'“Find a climate research analyst in New York who I can ask about starting a career in energy research.”'),
    el('p',{},'Orbit uses the role and location to search LinkedIn, then checks the profile against those criteria.'));
  if(key==='evidence') return el('section',{class:'sample-body'},el('h2',{},'Profile evidence'),
    el('div',{class:'example-person'},el('span',{class:'monogram','aria-hidden':'true'},'JL'),
      el('div',{},el('strong',{},'Jordan Lee'),el('span',{},'Research analyst · Northline Energy'))),
    el('dl',{},evidenceRow('Current role','Climate research analyst','Experience · Northline Energy, 2023–present'),
      evidenceRow('Location','New York','Profile location · New York, United States')));
  return el('section',{class:'sample-body'},el('h2',{},'Gmail review'),
    el('div',{class:'example-mail'},
      el('small',{},'To'),el('span',{},'jordan@example.com'),
      el('small',{},'Subject'),el('strong',{},'A question about climate research'),
      el('p',{},'Hi Jordan,'),
      el('p',{},'I recently looked at electricity demand for a class project. I saw that you work on climate research at Northline Energy and would love to hear how you got into the field. Would you be open to a short chat?'),
      el('p',{},'Thanks,',el('br'),'Alex')),
    el('p',{class:'sample-note'},'In your workspace, you can edit the subject and message before approving a Gmail draft.'));
}
export function sampleTask(signedIn=false) {
  const back=signedIn?'Back to workspace':'Back to sign in';
  const selected=location.hash.split('/')[1];
  const index=Math.max(0,steps.findIndex(step=>step.key===selected));
  const key=steps[index].key;
  const nav=el('nav',{'aria-label':'Sample task steps',class:'sample-steps'});
  for(const step of steps){
    const a=link(step.label,'#preview/'+step.key);
    if(step.key===key)a.setAttribute('aria-current','step');
    nav.append(a);
  }
  const next=steps[index+1];
  return el('div',{class:'welcome-wrap'},masthead(),
    el('main',{id:'content',class:'sample-layout',tabindex:'-1'},
      link('← '+back,'#home','sample-back'),
      el('header',{class:'sample-heading'},el('p',{},'Sample task · Fictional data'),el('h1',{},'Climate research in New York')),
      el('div',{class:'sample-stage'},nav,el('div',{class:'sample-pane'},sampleBody(key),
        next ? link('View '+next.label.toLowerCase()+' →','#preview/'+next.key,'sample-next')
          : link(back+' →','#home','sample-next')))),footer());
}
