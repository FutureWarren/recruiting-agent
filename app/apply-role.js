import { setUpApply } from './apply-ready.js';
import { api } from './api.js';
import { applyUrl, fillable } from './auto-apply.js';
import { stageMover, samePosting } from './application-stages.js';

const TRACKER='/api/workspace/application-tracker',WAITS='Not open yet. Orbit is watching for it.';

/** One suggested role, started the same way from Home and from Apply: the form opens, the Tracker knows, nothing is submitted. */
export function roleStarter(ctx,queue){
  const move=stageMover(ctx),list=async()=>(await api(TRACKER,{signal:ctx.signal})).applications || [];
  // Whoever has not given their details yet gives them now, and the form follows.
  async function whenReady(name,run){
    await queue.checked;
    if(!queue.ready() && queue.support()!=='old'){await setUpApply(ctx,name);await queue.check();}
    if(!queue.ready() || ctx.signal.aborted)throw Error(queue.support()==='old'?'Update Orbit for Chrome first, then choose it again.':'I fill in '+name+' as soon as your details are set up.');
    try{return await run();}catch(error){throw /user gesture/i.test(error.message)?Error('You’re set up. Choose it once more to start.'):error;}
  }
  // A phone has no Chrome that Orbit could work in.
  const phone=()=>queue.support()==='none' && matchMedia('(pointer:coarse)').matches;
  return {
    /** Straight from the click, because Chrome shows its question only then. */
    begin({action:{url,company,title}}){
      const role={url,company,title},known=queue.of(role);
      if(known)return {known:true,running:queue.open(known)};
      if(fillable(url) && queue.takes(url)){
        const run=()=>queue.start([{url:applyUrl(role),title:[title,company].filter(Boolean).join(' at ').slice(0,300)}]);
        if(queue.ready())return {running:run()};
        if(queue.support()!=='old' && !phone())return {running:whenReady(company || title,run)};
      }
      if(url)window.open(url,'_blank','noopener');
      return {};
    },
    /** Says what is happening now, or nothing when the application itself has to be opened. */
    async finish(item,{known,running}){
      const {applicationId,url,company,title}=item.action;
      // Without a link there is nothing to open. The application itself asks for it.
      if(!url && applicationId){location.hash='applications/'+applicationId;return '';}
      const reply=await running;
      if(running && !known){
        if(reply.denied)throw Error('Chrome needs your OK to open the employer’s site. Choose “'+item.yes+'” again, then Allow.');
        const refused=(reply.results || []).find(one=>!one.added);
        if(refused)throw Error(refused.reason);
      }
      const matches=(await list()).filter(one=>applicationId?one.id===applicationId:samePosting(one,{url}));
      if(matches.length>1 || (applicationId && (!matches.length || matches[0].url && !samePosting(matches[0],{url}))))
        throw Error('Check this role in Tracker. I couldn’t match the form to one application.');
      let [job]=matches;
      if(!job){
        job={id:crypto.randomUUID(),company,title,url,location:'',stage:'saved',deadline:item.due || '',appliedOn:'',notes:''};
        const {id,...record}=job;await api(TRACKER+'/'+id,{method:'PUT',body:record,signal:ctx.signal});
      }
      if(url && !job.url){
        const record=Object.fromEntries(['company','title','location','stage','deadline','appliedOn'].map(key=>[key,job[key] || '']));
        await api(TRACKER+'/'+job.id,{method:'PUT',signal:ctx.signal,body:{...record,url,deadline:job.deadline || item.due || '',notes:job.notes===WAITS?'':job.notes || ''}});job.url=url;
      }
      await move(job,'applying');
      const name=company || title;
      return running?'I’m on the form for '+name+'. I stop before Submit.':'The form for '+name+' is open in a new tab. Click the Orbit icon there and choose Apply to fill it in.';
    },
    /** Not open yet: it waits in the Tracker without an address, and Home says so on the day it opens. */
    async watch(roles){
      const jobs=await list();
      for(const {company,title} of roles){
        if(jobs.some(job=>job.company===company && job.title===title))continue;
        await api(TRACKER+'/'+crypto.randomUUID(),{method:'PUT',signal:ctx.signal,body:{company,title,url:'',location:'',stage:'saved',deadline:'',appliedOn:'',notes:WAITS}});
      }
    }
  };
}
