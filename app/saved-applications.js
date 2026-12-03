import { api } from './api.js';
import { action, el, link, muted } from './ui.js';
import { validTaskId } from './task-return.js';

export function savedApplications(ctx){
  const entries=el('div',{}),status=el('p',{role:'status',class:'muted'});
  const section=el('details',{class:'native-recent saved-chrome-jobs'},el('summary',{},'Jobs saved in Chrome'),
    muted('Jobs you explicitly sync from the Chrome Tracker appear here. Their saved status is separate from employer-confirmed receipts.'),entries,status);
  let loaded=false,loading=false;
  async function load(){
    if(loading)return;
    loading=true;status.textContent='Loading saved jobs…';
    try{
      const result=await api('/api/workspace/applications?limit=100',{signal:ctx.signal});
      if(ctx.signal.aborted)return;
      entries.replaceChildren();
      for(const job of result.applications || []){
        if(job.source!=='extension_saved_application' || !validTaskId(job.id))continue;
        const url=new URL('/app/',location.origin);
        url.searchParams.set('extensionId',ctx.config.extensionId);url.searchParams.set('applicationId',job.id);url.hash='outreach';
        entries.append(el('article',{class:'card job-card'},el('h3',{},job.title || 'Saved job'),
          muted([job.company,job.status?'Saved status · '+job.status:''].filter(Boolean).join(' · ')),
          link('Find people for this job',url.pathname+url.search+url.hash,'secondary')));
      }
      loaded=true;
      status.textContent=entries.childElementCount?(result.nextCursor?'Showing the most recent saved jobs. Open the Chrome Tracker for the full list.':''):'No synced Chrome jobs yet. In the Chrome Tracker, review and upload the jobs you want to share with this account.';
    }catch(error){if(!ctx.signal.aborted)status.replaceChildren(error.message,' ',action('Retry saved jobs',load,true));}
    finally{loading=false;}
  }
  section.addEventListener('toggle',()=>{if(section.open && !loaded)void load();});
  return section;
}
