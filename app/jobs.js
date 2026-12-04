import { platformGuide } from './platform-guide.js';
import { readFirstRun, writeFirstRun } from './first-run.js';
import { api, resultKey } from './api.js';
import { el, action, muted, link } from './ui.js';

export function leverPostingUrl(value) {
  let url;
  try { url=new URL(value.trim()); } catch { return null; }
  if (!['https://jobs.lever.co','https://jobs.eu.lever.co'].includes(url.origin) || url.username || url.password) return null;
  const posting=url.pathname.match(/^\/([a-z0-9][a-z0-9_-]{0,79})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/apply)?\/?$/i);
  return posting ? url.origin+'/'+posting[1].toLowerCase()+'/'+posting[2].toLowerCase() : null;
}

function pendingJobRequests(storage, key) {
  let saved;
  try { saved=JSON.parse(storage.getItem(key)); } catch {}
  return (Array.isArray(saved) ? saved : [saved]).filter(item=>item?.signature && item.requestId);
}

// Serialize reservations across tabs, but never hold the lock while waiting for the API.
function editPendingRequests(ctx, key, edit) {
  const update=()=>{
    ctx.signal.throwIfAborted();
    const requests=pendingJobRequests(localStorage,key);
    for (const older of pendingJobRequests(sessionStorage,key)) {
      if (!requests.some(item=>item.signature===older.signature)) requests.push(older);
    }
    const result=edit(requests);
    if (requests.length) localStorage.setItem(key,JSON.stringify(requests));
    else localStorage.removeItem(key);
    sessionStorage.removeItem(key);
    return result;
  };
  return navigator.locks ? navigator.locks.request(key,{signal:ctx.signal},update) : update();
}

export async function requestJobSearch(ctx, body, key) {
  const signature=JSON.stringify(body);
  const entry=await editPendingRequests(ctx,key,requests=>{
    const existing=requests.find(item=>item.signature===signature);
    if (existing) return existing;
    const reserved={signature,requestId:crypto.randomUUID()};
    requests.push(reserved);
    return reserved;
  });
  const {task,applicationId}=await api('/api/workspace/operations/jobs.search',{
    method:'POST',body:{...body,requestId:entry.requestId},signal:ctx.signal
  });
  if (ctx.signal.aborted) return null;
  const id=applicationId || task?.id;
  if (!id) throw Error('Orbit could not open this search. Try again.');
  await editPendingRequests(ctx,key,requests=>{
    const index=requests.findIndex(item=>item.requestId===entry.requestId);
    if (index>=0) requests.splice(index,1);
  });
  return id;
}

// Older composer submissions recorded their exact body and request ID before sending.
export async function legacyJobRequest(ctx, currentKey) {
  const key='orbit.web.job-request.'+ctx.owner;
  // Move a previous release's tab-only receipt before this tab can close.
  if (sessionStorage.getItem(currentKey)) await editPendingRequests(ctx,currentKey,()=>{});
  const entry=await editPendingRequests(ctx,key,requests=>requests.at(-1));
  if (!entry?.requestId) return null;
  try {
    const {goal,url,filters,prepareApplications}=JSON.parse(entry.signature);
    if (typeof goal!=='string' || typeof prepareApplications!=='boolean') return null;
    if (url && leverPostingUrl(url)) return {key,body:{goal,url,prepareApplications}};
    if (typeof filters?.role==='string' && typeof filters.location==='string' && Number.isInteger(filters.limit)) {
      return {key,body:{goal,filters,prepareApplications}};
    }
  } catch {}
  return null;
}

export function profileJobFilters(profile) {
  const raw=profile?.goal?.trim()||'', pref=profile?.preferences?.trim()||'';
  const onboarded=raw.match(/^Apply to one (.{1,120}) role(?: in (.{1,100}))?$/);
  if(onboarded && !pref)return {role:onboarded[1],location:onboarded[2]||'',limit:1};
  // Only prefill when the two editable fields can represent the full saved target.
  const target=raw.match(/^(?:(?:find|apply (?:to|for)|looking for|seeking|i am looking for)\s+)?(?:an?\s+)?(finance|investment banking|equity research|software engineering|software engineer|data analyst|data science|product management|private equity|marketing|design)(?:\s+(internships?|interns?|jobs?|roles?|positions?))?(?:\s+in\s+([a-z .-]{2,44}))?[.!]?$/i);
  const place=/^(?:in\s+)?(new york(?: city)?|nyc|boston|san francisco|seattle|los angeles|chicago|london|remote)[.!]?$/i;
  const location=target?.[3]?.trim().replace(/\.$/,'')||pref.match(place)?.[1]||'';
  if(!target || (pref && !place.test(pref)) || (location && !place.test(location)) ||
    (pref && target[3] && pref.match(place)[1].toLowerCase()!==location.toLowerCase()))return null;
  const role=target[1]+(/^intern/i.test(target[2]||'')?' intern':'');
  return {role,location};
}

