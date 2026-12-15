import { api, resultKey } from './api.js';
import { firstRunStep, leaveFirstRun, readFirstRun, saveFirstRunProfile, writeFirstRun } from './first-run.js';
import { el, field, input } from './ui.js';
import { browserConnection, extensionMessage, chromeSetupReady } from './browser-connection.js';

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

export async function outreachFirstRun(ctx,{guided=false,onSkip}={}) {
  const host = el('div', {class:'alumni-first-run'});
  const restored = readFirstRun(ctx, product);
  let expectedProfile = structuredClone(ctx.profile);
  let needsCompletion = ctx.firstRunEligibleByProduct?.[product] === true;
  const answers = {};
  for (const {key,max} of questions) {
    const stored = restored[key];
    answers[key] = typeof stored === 'string' ? stored.slice(0,max) : key === 'name' ? (expectedProfile.name || readFirstRun(ctx, 'auto-apply').name || '') : '';
  }
  const missing = questions.findIndex(({key}) => !answers[key].trim());
  const firstStep = guided && !readFirstRun(ctx,'unified-onboarding').choice ? -1 : guided ? 0 : answers.name.trim() ? 1 : 0;
  let step = Number.isInteger(restored.step)
    ? Math.max(guided ? -1 : 0,Math.min(restored.step, missing < 0 ? 3 : missing)) : firstStep;
  const draftId = restored.draftId || crypto.randomUUID();
  let pending = restored.pending || null;
  let working = false;
  let chromeState={installed:false,compatible:false,online:false}, connectionPanel;
  let launchButton;
  const connected=()=>chromeSetupReady(chromeState);
  function updateLaunch(){ if(launchButton)launchButton.disabled=working || !connected(); }
  function getConnection(){
    connectionPanel??=browserConnection(ctx,{product:'outreach',compact:true,embeddedSetup:true,onConnectionChange:state=>{chromeState=state;updateLaunch();}});
    return connectionPanel;
  }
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
    if (!working) { if(onSkip)onSkip();else leaveFirstRun(ctx,product,{keepDraft:true}); }
  };

  async function start() {
    if (working) return;
    if(guided && !connected())throw Error('Connect Orbit for Chrome first.');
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
      if(guided && !pending) {
        // The paired extension independently verifies that it belongs to this account.
        // No arbitrary URL or page command is accepted.
        const account=await api('/api/workspace/application-profile',{signal:ctx.signal});
        if(!account?.accountId)throw Error('Your Orbit account could not be verified.');
        if(ctx.signal.aborted)return;
        await extensionMessage(ctx.config.extensionId,'orbit-research-window',{accountId:account.accountId});
        if(ctx.signal.aborted)return;
      }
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
    } catch(error) {
      if(!guided)throw error;
      const status=host.querySelector('.guided-research-error');
      if(status)status.textContent=error.message;
    } finally {
      working = false;
      host.querySelectorAll('button').forEach(button => { button.disabled = false; });
      updateLaunch();
    }
  }

  function render() {
    const question = questions[step], content = [];
    const connecting=guided && step===-1;
    let control;
    const descriptions = [
      'We’ll use your name when you choose to introduce yourself.',
      'Start with someone who went to your school. Enter its name as it appears on LinkedIn.',
      'Pick one to start. You can explore other industries anytime.',
      guided ? 'Connect Chrome and Orbit will look for your first '+answers.industry.trim()+' connection.' : 'Orbit will look for one person whose LinkedIn education lists '+answers.school.trim()+
        '. '+answers.industry.trim()+' guides the search. You can review their current work in the result.'
    ];
    if(connecting){
      content.push(getConnection(),el('p',{class:'onboard-privacy'},'One connection for all Orbit tools. Your browser session stays yours.'));
    } else if (question) {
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
      if(guided){
        const panel=getConnection();
        const reconnect=el('details',{class:'onboard-reconnect',open:!connected()},el('summary',{},'Chrome connection'),panel);
        content.push(el('div',{class:'onboard-summary'},el('span',{},'Your first search'),el('strong',{},answers.school.trim()+' · '+answers.industry.trim())),reconnect,el('p',{class:'guided-research-error connection-error',role:'alert'}),el('p',{class:'muted'},'Orbit will look for one relevant connection on LinkedIn. Then review your match and prepare a personal email. Nothing is sent automatically.'));
      }else content.push(el('dl',{class:'alumni-summary','aria-label':'Review your answers'},
        ...['Your name','School','Industry'].map((label,index) => el('div',{},el('dt',{},label),
          el('dd',{},answers[questions[index].key].trim()),
          el('button',{type:'button','aria-label':'Change '+label,onclick:() => move(index)},'Edit')))),
        el('p',{class:'muted'},'Orbit needs a signed-in LinkedIn tab to check education and current work. If Chrome needs connecting, you’ll do that next. This first task only researches profiles.'));
    }
    const section = firstRunStep({product:guided?'Get started':'Outreach',step:guided?step+2:step+1,total:guided?5:4,title:connecting?'Connect Orbit for Chrome':question?.title || (guided?'Find your first connection':'Ready to meet your first connection?'),
      description:connecting?'Connect once. Let Orbit find people and help you write personal outreach.':guided && step===3?'Start with one relevant person. Review the result before preparing your email.':descriptions[step],content,nextLabel:connecting?'Continue':question?'Continue':guided?'Start research':'Yes, start research',
      onNext:() => {
        if(connecting){if(connected())move(0);return;}
        if (!question) return start();
        if (!control.value.trim()) { control.setCustomValidity('Enter '+question.label.toLowerCase()+' to continue.'); control.reportValidity(); return; }
        move(step+1);
      },onBack:step>(guided?-1:0) ? () => move(step-1) : undefined,onSkip:defer});
    section.append(el('footer',{class:'alumni-custom'},
      el('p',{},'No résumé needed. You can complete your profile later.'),
      el('button',{type:'button',class:'setup-skip',onclick:defer},'I have something specific in mind')));
    if(guided){
      host.classList.add('orbit-onboard-v2');
      host.replaceChildren(onboardingScene(connecting?'connect':step===3?'draft':'research'),section);
    }else host.replaceChildren(section);
    launchButton=guided && !question ? section.querySelector('button[type=submit]') : null;
    updateLaunch();
  }
  render();
  return host;
}


