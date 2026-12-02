import { api, resultKey } from './api.js';
import { firstRunStep, leaveFirstRun, readFirstRun, saveFirstRunProfile, writeFirstRun } from './first-run.js';
import { el, field, input } from './ui.js';

const industries = [
  'Investment Banking', 'Consulting', 'Technology', 'Private Equity',
  'Venture Capital', 'Healthcare', 'Marketing', 'Engineering'
];
const questions = [
  { key:'name', title:'What’s your name?', label:'Your name', placeholder:'e.g. Alex Morgan', autocomplete:'name', max:100 },
  { key:'school', title:'Where do you go to school?', label:'Your university', placeholder:'e.g. New York University', autocomplete:'organization', max:120 },
  { key:'industry', title:'Which industry interests you?', label:'Or type your own', placeholder:'e.g. Asset Management', autocomplete:'off', max:120 }
];
const product = 'outreach';

export async function outreachFirstRun(ctx) {
  const host = el('div', {class:'alumni-first-run'});
  const restored = readFirstRun(ctx, product);
  let expectedProfile = structuredClone(ctx.profile);
  let needsCompletion = ctx.firstRunEligibleByProduct?.[product] === true;
  const answers = {};
  for (const {key,max} of questions) {
    const stored = restored[key];
    answers[key] = typeof stored === 'string' ? stored.slice(0,max) : key === 'name' ? expectedProfile.name || '' : '';
  }
  const missing = questions.findIndex(({key}) => !answers[key].trim());
  const firstStep = answers.name.trim() ? 1 : 0;
  let step = Number.isInteger(restored.step)
    ? Math.max(0,Math.min(restored.step, missing < 0 ? 3 : missing)) : firstStep;
  const draftId = restored.draftId || crypto.randomUUID();
  let pending = restored.pending || null;
  let working = false;
  const persist = () => writeFirstRun(ctx,product,{...answers,step,pending,draftId});
  if (!restored.draftId) persist();
  function move(next) {
    if (working) return;
    step = next;
    persist();
    render();
    (host.querySelector('input') || host.querySelector('h1'))?.focus();
  }
  const defer = () => {
    if (!working) leaveFirstRun(ctx,product,{keepDraft:true});
  };

  async function start() {
    if (working) return;
    working = true;
    // Prevent the custom-task and Edit buttons from changing a confirmed request in flight.
    host.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try {
      const name = answers.name.trim(), school = answers.school.trim(), industry = answers.industry.trim();
      const emptyProfile = !expectedProfile.name && !expectedProfile.goal && !expectedProfile.preferences;
      const values = { name, goal:emptyProfile ? industry : expectedProfile.goal,
        preferences:emptyProfile ? 'School: '+school : expectedProfile.preferences };
      if (needsCompletion || Object.entries(values).some(([key,value]) => ctx.profile[key] !== value)) {
        const save = expected => saveFirstRunProfile(ctx,values,expected,product);
        try { expectedProfile = await save(expectedProfile); }
        catch (error) {
          if (error.status !== 409) throw error;
          // Another tab may already have saved these same confirmed answers.
          const latest = await api('/api/workspace/profile',{signal:ctx.signal});
          if (Object.entries(values).some(([key,value]) => latest.profile[key] !== value)) throw error;
          if (latest.firstRunEligibleByProduct?.[product] === true) {
            expectedProfile = await save(latest.profile);
          } else {
            expectedProfile = latest.profile;
            Object.assign(ctx.profile,latest.profile);
            ctx.profileSaved?.(latest);
          }
        }
        needsCompletion = false;
      }
      if (ctx.signal.aborted) return;
      if (!pending) {
        const firstResearch = {school,industry};
        const plan = await api('/api/workspace/plan',{method:'POST',body:{firstResearch},signal:ctx.signal});
        if (ctx.signal.aborted) return;
        if (!plan.goal || !plan.query || !plan.planSignature || !Array.isArray(plan.qualificationCriteria)) {
          throw Error('Orbit could not prepare this alumni search. Please try again.');
        }
        pending = {firstResearch,goal:plan.goal,query:plan.query,qualificationCriteria:plan.qualificationCriteria,
          planSignature:plan.planSignature,requestId:await resultKey('first-alumni-research',draftId,JSON.stringify(firstResearch))};
        persist(); // A retry after a lost response retrieves the same task.
      }
      const {task} = await api('/api/workspace/tasks',{method:'POST',body:pending,signal:ctx.signal});
      if (ctx.signal.aborted) return;
      if (!task?.id) throw Error('Your search receipt is unavailable. Try again to reopen the same task.');
      leaveFirstRun(ctx,product,{destination:'#task/'+encodeURIComponent(task.id)});
    } finally {
      working = false;
      host.querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
  }

  function render() {
    const question = questions[step], content = [];
    let control;
    const descriptions = [
      'Orbit will use your name when you choose to introduce yourself.',
      'Enter the full school name as it appears on LinkedIn.',
      'Pick an industry for your search or type your own.',
      'Orbit will look for one person whose LinkedIn education lists '+answers.school.trim()+
        '. '+answers.industry.trim()+' guides the search. You can review their current work in the result.'
    ];
    if (question) {
      const {key,label,placeholder,autocomplete,max} = question;
      const change = value => { answers[key] = value; pending = null; persist(); };
      if (key === 'industry') {
        content.push(el('div',{class:'alumni-industries',role:'group','aria-label':'Popular industries'},
          ...industries.map(choice => el('button',{type:'button','aria-pressed':String(answers.industry===choice),
            onclick:() => { change(choice); move(3); }},choice))));
      }
      control = input(answers[key],{required:true,maxlength:max,autocomplete,placeholder});
      control.addEventListener('input',() => { control.setCustomValidity(''); change(control.value); });
      content.push(field(label,control));
    } else {
      content.push(el('dl',{class:'alumni-summary','aria-label':'Review your answers'},
        ...['Your name','School','Industry'].map((label,index) => el('div',{},el('dt',{},label),
          el('dd',{},answers[questions[index].key].trim()),
          el('button',{type:'button','aria-label':'Change '+label,onclick:() => move(index)},'Edit')))),
        el('p',{class:'muted'},'This research uses your selected LinkedIn tab. It looks up no email addresses and sends no messages.'));
    }
    const section = firstRunStep({product:'Outreach',step:step+1,total:4,title:question?.title || 'Ready to meet your first connection?',
      description:descriptions[step],content,nextLabel:question?'Continue':'Yes, start research',
      onNext:() => {
        if (!question) return start();
        if (!control.value.trim()) { control.setCustomValidity('Enter '+question.label.toLowerCase()+' to continue.'); control.reportValidity(); return; }
        move(step+1);
      },onBack:step ? () => move(step-1) : undefined,onSkip:defer});
    const progress=el('div',{class:'alumni-progress',role:'progressbar','aria-label':'Onboarding question',
      'aria-valuemin':1,'aria-valuemax':4,'aria-valuenow':step+1},
      ...[0,1,2,3].map(index=>el('span',{'data-complete':String(index<=step)})));
    section.querySelector('.setup-position').after(progress);
    section.append(el('footer',{class:'alumni-custom'},
      el('p',{},'No résumé needed. You can complete your profile later.'),
      el('button',{type:'button',class:'setup-skip',onclick:defer},'I have something specific in mind')));
    host.replaceChildren(section);
  }
  render();
  return host;
}
