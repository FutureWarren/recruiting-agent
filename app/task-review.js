import { el, field, input, area, link } from './ui.js';

// The web planner supplies the approved search criteria. Keep the review
// name separate from the signed text, even when the user renames a task.
const labels={current_role:'Role',current_employer:'Company',education:'School / alumni',location:'Location',unsupported:'Other'};
export function taskCriteria(criteria){
  return criteria.map(({field,value})=>el('li',{},el('span',{},labels[field] || 'Other'),value));
}

function shortName(goal,plan){
  if(plan?.campaignName?.trim())return plan.campaignName.trim();
  const school=plan?.qualificationCriteria?.find(item=>item.field==='education')?.value;
  if(school && /\balumn(i|us|ae|a)\b/i.test(goal)){
    const words=school.split(/\s+/);
    const name=words.length>1 && /university|institute|college/i.test(school)
      ?words.filter(word=>!/^(of|the|and)$/i.test(word)).map(word=>word[0]).join('').toUpperCase():school;
    return name+' Alumni '+(/\bcoffee\s+chats?\b/i.test(goal)?'Coffee Chat':'Outreach');
  }
  const summary=(plan?.query || goal).split(/[.?!\n:]/)[0].trim().replace(/^(find|identify|research|look for|search for)\s+/i,'');
  if(!summary)return 'Outreach';
  const words=summary.split(/\s+/).slice(0,7).join(' ').slice(0,60);
  return words[0].toUpperCase()+words.slice(1)+(words.length<summary.length?'…':'');
}

export function namedTask(owner,task){
  if(task.name || !task.id)return task;
  try{
    const name=localStorage.getItem('orbit.web.task-title.'+owner+'.'+task.id);
    if(name)return {...task,name};
  }catch{}
  return task;
}

export function reviewHeading(owner,saved,onChange){
  let alias=typeof saved==='string'?saved:'';
  const title=el('h1',{tabindex:'-1','aria-label':'Review task'});
  const edit=input('',{'aria-label':'Task name',maxlength:100,hidden:true,autocomplete:'off'});
  const rename=el('button',{type:'button',class:'review-pencil','aria-label':'Rename task',onclick:()=>{
    edit.value=title.textContent;
    title.hidden=rename.hidden=true;edit.hidden=false;edit.focus();edit.select();
  }});
  function finish(save){
    if(edit.hidden)return;
    if(save && edit.value.trim()){alias=edit.value.trim();title.textContent=alias;onChange();}
    edit.hidden=true;title.hidden=rename.hidden=false;
  }
  edit.addEventListener('blur',()=>finish(true));
  edit.addEventListener('keydown',event=>{
    if(!event.isComposing && (event.key==='Escape' || event.key==='Enter')){
      event.preventDefault();finish(event.key==='Enter');rename.focus();
    }
  });
  return {
    element:el('header',{class:'review-head'},el('div',{class:'review-title'},title,rename,edit),
      el('p',{},'Confirm your goal, mode, and count.')),
    focus(){title.focus({preventScroll:true});},
    render(goal,plan,locked){
      title.textContent=alias || shortName(goal,plan);
      rename.disabled=edit.disabled=locked;
    },
    reset(){alias='';},get alias(){return alias;},
    save(id){
      try{localStorage.setItem('orbit.web.task-title.'+owner+'.'+id,title.textContent);}catch{}
    }
  };
}

// Web can use examples as writing context, but cannot attach the profile
// résumé. Keep examples scoped to the current Gmail task and out of research.
export function taskPreferences({saved,onChange,canPrepare,canDeliver,onDestination}){
  const destination=el('select',{'aria-label':'Draft destination',onchange:()=>onDestination(destination.value)},
    el('option',{value:'gmail'},'Save in Gmail'),el('option',{value:'draft'},'Review one match in Orbit'));
  const where=field('Draft destination',destination);
  const subject=input(saved?.subject || '',{maxlength:200,placeholder:'NYU student interested in {{company}}'});
  const body=area(saved?.body || '',{rows:5,maxlength:4000});
  const editor=el('div',{class:'tos-editor'},field('Subject',subject),field('Email body',body),
    el('p',{},'Included in the task instructions for Gmail drafts and sends. Orbit adapts your example for each person.'));
  const invite=el('button',{type:'button',class:'tos-invite','aria-expanded':'false',onclick:()=>expand(true)},
    el('strong',{},'Use my own email template'),el('span',{},'Customize →'));
  function expand(show){
    invite.hidden=show;editor.hidden=!show;
    invite.setAttribute('aria-expanded',String(show));
  }
  expand(Boolean(subject.value || body.value));
  const clear=el('button',{type:'button',class:'secondary',onclick:()=>{
    body.value=subject.value='';expand(false);onChange();invite.focus();
  }},'Remove template');
  editor.append(clear);
  editor.addEventListener('input',onChange);
  const template=el('div',{class:'tos'},invite,editor);
  const controls=el('fieldset',{class:'review-options-panel'},where,template,
    el('nav',{},link('Email preferences →','#profile'),link('Profile résumé →','#profile/resume')));
  const element=el('details',{class:'review-options'},el('summary',{},'Email preferences for this task'),controls);
  return {element,controls,
    get snapshot(){return {subject:subject.value,body:body.value};},
    instructions(goal){
      const lines=[subject.value.trim()?'Subject: '+subject.value.trim():'',body.value.trim()].filter(Boolean);
      return lines.length?goal+'\n\nEmail template for this task:\n'+lines.join('\n'):goal;
    },
    reset(){body.value=subject.value='';expand(false);},
    render(outcome,locked){
      where.hidden=!(canDeliver && canPrepare && (outcome==='draft' || outcome==='gmail'));
      destination.value=outcome==='draft'?'draft':'gmail';
      controls.disabled=locked;
      template.hidden=!canDeliver || outcome==='draft' || outcome==='research';
    }
  };
}

export function researchSummary(ctx){
  const result=el('p',{class:'review-result'});
  // Current /plan signs a single verification target. Never display a
  // larger count than the signature permits or mint extra tasks to reach it.
  const count=el('select',{class:'review-count-select','aria-label':'How many people',disabled:true},
    el('option',{value:'1'},'1 person'));
  const credits=el('span',{});
  const note=el('span',{class:'goal-cost'});
  const element=el('div',{class:'research-summary'},result,
    el('div',{class:'review-count-row'},el('span',{class:'review-count-label'},'How many people'),count),
    el('div',{class:'task-limits'},el('span',{},'Up to ',el('strong',{},'1'),' verified match'),credits,note));
  return {element,render(prepare){
    result.replaceChildren(el('span',{},'Result:'),prepare?' Draft for review':' Research results');
    const remaining=(ctx.liveAccount || ctx.account)?.credits?.remaining;
    credits.hidden=!Number.isFinite(remaining) || ctx.balanceUnavailable?.();
    if(!credits.hidden)credits.replaceChildren(el('strong',{},remaining.toLocaleString()),' credits available');
    note.textContent=prepare?'3 credits per new email address · 5 per confirmed Gmail draft':
      'Web checks up to 10 profiles for one match. Nothing is drafted or sent.';
  }};
}