const op=(operation,body)=>api('/api/workspace/operations/'+operation,{method:'POST',body});
function employerLink(job){
  return el('a',{href:job.url+'/apply',target:'_blank',rel:'noopener noreferrer',class:'btn btn-secondary'},'Open employer form ↗');
}
function referralProgress(task){
  if(task.approvedDraftCount>task.confirmedDraftCount)return 'Email approved · Gmail confirmation pending';
  if(task.confirmedDraftCount>0)return 'Gmail draft saved';
  const descriptions={awaiting_approval:'Ready for your email review',requested:'Waiting for a verified contact',
    preparing:'Finding an address and writing your email',uncertain:'Email discovery needs confirmation',
    failed:'Email preparation stopped',no_match:'No eligible contact found'};
  return descriptions[task.referralPreparationStatus] || ({queued:'Contact search queued',running:'Searching LinkedIn',
    paused_browser:'Connect your LinkedIn tab',paused_attention:'Contact search needs attention',
    paused_user:'Contact search paused',failed:'Contact search failed',stopped:'Contact search stopped',
    completed:'Contact search complete'})[task.referralStatus] || 'Referral task started';
}

export function jobTask(ctx,task,refresh){
  const next=async result=>{
    if(ctx.signal.aborted)return;
    if(location.hash==='#task/'+result.task.id)await refresh();
    else location.hash='task/'+result.task.id;
  };
  const header=(title)=>el('div',{class:'native-run-main'},link('← Auto Apply','#auto-apply','task-history-link'),
    el('section',{class:'task-progress'},el('orbit-native-orb',{size:94,state:task.stage==='submitted'?'success':'idle','aria-hidden':'true'}),
      el('h1',{},title),el('p',{},task.goal)));
  if(task.kind==='web_job_search'){
    const jobs=task.jobs||[];
    const section=el('section',{class:'native-people','aria-label':'Matching postings'},el('h2',{},jobs.length+' matching '+(jobs.length===1?'posting':'postings')));
    const coverage=task.coverage;
    if(coverage?.status==='company_not_indexed'){
      section.append(el('p',{role:'status'},'Orbit has not indexed the official careers source for '+coverage.employer+'. This is not evidence that the employer has no openings.'));
    }else if(coverage?.status==='sources_unavailable'){
      section.append(el('p',{role:'status'},'The configured careers sources could not be checked. Please retry; no vacancy conclusion is available.'));
    }
    if(task.boards?.length)section.append(muted('Employer boards checked · '+task.boards.join(', ')));
    if(task.unavailable?.length)section.append(muted('Could not check · '+task.unavailable.join(', ')));
    if(task.limited)section.append(muted('Some available sources were not checked due to search safety limits.'));
    if(!jobs.length){
      if(!coverage || coverage.status==='checked')section.append(muted('No matching posting was found among the checked sources. This does not rule out openings elsewhere.'));
      section.append(link('Change your search →','#start/auto-apply'),link('Find people in this field','#start/outreach'));
    }
    for(const job of jobs){
      const app=task.applications?.find(a=>a.url===job.url);
      const row=el('article',{class:'card job-card'},el('h3',{},job.title),muted([job.company,job.location].filter(Boolean).join(' · ')),
        el('a',{href:job.url,target:'_blank',rel:'noopener noreferrer'},'View original posting ↗'));
      const selectedPosting=leverPostingUrl(job.url);
      if(selectedPosting && readFirstRun(ctx,'opportunity').taskId===task.id){
        row.append(el('a',{href:selectedPosting+'/apply',target:'_blank',rel:'noopener noreferrer',class:'btn btn-primary'},'Open employer form ↗'),
          muted('On the employer page, open Orbit Apply in the Chrome toolbar and choose Apply.'),
          link('Set up Orbit Apply','#settings/auto-apply/chrome'));
      }
      if(app)row.append(link(app.stage==='submitted'?'View application receipt →':'Continue application →','#task/'+app.id,'btn btn-primary'));
      else if(selectedPosting && ctx.config.capabilities?.auto_fill?.status==='Integrated')row.append(action('Prepare application',async()=>next(await op('application.fill',{searchId:task.id,url:job.url}))));
      else if(!selectedPosting)row.append(muted('Browse the verified employer posting to apply. Orbit autofill is not yet integrated for this ATS.'));
      if(job.company && ctx.config.agentEnabled!==false){
        const school=readFirstRun(ctx,'opportunity').school?.trim() || ctx.profile?.preferences?.match(/^School: ([^\n]+)$/)?.[1] || '';
        row.append(action(school?'Find '+school+' alumni here':'Find people at '+job.company,async()=>{
          const goal=school?'Find '+school+' alumni at '+job.company:'Find people working at '+job.company;
          const query=[school,job.company].filter(Boolean).join(' ');
          const requestId=await resultKey('people-at-posting',task.id,JSON.stringify([job.url,school]));
          const result=await api('/api/workspace/tasks',{method:'POST',signal:ctx.signal,body:{goal,query,requestId}});
          if(ctx.signal.aborted || !result.task?.id)return;
          writeFirstRun(ctx,'opportunity',{...readFirstRun(ctx,'opportunity'),peopleTaskId:result.task.id});
          await next(result);
        },true));
      }
      section.append(row);
    }
    return el('div',{class:'job-work'},header('Job search results'),section,platformGuide(task.id,'auto-apply'));
  }
  const job=task.job,busy=['queued','running'].includes(task.status),stage=task.stage;
  const panel=el('section',{class:'card job-card'},el('h2',{},job.title),muted([job.company,job.location].filter(Boolean).join(' · ')));
  const submitted=stage==='submitted' && task.receipt?.source==='Lever confirmation page' && task.receipt?.url===job.url;
  const check=()=>op('application.fill',{searchId:task.searchId,url:job.url}).then(next);
  const receipt=()=>op('application.receipt',{taskId:task.id}).then(next);
  if(submitted){
    panel.append(muted(task.receipt.source+' · '+new Date(task.receipt.confirmedAt).toLocaleString()),el('h3',{},'Ask for a referral'));
    panel.append(
      task.referralId ? el('p',{class:'referral-state',role:'status'},referralProgress(task)) : muted(ctx.config.outreachPreparationEnabled?'Orbit can find a current employee and prepare a referral email for review. A newly discovered address costs 3 credits. Saving the Gmail draft costs 5.':'Orbit can look for a current employee at '+job.company+' using your authorized LinkedIn tab.'),
      task.referralId?link('Open referral task →','#task/'+task.referralId):action('Find a referral contact',async()=>next(await api('/api/workspace/tasks',{method:'POST',body:{sourceApplicationId:task.id}}))));
  }else if(stage==='submitted')panel.append(muted('A matching employer receipt is unavailable.'));
  else if(busy)panel.append(muted(['manual_submit','approved','attempted'].includes(stage)?'Checking the employer confirmation…':'Preparing the employer form…'));
  else if(stage==='manual_submit'){
    if(task.summary)panel.append(muted(task.summary));
    panel.append(el('p',{},'Return to the same employer tab you selected in Orbit. Check your details, finish the required questions and verification, then submit on the employer’s site.'),
      muted('Keep the confirmation page open. Orbit will read it to connect the receipt to this role.'),
      action('I submitted on the employer site · check receipt',receipt,true));
    if(task.reason)panel.append(muted(task.reason));
  }
  else if(stage==='attempted')panel.append(muted(task.reason||'Orbit is waiting for the employer’s confirmation.'),action('Check employer receipt',receipt,true));
  else if(stage==='ready')panel.append(muted(task.summary),muted('Review your answers in the employer tab. Complete any required questions and submit on the employer’s website. Orbit will check the confirmation page.'),
    action('Prepare for my final review',check),action('Recheck edited form',check,true));
  else panel.append(muted(task.reason||'Open this form in desktop Chrome. Choose “Use this application tab” in the Orbit extension, then check the form here.'),
    employerLink(job),link('Chrome connection','#settings/'+task.id+'/chrome'),action('Check authorized form',check));
  if(stage==='needs_input' && (!ctx.profile?.name || !(ctx.applicationEmail || ctx.account.email)))panel.append(link('Add your profile','#profile/'+task.id));
  panel.append(link('Back to matching postings','#task/'+task.searchId));
  const title=submitted?'Application submitted':stage==='manual_submit'?'Finish your application on the employer’s site':['submitted','attempted'].includes(stage)?'Awaiting employer confirmation':stage==='ready'?'Review your application':'Prepare your application';
  return el('div',{class:'job-work'},header(title),panel,platformGuide(task.id,'auto-apply',1));
}
