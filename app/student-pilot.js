import { api } from './api.js';

// Only fixed milestones, for one week after this browser saw the new welcome.
// No prompts, addresses, application links, or profile attributes.
export function milestone(ctx,event){
  if(!ctx.config.nextStepEnabled || !ctx.owner || ctx.signal?.aborted)return;
  const key='orbit.student-v1.'+ctx.owner;
  try{
    const start=Number(localStorage.getItem(key));
    if(!start && event==='welcome')localStorage.setItem(key,String(Date.now()));
    else if(!start || Date.now()-start>=7*86400000 || event==='welcome')return;
    void api('/api/analytics/event',{method:'POST',body:{category:'student_web',eventName:'student_v1_'+event}})
      .catch(()=>{/* Analytics never gates student work. */});
  }catch{/* Storage is optional. */}
}

// A foreground visit, at most once per elapsed day. A completed background
// task on its own is not evidence that a person returned.
export function observeVisit(ctx){
  if(!ctx.config.nextStepEnabled || !ctx.owner)return;
  const record=()=>{
    if(document.hidden)return;
    try{
      const key='orbit.student-v1.'+ctx.owner,start=Number(localStorage.getItem(key));
      const day=Math.floor((Date.now()-start)/86400000);
      if(start && day>=1 && day<7 && localStorage.getItem(key+'.visit')!==String(day)){
        localStorage.setItem(key+'.visit',String(day));
        milestone(ctx,'visit');
      }
    }catch{/* Storage is optional. */}
  };
  document.addEventListener('visibilitychange',record,{signal:ctx.signal});
  record();
}
