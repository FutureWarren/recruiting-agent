import { validTaskId } from './task-return.js';
import { api, resultKey } from './api.js';
import { firstRunStep, leaveFirstRun, readFirstRun, saveFirstRunProfile, writeFirstRun } from './first-run.js';
import { el, field, input } from './ui.js';
import { keepAnswers, savedSchool } from './profile-answers.js';
import { browserConnection, extensionMessage, chromeSetupReady } from './browser-connection.js';
import { firstEmailOffered, guideFirstEmail } from './first-email.js';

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
  let needsCompletion = ctx.firstRunEligibleByProduct?.[product] === true;
  // Only use saved, account-verified fields. Free-form recruiting goals are not industries.
  let shared={};
  if(guided && (!restored.school || !restored.name) && ctx.config.applicationProfileEnabled){
    try{
      const data=await api('/api/workspace/application-profile',{signal:ctx.signal});
      if(data.accountId===ctx.owner && data.profile)shared=data.profile;
    }catch{ctx.signal.throwIfAborted();}
  }
  const known={
    name:ctx.profile.name || [shared.firstName,shared.lastName].filter(Boolean).join(' ') || readFirstRun(ctx,'auto-apply').name || '',
    school:shared.school || ctx.profile.school || savedSchool(ctx.profile),
    industry:''
  };
  const answers = {};
  for(const {key,max} of questions){
    const value=restored[key] ?? known[key];
    answers[key]=typeof value==='string' && value.length<=max?value:'';
  }
  function firstUnknown(from=0){
    const index=questions.findIndex(({key},i)=>i>=from && !answers[key].trim());
    return index<0?questions.length:index;
  }
  const missing=firstUnknown();
  let step=Number.isInteger(restored.step)?Math.max(0,Math.min(restored.step,missing)):missing;
  if(guided && !restored.draftId)step=missing;
  // The sign-in already said a name. It is offered, and still asked.
  answers.name ||= (ctx.account?.name || ctx.account?.displayName || '').slice(0,100);
  const draftId = restored.draftId || crypto.randomUUID();
  let pending = restored.pending || null, kept = restored.kept || {};
  let working = false, started = false;
  let chromeState={installed:false,compatible:false,online:false}, connectionPanel;
  // Chrome was still missing on the last step, maybe before a visit to the store.
  let waitsForChrome = restored.waitsForChrome === true;
  let launchButton;
  const desktopSearch=ctx.config.desktopFirstResearch===true;
  const connected=()=>chromeSetupReady(chromeState) && chromeState.online && (!desktopSearch || chromeState.ready);
  function updateLaunch(){ if(launchButton)launchButton.disabled=working || !connected(); }
  function getConnection(){
    connectionPanel??=browserConnection(ctx,{product:'outreach',goalTask:desktopSearch,compact:true,embeddedSetup:true,onConnectionChange:state=>{
      chromeState=state;updateLaunch();
      if(!guided || step<questions.length || working)return;
      // Connecting Chrome was the last thing asked, so the search starts by itself.
      if(!connected()){if(!waitsForChrome){waitsForChrome=true;persist();}}
      else if(waitsForChrome){waitsForChrome=false;persist();if(launchButton)launchButton.replaceChildren('Starting your first search…');void start();}
    }});
    return connectionPanel;
  }
  const persist = () => writeFirstRun(ctx,product,{...answers,step,pending,draftId,kept,...(waitsForChrome?{waitsForChrome}:{})});
  if (!restored.draftId) persist();
  // Each answer goes into the profile as it is given, so leaving halfway loses
  // nothing. A failed save is repeated with the next answer and before the search.
  let saving = Promise.resolve();
  function keep(upTo) {
    const given = Object.fromEntries(questions.slice(0,upTo).filter(({key})=>answers[key].trim()).map(({key})=>[key,answers[key].trim()]));
    saving = saving.catch(()=>{}).then(async()=>{
      if (Object.entries(given).every(([key,value])=>kept[key]===value)) return;
      await keepAnswers(ctx,given,kept).catch(error => {
        // Another tab saved in between. Read again, once.
        if (error.status !== 409 || ctx.signal.aborted) throw error;
        return keepAnswers(ctx,given,kept);
      });
      kept = {...kept,...given};
      if (!ctx.signal.aborted) persist();
    });
    saving.catch(()=>{});
    return saving;
  }
  function move(next) {
    if (working) return;
    if (next>step) void keep(next);
    step = next;
    persist();
    render();
    const dialog=host.closest('dialog');
    if(dialog)dialog.scrollTop=0;
    // Keep the keyboard from covering the industry choices or the review.
    const answer=matchMedia('(pointer:fine)').matches && host.querySelector('.single-input input');
    (answer || host.querySelector('h1'))?.focus({preventScroll:Boolean(dialog)});
  }
  const defer = () => {
    if (!working) { if(onSkip)onSkip();else leaveFirstRun(ctx,product,{keepDraft:true}); }
  };

  async function start() {
    if (working) return;
    if(guided && !connected())throw Error('Connect Orbit for Chrome first.');
    working = true;
    // Prevent the custom-task and Edit buttons from changing a confirmed request in flight.
    const disabled=host.querySelectorAll('button:enabled');
    for(const button of disabled)button.disabled=true;
    try {
      const school = answers.school.trim(), industry = answers.industry.trim();
      await keep(questions.length);
      if (needsCompletion && !ctx.signal.aborted) {
        const finish = saved => saveFirstRunProfile(ctx,{name:saved.name || answers.name.trim(),goal:saved.goal,preferences:saved.preferences},saved,product);
        try { await finish(structuredClone(ctx.profile)); }
        catch (error) {
          if (error.status !== 409) throw error;
          // Another tab may already have finished these same questions.
          const latest = await api('/api/workspace/profile',{signal:ctx.signal});
          if (latest.firstRunEligibleByProduct?.[product] === true) await finish(latest.profile);
          else { Object.assign(ctx.profile,latest.profile); ctx.profileSaved?.(latest); }
        }
        needsCompletion = false;
      }
      if (ctx.signal.aborted) return;
      if(guided && !pending && !desktopSearch) {
        // The paired extension independently verifies that it belongs to this account.
        // No arbitrary URL or page command is accepted.
        const account=await api('/api/workspace/application-profile',{signal:ctx.signal});
        if(!account?.accountId || account.accountId!==ctx.owner)throw Error('Your Orbit account could not be verified.');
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
      if (!validTaskId(task?.id)) throw Error('Your search receipt is unavailable. Try again to reopen the same task.');
      if(guided && firstEmailOffered(ctx))guideFirstEmail(ctx,task.id);
      started=true;
      leaveFirstRun(ctx,product,{destination:'#task/'+encodeURIComponent(task.id)});
    } catch(error) {
      if(ctx.signal.aborted)return;
      // Retry ambiguous writes with the original receipt. Only a definite
      // rejection permits a fresh plan, and only on another explicit click.
      if(pending && error.status===409 && /^The plan changed\b/i.test(error.message)){
        pending=null;persist();
        error=Error('The search plan expired. Review your answers and start again for a fresh plan.');
      }
      if(!guided)throw error;
      const status=host.querySelector('.guided-research-error');
      if(status)status.textContent=error.message;
    } finally {
      if(started)return;
      working = false;
      for(const button of disabled)button.disabled=false;
      updateLaunch();
    }
  }

  function render() {
    const question = questions[step], content = [];

    let control;
    const descriptions = [
      'Orbit uses this name when you choose to introduce yourself.',
      'Your alumni network is a good place for a first conversation.',
      'Pick one to start. You can explore other industries anytime.',
      guided ? 'Connect Chrome and Orbit will look for your first '+answers.industry.trim()+' connection.' : 'Orbit will look for one person whose LinkedIn education lists '+answers.school.trim()+
        '. '+answers.industry.trim()+' guides the search. You can review their current work in the result.'
    ];
    if(question) {
      const {key,label,placeholder,autocomplete,max} = question;
      const change = value => { answers[key] = value; pending = null; persist(); };
      if (key === 'industry') {
        content.push(el('div',{class:'alumni-industries',role:'group','aria-label':'Popular industries'},
          ...industries.map(choice => el('button',{type:'button','aria-pressed':String(answers.industry===choice),
            onclick:() => { change(choice); move(3); }},choice))));
      }
      control = input(answers[key],{required:true,maxlength:max,autocomplete,placeholder,
        'aria-describedby':'first-run-description',enterkeyhint:'next'});
      control.addEventListener('input',() => { control.setCustomValidity(''); change(control.value); });
      const answer=field(label,control);
      answer.classList.add('first-answer');
      if(key!=='industry')answer.classList.add('single-input');
      content.push(answer);
    } else {
      const summary=el('dl',{class:'alumni-summary','aria-label':'Review your answers'},
        ...['Your name','School','Industry'].map((label,index)=>el('div',{},el('dt',{},label),
          el('dd',{},el('span',{},answers[questions[index].key].trim()),
            el('button',{type:'button','aria-label':'Edit '+label,onclick:()=>move(index)},'Edit')))));
      if(guided){
        content.push(summary,getConnection(),el('p',{class:'guided-research-error connection-error',role:'alert'}),
          el('p',{class:'muted'},desktopSearch?'Orbit looks for one alum working as an Analyst, Associate or VP in your field. It sends no emails or invitations.':'This task looks for one person on LinkedIn. You decide whether to draft an email.'));
      }else content.push(summary,
        el('p',{class:'muted'},'Orbit needs a signed-in LinkedIn tab to check education and current work. If Chrome needs connecting, you’ll do that next. This first task only researches profiles.'));
    }
    const section = firstRunStep({product:'Getting to know you',step:step+1,total:4,
      kicker:['First, a little about you','Your alumni network','Now, your direction','Review your search'][step],
      singleAnswer:Boolean(question),busyLabel:question?undefined:'Preparing your search…',title:question?.title || (guided?'Find your first connection':'Ready to meet your first connection?'),
      description:guided && step===3?'Orbit will look for one alum from '+answers.school.trim()+' in '+answers.industry.trim()+'.':descriptions[step],content,nextLabel:question?'Continue':guided?'Start research':'Yes, start research',
      canSubmit:question?()=>Boolean(control.value.trim()):guided?connected:undefined,
      onNext:() => {
        if (!question) return start();
        if (!control.value.trim()) { control.setCustomValidity('Enter '+question.label.toLowerCase()+' to continue.'); control.reportValidity(); return; }
        move(guided?firstUnknown(step+1):step+1);
      },onBack:step>0 ? () => move(step-1) : undefined,
      // Signing up, there is one way: forward. Only a missing Chrome can wait.
      onSkip:guided && question?undefined:defer,
      skipLabel:guided?'Finish setup later':'Skip for now'});
    if(!guided) section.append(el('footer',{class:'alumni-custom'},
      el('p',{},'No résumé needed. You can complete your profile later.'),
      el('button',{type:'button',class:'setup-skip',onclick:defer},'I have something specific in mind',el('span',{'aria-hidden':'true'},' ↗'))));
    if(guided)host.classList.add('desktop-intake');
    host.replaceChildren(section);
    launchButton=guided && !question ? section.querySelector('button[type=submit]') : null;
    updateLaunch();
  }
  render();
  return host;
}
