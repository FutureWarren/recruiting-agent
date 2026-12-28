import { api } from './api.js';
import { readFirstRun, saveFirstRunProfile } from './first-run.js';

// What the person already told Orbit belongs in their profile. Onboarding saves
// each answer as it is given, and older answers are brought over once.
const SCHOOL=/^School: ([^\n]+)$/m;
const has=value=>typeof value==='string' && Boolean(value.trim());
export const accountDetails=ctx=>Boolean(ctx.config.applicationProfileEnabled || ctx.config.releaseId || ctx.config.storeExtensionId);
export const savedSchool=profile=>profile?.preferences?.match(SCHOOL)?.[1]?.trim() || '';
/** The writing style without the line onboarding keeps there. */
export const writingStyle=value=>(value || '').replace(SCHOOL,'').trim();
export const withStyle=(value,style)=>[value?.match(SCHOOL)?.[0],style.trim()].filter(Boolean).join('\n');
/** The last word is the last name. Joined again it is always what was typed. */
export function splitName(name){
  const parts=(name || '').trim().split(/\s+/).filter(Boolean);
  return parts.length>1?{firstName:parts.slice(0,-1).join(' '),lastName:parts.at(-1)}:{firstName:parts[0] || '',lastName:''};
}

/** Reads the account's details, or null where they are not offered. */
export async function readDetails(ctx){
  if(!accountDetails(ctx))return null;
  const data=await api('/api/workspace/application-profile',{signal:ctx.signal}).catch(error=>{
    if(error.status===404)return null;
    throw error;
  });
  return data?.accountId===ctx.owner && data.profile && Number.isSafeInteger(data.version)?data:null;
}

/**
 * Saves answers into the account, only where it is still empty or still holds
 * `before`, the answer this same onboarding saved earlier. Nothing is shared
 * with Chrome: that stays a choice on the profile page.
 */
export async function keepAnswers(ctx,{name='',school='',industry=''},before={}){
  const free=(saved,earlier)=>saved===undefined || (has(earlier) && saved===earlier.trim());
  const details=await readDetails(ctx);
  if(details){
    const saved=details.profile,add={};
    const current=[saved.firstName,saved.lastName].filter(Boolean).join(' ') || undefined;
    if(has(name) && (saved.firstName===undefined && saved.lastName===undefined || current && free(current,before.name)))Object.assign(add,splitName(name));
    if(has(school) && free(saved.school,before.school))add.school=school.trim();
    if(Object.entries(add).some(([key,value])=>saved[key]!==value))
      await api('/api/workspace/application-profile',{method:'PUT',signal:ctx.signal,body:{profile:{...saved,...add},expectedVersion:details.version}});
  }
  const latest=await api('/api/workspace/profile',{signal:ctx.signal});
  if(ctx.signal.aborted || !latest?.profile)return;
  const saved=latest.profile,line=has(before.school)?'School: '+before.school.trim():null;
  const values={
    name:!saved.name || free(saved.name,before.name)?name.trim() || saved.name:saved.name,
    goal:!saved.goal || free(saved.goal,before.industry)?industry.trim() || saved.goal:saved.goal,
    preferences:has(school) && (!saved.preferences || saved.preferences===line)?'School: '+school.trim():saved.preferences
  };
  if(values.name && Object.entries(values).some(([key,value])=>saved[key]!==value))await saveFirstRunProfile(ctx,values,saved);
  else{Object.assign(ctx.profile,saved);ctx.profileSaved?.(latest);}
}

// Accounts that answered before each answer was saved. Once per visit, and
// never for someone who deleted their details: those stay deleted.
const brought=new Set();
export async function bringAnswers(ctx){
  if(!ctx.owner || brought.has(ctx.owner))return;
  brought.add(ctx.owner);
  try{
    const details=await readDetails(ctx);
    if(!details || (details.version>0 && !Object.keys(details.profile).length))return;
    const given=readFirstRun(ctx,'outreach');
    const name=ctx.profile.name || given.name || '',school=savedSchool(ctx.profile) || given.school || '',industry=given.industry || '';
    const saved=details.profile;
    if((has(name) && saved.firstName===undefined && saved.lastName===undefined) || (has(school) && saved.school===undefined) ||
      (has(industry) && !ctx.profile.goal))await keepAnswers(ctx,{name,school,industry});
  }catch{brought.delete(ctx.owner);/* The page still opens with what the account has. */}
}
export function forgetAnswers(ctx){brought.add(ctx.owner);}
