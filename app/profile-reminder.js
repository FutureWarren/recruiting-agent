import { api } from './api.js';
import { el } from './ui.js';

// Match Desktop's five equally weighted fields. Web onboarding stores the
// career interest in Goal and, for a new profile, the school in Preferences.
const filled=value=>typeof value==='string' && Boolean(value.trim());
function completion(profile,application,resume){
  const items=[
    ['Name',filled(profile.name) || filled(application.firstName) || filled(application.lastName)],
    ['University',filled(application.school) || filled(profile.school) ||
      filled(profile.preferences?.match(/^School: ([^\n]+)$/m)?.[1])],
    ['Career interests',Array.isArray(profile.fields)?profile.fields.some(filled):filled(profile.goal)],
    ['Graduation year',filled(application.graduationYear) || filled(profile.graduationYear)],
    ['Résumé (optional)',Boolean(resume) || filled(profile.resumeText) || Boolean(profile.studentContext)]
  ];
  const missing=items.filter(([,complete])=>!complete).map(([label])=>label);
  return {missing,percent:Math.round((items.length-missing.length)*100/items.length)};
}

// Use Desktop's owner + mission identity. Never put the prompt in the key.
const seen=new Set();
function reminderKey(owner,mission){
  let hash=2166136261;
  for(let i=0;i<mission.length;i++)hash=Math.imul(hash ^ mission.charCodeAt(i),16777619);
  return 'orbit.web.profile-reminder.'+owner+':'+(hash>>>0).toString(36);
}
function alreadySeen(key){
  if(seen.has(key))return true;
  try{return sessionStorage.getItem(key)==='1';}catch{return false;}
}

function svg(tag,attrs,...children){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
  node.append(...children);
  return node;
}
function ring(percent){
  const circle={cx:56,cy:56,r:44};
  return el('div',{class:'orbit-profile-modal-ring',role:'progressbar','aria-label':'Profile completion',
    'aria-valuemin':0,'aria-valuemax':100,'aria-valuenow':percent},
    svg('svg',{viewBox:'0 0 112 112','aria-hidden':'true'},
      svg('circle',{class:'orbit-profile-modal-track',...circle}),
      svg('circle',{class:'orbit-profile-modal-arc',...circle,pathLength:1,
        'stroke-dasharray':1,'stroke-dashoffset':1-percent/100,opacity:percent?1:0})),
    el('div',{class:'orbit-profile-modal-number'},
      el('strong',{},String(percent),el('small',{},'%')),el('span',{},'complete')));
}

function reminderDialog({percent,missing}){
  const close=el('button',{type:'button',class:'orbit-profile-modal-close','aria-label':'Continue without completing profile'},
    svg('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
      'stroke-width':1.8,'stroke-linecap':'round','aria-hidden':'true'},svg('path',{d:'M5 5l14 14M19 5L5 19'})));
  const profile=el('button',{type:'button',class:'orbit-profile-modal-primary'},
    'Complete my profile ',el('span',{'aria-hidden':'true'},'→'));
  const proceed=el('button',{type:'button',class:'orbit-profile-modal-secondary',autofocus:true},'Continue anyway');
  const dialog=el('dialog',{class:'orbit-profile-modal-scrim','aria-modal':'true',
    'aria-labelledby':'orbit-profile-modal-title','aria-describedby':'orbit-profile-modal-desc'},
    el('section',{class:'orbit-profile-modal'},
      el('header',{class:'orbit-profile-modal-top'},
        el('div',{class:'orbit-profile-modal-brand'},
          el('span',{class:'orbit-profile-modal-mark','aria-hidden':'true'},el('i')),
          el('span',{},'ORBIT · YOUR PROFILE')),close),
      el('div',{class:'orbit-profile-modal-main'},
        el('div',{class:'orbit-profile-modal-copy'},
          el('h2',{id:'orbit-profile-modal-title'},'Your profile',el('br'),'is incomplete.'),
          el('p',{id:'orbit-profile-modal-desc'},"You're ",el('strong',{},percent+'% complete.'),
            ' Add a little more context for better research and email drafts — or continue now.')),
        ring(percent)),
      el('div',{class:'orbit-profile-modal-missing'},
        el('span',{class:'orbit-profile-modal-missing-title'},'STILL TO ADD'),
        el('div',{class:'orbit-profile-modal-missing-fields'},
          ...missing.map(label=>el('span',{},el('i',{'aria-hidden':'true'}),label)))),
      el('div',{class:'orbit-profile-modal-actions'},profile,proceed),
      el('p',{class:'orbit-profile-modal-footnote'},'Your task is ready. No résumé required to continue.')));
  return {dialog,close,profile,proceed};
}

// Called on entry to Review task. Closing the reminder always leaves the
// decision to start with the user. Only the profile button navigates.
export async function offerProfileReminder(ctx,{
  onProfile,mission=document.getElementById('outreach-goal')?.value,
  guidedReview=false,isCurrent=()=>true
}){
  const {owner,account,profile,signal}=ctx;
  if(signal.aborted || !owner || account?.onboardingCompleted!==true || account.signedIn===false ||
     !profile || guidedReview || !filled(mission) || !isCurrent())return;
  // Show the reminder at most once per browser session for an account, not
  // once per task: repeating it on every Review interrupts the main flow.
  const key=reminderKey(owner,mission.trim()),ownerKey='orbit.web.profile-reminder.'+owner;
  if(alreadySeen(key) || alreadySeen(ownerKey))return;
  let progress;
  try{
    // Incomplete or unavailable data must never block review or lower the score.
    const read={signal:AbortSignal.any([signal,AbortSignal.timeout(3000)])};
    const [application,stored]=await Promise.all([
      api('/api/workspace/application-profile',read),api('/api/profile/resume',read)
    ]);
    if(application.accountId!==owner || !application.profile || typeof application.profile!=='object' ||
       Array.isArray(application.profile) || (stored.resume!==null && !filled(stored.resume?.filename)))return;
    progress=completion(profile,application.profile,stored.resume);
  }catch{return;}
  if(signal.aborted || !isCurrent() || !progress.missing.length || alreadySeen(key) || alreadySeen(ownerKey) || document.querySelector('dialog[open]'))return;

  const {dialog,close,profile:complete,proceed}=reminderDialog(progress);
  const previous=document.activeElement;
  document.body.append(dialog);
  try{dialog.showModal();}catch{dialog.remove();return;}
  for(const shown of [key,ownerKey]){
    seen.add(shown);
    try{sessionStorage.setItem(shown,'1');}catch{/* Keep the in-memory key. */}
  }
  const openProfile=await new Promise(resolve=>{
    const dismiss=()=>finish(false);
    function finish(edit){
      signal.removeEventListener('abort',dismiss);
      dialog.close();
      dialog.remove();
      if(!signal.aborted && previous?.isConnected)previous.focus({preventScroll:true});
      resolve(edit);
    }
    signal.addEventListener('abort',dismiss,{once:true});
    dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
    dialog.addEventListener('click',event=>{if(event.target===dialog)dismiss();});
    dialog.addEventListener('keydown',event=>{
      if(event.key!=='Tab')return;
      if(event.shiftKey && event.target===close){event.preventDefault();proceed.focus();}
      if(!event.shiftKey && event.target===proceed){event.preventDefault();close.focus();}
    });
    close.addEventListener('click',dismiss);
    proceed.addEventListener('click',dismiss);
    complete.addEventListener('click',()=>finish(true));
  });
  if(openProfile && !signal.aborted)onProfile();
}
