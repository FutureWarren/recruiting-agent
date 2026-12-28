import { api } from './api.js';
import { deferFirstRun } from './first-run.js';
import { validTaskId } from './task-return.js';

const key=owner=>'orbit.web.application-handoff.'+owner;
const clean=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,300):'';
export function readApplicationHandoff(owner){
  try{
    const value=JSON.parse(sessionStorage.getItem(key(owner)));
    return value?.expires>Date.now() && clean(value.query) && clean(value.goal)?value:null;
  }catch{return null;}
}
export const clearApplicationHandoff=owner=>sessionStorage.removeItem(key(owner));
// Opened once. After that an edited text is the person's own again.
export function settleApplicationHandoff(owner){
  const saved=readApplicationHandoff(owner);
  if(saved)sessionStorage.setItem(key(owner),JSON.stringify({...saved,fresh:false}));
}
// The search belongs to this application as long as it still is about its company.
export async function linkApplication(ctx,goal,requestId){
  const saved=readApplicationHandoff(ctx.owner);
  if(!saved?.applicationId || !requestId || ctx.config.nextStepEnabled!==true || saved.company && !goal.toLowerCase().includes(saved.company.toLowerCase()))return;
  await api('/api/workspace/next/link',{method:'POST',body:{requestId,applicationId:saved.applicationId,company:saved.company || ''}}).catch(()=>{/* the search runs, only this note is missing */});
}
const jobGoal=(company,title)=>company?'Find people working at '+company+(title?' to discuss the '+title+' role':''):'Find professional contacts related to '+title;
const remember=(ctx,query,goal,applicationId,more={})=>{
  sessionStorage.setItem(key(ctx.owner),JSON.stringify({query,goal:goal.slice(0,500),applicationId,...more,expires:Date.now()+30*60000}));
  deferFirstRun(ctx,'outreach');
};
// From a job in Tracker to a search the person still reviews and starts.
export function startFromApplication(ctx,job){
  const company=clean(job.company),title=clean(job.title);
  remember(ctx,[company,title].filter(Boolean).join(' ').slice(0,300),jobGoal(company,title),job.id || null,{company,from:'tracker',fresh:true});
  location.hash='outreach';
}
function redeemSeed(extensionId,seed){
  if(!window.chrome?.runtime?.sendMessage)throw Error('Open this handoff in the Chrome profile where you saved the job.');
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Orbit did not respond to the saved job handoff.')),6000);
    chrome.runtime.sendMessage(extensionId,{type:'orbit-outreach-seed',seed},result=>{
      clearTimeout(timer);
      if(chrome.runtime.lastError || !clean(result?.query))return reject(Error('This saved job handoff has expired. Open it again from Orbit for Chrome.'));
      resolve(clean(result.query));
    });
  });
}

// A native tracker record is user-saved context, never an employer delivery receipt.
// This pre-fills a reviewable editor; it does not start research or write a mailbox.
export async function consumeApplicationHandoff(ctx){
  const url=new URL(location.href),applicationId=url.searchParams.get('applicationId'),seed=url.searchParams.get('seed');
  if(!applicationId && !seed)return;
  try{
    if(applicationId && seed)throw Error('Open one saved job from Orbit for Chrome at a time.');
    if(url.searchParams.get('extensionId')!==ctx.config.extensionId || !/^[a-p]{32}$/.test(ctx.config.extensionId || ''))
      throw Error('This job handoff belongs to a different Orbit extension. Reopen it from your connected Chrome profile.');
    let query,goal;
    if(applicationId){
      if(!validTaskId(applicationId))throw Error('This saved job link is invalid.');
      const result=await api('/api/workspace/applications/'+applicationId);
      const app=result.application;
      if(!app || app.source!=='extension_saved_application' || app.id!==applicationId)throw Error('This saved application is unavailable for your Orbit account.');
      const company=clean(app.company),title=clean(app.title);
      query=[company,title].filter(Boolean).join(' ').slice(0,300);
      if(!query)throw Error('Add a company or job title in Tracker before opening Outreach.');
      goal=jobGoal(company,title);
    }else{
      if(!/^[A-Za-z0-9_-]{32,64}$/.test(seed))throw Error('This saved job handoff is invalid.');
      query=await redeemSeed(ctx.config.extensionId,seed);
      goal='Find professional contacts related to '+query;
    }
    remember(ctx,query,goal,applicationId || null);
    url.hash='#outreach';
    ctx.applicationHandoffNotice='Saved job context is ready. Review your search before starting.';
  }catch(error){ctx.applicationHandoffNotice=error.message;}
  finally{
    url.searchParams.delete('applicationId');url.searchParams.delete('seed');url.searchParams.delete('extensionId');
    history.replaceState(null,'',url.pathname+url.search+url.hash);
  }
}
