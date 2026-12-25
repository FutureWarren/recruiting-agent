import { isActionTask } from './action-outcomes.js';
import { el, area } from './ui.js';
import { api } from './api.js';

const ratings=[[5,'👍','Great'],[3,'😐','Okay'],[2,'👎','Needs work']];
const topics=['Targeting','Research','Email quality','Speed','Ease of use','Technical issue','Results','Other'];
const cut=(text,length)=>String(text || '').slice(0,length);

// The desktop's "How did Orbit do?" card. The first tap saves a rating; the
// details then update that same record. A rating is asked for once per task.
export function taskFeedback(ctx,id){
  const key='orbit.web.feedback.'+ctx.owner+'.'+id;
  const element=el('section',{class:'task-feedback','aria-label':'Feedback',hidden:true});
  let task,rating=0,topic='',record='',busy=false,sent=false;
  try{sent=localStorage.getItem(key)==='1';}catch{}

  const choices=ratings.map(([value,icon,label])=>el('button',{type:'button','aria-pressed':'false',onclick:()=>{
    rating=value;void save(false);
  }},el('span',{'aria-hidden':'true'},icon),label));
  const chips=topics.map(label=>el('button',{type:'button','aria-pressed':'false',onclick:()=>{
    topic=topic===label?'':label;render();
  }},label));
  const message=area('',{rows:3,maxlength:2000,placeholder:'Anything we should know? Optional.','aria-label':'Anything we should know?'});
  const share=el('input',{type:'checkbox'});
  const status=el('p',{class:'feedback-status',role:'status'});
  const problem=el('p',{class:'feedback-problem',role:'alert'});
  const submit=el('button',{type:'button',class:'primary',onclick:()=>void save(true)});
  const details=el('div',{class:'feedback-details',hidden:true},status,
    el('p',{},'What should we improve?'),
    el('div',{class:'feedback-topics',role:'group','aria-label':'What should we improve?'},...chips),message,
    el('label',{class:'feedback-share'},share,el('span',{},el('strong',{},'Share my task instructions with this feedback.'),
      ' Orbit always attaches the task name, target and mode. Your full instructions stay private unless you check this box.')),
    submit);
  const form=el('div',{},el('h2',{},'How did Orbit do?'),el('p',{},'One tap is enough. Add context only if you want to.'),
    el('div',{class:'feedback-ratings',role:'group','aria-label':'Rating'},...choices),problem,details);

  function render(){
    choices.forEach((button,i)=>{button.disabled=busy;button.setAttribute('aria-pressed',String(rating===ratings[i][0]));});
    chips.forEach((button,i)=>{button.disabled=busy;button.setAttribute('aria-pressed',String(topic===topics[i]));});
    message.disabled=share.disabled=submit.disabled=busy;
    submit.textContent=busy?'Saving…':record?'Save details':'Send feedback';
    details.hidden=!rating;
    status.textContent=record?'Rating received. Add context below only if you want to.':'';
  }
  async function save(withDetails){
    if(busy || !rating || !task)return;
    const mode=task.goalContract?.emailDelivery?.mode;
    const target=task.goalContract?.emailDelivery?.targetCount ?? task.targetCount;
    // Once details were typed, changing the rating keeps them in the record.
    const full=withDetails || Boolean(record);
    busy=true;problem.textContent='';render();
    try{
      const result=await api('/api/feedback',{method:'POST',signal:ctx.signal,body:{
        campaignId:null,runId:id,rating,source:'completion',appVersion:'web',
        category:full?topic:'',message:full?message.value.trim():'',
        taskBrief:{campaignName:cut(task.name,120),...(Number.isInteger(target)?{targetCount:target}:{}),
          capability:mode?'email_outreach':isActionTask(task)?'action_mode':'people_research',sendingMode:mode || ''},
        userInstructions:full && share.checked?cut(task.goal,6000):'',instructionsConsent:full && share.checked,
        ...(record?{feedbackId:record}:{})
      }});
      if(result?.id)record=String(result.id);
      try{localStorage.setItem(key,'1');}catch{}
      if(withDetails)sent=true;
    }catch{
      if(!ctx.signal.aborted)problem.textContent='Could not send feedback. Your choices are still here. Please try again.';
    }finally{
      busy=false;render();
      if(sent)thank();
    }
  }
  function thank(){element.classList.add('sent');element.replaceChildren(el('p',{role:'status'},'Thanks. This goes straight to the Orbit team.'));}
  if(sent)thank();else{element.append(form);render();}

  return {element,update(next){
    task=next;
    element.hidden=!['completed','stopped'].includes(next.status) || Boolean(next.firstResearch) || next.stage==='needs_input';
  }};
}
