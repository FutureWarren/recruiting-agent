import { milestone } from './student-pilot.js';
import { api } from './api.js';
import { isFor } from './auto-apply-sites.js';
import { announce } from './ui.js';
import { isoDay } from './sheet.js';

// Never infer a submission from the display label. Two offices often use the same one.
export const samePosting=(job,role)=>Boolean(job.url && isFor(job.url,role));
export function receiptWriter(ctx,changed){
  const move=stageMover(ctx),seen=new Set();
  return async job=>{
    if(!job.from || ctx.signal.aborted)return;
    const key=JSON.stringify([job.scope,job.from,job.finishedAt]);
    if(seen.has(key))return;
    seen.add(key);
    try{
      const {applications=[]}=await api(own,{signal:ctx.signal});
      // Resolve across all stages before deciding whether there is anything to write.
      const matches=applications.filter(row=>samePosting(row,{url:job.from}));
      if(matches.length>1)announce('Several applications share this link. Check the submitted role in Tracker.');
      if(matches.length!==1)return;
      const [row]=matches;
      if(!['saved','applying'].includes(row.stage))return;
      await move(row,'applied',isoDay(job.finishedAt || undefined));
      if(row.stage==='applied'){milestone(ctx,'submitted');changed();}
      else seen.delete(key);
    }catch{seen.delete(key);} // Retry after a temporary read failure.
  };
}

const own='/api/workspace/application-tracker',ORDER=['saved','applying','applied'];

// The résumé a company gets is the one in use while its form is filled in. The
// interview practice for that role needs the same one later.
export function rememberResume(ctx,id,stage){
  if(ctx.config.nextStepEnabled===true && ['applying','applied'].includes(stage))
    void api('/api/workspace/next/applications/'+id+'/resume',{method:'POST',body:{}}).catch(()=>{/* practice then uses the current one, and says so */});
}
// A role Orbit fills in moves along in the Tracker by itself, never backwards.
export function stageMover(ctx){
  const moving=new Set();
  return async function move(job,stage,day=''){
    const from=ORDER.indexOf(job.stage);
    if(from<0 || from>=ORDER.indexOf(stage) || moving.has(job.id))return;
    moving.add(job.id);
    try{
      const {company,title,url='',location='',deadline='',appliedOn='',notes=''}=job,body={company,title,url,location,deadline,appliedOn:day || appliedOn,notes,stage};
      await api(own+'/'+job.id,{method:'PUT',body,signal:ctx.signal});Object.assign(job,body);rememberResume(ctx,job.id,stage);
    }catch{/* tried again with the next look */}finally{moving.delete(job.id);}
  };
}
