import { api, resultKey } from './api.js';
import { readFirstRun, writeFirstRun, deferFirstRun } from './first-run.js';
import { requestJobSearch } from './jobs.js';
import { validTaskId } from './task-return.js';
import { el, field, input, announce } from './ui.js';

export function opportunityAnswers(ctx) {
  const draft=readFirstRun(ctx,'opportunity'), alumni=readFirstRun(ctx,'outreach'), apply=readFirstRun(ctx,'auto-apply');
  return {...draft, interest:draft.interest ?? alumni.industry ?? apply.role ?? '',
    school:draft.school ?? alumni.school ?? ctx.profile.school ?? ctx.profile.preferences?.match(/^School: ([^\n]+)$/)?.[1] ?? ''};
}

export function firstOpportunity(ctx, product) {
  const saved=opportunityAnswers(ctx);
  const people=product==='outreach', mode=people?'outreach':'auto-apply';
  const interest=input(saved.interest,{maxlength:120,required:true,placeholder:'e.g. Product design',autocomplete:'off'});
  const school=input(saved.school,{maxlength:120,required:people,placeholder:'e.g. New York University',autocomplete:'organization'});
  const place=input(saved.location || '',{maxlength:100,placeholder:'Any location'});
  const save=(values={})=>writeFirstRun(ctx,'opportunity',{...readFirstRun(ctx,'opportunity'),
    interest:interest.value,school:school.value,location:place.value,mode,...values});
  const choices=['Investment banking','Consulting','Software engineer','Marketing'];
  const picks=choices.map(choice=>el('button',{type:'button',onclick:()=>{interest.value=choice;update();}},choice));
  const submit=el('button',{class:'primary',type:'submit'});
  const progress=el('p',{role:'status','aria-live':'polite',class:'opportunity-progress'});
  const custom=el('button',{class:'setup-skip',type:'button',onclick:()=>{
    save({dismissed:true}); deferFirstRun(ctx,mode); location.hash=mode==='auto-apply'?'jobs':mode;
  }},people?'Write a custom search':'Open the job search editor');
  function update() {
    for(let i=0;i<picks.length;i++)picks[i].setAttribute('aria-pressed',String(choices[i].toLowerCase()===interest.value.trim().toLowerCase()));
    submit.textContent=people?(school.value.trim()?'Find alumni at '+school.value.trim():'Find my first connection'):'Find my first opportunity';
    save();
  }
  const locationDetails=el('details',{class:'opportunity-location',open:Boolean(place.value)},el('summary',{},'Location preference'),field('Location',place));
  const form=el('form',{class:'first-run-form'},
    el('div',{class:'first-run-fields'},field('Field or job title',interest),
      el('div',{class:'interest-choices',role:'group','aria-label':'Suggested fields'},...picks),
      field(people?'Your school':'Your school (optional)',school),people?null:locationDetails),
    el('div',{class:'first-run-actions'},custom,submit),progress);
  for(const control of [interest,school,place])control.addEventListener('input',()=>{control.setCustomValidity('');update();});
  let busy=false;
  form.addEventListener('submit',async event=>{
    event.preventDefault(); if(busy)return;
    for(const control of people?[interest,school]:[interest]){
      if(!control.value.trim()){control.setCustomValidity('Enter '+(control===school?'your school':'a field or job title')+'.');control.reportValidity();return;}
    }
    busy=true;announce('');save({dismissed:false});
    for(const control of form.querySelectorAll('input,button'))control.disabled=true;
    form.setAttribute('aria-busy','true');
    progress.textContent=people?'Preparing your alumni search…':'Checking employer job boards…';
    try {
      const industry=interest.value.trim(),university=school.value.trim(),locationName=place.value.trim();
      let id;
      if(people){
        const firstResearch={school:university,industry};
        const signature=JSON.stringify(ctx.config.desktopFirstResearch ? [2,firstResearch] : firstResearch);
        let pending=readFirstRun(ctx,'opportunity').pending;
        if(pending?.signature!==signature){
          const plan=await api('/api/workspace/plan',{method:'POST',signal:ctx.signal,body:{firstResearch}});
          if(!plan.goal || !plan.query || !plan.planSignature || !Array.isArray(plan.qualificationCriteria))throw Error('Orbit could not prepare this search. Try again.');
          const body={firstResearch,goal:plan.goal,query:plan.query,qualificationCriteria:plan.qualificationCriteria,
            planSignature:plan.planSignature,requestId:await resultKey('first-opportunity-research',ctx.owner,JSON.stringify(firstResearch))};
          pending={signature,body};ctx.signal.throwIfAborted();save({pending});
        }
        const {task}=await api('/api/workspace/tasks',{method:'POST',signal:ctx.signal,body:pending.body});id=task?.id;
      } else {
        const filters={role:industry,location:locationName,limit:1};
        id=await requestJobSearch(ctx,{goal:'Search for '+industry+(locationName?' in '+locationName:''),filters,prepareApplications:false},'orbit.web.auto-apply-request.'+ctx.owner);
      }
      if(ctx.signal.aborted)return;
      if(!validTaskId(id))throw Error('Your search receipt is unavailable. Try again.');
      save({completed:true,pending:null,taskId:id,...(people?{peopleTaskId:id}:{})});
      deferFirstRun(ctx,'auto-apply');deferFirstRun(ctx,'outreach');
      window.location.hash='task/'+id;
    } catch(error){
      if(ctx.signal.aborted)return;
      // Keep the same request on an ambiguous result. Only a confirmed plan
      // rejection permits a new plan on the next explicit submission.
      if(people && error.status===409 && /^The plan changed\b/i.test(error.message)){
        save({pending:null});
        announce('The search plan expired. Review your answers and start again for a fresh plan.',true);
      }else announce(error.message,true);
    }
    finally {busy=false;progress.textContent='';form.removeAttribute('aria-busy');for(const control of form.querySelectorAll('input,button'))control.disabled=false;}
  });
  update();
  return el('section',{class:'first-run opportunity','aria-labelledby':'first-run-title'},
    el('header',{},el('orbit-native-orb',{size:78,state:'idle','aria-hidden':'true'}),
      el('h1',{id:'first-run-title'},'What field are you interested in?'),
      el('p',{class:'setup-description'},people?(ctx.config.desktopFirstResearch?'Search LinkedIn for one alum working as an Analyst, Associate or VP in your field. Orbit can review multiple pages. No emails or invitations.':'Find someone from your school working in a field you care about.'):'Start with one opening from an employer. Add your school to look for alumni at that company.')),
    form);
}
