import { el, link } from './ui.js';

// The sign-in and sample screens use the same Orb and presentation layer as the desktop renderer.
export const brand = (href='/',size=27) => el('a',{href,class:'brand','aria-label':'Orbit'},
  el('orbit-native-orb',{size,'aria-hidden':'true'}),el('span',{},'Orbit'));

const steps = [
  {key:'goal',label:'Search goal'},
  {key:'evidence',label:'Profile evidence'},
  {key:'draft',label:'Gmail review'}
];

function masthead() {
  return el('header',{class:'simple-top-bar web-topbar'},brand(),link('Help & support','/support/','topbar-help'));
}
export function welcome(buttons, opportunity=false) {
  const story=el('section',{class:'login-story'},
    el('div',{class:'login-brand'},brand('/',34)),
    el('div',{class:'login-story-copy'},el('h1',{},opportunity?'Apply to the role. Meet the team.':'Meet the right people without living on LinkedIn.'),
      el('p',{},opportunity?'Save the opening, keep track of your application and find someone at the company.':'Your career goal is enough to get started. Orbit finds people worth meeting. No résumé, long prompts, or complicated setup.')),
    el('div',{class:'login-demo'},el('orbit-native-demo',{'aria-hidden':'true'})));
  const account=el('section',{class:'login-account','aria-labelledby':'welcome-title'},
    el('div',{class:'login-card'},
      el('h2',{id:'welcome-title'},'Get started'),
      el('p',{class:'login-subtitle'},opportunity?'Sign in to open your opportunities.':'One sign-in keeps your tasks and credits together.'),
      buttons,el('p',{id:'notice',role:'status','aria-live':'polite'}),
      el('div',{class:'login-privacy'},el('span',{'aria-hidden':'true'},'✓'),el('p',{},'You review each email before Orbit creates a Gmail draft.')),
      el('ol',{class:'login-how-it-works','aria-label':'How Orbit works'},
        el('li',{},opportunity?'Save a job posting to your workspace.':'Describe who you want to meet.'),
        el('li',{},'Choose the LinkedIn tab Orbit can use for research.'),
        el('li',{},'Review the profile evidence and edit your draft.')),
      opportunity?link('Explore the workflow','/app/workflow/','sample-entry'):link('Explore a sample task →','#preview/goal','sample-entry')));
  return el('main',{id:'content',class:'screen login-screen',tabindex:'-1'},story,account);
}
function evidenceRow(label,value,source) {
  return el('div',{class:'example-evidence'},el('dt',{},label),
    el('dd',{},el('strong',{},value),el('span',{},source)));
}
const sampleGoal='Find a climate research analyst in New York who I can ask about starting a career in energy research.';
const sampleOrb=(size,state='idle')=>el('orbit-native-orb',{size,state,'aria-hidden':'true'});
function nextStep(label,href) {
  return link(label,href,'btn btn-primary sample-next');
}
function sampleGoalView() {
  return el('section',{class:'sample-composer','aria-label':'Search goal'},sampleOrb(132),
    el('h1',{},'What should Orbit do?'),el('p',{class:'sample-subtitle'},'Start with an example, or describe your goal in your own words.'),
    el('section',{class:'sample-editor'},el('div',{class:'sample-task-brief'},
      el('h2',{},'Search goal'),el('p',{},sampleGoal)),
      el('div',{class:'sample-actions'},nextStep('View profile evidence →','#preview/evidence'))));
}
function peoplePanel() {
  return el('aside',{class:'sample-people','aria-label':'People found'},el('h2',{},'People found ',el('span',{},'1')),
    el('a',{class:'example-person',href:'#preview/evidence'},el('span',{class:'monogram','aria-hidden':'true'},'JL'),
      el('span',{},el('strong',{},'Jordan Lee'),el('small',{},'Climate research analyst · Northline Energy')),
      el('span',{class:'example-match'},'Matched')));
}
function reviewView(key,back) {
  const evidence=key==='evidence';
  const panel=evidence?el('section',{class:'sample-read-card'},
    el('div',{class:'sample-card-header'},el('h2',{},'Jordan Lee'),el('span',{},'Northline Energy · New York')),
    el('dl',{},evidenceRow('Current role','Climate research analyst','Experience · Northline Energy, 2023–present'),
      evidenceRow('Location','New York','Profile location · New York, United States')),
    el('div',{class:'sample-actions'},nextStep('View Gmail review →','#preview/draft'))):
    el('section',{class:'sample-read-card'},el('div',{class:'sample-card-header'},el('h2',{},'Gmail review'),
      el('span',{},'To ',el('strong',{},'Jordan Lee'),' · ',el('span',{},'jordan@example.com'))),
      el('div',{class:'example-mail'},el('strong',{},'A question about climate research'),
        el('p',{},'Hi Jordan,'),el('p',{},'I recently looked at electricity demand for a class project. I saw that you work on climate research at Northline Energy and would love to hear how you got into the field. Would you be open to a short chat?'),
        el('p',{},'Thanks,',el('br'),'Alex')),
      el('div',{class:'sample-actions'},link(back+' →','#home','btn btn-secondary')));
  return el('div',{class:'sample-results'},el('section',{class:'sample-review'},sampleOrb(70,evidence?'idle':'waiting'),
    el('h1',{},evidence?'Profile evidence':'Review this email'),el('details',{class:'sample-goal-disclosure'},el('summary',{},'Goal'),el('p',{},sampleGoal)),panel),peoplePanel());
}
export function sampleTask(signedIn=false) {
  const back=signedIn?'Back to workspace':'Back to sign in';
  const key=steps.find(step=>step.key===location.hash.split('/')[1])?.key || 'goal';
  const nav=el('nav',{'aria-label':'Sample task steps',class:'sample-steps'});
  for(const step of steps) {
    const a=link(step.label,'#preview/'+step.key);
    if(step.key===key)a.setAttribute('aria-current','step');
    nav.append(a);
  }
  const header=masthead();
  header.lastChild.remove();
  header.append(el('span',{class:'sample-label'},'Sample task · Fictional data'),nav);
  return el('div',{class:'sample-wrap'},header,
    el('main',{id:'content',class:'sample-layout',tabindex:'-1'},
      key==='goal'?sampleGoalView():reviewView(key,back),
      link('← '+back,'#home','sample-back')));
}
