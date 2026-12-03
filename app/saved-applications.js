import { api } from './api.js';
import { action, el, link, muted } from './ui.js';
import { validTaskId } from './task-return.js';

export function savedApplications(ctx){
  const entries=el('div',{}),status=el('p',{role:'status',class:'muted'});
  const section=el('details',{class:'native-recent saved-chrome-jobs'},el('summary',{},'Jobs saved in Chrome'),
    muted('Jobs you explicitly sync from the Chrome Tracker appear here. Their saved status is separate from employer-confirmed receipts.'),entries,status);
  let loaded=false,loading=false;
  const clear=action('Clear shared application history',async()=>{
    if(loading)return;
    if(!confirm('Clear the jobs shared with this Orbit account and stop application history sharing? Jobs saved locally in the Chrome Tracker are kept until you remove them there.'))return;
    loading=true;clear.disabled=true;
    try{
      await api('/api/workspace/applications',{method:'DELETE',body:{consent:true},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      entries.replaceChildren();loaded=true;
      status.textContent='Shared application history cleared. History sharing is paused. The Chrome Tracker keeps its local copy until you remove it there.';
    }finally{loading=false;clear.disabled=false;}
  },true);
  clear.disabled=true;section.append(clear);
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
      status.textContent=entries.childElementCount?(result.nextCursor?'Showing the most recent saved jobs. Open the Chrome Tracker for the full list.':''):result.applicationSyncEnabled===false
        ?'History sharing is paused. In the Chrome Tracker, explicitly enable sharing and review the jobs you want to upload again.'
        :'No synced Chrome jobs yet. In the Chrome Tracker, review and upload the jobs you want to share with this account.';
    }catch(error){if(!ctx.signal.aborted)status.replaceChildren(error.message,' ',action('Retry saved jobs',load,true));}
    finally{loading=false;clear.disabled=!loaded;}
  }
  section.addEventListener('toggle',()=>{if(section.open && !loaded)void load();});
  return section;
}
