import { applicationTracker } from './application-tracker.js';
import { homeOffered, nextRows, openStep } from './home.js';
import { network } from './network.js';

/** The Tracker: two sheets with everything that is written down. What to do next is on Home. */
export async function tracker(ctx,tab,id=''){
  const page=await (tab==='applications'?applicationTracker(ctx):network(ctx));
  if(id && page.openJob)page.arrive=()=>page.openJob(id);
  if(!homeOffered(ctx) || !page.advise)return page;
  // Each person's next step stands in their own line and leads to Home.
  let soon;
  const advise=()=>nextRows(ctx).then(rows=>{if(!ctx.signal.aborted)page.advise(rows,openStep);}).catch(()=>{/* the sheet is complete without it */});
  window.addEventListener('orbit:records-changed',()=>{clearTimeout(soon);soon=setTimeout(advise,400);},{signal:ctx.signal});
  ctx.signal.addEventListener('abort',()=>clearTimeout(soon),{once:true});
  void advise();
  return page;
}
