import { applicationTracker } from './application-tracker.js';
import { homeOffered, nextRows, openStep } from './home.js';
import { network } from './network.js';

/** The Tracker: two sheets with everything that is written down. What to do next is on Home. */
export async function tracker(ctx,tab,id=''){
  const page=await (tab==='applications'?applicationTracker(ctx):network(ctx));
  if(id && page.openJob)page.arrive=()=>page.openJob(id);
  if(!homeOffered(ctx) || !page.advise)return page;
  // Each person's next step stands in their own line and leads to Home.
  let soon,version=0;
  const advise=async()=>{
    const current=++version;
    const rows=await nextRows(ctx).catch(()=>[]);
    if(current===version && !ctx.signal.aborted)page.advise(rows,openStep);
  };
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void advise();},{signal:ctx.signal});
  window.addEventListener('orbit:records-changed',()=>{version++;clearTimeout(soon);soon=setTimeout(advise,400);},{signal:ctx.signal});
  ctx.signal.addEventListener('abort',()=>clearTimeout(soon),{once:true});
  void advise();
  return page;
}
