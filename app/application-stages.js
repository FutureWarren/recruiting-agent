import { api } from './api.js';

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
