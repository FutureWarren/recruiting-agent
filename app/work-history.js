import { api, session } from './api.js';
import { extensionMessage } from './browser-connection.js';

// Employers, titles and dates are on the résumé, so no form should ask for
// them. They are kept in Orbit for Chrome. Whoever set up Apply before they
// could be read gets them here, without a click.
const KEY=owner=>'orbit.web.work-history.'+owner;
const remembered=owner=>{try{return localStorage.getItem(KEY(owner)) || '';}catch{return '';}};
const remember=(owner,value)=>{try{localStorage.setItem(KEY(owner),value);}catch{/* looked at again next time */}};

export async function accountResumeFile(saved,signal){
  const token=session();
  const response=await fetch('/api/profile/resume/content',{credentials:'same-origin',cache:'no-store',signal,
    headers:token?{Authorization:'Bearer '+token}:{}});
  if(!response.ok || session()!==token)return null;
  const blob=await response.blob();
  return new File([blob],saved?.filename || 'resume.pdf',{type:blob.type});
}
/** The positions read here, or by the AI when the résumé has more than that. */
export async function completePositions({experience,dated},signal){
  if(experience.length && experience.length>=dated)return experience;
  try{
    const {positions}=await api('/api/workspace/resume-positions',{method:'POST',body:{},signal});
    return Array.isArray(positions) && positions.length>experience.length?positions:experience;
  }catch{signal.throwIfAborted();return experience;}
}

const running=new Map();
/** How many jobs were handed to Chrome now. `again` reads the résumé once more, whatever is there, and says so if it cannot. */
export async function keepWorkHistory(ctx,{again=false}={}){
  if(!ctx.owner || !ctx.config.extensionId)return 0;
  if(again){await running.get(ctx.owner);return add(ctx,true);}
  if(!running.has(ctx.owner))running.set(ctx.owner,add(ctx,false).catch(()=>0).finally(()=>running.delete(ctx.owner)));
  return running.get(ctx.owner);
}
async function add(ctx,again){
  const send=(type,extra={})=>extensionMessage(ctx.config.extensionId,type,{expectedAccountId:ctx.owner,...extra});
  const {answered}=await send('orbit-application-setup-status');
  // Not set up yet: the setup reads the résumé itself.
  if(!answered.length || !again && answered.includes('workExperience'))return 0;
  const {resume}=await api('/api/profile/resume',{signal:ctx.signal});
  const mark=resume && [resume.sha256,resume.updatedAt,resume.filename].filter(Boolean).join(' ');
  if(!mark || !again && remembered(ctx.owner)===mark)return 0;
  const file=await accountResumeFile(resume,ctx.signal);
  if(!file){if(again)throw Error('The résumé could not be opened.');return 0;}
  const {readForApplications}=await import('./resume-read.js');
  const workExperience=await completePositions(await readForApplications(file,ctx.signal),ctx.signal);
  if(workExperience.length){
    const account=await api('/api/workspace/application-profile',{signal:ctx.signal});
    await send('orbit-application-setup',{expectedVersion:account.version,answers:{workExperience}});
  }
  // A résumé without jobs is not read again on every visit.
  remember(ctx.owner,mark);
  return workExperience.length;
}
