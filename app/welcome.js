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
export function welcome(buttons,entry='home',auth={}) {
  const applying=['auto-apply','jobs','setup/auto-apply'].includes(entry);
  const outreach=['outreach','cold-email','setup/outreach'].includes(entry);
  const headline=applying?'Auto Apply':outreach?'Outreach':'Your Orbit workspace';
  const introduction=applying?'Find an opening or bring a Lever posting. Review your application and track the employer’s receipt.'
    :outreach?'Find people on LinkedIn and review personalized emails before they become Gmail drafts.'
    :'Prepare job applications with Auto Apply and get in touch with the team through Outreach.';
  const story=el('section',{class:'login-story'},
    el('div',{class:'login-brand'},brand('/',34)),
    el('div',{class:'login-story-copy'},el('h1',{},headline),el('p',{},introduction)),
    el('div',{class:'login-demo'},el('orbit-native-demo',{'aria-hidden':'true'})));
  const chooseTool=el('nav',{class:'login-tools','aria-label':'Choose your workspace'},
    el('a',{href:'#auto-apply','aria-current':applying?'page':null},'Auto Apply'),
    el('a',{href:'#outreach','aria-current':applying?null:'page'},'Outreach'));
  const account=el('section',{class:'login-account','aria-labelledby':'welcome-title'},
    el('div',{class:'login-card'},
      chooseTool,
      el('h2',{id:'welcome-title'},'Log in'),
      el('p',{class:'login-subtitle'},auth.linkedinEnabled
        ? 'Continue with LinkedIn to create an Orbit account or sign in.'+(auth.googleClientId?' Already use Google with Orbit? Sign in with that account.':'')
        : auth.googleClientId?'Continue with Google to create an Orbit account or sign in.':'Use your Orbit account to open your workspace.'),
      buttons,el('p',{id:'notice',role:'status','aria-live':'polite'}),
      el('div',{class:'login-privacy'},el('span',{'aria-hidden':'true'},'✓'),el('p',{},'You review each application and approve each Gmail draft.')),
      el('nav',{class:'login-previews','aria-label':'Product previews'},
        link('Preview Auto Apply','#preview/jobs','sample-entry'),
        link('Preview Outreach','#preview/goal','sample-entry'))));
  return el('main',{id:'content',class:'screen login-screen',tabindex:'-1'},story,account);
}
function evidenceRow(label,value,source) {
  return el('div',{class:'example-evidence'},el('dt',{},label),
    el('dd',{},el('strong',{},value),el('span',{},source)));
}
const sampleGoal='Find a climate research analyst in New York and draft a cold email asking how they started in energy research.';
const sampleOrb=(size,state='idle')=>el('orbit-native-orb',{size,state,'aria-hidden':'true'});
function nextStep(label,href) {
  return link(label,href,'btn btn-primary sample-next');
}
function sampleGoalView() {
  return el('section',{class:'sample-composer','aria-label':'Search goal'},sampleOrb(132),
    el('h1',{},'Outreach'),el('p',{class:'sample-subtitle'},'Follow a sample search from a recruiting goal to a Gmail draft.'),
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
function applicationSample(key,back) {
  const company='Northline Energy',role='Equity Research Intern';
  const goal='Apply to one equity research internship in New York.';
  const title=key==='jobs'?'Auto Apply':key==='form'?'Review your application':key==='application'?'Application submitted':'Review your referral email';
  const panel=el('section',{class:'sample-read-card'},el('h2',{},key==='jobs'?role:key==='form'?'Application details':key==='application'?'Employer confirmation':'To Jordan Lee · jordan@example.com'));
  if(key==='jobs')panel.append(el('p',{},company+' · New York'),el('p',{},'The employer lists an internship on its equity research team in New York.'),
    nextStep('Review the sample application →','#preview/form'));
  else if(key==='form')panel.append(el('p',{},role+' · '+company),el('dl',{},
    evidenceRow('Applicant','Alex Morgan','alex@example.com'),evidenceRow('Résumé','Alex-Morgan.pdf','Attached to the employer form')),
    el('p',{},'In a live task, you can check or edit the employer form. Approval applies to this posting and these answers.'),
    nextStep('Approve sample application →','#preview/application'));
  else if(key==='application')panel.append(el('p',{},company+' confirmed receipt of the '+role+' application.'),el('h3',{},'Ask someone on the team'),
    el('p',{},'Jordan Lee works in research at Northline. Orbit has prepared a referral request for your review.'),nextStep('Read the referral email →','#preview/referral'));
  else panel.append(el('p',{},'A question about Northline’s research internship'),el('p',{},'Hi Jordan,'),
    el('p',{},'I applied for the Equity Research Intern role in New York. I saw that you cover energy at Northline. My class project looked at how electricity demand affects utilities. Would you be open to a quick chat about the team? If the background fits, I’d appreciate a referral.'),
    el('p',{},'Thanks, Alex'),nextStep(back+' →','#home'));
  return el('section',{class:'sample-composer'},sampleOrb(96,key==='application'?'success':'idle'),el('h1',{},title),
    el('p',{class:'sample-subtitle'},goal),panel);
}
export function sampleTask(signedIn=false) {
  const back=signedIn?'Back to workspace':'Back to sign in';
  const applicationSteps=[{key:'jobs',label:'Job search'},{key:'form',label:'Review form'},{key:'application',label:'Application receipt'},{key:'referral',label:'Referral email'}];
  const selected=location.hash.split('/')[1];
  if(selected==='start'){
    const header=masthead();
    header.lastChild.remove();
    header.append(el('span',{class:'sample-label'},'Sample tasks · Fictional data'));
    return el('div',{class:'sample-wrap'},header,
      el('main',{id:'content',class:'sample-layout',tabindex:'-1'},
        el('section',{class:'sample-composer'},sampleOrb(112),el('h1',{},'Explore the workspace'),
          el('div',{class:'native-guide-options sample-choices'},
            el('a',{href:'#preview/goal'},el('strong',{},'Outreach'),el('span',{},'Find a person, review their experience, and write a coffee-chat email.')),
            el('a',{href:'#preview/jobs'},el('strong',{},'Auto Apply'),el('span',{},'Find a posting, review the application, and decide whether to ask for a referral.'))))));
  }
  const application=applicationSteps.some(step=>step.key===selected);
  const sequence=application?applicationSteps:steps;
  const key=sequence.find(step=>step.key===location.hash.split('/')[1])?.key || 'goal';
  const nav=el('nav',{'aria-label':'Sample task steps',class:'sample-steps'});
  for(const step of sequence) {
    const a=link(step.label,'#preview/'+step.key);
    if(step.key===key)a.setAttribute('aria-current','step');
    nav.append(a);
  }
  const header=masthead();
  header.lastChild.remove();
  header.append(el('span',{class:'sample-label'},'Sample task · Fictional data'),nav);
  return el('div',{class:'sample-wrap'},header,
    el('main',{id:'content',class:'sample-layout',tabindex:'-1'},
      application?applicationSample(key,back):key==='goal'?sampleGoalView():reviewView(key,back),
      el('div',{class:'sample-exits'},link('← '+back,'#home','sample-back'),link('Explore both workflows','#preview/start','sample-back'))));
}
