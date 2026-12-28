import { api } from './api.js';
import { el } from './ui.js';
import { accountDetails, savedSchool } from './profile-answers.js';

// Desktop's five equally weighted fields. Web onboarding stores the career
// interest in Goal and, for a new profile, the school in Preferences.
const filled=value=>typeof value==='string' && Boolean(value.trim());
export function completion(profile,application,resume){
  const items=[
    ['Name','details',filled(profile.name) || filled(application.firstName) || filled(application.lastName)],
    ['University','details',filled(application.school) || filled(profile.school) || filled(savedSchool(profile))],
    ['Career interests','goals',Array.isArray(profile.fields)?profile.fields.some(filled):filled(profile.goal)],
    ['Graduation year','details',filled(application.graduationYear) || filled(profile.graduationYear)],
    ['Résumé (optional)','resume',Boolean(resume) || filled(profile.resumeText) || Boolean(profile.studentContext)]
  ];
  const missing=items.filter(([,,complete])=>!complete).map(([label])=>label);
  return {missing,percent:Math.round((items.length-missing.length)*100/items.length),
    done:section=>items.every(([,part,complete])=>part!==section || complete)};
}

export async function readCompletion(ctx){
  const read={signal:ctx.signal};
  const [application,stored]=await Promise.all([
    accountDetails(ctx)?api('/api/workspace/application-profile',read):{accountId:ctx.owner,profile:{}},api('/api/profile/resume',read)]);
  if(application.accountId!==ctx.owner || !application.profile)throw Error('Profile unavailable');
  return completion(ctx.profile,application.profile,stored.resume);
}

/** Desktop's card. It reminds and never blocks. A complete profile needs none. */
export function completionCard({percent,done}){
  const steps=[['details','#profile','Personal details','Name, school and graduation year'],
    ['goals','#profile/goals','Career interests','What you want to work on'],
    ['resume','#profile/resume','Résumé · optional','Add more background when you want to']];
  return el('section',{class:'orbit-profile-guide','aria-label':'Complete your profile'},
    el('div',{class:'orbit-profile-guide-top'},
      el('div',{},el('p',{class:'orbit-profile-eyebrow'},'PROFILE SETUP · OPTIONAL'),el('h2',{},'Make your profile yours'),
        el('p',{},'The more Orbit knows about you, the better your emails and applications.')),
      el('div',{class:'orbit-profile-guide-percent'},el('strong',{},percent+'%'),el('span',{},'complete'))),
    el('div',{class:'orbit-profile-progress',role:'progressbar','aria-label':'Profile completeness','aria-valuemin':0,'aria-valuemax':100,'aria-valuenow':percent},
      el('i',{style:'width:'+percent+'%'})),
    el('div',{class:'orbit-profile-guide-steps'},...steps.map(([section,href,title,detail],index)=>el('a',{href},
      el('span',{class:done(section)?'is-done':'is-open','aria-hidden':'true'},done(section)?'✓':String(index+1)),
      el('span',{},el('strong',{},title,done(section)?el('span',{class:'sr-only'},' (done)'):null),el('small',{},detail))))),
    el('p',{class:'orbit-profile-guide-note'},'A résumé is optional. Missing fields never prevent you from running Orbit.'));
}