export function onboardingScene(phase){
  const captions={choose:['Make Orbit yours.','Two ways to get closer to your next role.'],connect:['Your browser. Connected.','One setup for everything.'],research:['Find the right people.','A little context goes a long way.'],draft:['Make it personal.','From a real connection to a thoughtful email.']};
  const [title,subtitle]=captions[phase];
  const chip=(className,label,detail)=>el('div',{class:'onboard-object '+className},el('span',{},label),el('small',{},detail));
  return el('aside',{class:'onboard-scene','data-phase':phase,'aria-hidden':'true'},
    el('div',{class:'onboard-stage'},el('div',{class:'onboard-halo'}),
      el('orbit-native-orb',{size:142,state:'idle',class:'onboard-core'}),
      chip('onboard-object-a',phase==='choose'?'Auto Apply':phase==='connect'?'Chrome':phase==='research'?'LinkedIn':'Connection',phase==='choose'?'Fill applications':phase==='connect'?'Browser extension':phase==='research'?'Find relevant people':'Research complete'),
      chip('onboard-object-b',phase==='choose'?'Cold Emailing':phase==='connect'?'Orbit':phase==='research'?'Match':'Email draft',phase==='choose'?'Find people & write':phase==='connect'?'Your AI workspace':phase==='research'?'Education · Role':'Personalized outreach'),
      el('span',{class:'onboard-particle p1'}),el('span',{class:'onboard-particle p2'})),
    el('div',{class:'onboard-scene-copy'},el('strong',{},title),el('p',{},subtitle)));
}
